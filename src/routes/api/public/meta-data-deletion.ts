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

          const deletionErrors: string[] = [];
          if (metaUserId) {
            const connIdSet = new Set<string>();
            const accIdSet = new Set<string>();
            const instIdSet = new Set<string>();

            // meta_connections.meta_user_id guarda 'page:<id>' / 'ig:<id>'
            // (meta-content-sync.server.ts:203-207,225), no el user_id pelado:
            // se buscan las tres formas.
            const { data: connRows, error: connErr } = await (supabaseAdmin as any)
              .from("meta_connections").select("id")
              .in("meta_user_id", [metaUserId, `page:${metaUserId}`, `ig:${metaUserId}`]);
            if (connErr) deletionErrors.push(`meta_connections.select: ${connErr.message}`);
            for (const r of connRows ?? []) if (r?.id) connIdSet.add(r.id);

            // meta_app_user_id se captura al conectar (bloques 5.3-5.5);
            // phone_number_id/external_connection_id solo calzan para IG.
            // Queries parametrizadas (.eq), sin interpolar .or() (injerto v2).
            const instResults = await Promise.all(
              ["meta_app_user_id", "phone_number_id", "external_connection_id"].map((col) =>
                (supabaseAdmin as any).from("whatsapp_instances").select("id")
                  .in("provider", ["meta_instagram", "meta_messenger", "oficial_meta"])
                  .eq(col, metaUserId)),
            );
            for (const res of instResults) {
              if (res.error) { deletionErrors.push(`whatsapp_instances.select: ${res.error.message}`); continue; }
              for (const r of res.data ?? []) if (r?.id) instIdSet.add(r.id);
            }

            const accQueries: Array<Promise<any>> = ["external_id", "page_id", "ig_user_id"].map((col) =>
              (supabaseAdmin as any).from("meta_social_accounts").select("id, instance_id, connection_id").eq(col, metaUserId));
            if (connIdSet.size) accQueries.push((supabaseAdmin as any).from("meta_social_accounts")
              .select("id, instance_id, connection_id").in("connection_id", Array.from(connIdSet)));
            if (instIdSet.size) accQueries.push((supabaseAdmin as any).from("meta_social_accounts")
              .select("id, instance_id, connection_id").in("instance_id", Array.from(instIdSet)));
            for (const q of accQueries) {
              const { data, error } = await q;
              if (error) { deletionErrors.push(`meta_social_accounts.select: ${error.message}`); continue; }
              for (const r of data ?? []) {
                if (r?.id) accIdSet.add(r.id);
                if (r?.instance_id) instIdSet.add(r.instance_id);
                if (r?.connection_id) connIdSet.add(r.connection_id);
              }
            }

            const instIds = Array.from(instIdSet);
            if (instIds.length) {
              const { error } = await (supabaseAdmin as any).from("whatsapp_instances")
                .update({ status: "disconnected", instance_token: null, last_state_at: nowIso, updated_at: nowIso } as any)
                .in("id", instIds);
              if (error) deletionErrors.push(`whatsapp_instances.update: ${error.message}`);
              else affectedInstances = instIds.length;
            }
            const accIds = Array.from(accIdSet);
            if (accIds.length) {
              const { error: credErr } = await (supabaseAdmin as any)
                .from("social_account_credentials").delete().in("account_id", accIds);
              if (credErr) deletionErrors.push(`social_account_credentials.delete: ${credErr.message}`);
              const { error } = await (supabaseAdmin as any).from("meta_social_accounts")
                .update({ status: "disconnected", username: null, display_name: "Usuario eliminado (Meta)",
                  picture_url: null, credentials: {}, last_error: `Eliminación solicitada (${confirmationCode})`,
                  updated_at: nowIso } as any).in("id", accIds);
              if (error) deletionErrors.push(`meta_social_accounts.update: ${error.message}`);
              else affectedAccounts = accIds.length;
            }
            const connIds = Array.from(connIdSet);
            if (connIds.length) {
              const { error } = await (supabaseAdmin as any).from("meta_connections")
                .update({ status: "revoked", granted_scopes: [], updated_at: nowIso } as any).in("id", connIds);
              if (error) deletionErrors.push(`meta_connections.update: ${error.message}`);
            }
            let noMatchNote: string | null = null;
            if (!instIds.length && !accIds.length && !connIds.length) {
              noMatchNote = "no_matching_records_found: meta_app_user_id sin coincidencias (conexion legacy o prueba de Meta)";
              console.warn(
                `[meta-data-deletion] ALERTA sin coincidencias (code=${confirmationCode}, user_hash=${userHash})`,
              );
            }
            const notesParts = [...deletionErrors, ...(noMatchNote ? [noMatchNote] : [])];
            const finalStatus = deletionErrors.length ? "failed" : "completed";
            const { error: logErr } = await (supabaseAdmin as any)
              .from("meta_data_deletion_requests")
              .upsert({ confirmation_code: confirmationCode, meta_user_id_hash: userHash,
                request_type: "data_deletion", status: finalStatus,
                affected_instances: affectedInstances, affected_social_accounts: affectedAccounts,
                notes: notesParts.length ? notesParts.join(" | ").slice(0, 1000) : null,
                completed_at: finalStatus === "completed" ? nowIso : null } as any,
                { onConflict: "confirmation_code" });
            if (logErr) console.error("[meta-data_deletion] log:", logErr.message);
          } else {
            const { error: logErr } = await (supabaseAdmin as any)
              .from("meta_data_deletion_requests")
              .upsert({ confirmation_code: confirmationCode, meta_user_id_hash: userHash,
                request_type: "data_deletion", status: "completed",
                affected_instances: 0, affected_social_accounts: 0,
                notes: "no_matching_records_found: meta_user_id ausente en payload",
                completed_at: nowIso } as any,
                { onConflict: "confirmation_code" });
            if (logErr) console.error("[meta-data_deletion] log:", logErr.message);
          }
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
