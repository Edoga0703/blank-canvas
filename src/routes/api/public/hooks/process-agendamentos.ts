import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";
import { executeAgendamentosDispatch } from "@/lib/agendamentos-dispatch.server";

// Cron: dispara lembretes de agendamentos e mensagens programadas.
export const Route = createFileRoute("/api/public/hooks/process-agendamentos")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const _cronDeny = assertCronRequest(request);
        if (_cronDeny) return _cronDeny;
        try {
          const result = await executeAgendamentosDispatch();
          return new Response(JSON.stringify(result), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          console.error("[process-agendamentos] Erro no ciclo cron:", e?.message ?? e);
          return new Response(JSON.stringify({ ok: false, error: "Erro interno ao processar agendamentos." }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
