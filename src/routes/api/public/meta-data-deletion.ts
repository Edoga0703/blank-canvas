import { createFileRoute } from "@tanstack/react-router";
import { createHash, randomBytes } from "node:crypto";
import {
  extractSignedRequestFromBody,
  verifyMetaSignedRequest,
} from "@/lib/meta-signed-request.server";

const INSTRUCTIONS_BASE_URL = "https://capiconversa.com/exclusao-dados";

export const Route = createFileRoute("/api/public/meta-data-deletion")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code")?.trim();
        if (code && /^capi_(del|deauth)_[a-f0-9]{16}$/i.test(code)) {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data } = await (supabaseAdmin as any)
              .from("meta_data_deletion_requests")
              .select("confirmation_code, request_type, status, requested_at, completed_at")
              .eq("confirmation_code", code)
              .maybeSingle();
            if (data) {
              return new Response(
                JSON.stringify({ ok: true, found: true, request: data }),
                { status: 200, headers: { "Content-Type": "application/json" } },
              );
            }
          } catch (err: any) {
            console.warn("[meta-data-deletion] Error consultando estado:", err?.message || err);
          }
        }
        return new Response(
          JSON.stringify({
            ok: true,
            endpoint: "meta-data-deletion",
            instructions_url: INSTRUCTIONS_BASE_URL,
          }),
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
        const seed = metaUserId
          ? `${metaUserId}:${result.payload.issued_at || Date.now()}`
          : randomBytes(16).toString("hex");
        const confirmationCode = `capi_del_${createHash("sha256").update(seed).digest("hex").slice(0, 16)}`;
        const userHash = metaUserId
          ? createHash("sha256").update(metaUserId).digest("hex").slice(0, 24)
          : "anonymous";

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
                  status: "deleted",
                  username: null,
                  display_name: "Usuario eliminado (Meta)",
                  picture_url: null,
                  last_error: `Eliminación solicitada (${confirmationCode})`,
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
                request_type: "data_deletion",
                status: "completed",
                affected_instances: affectedInstances,
                affected_social_accounts: affectedAccounts,
                completed_at: nowIso,
              } as any,
              { onConflict: "confirmation_code" },
            );
        } catch (err: any) {
          console.error("[meta-data-deletion] Error registrando eliminación:", err?.message || err);
        }

        console.info(
          `[meta-data-deletion] Solicitação concluída (code=${confirmationCode}, instances=${affectedInstances}, accounts=${affectedAccounts})`,
        );

        return new Response(
          JSON.stringify({
            url: `${INSTRUCTIONS_BASE_URL}?code=${confirmationCode}`,
            confirmation_code: confirmationCode,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
