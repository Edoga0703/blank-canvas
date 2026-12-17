import { createFileRoute } from "@tanstack/react-router";

// Job de saúde dos canais Meta: revalida os tokens e marca conexões expiradas.
// Protegido pelo mesmo token de verificação usado nos webhooks Meta.
export const Route = createFileRoute("/api/public/meta-health")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { assertCronRequest } = await import("@/lib/cron-auth.server");
        const denied = assertCronRequest(request);
        if (denied) return denied;

        const startedAt = Date.now();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { isTokenValid } = await import("@/lib/meta-oauth.server");

        const { data: rows } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_token,status")
          .like("provider", "meta%")
          .order("last_checked_at", { ascending: true, nullsFirst: true })
          .limit(40);

        const list = (rows ?? []) as any[];
        let expired = 0;
        let checked = 0;
        const CHUNK_SIZE = 5;

        for (let i = 0; i < list.length; i += CHUNK_SIZE) {
          if (Date.now() - startedAt > 20_000) break;
          const chunk = list.slice(i, i + CHUNK_SIZE);
          await Promise.allSettled(
            chunk.map(async (r) => {
              const ok = r.instance_token ? await isTokenValid(r.instance_token) : false;
              const nowIso = new Date().toISOString();
              checked += 1;
              if (!ok) expired += 1;
              const patch: Record<string, any> = { last_checked_at: nowIso };
              if ((r.status === "connected") !== ok) {
                patch.status = ok ? "connected" : "expired";
                patch.last_state_at = nowIso;
              }
              await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .update(patch)
                .eq("id", r.id);
            }),
          );
        }

        // limpeza de sessões OAuth vencidas
        await (supabaseAdmin as any)
          .from("meta_oauth_session")
          .delete()
          .lt("expires_at", new Date().toISOString());

        return Response.json({ ok: true, checked, expired });
      },
    },
  },
});
