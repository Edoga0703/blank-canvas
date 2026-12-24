import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

// Cron: gatilhos do CRM interno do admin (boas-vindas, trial, inadimplência, inatividade).
export const Route = createFileRoute("/api/public/hooks/admin-crm-tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const _cronDeny = assertCronRequest(request);
        if (_cronDeny) return _cronDeny;
        try {
          const { syncAdminContacts, runAdminAutomations } = await import("@/lib/admin-crm.server");
          const sync = await syncAdminContacts().catch((e: Error) => {
            console.error("[admin-crm-tick] syncAdminContacts:", e?.message ?? e);
            return { erro: "Erro interno ao sincronizar contatos do admin." };
          });
          const run = await runAdminAutomations();
          return new Response(JSON.stringify({ ok: true, sync, run }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e) {
          console.error("[admin-crm-tick] Erro no ciclo cron:", (e as Error)?.message ?? e);
          return new Response(JSON.stringify({ ok: false, error: "Erro interno no ciclo do CRM do admin." }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
