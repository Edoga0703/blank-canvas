import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import {
  extractSignedRequestFromBody,
  verifyMetaSignedRequest,
} from "@/lib/meta-signed-request.server";

export const Route = createFileRoute("/api/public/meta-deauthorize")({
  server: {
    handlers: {
      GET: async () => {
        return new Response(
          JSON.stringify({ ok: true, endpoint: "meta-deauthorize" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },

      POST: async ({ request }) => {
        const signedRequest = await extractSignedRequestFromBody(request);
        const result = await verifyMetaSignedRequest(signedRequest);

        if (!result.ok) {
          return new Response(
            JSON.stringify({ ok: false, error: result.error }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          );
        }

        const metaUserId = result.payload.user_id ? String(result.payload.user_id).trim() : "";
        const userHash = metaUserId
          ? createHash("sha256").update(metaUserId).digest("hex").slice(0, 24)
          : "unknown";
        const confirmationCode = `capi_deauth_${createHash("sha256")
          .update(`${userHash}:${result.payload.issued_at || Date.now()}`)
          .digest("hex")
          .slice(0, 16)}`;

        let affectedInstances = 0;
        let affectedAccounts = 0;
        const nowIso = new Date().toISOString();

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

          if (metaUserId) {
            const { data: instRows } = await (supabaseAdmin as any)
              .from("whatsapp_instances")
              .select("id")
              .in("provider", ["meta_instagram", "meta_messenger", "oficial_meta"])
              .or(`phone_number_id.eq.${metaUserId},external_connection_id.eq.${metaUserId}`);

            const instIds = (instRows ?? []).map((r: any) => r.id).filter(Boolean);
            if (instIds.length > 0) {
              await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .update({
                  status: "disconnected",
                  instance_token: null,
                  last_state_at: nowIso,
                  updated_at: nowIso,
                } as any)
                .in("id", instIds);
              affectedInstances = instIds.length;
            }

            const { data: accRows } = await (supabaseAdmin as any)
              .from("meta_social_accounts")
              .select("id")
              .or(`external_id.eq.${metaUserId},page_id.eq.${metaUserId},ig_user_id.eq.${metaUserId}`);

            const accIds = (accRows ?? []).map((r: any) => r.id).filter(Boolean);
            if (accIds.length > 0) {
              await (supabaseAdmin as any)
                .from("meta_social_accounts")
                .update({
                  status: "disconnected",
                  last_error: "Desautorizado por el usuario desde Meta",
                } as any)
                .in("id", accIds);
              affectedAccounts = accIds.length;
            }
          }

          await (supabaseAdmin as any)
            .from("meta_data_deletion_requests")
            .upsert(
              {
                confirmation_code: confirmationCode,
                meta_user_id_hash: userHash,
                request_type: "deauthorize",
                status: "completed",
                affected_instances: affectedInstances,
                affected_social_accounts: affectedAccounts,
                completed_at: nowIso,
              } as any,
              { onConflict: "confirmation_code" },
            );
        } catch (err: any) {
          console.error("[meta-deauthorize] Error procesando revocación:", err?.message || err);
        }

        console.info(
          `[meta-deauthorize] Revogação processada (user_hash=${userHash}, instances=${affectedInstances}, accounts=${affectedAccounts})`,
        );

        return new Response(
          JSON.stringify({
            ok: true,
            status: "deauthorized",
            confirmation_code: confirmationCode,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
