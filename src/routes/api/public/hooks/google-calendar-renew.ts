import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

/**
 * Cron: renova os canais de notificação do Google Calendar (expiram em ~7 dias)
 * e faz um pull de segurança das mudanças recentes.
 */
export const Route = createFileRoute("/api/public/hooks/google-calendar-renew")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const deny = assertCronRequest(request);
        if (deny) return deny;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { startCalendarWatch, pullCalendarChanges } = await import("@/lib/google.server");

        const { resolvePublicAppOrigin } = await import("@/lib/public-security.server");
        const origin = resolvePublicAppOrigin(request, { allowLocalhost: false });
        const callbackUrl = `${origin}/api/public/hooks/google-calendar`;

        const { data: rows } = await (supabaseAdmin as any)
          .from("google_integration")
          .select("company_id, channel_expira_em")
          .eq("conectado", true)
          .limit(200);

        const results: any[] = [];
        const startedAt = Date.now();
        const TIME_BUDGET_MS = 18_000;
        let timedOutBudget = false;
        for (const gi of rows ?? []) {
          if (Date.now() - startedAt >= TIME_BUDGET_MS) {
            timedOutBudget = true;
            break;
          }
          try {
            const exp = gi.channel_expira_em ? new Date(gi.channel_expira_em).getTime() : 0;
            if (!exp || exp < Date.now() + 24 * 3600_000) {
              const r = await startCalendarWatch(supabaseAdmin as any, gi.company_id, callbackUrl);
              results.push({ company: gi.company_id, watch: r });
            }
            await pullCalendarChanges(supabaseAdmin as any, gi.company_id);
          } catch (e: any) {
            console.error("[google-calendar-renew] empresa", gi.company_id, e?.message ?? e);
            results.push({ company: gi.company_id, error: "Erro interno ao renovar canal do Google Calendar." });
          }
        }
        return Response.json({ ok: true, processados: results.length, total: (rows ?? []).length, timedOutBudget, results });
      },
    },
  },
});
