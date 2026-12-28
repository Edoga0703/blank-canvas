import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

const BATCH = 20;
const DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

function nextDelayMs(tentativas: number) {
  return DELAYS_MS[Math.min(tentativas, DELAYS_MS.length - 1)];
}

async function processOne(admin: any, item: any): Promise<{ ok: boolean; erro?: string; waId?: string | null; permanent?: boolean }> {
  const rawNumero = String((item as any)?.payload?.numero ?? "");

  const p = item.payload || {};
  let inst: any = null;
  if (p.instanceId) {
    const { data: pinned } = await admin
      .from("whatsapp_instances")
      .select("id,company_id,instance_name,instance_token,status,updated_at,provider,provider_type,phone_number_id,waba_id,external_connection_id")
      .eq("company_id", item.company_id)
      .eq("id", String(p.instanceId))
      .maybeSingle();
    inst = pinned ?? null;
  }
  if (!inst) {
    const { getInstanceForContact } = await import("@/lib/whatsapp-helpers");
    inst = await getInstanceForContact(
      admin,
      item.company_id,
      rawNumero,
      "id,company_id,instance_name,instance_token,status,updated_at,provider,provider_type,phone_number_id,waba_id,external_connection_id",
    );
  }
  if (!inst?.instance_name) return { ok: false, erro: "Sem conexão ativa" };
  if (inst.status && !["open", "connected"].includes(String(inst.status).toLowerCase())) {
    return { ok: false, erro: `Conexão não conectada (${inst.status})` };
  }

  const provider = String((inst as any).provider || (inst as any).provider_type || "dapi");
  if (p.storageKey && (item.kind === "media" || item.kind === "audio")) {
    let storageAccountId: string | null = p.storageAccountId ?? null;
    if (!storageAccountId && item.mensagem_id) {
      const { data: attRow } = await admin
        .from("message_attachments")
        .select("storage_account_id")
        .eq("mensagem_id", item.mensagem_id)
        .eq("storage_key", String(p.storageKey))
        .limit(1)
        .maybeSingle();
      storageAccountId = attRow?.storage_account_id ?? null;
    }
    const { resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
    const freshUrl = await resolveR2DownloadUrlAsync(String(p.storageKey), 3600, storageAccountId);
    if (item.kind === "media") p.media = freshUrl;
    else p.audio = freshUrl;
  }

  const isSocialMetaProvider =
    provider === "meta_instagram" ||
    provider === "meta_messenger" ||
    provider === "instagram" ||
    provider === "messenger";
  const isTelegram = provider === "telegram";

  if (!isSocialMetaProvider && !isTelegram) {
    const { normalizeBrPhone, phoneVariants } = await import("@/lib/br-phone");
    const digits = (normalizeBrPhone(rawNumero) || rawNumero).replace(/\D/g, "");
    if (!/^[1-9]\d{7,14}$/.test(digits)) {
      return { ok: false, erro: "Número inválido: use DDI + número, somente dígitos", permanent: true };
    }
    p.numero = digits;

    // Compliance: bloquear reintento si el contacto entró en opt-out o blocklist mientras esperaba en cola
    const optCandidates = Array.from(
      new Set([rawNumero.trim(), digits, ...phoneVariants(rawNumero), ...phoneVariants(digits)].filter((v) => v.length >= 6)),
    );
    if (optCandidates.length > 0) {
      const [{ data: optout }, { data: blocked }] = await Promise.all([
        admin
          .from("campaign_optout")
          .select("id")
          .eq("company_id", item.company_id)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
        admin
          .from("campaign_blocklist")
          .select("id")
          .eq("company_id", item.company_id)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
      ]);
      if (optout || blocked) {
        return {
          ok: false,
          erro: `OPT_OUT_SUPPRESSED: contato ${digits} em opt-out ou blocklist`,
          permanent: true,
        };
      }
    }
  }

  try {
    const { waSendText, waSendMedia, waSendAudio } = await import("@/lib/wa-dispatch.server");
    const effectiveProvider = isSocialMetaProvider
      ? (/instagram/i.test(provider) ? ("meta_instagram" as const) : ("meta_messenger" as const))
      : isTelegram
        ? ("telegram" as const)
        : provider === "oficial_meta"
          ? ("oficial_meta" as const)
          : provider === "dapi_official"
            ? ("dapi_official" as const)
            : ("dapi" as const);

    const waInst = {
      id: (inst as any).id,
      company_id: item.company_id,
      instance_name: inst.instance_name,
      instance_token: (inst as any).instance_token ?? null,
      provider: effectiveProvider,
      status: inst.status,
      paused: false,
      phone_number_id: (inst as any).phone_number_id ?? null,
      waba_id: (inst as any).waba_id ?? null,
      external_connection_id: (inst as any).external_connection_id ?? null,
    };
    const replyExtId = p.replyToExternalMessageId ?? p.quoted?.key?.id ?? null;
    let resp: any;
    if (item.kind === "text") {
      resp = await waSendText(waInst, p.numero, p.texto, {
        replyToExternalMessageId: replyExtId,
      });
    } else if (item.kind === "media") {
      resp = await waSendMedia(
        waInst,
        p.numero,
        {
          type: p.mediatype,
          url: p.media,
          mime: p.mimetype,
          fileName: p.fileName,
          caption: p.caption,
        },
        replyExtId ? { replyToExternalMessageId: replyExtId } : undefined,
      );
    } else if (item.kind === "audio") {
      resp = await waSendAudio(
        waInst,
        p.numero,
        p.audio,
        replyExtId ? { replyToExternalMessageId: replyExtId } : undefined,
      );
    } else {
      return { ok: false, erro: `Tipo desconhecido: ${item.kind}`, permanent: true };
    }
    const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");
    return { ok: true, waId: extractWhatsappMessageId(resp) ?? resp?.message_id ?? null };
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    return {
      ok: false,
      erro: msg,
      permanent: /invalid|forbidden|blocked|24h|24 horas|response window|advanced access|missing permissions|403|template|recipient|não autorizado/i.test(msg),
    };
  }
}

function payloadFromMessage(m: any, attachment?: any) {
  const storageKey = attachment?.storage_key ?? null;
  const storageAccountId = attachment?.storage_account_id ?? null;
  const instanceId = m.instance_id ?? null;
  if (m.midia_tipo === "audio" && (m.midia_url || storageKey)) return { kind: "audio", payload: { numero: m.numero, audio: m.midia_url, storageKey, storageAccountId, instanceId } };
  if (["image", "video", "document"].includes(m.midia_tipo) && (m.midia_url || storageKey)) {
    return {
      kind: "media",
      payload: {
        numero: m.numero,
        mediatype: m.midia_tipo,
        media: m.midia_url,
        mimetype: m.midia_mime || "application/octet-stream",
        fileName: m.midia_nome || undefined,
        caption: m.texto || undefined,
        storageKey,
        storageAccountId,
        instanceId,
      },
    };
  }
  return { kind: "text", payload: { numero: m.numero, texto: m.texto, instanceId } };
}

async function enqueueStalePendingAcceptedMessages(admin: any) {
  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data: stale } = await admin
    .from("mensagens")
    .select("id,company_id,instance_id,numero,texto,midia_tipo,midia_url,midia_mime,midia_nome,whatsapp_message_id")
    .eq("direcao", "saida")
    .eq("status_envio", "pendente")
    .not("whatsapp_message_id", "is", null)
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(50);

  if (!stale?.length) return 0;

  const { data: existingQueue } = await admin
    .from("outbound_queue")
    .select("mensagem_id")
    .in("mensagem_id", stale.map((m: any) => m.id));
  const queuedIds = new Set((existingQueue ?? []).map((row: any) => row.mensagem_id).filter(Boolean));
  const candidates = stale.filter((m: any) => !queuedIds.has(m.id));
  if (!candidates.length) return 0;

  const { data: attachments } = await admin
    .from("message_attachments")
    .select("mensagem_id,storage_key,storage_account_id")
    .in("mensagem_id", candidates.map((m: any) => m.id));
  const attachmentByMessage = new Map<string, any>();
  for (const attachment of attachments ?? []) {
    if (attachment?.mensagem_id && !attachmentByMessage.has(attachment.mensagem_id)) {
      attachmentByMessage.set(attachment.mensagem_id, attachment);
    }
  }

  let enqueued = 0;
  for (const m of candidates) {
    const prevWaId = m.whatsapp_message_id;
    if (!prevWaId) continue;

    const { data: claimedMsg, error: claimMsgErr } = await admin
      .from("mensagens")
      .update({ whatsapp_message_id: null })
      .eq("id", m.id)
      .eq("status_envio", "pendente")
      .eq("whatsapp_message_id", prevWaId)
      .select("id")
      .maybeSingle();

    if (claimMsgErr || !claimedMsg) continue;

    const built = payloadFromMessage(m, attachmentByMessage.get(m.id));
    const { error: qErr } = await admin.from("outbound_queue").insert({
      company_id: m.company_id,
      mensagem_id: m.id,
      kind: built.kind,
      payload: built.payload,
      status: "pendente",
      tentativas: 0,
      max_tentativas: 5,
      proxima_em: new Date().toISOString(),
      ultimo_erro: "Mensagem aceita sem confirmação de entrega após 2 minutos; reenfileirada automaticamente.",
    });

    if (qErr) {
      console.warn("[process-retry-queue] enqueue insert failed, restoring whatsapp_message_id:", qErr.message);
      await admin
        .from("mensagens")
        .update({ whatsapp_message_id: prevWaId })
        .eq("id", m.id)
        .eq("status_envio", "pendente")
        .is("whatsapp_message_id", null);
    } else {
      enqueued++;
    }
  }
  return enqueued;
}

/**
 * Marca como 'falha' mensagens de saída que ficaram presas em 'pendente' sem whatsapp_message_id
 * por mais de 15 minutos e sem entrada na outbound_queue, evitando rótulo '· enviando' eterno.
 */
async function cleanupOrphanedPendingMessages(admin: any) {
  const cutoff = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: orphans } = await admin
    .from("mensagens")
    .select("id,company_id")
    .eq("direcao", "saida")
    .eq("status_envio", "pendente")
    .is("whatsapp_message_id", null)
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(50);

  if (!orphans?.length) return 0;

  const { data: existingQueue } = await admin
    .from("outbound_queue")
    .select("mensagem_id")
    .in("mensagem_id", orphans.map((m: any) => m.id));
  const queuedIds = new Set((existingQueue ?? []).map((row: any) => row.mensagem_id).filter(Boolean));
  const toFail = orphans.filter((m: any) => !queuedIds.has(m.id));
  if (!toFail.length) return 0;

  const ids = toFail.map((m: any) => m.id);
  const { error } = await admin
    .from("mensagens")
    .update({ status_envio: "falha" })
    .in("id", ids)
    .eq("status_envio", "pendente")
    .is("whatsapp_message_id", null);

  return error ? 0 : ids.length;
}

export const Route = createFileRoute("/api/public/hooks/process-retry-queue")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const _cronDeny = assertCronRequest(request);
        if (_cronDeny) return _cronDeny;
        try {
          const startedAt = Date.now();
          const maxTimeMs = 7_500;
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const admin = supabaseAdmin as any;
          const [staleRequeued, orphansFailed] = await Promise.all([
            enqueueStalePendingAcceptedMessages(admin),
            cleanupOrphanedPendingMessages(admin),
          ]);
          const nowIso = new Date().toISOString();
          const staleProcessingIso = new Date(Date.now() - 3 * 60_000).toISOString();

          const [{ data: pendingItems }, { data: orphanItems }] = await Promise.all([
            admin
              .from("outbound_queue")
              .select("*")
              .eq("status", "pendente")
              .lte("proxima_em", nowIso)
              .order("proxima_em", { ascending: true })
              .limit(BATCH),
            admin
              .from("outbound_queue")
              .select("*")
              .eq("status", "processando")
              .lt("updated_at", staleProcessingIso)
              .order("updated_at", { ascending: true })
              .limit(10),
          ]);

          const items = [...(pendingItems ?? []), ...(orphanItems ?? [])].slice(0, BATCH);

          let sent = 0, failed = 0, requeued = 0, claimedCount = 0;
          for (const item of items) {
            if (Date.now() - startedAt >= maxTimeMs - 1_000) break;

            const claimIso = new Date().toISOString();
            const leaseIso = new Date(Date.now() + 2 * 60_000).toISOString();
            let claimQuery = admin
              .from("outbound_queue")
              .update({ status: "processando", proxima_em: leaseIso, updated_at: claimIso })
              .eq("id", item.id);

            if (item.status === "pendente") {
              claimQuery = claimQuery.eq("status", "pendente");
            } else {
              claimQuery = claimQuery.eq("status", "processando").lt("updated_at", staleProcessingIso);
            }

            const { data: claimed, error: claimErr } = await claimQuery.select("id").maybeSingle();
            if (claimErr || !claimed) continue;
            claimedCount++;

            const res = await processOne(admin, item);
            if (res.ok) {
              sent++;
              await admin.from("outbound_queue").update({
                status: "enviado", ultimo_erro: null, updated_at: new Date().toISOString(),
              }).eq("id", item.id).eq("company_id", item.company_id);
              if (item.mensagem_id) {
                await admin.from("mensagens").update({
                  status_envio: "enviado",
                  ...(res.waId ? { whatsapp_message_id: res.waId } : {}),
                }).eq("id", item.mensagem_id).eq("company_id", item.company_id);
              }
            } else {
              const novasTentativas = (item.tentativas ?? 0) + 1;
              const esgotou = res.permanent || novasTentativas >= (item.max_tentativas ?? 5);
              if (esgotou) {
                failed++;
                await admin.from("outbound_queue").update({
                  status: "falha", tentativas: novasTentativas, ultimo_erro: res.erro ?? "Falha",
                  updated_at: new Date().toISOString(),
                }).eq("id", item.id).eq("company_id", item.company_id);
                if (item.mensagem_id) {
                  await admin.from("mensagens").update({ status_envio: "falha" }).eq("id", item.mensagem_id).eq("company_id", item.company_id);
                }
              } else {
                requeued++;
                const next = new Date(Date.now() + nextDelayMs(novasTentativas)).toISOString();
                await admin.from("outbound_queue").update({
                  status: "pendente", tentativas: novasTentativas, proxima_em: next,
                  ultimo_erro: res.erro ?? "Erro transitório", updated_at: new Date().toISOString(),
                }).eq("id", item.id).eq("company_id", item.company_id);
              }
            }
          }

          return Response.json({ ok: true, staleRequeued, orphansFailed, processed: claimedCount, sent, requeued, failed });
        } catch (e: any) {
          console.error("[process-retry-queue]", e?.message);
          return Response.json({ ok: false, error: "Error interno procesando reintentos." }, { status: 500 });
        }
      },
      GET: async () => Response.json({ ok: true, hint: "POST para executar" }),
    },
  },
});
