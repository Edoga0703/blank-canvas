import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

// Cron: processa a régua de automação do Kanban (follow-up / pós-venda / comercial).
export const Route = createFileRoute("/api/public/hooks/process-kanban-reguas")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const _cronDeny = assertCronRequest(request);
        if (_cronDeny) return _cronDeny;
        try {
          const startedAt = Date.now();
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { processKanbanReguas } = await import("@/lib/kanban-engine.server");
          const r = await processKanbanReguas(supabaseAdmin);
          let auditBatch: any = { skipped: true, reason: "time_budget" };
          if (!r.timeBudgetReached && Date.now() - startedAt < 4_500) {
            const { analyzePendingCompanyLeads } = await import("@/lib/crm-lead-analyzer.server");
            auditBatch = await analyzePendingCompanyLeads(null, 3);
          }
          return new Response(JSON.stringify({ ok: true, ...r, auditBatch }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          console.error("[process-kanban-reguas] Erro no ciclo cron:", e?.message ?? e);
          return new Response(JSON.stringify({ ok: false, error: "Erro interno ao processar réguas do Kanban." }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
