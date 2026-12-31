import { beforeEach, describe, expect, it, vi } from "vitest";

const executeVerifiedToolMock = vi.hoisted(() => vi.fn());

vi.mock("../agent-tools.server", () => ({
  executeVerifiedTool: executeVerifiedToolMock,
}));

import { parseAiOutput } from "../ai-prompt";
import {
  isIntentionalSilenceCandidate,
  normalizeSimulatedPhone,
  runAgentToolFollowUpLoop,
} from "../agent-tools-loop.server";

describe("Parallel multi-tool loop & simulation sandbox", () => {
  beforeEach(() => {
    executeVerifiedToolMock.mockReset();
  });

  it("normalizes E.164 simulated phones safely", () => {
    expect(normalizeSimulatedPhone("0412-1234567")).toBe("+04121234567");
    expect(normalizeSimulatedPhone("+58 412 123 4567")).toBe("+584121234567");
    expect(normalizeSimulatedPhone("123")).toBe("");
    expect(normalizeSimulatedPhone("")).toBe("");
  });

  it("parses parallel array tool calls (capped at 3) and keeps toolCall backward-compatible", () => {
    const out = parseAiOutput(
      JSON.stringify({
        respuesta_cliente: { mensajes: [] },
        usar_herramienta: [
          { nombre: "customer_lookup_tucuentafacil", argumentos: {} },
          { nombre: "criptoya_tasa_usdt", argumentos: {} },
          { nombre: "panamail_codigo_otp", argumentos: { service: "disney" } },
          { nombre: "extra_ignored", argumentos: {} },
        ],
      }),
    );
    expect(out.toolCalls).toHaveLength(3);
    expect(out.toolCall).toEqual({ nombre: "customer_lookup_tucuentafacil", argumentos: {} });
  });

  it("executes 2 read_only tools in parallel in 1 round and blocks write tools in simulationMode", async () => {
    executeVerifiedToolMock.mockImplementation(async (_admin, params) => ({
      ok: true,
      status: 200,
      latencyMs: 120,
      data: params.toolName === "criptoya_tasa_usdt" ? { ask: 1125 } : { subscriptions: [{ type: "NETFLIX" }] },
    }));

    const initialResponse = JSON.stringify({
      respuesta_cliente: { mensajes: [] },
      usar_herramienta: [
        { nombre: "customer_lookup_tucuentafacil", argumentos: {} },
        { nombre: "criptoya_tasa_usdt", argumentos: {} },
        { nombre: "emitir_reembolso", argumentos: { id: "1" } },
      ],
    });
    const followUp = vi.fn().mockResolvedValue(
      JSON.stringify({
        respuesta_cliente: { mensajes: ["Tu renovación de Netflix es 4.500 Bs."] },
        acciones_crm: { cambiar_etapa: "Seguimiento", pausar_ia_para_humano: false },
        usar_herramienta: null,
      }),
    );

    const res = await runAgentToolFollowUpLoop({
      admin: {},
      companyId: "c1",
      agentId: "a1",
      verifiedTools: [
        { name: "customer_lookup_tucuentafacil", kind: "http", permission_level: "read_only" } as any,
        { name: "criptoya_tasa_usdt", kind: "http", permission_level: "read_only" } as any,
        { name: "emitir_reembolso", kind: "http", permission_level: "write_confirm_customer" } as any,
      ],
      initialResponse,
      initialParsed: parseAiOutput(initialResponse),
      systemPrompt: "sys",
      history: [],
      incomingText: "cuanto me cuesta renovar mi netflix en bs?",
      toolContext: { phone: "+584121234567" },
      simulationMode: true,
      maxRounds: 2,
      callFollowUpLlm: followUp,
    });

    expect(executeVerifiedToolMock).toHaveBeenCalledTimes(2);
    expect(followUp).toHaveBeenCalledTimes(1);
    expect(res.parsed.parts).toEqual(["Tu renovación de Netflix es 4.500 Bs."]);
    expect(res.parsed.stage).toBe("Seguimiento");
    expect(res.toolsExecuted).toHaveLength(3);
    expect(res.toolsExecuted.find((t) => t.name === "emitir_reembolso")?.blockedInSimulation).toBe(true);
    expect(res.toolsExecuted.find((t) => t.name === "criptoya_tasa_usdt")?.ok).toBe(true);
  });

  it("classifies intentional silence vs real customer questions accurately", () => {
    expect(isIntentionalSilenceCandidate("muchas gracias")).toBe(true);
    expect(isIntentionalSilenceCandidate("[Sticker]")).toBe(true);
    expect(isIntentionalSilenceCandidate("ok vale gracias")).toBe(true);
    expect(isIntentionalSilenceCandidate("oka")).toBe(true);
    expect(isIntentionalSilenceCandidate("me pasas el codigo de crunchyroll?")).toBe(false);
    expect(isIntentionalSilenceCandidate("que precio tiene netflix")).toBe(false);
  });

  it("triggers empty_reply_guard and bs_rate_required guard deterministically", async () => {
    // 1. Empty reply guard on a real OTP question
    const callLlmEmpty = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          respuesta_cliente: { mensajes: [] },
          acciones_crm: { cambiar_etapa: null, pausar_ia_para_humano: false },
          usar_herramienta: { nombre: "panamail_codigo_otp", argumentos: { service: "crunchyroll" } },
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          respuesta_cliente: { mensajes: ["Tu código es 910660."] },
          acciones_crm: { cambiar_etapa: null, pausar_ia_para_humano: false },
          usar_herramienta: null,
        }),
      );
    executeVerifiedToolMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      latencyMs: 100,
      data: { ok: true, code: "910660" },
    });
    const rEmpty = await runAgentToolFollowUpLoop({
      admin: {},
      companyId: "c1",
      agentId: "a1",
      verifiedTools: [{ name: "panamail_codigo_otp", kind: "http", permission_level: "read_only" } as any],
      initialResponse: JSON.stringify({ respuesta_cliente: { mensajes: [] }, acciones_crm: { pausar_ia_para_humano: false } }),
      initialParsed: parseAiOutput(JSON.stringify({ respuesta_cliente: { mensajes: [] }, acciones_crm: { pausar_ia_para_humano: false } })),
      systemPrompt: "sys",
      history: [],
      incomingText: "me pasas el codigo de verificacion de crunchyroll?",
      toolContext: { phone: "+584126417098" },
      callFollowUpLlm: callLlmEmpty,
    });
    expect(rEmpty.parsed.parts).toEqual(["Tu código es 910660."]);
    expect(rEmpty.toolsExecuted.some((t) => t.guardTriggered === "empty_reply_guard")).toBe(true);

    // 2. Bs rate required guard when model hallucinates "1200 Bs" without calling criptoya_tasa_usdt
    const callLlmBs = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          respuesta_cliente: { mensajes: [] },
          usar_herramienta: { nombre: "criptoya_tasa_usdt", argumentos: { amount_usd: 4 } },
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          respuesta_cliente: { mensajes: ["El precio de Netflix mensual es 4.515 Bs."] },
          usar_herramienta: null,
        }),
      );
    executeVerifiedToolMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      latencyMs: 80,
      data: { total_bs_redondeado: "4.515 Bs" },
    });
    const rBs = await runAgentToolFollowUpLoop({
      admin: {},
      companyId: "c1",
      agentId: "a1",
      verifiedTools: [
        {
          name: "criptoya_tasa_usdt",
          kind: "http",
          permission_level: "read_only",
          input_schema: { type: "object", properties: { amount_usd: { type: "number" } } },
        } as any,
      ],
      initialResponse: JSON.stringify({ respuesta_cliente: { mensajes: ["El precio de Netflix es 1200 Bs."] } }),
      initialParsed: parseAiOutput(JSON.stringify({ respuesta_cliente: { mensajes: ["El precio de Netflix es 1200 Bs."] } })),
      systemPrompt: "sys",
      history: [],
      incomingText: "que precio tiene netflix?",
      toolContext: {},
      callFollowUpLlm: callLlmBs,
    });
    expect(rBs.parsed.parts).toEqual(["El precio de Netflix mensual es 4.515 Bs."]);
    expect(rBs.toolsExecuted.some((t) => t.guardTriggered === "bs_rate_required")).toBe(true);
  });
});
