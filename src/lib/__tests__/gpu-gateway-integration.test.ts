import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingleMock = vi.fn();
const insertMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: rpcMock,
    from: vi.fn((table: string) => {
      if (table === "master_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: maybeSingleMock,
            }),
          }),
        };
      }
      if (table === "ai_usage_events") {
        return { insert: insertMock };
      }
      return {
        select: () => ({
          eq: vi.fn().mockResolvedValue({ data: [] }),
        }),
      };
    }),
  },
}));

import {
  GpuCircuitBreaker,
  gpuCircuitBreaker,
  normalizeGpuGatewayUrls,
  resolveGpuGatewayConfig,
} from "../gpu-gateway.server";
import { invalidateGlobalAiConfigCache } from "../ai-pool.server";
import { lovableAiChat } from "../lovable-ai.server";
import { buildBilingual14DayCalendar, buildSystemPrompt, parseAiOutput } from "../ai-prompt";
import { gpuAiLimiter } from "../ai-limiter.server";

describe("CapiGPU Gateway integration, circuit breaker & prefix-cache prompt", () => {
  beforeEach(() => {
    invalidateGlobalAiConfigCache();
    gpuCircuitBreaker.reset();
    maybeSingleMock.mockReset();
    insertMock.mockReset().mockResolvedValue({ data: null, error: null });
    rpcMock.mockReset().mockResolvedValue({ data: 99, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("normaliza URLs con o sin /v1 y aplica clamps seguros de concurrencia y timeout", () => {
    expect(normalizeGpuGatewayUrls("https://gpu.capiconversa.com/v1/")).toEqual({
      rootUrl: "https://gpu.capiconversa.com",
      v1Url: "https://gpu.capiconversa.com/v1",
    });
    expect(normalizeGpuGatewayUrls("http://127.0.0.1:18080/")).toEqual({
      rootUrl: "http://127.0.0.1:18080",
      v1Url: "http://127.0.0.1:18080/v1",
    });
    expect(normalizeGpuGatewayUrls("notaurl")).toEqual({ rootUrl: "", v1Url: "" });

    const cfg = resolveGpuGatewayConfig({
      gpu_gateway_url: "https://gpu.capiconversa.com/v1",
      gpu_max_concurrency: 50,
      gpu_timeout_ms: 5000,
    });
    expect(cfg.configured).toBe(true);
    expect(cfg.maxConcurrency).toBe(15);
    expect(cfg.timeoutMs).toBe(15_000);
    expect(cfg.mediaEnabled).toBe(true);
    expect(cfg.overrideAgents).toBe(true);
  });

  it("abre el circuit breaker tras 3 fallos consecutivos, permite 1 sonda en half_open tras cooldown y cierra al recuperar", () => {
    const breaker = new GpuCircuitBreaker(3, 60_000);
    const t0 = 1_700_000_000_000;

    expect(breaker.canAttempt(t0)).toBe(true);
    breaker.recordFailure("timeout 1", t0);
    breaker.recordFailure("timeout 2", t0 + 1000);
    expect(breaker.getSnapshot(t0 + 1000).state).toBe("closed");

    breaker.recordFailure("504 upstream", t0 + 2000);
    const openSnap = breaker.getSnapshot(t0 + 2000);
    expect(openSnap.state).toBe("open");
    expect(openSnap.totalTrips).toBe(1);
    expect(breaker.canAttempt(t0 + 10_000)).toBe(false);

    // Tras cooldown pasa a half_open con 1 sola sonda permitida
    expect(breaker.canAttempt(t0 + 62_001)).toBe(true);
    expect(breaker.canAttempt(t0 + 62_002)).toBe(false);

    // Sonda exitosa cierra el circuito
    breaker.recordSuccess(t0 + 62_500);
    expect(breaker.getSnapshot(t0 + 62_500).state).toBe("closed");
    expect(breaker.getSnapshot(t0 + 62_500).consecutiveFailures).toBe(0);
  });

  it("enruta llamadas a CapiGPU sin tools:[]/frequency_penalty, aplica pool 10x y hace failover a Gemini si falla", async () => {
    maybeSingleMock.mockResolvedValue({
      data: {
        value: {
          ai_provider: "capigpu",
          ai_model: "Qwen/Qwen3-VL-4B-Thinking-FP8",
          gpu_gateway_url: "https://gpu.test.local",
          gpu_gateway_api_key: "secret-gpu-key",
          gpu_max_concurrency: 10,
          gpu_override_agents: true,
          gemini_api_key: "AIza-test-backup",
        },
      },
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"respuesta_cliente":{"mensajes":["Hola"]}}' } }],
          usage: { prompt_tokens: 120, completion_tokens: 30 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const out = await lovableAiChat(
      [{ role: "user", content: "Hola" }],
      {
        provider: "gemini", // agente legacy que debe ser redirigido a capigpu por gpu_override_agents
        jsonMode: true,
        telemetry: { feature: "chat_agent", priority: 1 },
      },
    );

    expect(out).toContain("Hola");
    expect(gpuAiLimiter.getMaxConcurrency()).toBe(10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe("https://gpu.test.local/v1/chat/completions");
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody.tools).toBeUndefined();
    expect(sentBody.frequency_penalty).toBeUndefined();
    expect(sentBody.response_format).toEqual({ type: "json_object" });

    // Si el GPU falla 3 veces seguidas, abre el circuito y hace failover transparente a Gemini
    fetchMock
      .mockResolvedValueOnce(new Response("504 timeout", { status: 504 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: "FALLBACK_GEMINI_1" }] } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const fallbackOut = await lovableAiChat(
      [{ role: "user", content: "Precio?" }],
      { provider: "capigpu", telemetry: { feature: "chat_agent", priority: 1 } },
    );
    expect(fallbackOut).toBe("FALLBACK_GEMINI_1");
    expect(gpuCircuitBreaker.getSnapshot().consecutiveFailures).toBe(1);
  });

  it("NO quema cuota de Gemini en tareas background (prioridad 3) cuando el circuito CapiGPU está abierto", async () => {
    maybeSingleMock.mockResolvedValue({
      data: {
        value: {
          ai_provider: "capigpu",
          gpu_gateway_url: "https://gpu.test.local",
          gemini_api_key: "AIza-test-backup",
        },
      },
    });

    gpuCircuitBreaker.recordFailure("err1");
    gpuCircuitBreaker.recordFailure("err2");
    gpuCircuitBreaker.recordFailure("err3");
    expect(gpuCircuitBreaker.getSnapshot().state).toBe("open");

    const fetchMock = vi.spyOn(globalThis, "fetch");
    await expect(
      lovableAiChat([{ role: "user", content: "analiza lead" }], {
        provider: "capigpu",
        telemetry: { feature: "crm_lead_analyzer", priority: 3 },
      }),
    ).rejects.toThrow(/Circuit breaker CapiGPU aberto/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mantiene prefijo estático idéntico arriba y contexto dinámico + calendario 14d abajo en buildSystemPrompt", () => {
    const baseCfg = {
      nome_agente: "Sofía",
      nome_empresa: "Clínica Demo",
      idioma: "es",
      agendamento_ativo: true,
      duracao_padrao: "30 min",
      sobre_empresa: "Atendemos de lunes a viernes.",
    };

    const p1 = buildSystemPrompt(baseCfg, {
      resumoContato: "Lead A - interesado en ortodoncia",
      estagioAtual: "Nuevo",
      clientMemory: { nombre: "Carlos" },
      activeTask: { tipo: "booking", estado: "pending" },
      ragChunks: [{ source_name: "faq.pdf", content: "Chunk A" }],
    });
    const p2 = buildSystemPrompt(baseCfg, {
      resumoContato: "Lead B - pregunta por limpieza",
      estagioAtual: "Negociando",
      clientMemory: { nombre: "María" },
      activeTask: { tipo: "order", estado: "open" },
      ragChunks: [{ source_name: "precios.pdf", content: "Chunk B" }],
    });

    const jsonHeader = "FORMATO DE RESPUESTA OBLIGATORIO (PROTOCOLO JSON CANÓNICO):";
    const idx1 = p1.indexOf(jsonHeader);
    const idx2 = p2.indexOf(jsonHeader);
    expect(idx1).toBeGreaterThan(200);
    expect(idx1).toBe(idx2);
    // Todo el bloque hasta terminar el protocolo JSON debe ser 100% idéntico entre Lead A y Lead B (prefix cache hit)
    const endProto1 = p1.indexOf("FRAGMENTOS RELEVANTES");
    const endProto2 = p2.indexOf("FRAGMENTOS RELEVANTES");
    expect(endProto1).toBeGreaterThan(idx1);
    expect(p1.slice(0, endProto1)).toBe(p2.slice(0, endProto2));

    // El calendario de 14 días no debe contener milisegundos ISO (.123Z)
    const cal = buildBilingual14DayCalendar(new Date("2026-12-30T18:15:42.987Z"), "es");
    expect(cal).toContain("2026-12-30");
    expect(cal).toContain("(HOY)");
    expect(cal).not.toMatch(/\.\d{3}Z/);
  });

  it("parseAiOutput soporta alias PT-BR (mensagens/agendamento) y usar_herramienta como string o {name,args}", () => {
    const ptOut = parseAiOutput(
      JSON.stringify({
        respuesta_cliente: { mensagens: ["Agendamento confirmado para amanhã às 14:00!"] },
        acciones_crm: { alterar_etapa: "Agendado", pausar_ia_para_humano: false },
        agendamento: { inicio: "2026-12-31T14:00", fim: "2026-12-31T15:00", titulo: "Limpeza de Pele" },
      }),
    );
    expect(ptOut.parts).toEqual(["Agendamento confirmado para amanhã às 14:00!"]);
    expect(ptOut.stage).toBe("Agendado");
    expect(ptOut.agendar).toEqual({
      inicio: "2026-12-31T14:00",
      fim: "2026-12-31T15:00",
      titulo: "Limpeza de Pele",
    });

    const strToolOut = parseAiOutput(
      JSON.stringify({
        respuesta_cliente: { mensajes: [] },
        usar_herramienta: "consultar_tasa_bcv",
      }),
    );
    expect(strToolOut.toolCall).toEqual({ nombre: "consultar_tasa_bcv", argumentos: {} });

    const enToolOut = parseAiOutput(
      JSON.stringify({
        respuesta_cliente: { messages: [] },
        acciones_crm: { cambiar_etapa: "null" },
        tool_call: { name: "estado_envio", args: { guia: "ENV-55421" } },
      }),
    );
    expect(enToolOut.toolCall).toEqual({ nombre: "estado_envio", argumentos: { guia: "ENV-55421" } });
    expect(enToolOut.stage).toBeNull();
  });
});
