import { createFileRoute } from "@tanstack/react-router";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getMetaWhatsAppConfig } from "@/lib/meta-whatsapp-config.server";
import { ingestMessagingEvent } from "@/lib/messaging/ingest.server";
import { safeTokenEqual } from "@/lib/public-security.server";

const TIME_BUDGET_MS = 14_000;

function verifyHmac(raw: Buffer, signature: string, secret: string): boolean {
  if (!secret) return false;
  const received = String(signature || "").trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(received)) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(received, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleAccountUpdate(wabaId: string, value: any) {
  const event = String(value?.event || "").toUpperCase();
  if (!wabaId || !event) return;

  let nextStatus: string | null = null;
  if (event === "ACCOUNT_OFFBOARDED" || event === "USER_RE_REGISTERED") {
    nextStatus = "reconnecting";
  } else if (event === "ACCOUNT_RECONNECTED" || event === "PARTNER_APP_INSTALLED") {
    nextStatus = "connected";
  } else if (event === "PARTNER_REMOVED" || event === "PARTNER_APP_UNINSTALLED") {
    nextStatus = "disconnected";
  }

  if (nextStatus) {
    await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .update({
        status: nextStatus,
        last_state_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("provider", "oficial_meta")
      .eq("waba_id", wabaId);
  }
}

async function handleTemplateStatusUpdate(wabaId: string, value: any) {
  const { syncSingleMetaTemplateFromWebhook } = await import("@/lib/hsm-sync.server");
  await syncSingleMetaTemplateFromWebhook(supabaseAdmin, {
    wabaId,
    metaTemplateId: value?.message_template_id ? String(value.message_template_id) : null,
    templateName: value?.message_template_name ? String(value.message_template_name) : null,
    language: value?.message_template_language ? String(value.message_template_language) : null,
    event: value?.event ? String(value.event) : null,
    reason: value?.reason ? String(value.reason) : null,
  });
}

async function handleTemplateCategoryUpdate(wabaId: string, value: any) {
  const { syncSingleMetaTemplateFromWebhook } = await import("@/lib/hsm-sync.server");
  await syncSingleMetaTemplateFromWebhook(supabaseAdmin, {
    wabaId,
    metaTemplateId: value?.message_template_id ? String(value.message_template_id) : null,
    templateName: value?.message_template_name ? String(value.message_template_name) : null,
    language: value?.message_template_language ? String(value.message_template_language) : null,
    newCategory: value?.new_category ? String(value.new_category) : null,
  });
}

/** P0-1: Sincroniza contactos de Coexistencia en public.crm_cards (sin pisar leads existentes). */
async function handleContactsSync(phoneNumberId: string, value: any, deadlineMs: number) {
  const items: any[] = Array.isArray(value?.state_sync) ? value.state_sync : [];
  if (!phoneNumberId || items.length === 0) return;

  const { data: inst } = await (supabaseAdmin as any)
    .from("whatsapp_instances")
    .select("company_id, user_id")
    .eq("provider", "oficial_meta")
    .eq("phone_number_id", phoneNumberId)
    .maybeSingle();
  if (!inst?.company_id || !inst?.user_id) return;

  const nowIso = new Date().toISOString();
  const dedupMap = new Map<string, {
    company_id: string;
    user_id: string;
    numero: string;
    nome: string;
    canal_chat: string;
    updated_at: string;
  }>();

  for (const item of items) {
    if (item?.type !== "contact" || item?.action === "remove") continue;
    const phone = String(item?.contact?.phone_number || "").replace(/\D/g, "");
    const fullName = String(item?.contact?.full_name || item?.contact?.first_name || "").trim();
    if (!phone || !fullName) continue;
    dedupMap.set(phone, {
      company_id: inst.company_id,
      user_id: inst.user_id,
      numero: phone,
      nome: fullName,
      canal_chat: "whatsapp",
      updated_at: nowIso,
    });
  }

  const rows = Array.from(dedupMap.values());
  const BATCH_SIZE = 150;
  let truncated = false;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    if (Date.now() > deadlineMs) {
      console.warn(
        `[meta-whatsapp-webhook] crm_cards sync cortado por presupuesto de tiempo (${i}/${rows.length} enviados)`,
      );
      truncated = true;
      break;
    }
    const chunk = rows.slice(i, i + BATCH_SIZE);
    try {
      const { error } = await (supabaseAdmin as any)
        .from("crm_cards")
        .upsert(chunk, { onConflict: "company_id,numero", ignoreDuplicates: true });
      if (error) {
        console.warn("[meta-whatsapp-webhook] crm_cards batch upsert aviso:", error.message);
      }
    } catch (err: any) {
      console.warn("[meta-whatsapp-webhook] crm_cards batch sync erro:", err?.message || err);
    }
  }
  return truncated;
}

export const Route = createFileRoute("/api/public/meta-whatsapp-webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge") ?? "";
        const cfg = await getMetaWhatsAppConfig();

        if (mode === "subscribe" && cfg.webhookVerifyToken && safeTokenEqual(token, cfg.webhookVerifyToken)) {
          return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
        }
        return new Response("Forbidden", { status: 403 });
      },

      POST: async ({ request }) => {
        const startedAt = Date.now();
        const deadlineMs = startedAt + TIME_BUDGET_MS;
        const MAX_META_WA_WEBHOOK_BYTES = 5 * 1024 * 1024;
        const declaredLen = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(declaredLen) && declaredLen > MAX_META_WA_WEBHOOK_BYTES) {
          return Response.json({ ok: false, error: "Payload too large" }, { status: 413 });
        }
        let rawBuf: Buffer;
        const reader = request.body?.getReader();
        if (reader) {
          const chunks: Uint8Array[] = [];
          let total = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                total += value.byteLength;
                if (total > MAX_META_WA_WEBHOOK_BYTES) {
                  await reader.cancel().catch(() => null);
                  return Response.json({ ok: false, error: "Payload too large" }, { status: 413 });
                }
                chunks.push(value);
              }
            }
          } finally {
            reader.releaseLock();
          }
          rawBuf = Buffer.concat(chunks, total);
        } else {
          const fallbackText = await request.text();
          rawBuf = Buffer.from(fallbackText, "utf8");
          if (rawBuf.byteLength > MAX_META_WA_WEBHOOK_BYTES) {
            return Response.json({ ok: false, error: "Payload too large" }, { status: 413 });
          }
        }
        const rawText = rawBuf.toString("utf8");
        const sig = request.headers.get("x-hub-signature-256") ?? "";
        const cfg = await getMetaWhatsAppConfig();

        if (!verifyHmac(rawBuf, sig, cfg.appSecret)) {
          return Response.json({ ok: false, error: "Invalid signature" }, { status: 401 });
        }

        let payload: any;
        try {
          payload = JSON.parse(rawText);
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
        }

        const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];
        let truncatedByBudget = false;
        let processedChanges = 0;

        for (const entry of entries) {
          if (Date.now() > deadlineMs) {
            truncatedByBudget = true;
            break;
          }
          const wabaId = String(entry?.id || "");
          for (const change of entry?.changes ?? []) {
            if (Date.now() > deadlineMs) {
              truncatedByBudget = true;
              break;
            }
            const field = String(change?.field || "");
            const value = change?.value ?? {};
            const phoneNumberId = String(value?.metadata?.phone_number_id || "");

            try {
              if (field === "account_update") {
                await handleAccountUpdate(wabaId, value);
                processedChanges += 1;
                continue;
              }
              if (field === "message_template_status_update") {
                await handleTemplateStatusUpdate(wabaId, value);
                processedChanges += 1;
                continue;
              }
              if (field === "template_category_update") {
                await handleTemplateCategoryUpdate(wabaId, value);
                processedChanges += 1;
                continue;
              }
              if (field === "smb_app_state_sync") {
                const syncTruncated = await handleContactsSync(phoneNumberId, value, deadlineMs);
                processedChanges += 1;
                if (syncTruncated) {
                  truncatedByBudget = true;
                  break;
                }
                continue;
              }

              if (field === "smb_message_echoes" && phoneNumberId) {
                await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .update({ last_phone_activity_at: new Date().toISOString() })
                  .eq("provider", "oficial_meta")
                  .eq("phone_number_id", phoneNumberId);
              }

              let ingestResult: any = null;
              if (field === "messages" || field === "smb_message_echoes" || field === "history") {
                const hash = createHash("sha256").update(JSON.stringify(change)).digest("hex").slice(0, 40);
                ingestResult = await ingestMessagingEvent({
                  provider: "oficial_meta",
                  externalEventId: `meta_wa:${field}:${hash}`,
                  externalConnectionId: phoneNumberId || wabaId,
                  raw: change,
                });
              }

              // Aplicar mutaciones en sitio (reaction / edit / revoke) DESPUÉS de ingestMessagingEvent
              // (así un mensaje y su reacción en el mismo lote encuentran el destino, y reintentos duplicados no pisan cambios nuevos)
              if (
                (field === "messages" || field === "smb_message_echoes") &&
                phoneNumberId &&
                !ingestResult?.duplicate
              ) {
                const rawList: any[] = Array.isArray(value?.messages)
                  ? value.messages
                  : Array.isArray(value?.message_echoes)
                    ? value.message_echoes
                    : [];
                const mutations = rawList.filter((m) => {
                  const t = String(m?.type || "").toLowerCase();
                  return t === "reaction" || t === "edit" || t === "revoke";
                });
                if (mutations.length > 0) {
                  const { data: instRow } = await (supabaseAdmin as any)
                    .from("whatsapp_instances")
                    .select("company_id")
                    .eq("provider", "oficial_meta")
                    .eq("phone_number_id", phoneNumberId)
                    .limit(1)
                    .maybeSingle();

                  if (instRow?.company_id) {
                    const companyId = instRow.company_id as string;
                    for (const mut of mutations) {
                      const mutType = String(mut?.type || "").toLowerCase();
                      if (mutType === "reaction") {
                        const targetWamid = String(mut?.reaction?.message_id || "").trim();
                        const emoji = String(mut?.reaction?.emoji || "").trim() || null;
                        if (targetWamid) {
                          await (supabaseAdmin as any)
                            .from("mensagens")
                            .update({ reacao: emoji })
                            .eq("company_id", companyId)
                            .eq("whatsapp_message_id", targetWamid);
                        }
                      } else if (mutType === "edit") {
                        const targetWamid = String(mut?.edit?.original_message_id || mut?.context?.id || "").trim();
                        const newText = String(mut?.edit?.message?.text?.body || mut?.text?.body || "").trim();
                        if (targetWamid && newText) {
                          const { data: origMsg } = await (supabaseAdmin as any)
                            .from("mensagens")
                            .select("id, texto, texto_original")
                            .eq("company_id", companyId)
                            .eq("whatsapp_message_id", targetWamid)
                            .maybeSingle();
                          if (origMsg?.id) {
                            await (supabaseAdmin as any)
                              .from("mensagens")
                              .update({
                                texto: newText,
                                texto_original: origMsg.texto_original || origMsg.texto || null,
                                editado_em: new Date().toISOString(),
                              })
                              .eq("id", origMsg.id);
                          }
                        }
                      } else if (mutType === "revoke") {
                        const targetWamid = String(mut?.revoke?.original_message_id || mut?.context?.id || "").trim();
                        if (targetWamid) {
                          await (supabaseAdmin as any)
                            .from("mensagens")
                            .update({ deletado_em: new Date().toISOString() })
                            .eq("company_id", companyId)
                            .eq("whatsapp_message_id", targetWamid);
                        }
                      }
                    }
                  }
                }
              }

              if (field === "history" && phoneNumberId) {
                await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .update({ coexistence_synced_at: new Date().toISOString() })
                  .eq("provider", "oficial_meta")
                  .eq("phone_number_id", phoneNumberId);
              }
              processedChanges += 1;
            } catch (err: any) {
              console.error(`[meta-whatsapp-webhook] Erro em ${field}:`, err?.message || err);
            }
          }
          if (truncatedByBudget) break;
        }

        if (truncatedByBudget) {
          console.warn(
            `[meta-whatsapp-webhook] Tiempo límite alcanzado tras ${processedChanges} eventos; respondiendo 503 para reintento idempotente de Meta.`,
          );
          return Response.json(
            { ok: false, retry: true, processed: processedChanges },
            { status: 503 },
          );
        }

        return Response.json({ ok: true, processed: processedChanges }, { status: 200 });
      },
    },
  },
});
