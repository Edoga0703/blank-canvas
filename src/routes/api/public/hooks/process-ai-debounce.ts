import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/hooks/process-ai-debounce")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = assertCronRequest(request);
        if (denied) return denied;

        const nowIso = new Date().toISOString();
        try {
          await (supabaseAdmin as any)
            .from("master_settings")
            .upsert(
              {
                key: "ai_debounce_dispatcher_heartbeat",
                value: { last_seen_at: nowIso },
                updated_at: nowIso,
              },
              { onConflict: "key" },
            );
        } catch (hbErr: any) {
          console.warn("[process-ai-debounce] heartbeat error:", hbErr?.message);
        }

        try {
          const MAX_DEBOUNCE_ATTEMPTS = 3;

          // 1. Marcar como failed filas huérfanas que ya agotaron reintentos
          await (supabaseAdmin as any)
            .from("ai_message_processing")
            .update({
              status: "failed",
              error_message: "max_lease_recovery_attempts_exceeded",
              lease_until: null,
              updated_at: nowIso,
            })
            .eq("status", "processing")
            .lt("lease_until", nowIso)
            .gte("attempts", MAX_DEBOUNCE_ATTEMPTS);

          // 2. Seleccionar candidatos debouncing vencidos O processing con lease expirado
          const { data: candidates, error: listErr } = await (supabaseAdmin as any)
            .from("ai_message_processing")
            .select(
              "id,company_id,inbound_message_id,numero,instance_id,channel,provider,external_conversation_id,responder_em_audio,incoming_text,created_at,debounce_until,status,attempts",
            )
            .or(
              `and(status.eq.debouncing,debounce_until.lte.${nowIso}),and(status.eq.processing,lease_until.lt.${nowIso},attempts.lt.${MAX_DEBOUNCE_ATTEMPTS})`,
            )
            .order("debounce_until", { ascending: true })
            .limit(10);

          if (listErr) throw listErr;

          const startedAt = Date.now();
          const maxTimeMs = 7_500;
          let claimedCount = 0;
          let executedCount = 0;
          let skippedCount = 0;

          const { processAiResponse } = await import("@/lib/ai-engine.server");

          for (const row of candidates || []) {
            if (Date.now() - startedAt >= maxTimeMs - 1_000) break;

            const claimIso = new Date().toISOString();
            const leaseIso = new Date(Date.now() + 90_000).toISOString();
            let claimQuery = (supabaseAdmin as any)
              .from("ai_message_processing")
              .update({
                status: "processing",
                lease_until: leaseIso,
                attempts: (row.attempts ?? 0) + 1,
                updated_at: claimIso,
              })
              .eq("id", row.id)
              .eq("company_id", row.company_id)
              .eq("status", row.status);

            if (row.status === "processing") {
              claimQuery = claimQuery.lt("lease_until", claimIso);
            } else if (row.status === "debouncing") {
              claimQuery = claimQuery.lte("debounce_until", claimIso);
            }

            const { data: claimed, error: claimErr } = await claimQuery
              .select("id")
              .maybeSingle();

            if (claimErr) {
              console.warn("[process-ai-debounce] claim error:", claimErr.message);
              continue;
            }
            if (!claimed) continue;
            claimedCount += 1;

            try {
              let latestQuery = (supabaseAdmin as any)
                .from("ai_message_processing")
                .select("id, created_at")
                .eq("company_id", row.company_id)
                .eq("numero", row.numero);

              if (row.instance_id) {
                latestQuery = latestQuery.eq("instance_id", row.instance_id);
              } else {
                latestQuery = latestQuery.is("instance_id", null);
              }

              const { data: latestRow } = await latestQuery
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              const isSuperseded = Boolean(
                latestRow &&
                  latestRow.id !== row.id &&
                  new Date(latestRow.created_at).getTime() >= new Date(row.created_at).getTime(),
              );

              if (isSuperseded) {
                await (supabaseAdmin as any)
                  .from("ai_message_processing")
                  .update({
                    status: "skipped",
                    error_message: "superseded_by_newer_message",
                    lease_until: null,
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", row.id)
                  .eq("company_id", row.company_id);
                skippedCount += 1;
                continue;
              }

              await processAiResponse(
                row.company_id,
                row.numero,
                row.incoming_text || "",
                row.inbound_message_id,
                {
                  responderEmAudio: Boolean(row.responder_em_audio),
                  channel: row.channel ?? null,
                  provider: row.provider ?? null,
                  instanceId: row.instance_id ?? null,
                  externalConversationId: row.external_conversation_id ?? row.numero,
                  skipDebounce: true,
                  existingProcessingId: row.id,
                },
              );
              executedCount += 1;
            } catch (procErr: any) {
              console.error("[process-ai-debounce] process error:", procErr?.message);
              try {
                await (supabaseAdmin as any)
                  .from("ai_message_processing")
                  .update({
                    status: "failed",
                    error_message: String(procErr?.message || procErr).slice(0, 500),
                    lease_until: null,
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", row.id)
                  .eq("company_id", row.company_id);
              } catch {}
            }
          }

          return Response.json({
            ok: true,
            claimed: claimedCount,
            executed: executedCount,
            skipped: skippedCount,
          });
        } catch (error: any) {
          console.error("[process-ai-debounce]", error?.message);
          return Response.json({ ok: false, error: "Error interno procesando cola IA." }, { status: 500 });
        }
      },
    },
  },
});
