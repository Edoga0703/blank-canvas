// Health check público da IA: valida o provedor de IA independente ativo (Drael / OpenAI / Gemini).
// Zero dependências e zero chamadas ao Lovable AI Gateway.
import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/ai-health")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const denied = assertCronRequest(request);
        if (denied) return denied;
        const t0 = Date.now();
        const url = new URL(request.url);
        const action = url.searchParams.get("action");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: globalSettings } = await (supabaseAdmin as any)
          .from("master_settings")
          .select("value")
          .eq("key", "global_ai_config")
          .maybeSingle();

        const gVal = (globalSettings?.value as any) || {};
        const provider = gVal.ai_provider || "drael";
        const model = gVal.ai_model || (provider === "capigpu" ? "Qwen/Qwen3-VL-4B-Thinking-FP8" : "drael-v1");
        const { checkGpuGatewayHealth, gpuCircuitBreaker, resolveGpuGatewayConfig } = await import("@/lib/gpu-gateway.server");
        const { gpuAiLimiter } = await import("@/lib/ai-limiter.server");
        const gpuCfg = resolveGpuGatewayConfig(gVal);

        if (action === "models") {
          return Response.json({
            ok: true,
            provider,
            activeModel: model,
            gpuConfigured: gpuCfg.configured,
            gpuCircuit: gpuCircuitBreaker.getSnapshot(),
            gpuLimiter: {
              active: gpuAiLimiter.getActiveCount(),
              queued: gpuAiLimiter.getQueueLength(),
              maxConcurrency: gpuAiLimiter.getMaxConcurrency(),
            },
            supportedModels: [
              "Qwen/Qwen3-VL-4B-Thinking-FP8",
              "drael-v1",
              "drael-fast",
              "gpt-4o-mini",
              "gpt-4o",
              "gemini-3.5-flash-lite",
            ],
          });
        }

        if (action === "gpu") {
          const probe = await checkGpuGatewayHealth(gpuCfg.rootUrl, gpuCfg.apiKey);
          return Response.json({
            ...probe,
            provider,
            gpuConfigured: gpuCfg.configured,
            gpuModel: gpuCfg.model,
            gpuMaxConcurrency: gpuCfg.maxConcurrency,
          });
        }

        try {
          const { lovableAiChat } = await import("@/lib/lovable-ai.server");
          const reply = await lovableAiChat(
            [
              { role: "system", content: "Responda apenas: PONG" },
              { role: "user", content: "ping" },
            ],
            {
              provider: "default",
              model,
              maxTokens: 64,
              telemetry: { feature: "ai_health_check", priority: 2 },
            },
          );

          return Response.json({
            ok: true,
            provider,
            model,
            ms: Date.now() - t0,
            reply,
            gpuConfigured: gpuCfg.configured,
            gpuCircuit: gpuCircuitBreaker.getSnapshot(),
            gateway: "independent-direct",
          });
        } catch (e: any) {
          console.error("[ai-health] proveedor IA:", e?.message ?? e);
          return Response.json({
            ok: false,
            provider,
            model,
            ms: Date.now() - t0,
            gpuConfigured: gpuCfg.configured,
            gpuCircuit: gpuCircuitBreaker.getSnapshot(),
            error: "Erro interno ao verificar o provedor de IA.",
            gateway: "independent-direct",
          });
        }
      },
    },
  },
});
