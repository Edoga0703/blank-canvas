function mapProviderToChannel(provider?: string | null): "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram" {
  const p = String(provider || "").toLowerCase();
  if (p === "meta_instagram") return "instagram_dm";
  if (p === "meta_messenger") return "facebook_messenger";
  if (p === "telegram") return "telegram";
  return "whatsapp";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type {
  IncomingMessageEvent,
  MessageStatusEvent,
  MessagingProviderId,
  NormalizedMessagingEvent,
} from "@/lib/messaging/contracts";
import { getMessagingProvider } from "@/lib/messaging/provider-registry.server";
import { createHash } from "node:crypto";

export type IngestRequest = {
  provider: MessagingProviderId;
  externalEventId: string;
  externalConnectionId?: string | null;
  raw: unknown;
};

const STATUS_PRIORITY: Record<string, number> = {
  queued: 1,
  pendente: 1,
  sent: 2,
  enviado: 2,
  delivered: 3,
  entregue: 3,
  read: 4,
  lido: 4,
  failed: 5,
  falha: 5,
};

const STATUS_MAP: Record<MessageStatusEvent["status"], string> = {
  queued: "pendente",
  sent: "enviado",
  delivered: "entregue",
  read: "lido",
  failed: "falha",
};

/**
 * F2 — Resolución segura de conexión.
 * Usa consultas parametrizadas individuales para evitar riesgos de inyección
 * y comportamientos erráticos con caracteres especiales.
 */
async function resolveConnection(
  provider: MessagingProviderId,
  externalConnectionId?: string | null,
) {
  let data: any = null;
  const providerList = provider === "dapi" || provider === "dapi_official" ? ["dapi", "dapi_official"] : [provider];

  if (externalConnectionId) {
    // 1. Busca por external_connection_id parametrizado
    const { data: byExtId, error: err1 } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("id,company_id,user_id,instance_name,external_connection_id,provider,instance_token,phone_number_id")
      .in("provider", providerList)
      .eq("external_connection_id", externalConnectionId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (err1) throw new Error(`No se pudo resolver la conexión: ${err1.message}`);
    if (byExtId) data = byExtId;

    // 2. Si no coincide, busca por instance_name parametrizado
    if (!data) {
      const { data: byName, error: err2 } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,company_id,user_id,instance_name,external_connection_id,provider,instance_token,phone_number_id")
        .in("provider", providerList)
        .eq("instance_name", externalConnectionId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (err2) throw new Error(`No se pudo resolver la conexión: ${err2.message}`);
      if (byName) data = byName;
    }

    // 2b. Fallback por phone_number_id para oficial_meta
    if (!data && provider === "oficial_meta") {
      const { data: byPnId, error: errPn } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,company_id,user_id,instance_name,external_connection_id,provider,instance_token,phone_number_id")
        .eq("provider", "oficial_meta")
        .eq("phone_number_id", externalConnectionId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (errPn) throw new Error(`No se pudo resolver la conexión: ${errPn.message}`);
      if (byPnId) data = byPnId;
    }
  }

  if (!data) throw new Error(`No existe una conexión ${provider} registrada para este evento.`);

  return {
    ...data,
    channel: mapProviderToChannel(data.provider),
  } as {
    id: string;
    company_id: string;
    user_id: string | null;
    instance_name: string;
    external_connection_id: string | null;
    provider?: string | null;
    instance_token?: string | null;
    phone_number_id?: string | null;
    channel: "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram";
  };
}

async function persistMessage(
  event: IncomingMessageEvent,
  connection: Awaited<ReturnType<typeof resolveConnection>>,
) {
  if (event.phone && !event.phone.includes("@g.us")) {
    try {
      const { resolveThreadNumero } = await import("@/lib/phone-thread.server");
      const canonicalPhone = await resolveThreadNumero(supabaseAdmin, connection.company_id, event.phone);
      if (canonicalPhone) {
        event = { ...event, phone: canonicalPhone };
      }
    } catch {
      // fallback al event.phone original
    }
  }

  let replyToUuid: string | null = null;
  if (event.replyToExternalMessageId) {
    const { data: quotedRow } = await (supabaseAdmin as any)
      .from("mensagens")
      .select("id")
      .eq("company_id", connection.company_id)
      .eq("whatsapp_message_id", event.replyToExternalMessageId)
      .limit(1)
      .maybeSingle();
    replyToUuid = quotedRow?.id ?? null;
  }

  const firstAtt = event.attachments[0];
  // Si el adjunto ya se archivó en R2 (storageKey presente), no guardar la URL efímera del proveedor
  // en mensagens.midia_url para que se genere /api/public/chat-media respaldado por R2.
  const safeMidiaUrl = firstAtt?.storageKey
    ? (firstAtt.storageUrl || null)
    : (firstAtt?.storageUrl ||
      (firstAtt?.providerUrl && !firstAtt.providerUrl.startsWith("data:")
        ? firstAtt.providerUrl
        : null));

  // Limpiar data URI gigante del raw_payload antes de guardarlo en PostgreSQL
  const sanitizedRaw =
    event.raw && typeof event.raw === "object"
      ? {
          ...(event.raw as any),
          data: {
            ...((event.raw as any).data || {}),
            media_url:
              typeof (event.raw as any).data?.media_url === "string" &&
              (event.raw as any).data.media_url.startsWith("data:")
                ? "[archived_to_r2]"
                : (event.raw as any).data?.media_url,
          },
        }
      : event.raw;

  if (event.direction === "outgoing" && event.externalMessageId) {
    const { data: existingOut } = await (supabaseAdmin as any)
      .from("mensagens")
      .select("id")
      .eq("company_id", connection.company_id)
      .eq("provider", connection.provider || event.provider)
      .eq("whatsapp_message_id", event.externalMessageId)
      .maybeSingle();
    if (existingOut?.id) {
      return existingOut;
    }
  }

  // Protección contra sobreescritura por webhooks duplicados/paralelos (ej. Meta CTWA/Passthrough + stub vacío con mismo wamid)
  let mergedText = event.text;
  let mergedMidiaUrl = safeMidiaUrl;
  let mergedMidiaTipo = firstAtt?.kind ?? null;
  let mergedMidiaMime = firstAtt?.mimeType ?? null;
  let mergedMidiaNome = firstAtt?.fileName ?? null;
  let mergedReplyToId = replyToUuid;
  let mergedContactName = event.contactName ?? null;
  let mergedOccurredAt = event.occurredAt || new Date().toISOString();
  let mergedRawPayload = sanitizedRaw;

  if (event.direction === "incoming" && event.externalMessageId) {
    const resolvedProvider = connection.provider || event.provider;
    const { data: existingIn } = await (supabaseAdmin as any)
      .from("mensagens")
      .select(
        "id, texto, midia_url, midia_tipo, midia_mime, midia_nome, reply_to_id, contato_nome, created_at, provider_timestamp, raw_payload",
      )
      .eq("company_id", connection.company_id)
      .eq("provider", resolvedProvider)
      .eq("whatsapp_message_id", event.externalMessageId)
      .maybeSingle();

    if (existingIn?.id) {
      const existingTextClean = String(existingIn.texto || "").trim();
      const incomingTextClean = String(event.text || "").trim();
      const existingData = (existingIn.raw_payload as any)?.data || {};
      const incomingData = (sanitizedRaw as any)?.data || {};

      const existingHasMedia = Boolean(existingIn.midia_url || existingIn.midia_tipo);
      const hasIncomingAttachment = event.attachments.length > 0;

      mergedText = incomingTextClean ? event.text : (existingIn.texto ?? event.text);
      mergedMidiaUrl = existingIn.midia_url || safeMidiaUrl || null;
      mergedMidiaTipo = existingIn.midia_tipo || firstAtt?.kind || null;
      mergedMidiaMime = existingIn.midia_mime || firstAtt?.mimeType || null;
      mergedMidiaNome = existingIn.midia_nome || firstAtt?.fileName || null;
      mergedReplyToId = replyToUuid || existingIn.reply_to_id || null;
      mergedContactName = event.contactName ?? existingIn.contato_nome ?? null;
      mergedOccurredAt = existingTextClean && !incomingTextClean
        ? (existingIn.provider_timestamp || existingIn.created_at || mergedOccurredAt)
        : mergedOccurredAt;

      const mergedData: Record<string, any> = {
        ...existingData,
        ...incomingData,
        text: incomingTextClean || existingData.text || "",
        message: incomingTextClean || existingData.message || "",
        referral: incomingData.referral ?? existingData.referral,
        context: incomingData.context ?? existingData.context,
        media_url: existingData.media_url || incomingData.media_url || null,
        mimetype: existingData.mimetype || incomingData.mimetype || null,
        filename: existingData.filename || incomingData.filename || null,
        type:
          incomingData.type && incomingData.type !== "text"
            ? incomingData.type
            : (existingData.type && existingData.type !== "text" ? existingData.type : (incomingData.type || existingData.type || "text")),
      };
      if (sanitizedRaw && typeof sanitizedRaw === "object") {
        mergedRawPayload = {
          ...(existingIn.raw_payload && typeof existingIn.raw_payload === "object" ? existingIn.raw_payload : {}),
          ...(sanitizedRaw as any),
          data: mergedData,
        };
      }

      const incomingReferral = incomingData.referral ?? (sanitizedRaw as any)?.referral ?? null;
      const existingReferral = existingData.referral ?? (existingIn.raw_payload as any)?.referral ?? null;
      const hasNewText = Boolean(incomingTextClean) && incomingTextClean !== existingTextClean;
      const hasNewMedia = !existingHasMedia && (hasIncomingAttachment || Boolean(safeMidiaUrl));
      const hasNewReferral = Boolean(incomingReferral && !existingReferral);
      const hasNewReply = Boolean(replyToUuid && !existingIn.reply_to_id);
      const addsNoNewInfo = !hasNewText && !hasNewMedia && !hasNewReferral && !hasNewReply;
      if (addsNoNewInfo) {
        return existingIn;
      }
    }
  }

  // Deduplicación cruzada entre instancias del mismo canal (ej. Meta Oficial vs QR del mismo número)
  const occurredMsEarly = event.occurredAt ? new Date(event.occurredAt).getTime() : NaN;
  const isHistoricalEarly =
    Boolean(event.isHistorySync) ||
    (!isNaN(occurredMsEarly) && occurredMsEarly > 0 && Date.now() - occurredMsEarly > 15 * 60 * 1000);
  if (
    event.direction === "incoming" &&
    !isHistoricalEarly &&
    event.phone &&
    !event.phone.includes("@g.us") &&
    connection.channel === "whatsapp"
  ) {
    const dupCutoff = new Date(Date.now() - 15_000).toISOString();
    const incomingTextClean = (event.text || "").trim();
    const { data: recentIncoming } = await (supabaseAdmin as any)
      .from("mensagens")
      .select("id, instance_id, texto, midia_tipo")
      .eq("company_id", connection.company_id)
      .eq("numero", event.phone)
      .eq("direcao", "entrada")
      .gte("created_at", dupCutoff)
      .order("created_at", { ascending: false })
      .limit(5);

    const matchedCross = (recentIncoming ?? []).find((row: any) => {
      if (!row?.instance_id || row.instance_id === connection.id) return false;
      if (incomingTextClean && String(row.texto || "").trim() === incomingTextClean) return true;
      const incomingKind = event.attachments[0]?.kind ?? null;
      if (!incomingTextClean && incomingKind && row.midia_tipo === incomingKind) return true;
      return false;
    });
    if (matchedCross?.id) {
      return matchedCross;
    }
  }

  const isPhoneEcho = event.direction === "outgoing" && event.author === "phone";

  const { data: message, error } = await (supabaseAdmin as any)
    .from("mensagens")
    .upsert(
      {
        company_id: connection.company_id,
        user_id: isPhoneEcho ? null : connection.user_id,
        remetente_nome: isPhoneEcho ? "WhatsApp externo" : null,
        instance_id: connection.id,
        numero: event.phone,
        contato_nome: mergedContactName,
        direcao: event.direction === "incoming" ? "entrada" : "saida",
        autor:
          event.author === "contact"
            ? "contato"
            : event.author === "ai"
              ? "ia"
              : event.author === "system"
                ? "automacao"
                : "humano",
        texto: mergedText,
        provider: connection.provider || event.provider,
        whatsapp_message_id: event.externalMessageId,
        reply_to_id: mergedReplyToId,
        provider_timestamp: mergedOccurredAt,
        created_at: mergedOccurredAt,
        midia_url: mergedMidiaUrl,
        midia_tipo: mergedMidiaTipo,
        midia_mime: mergedMidiaMime,
        midia_nome: mergedMidiaNome,
        status_envio: event.direction === "incoming" ? "recebido" : "enviado",
        raw_payload: mergedRawPayload,
      },
      { onConflict: "company_id,provider,whatsapp_message_id" },
    )
    .select("id")
    .single();

  if (error) throw new Error(`No se pudo guardar el mensaje: ${error.message}`);

  if (event.attachments.length) {
    const rows = event.attachments.map((attachment, index) => {
      const identity =
        attachment.externalId ||
        attachment.storageKey ||
        attachment.providerUrl ||
        attachment.sha256 ||
        `${attachment.kind}:${attachment.fileName || "archivo"}:${index}`;
      const attachmentKey = createHash("sha256").update(identity).digest("hex");
      return {
        company_id: connection.company_id,
        mensagem_id: message.id,
        attachment_key: attachmentKey,
        provider_attachment_id: attachment.externalId ?? null,
        kind: attachment.kind,
        provider_url: attachment.storageKey ? null : (attachment.providerUrl ?? null),
        storage_key: attachment.storageKey ?? null,
        storage_url: attachment.storageUrl ?? null,
        mime_type: attachment.mimeType ?? null,
        file_name: attachment.fileName ?? null,
        size_bytes: attachment.sizeBytes ?? null,
        sha256: attachment.sha256 ?? null,
      };
    });
    const { error: attachmentError } = await (supabaseAdmin as any)
      .from("message_attachments")
      .upsert(rows, { onConflict: "mensagem_id,attachment_key" });
    if (attachmentError) {
      throw new Error(`No se pudieron guardar los adjuntos: ${attachmentError.message}`);
    }
  }

  if (event.attachments.length && !safeMidiaUrl) {
    try {
      const { generateMediaToken } = await import("@/routes/api/public/chat-media");
      const { sig, exp } = generateMediaToken(message.id, connection.company_id);
      const proxiedUrl = `/api/public/chat-media?id=${message.id}&cid=${connection.company_id}&sig=${sig}&exp=${exp}`;
      await (supabaseAdmin as any)
        .from("mensagens")
        .update({
          midia_url: proxiedUrl,
          midia_tipo: firstAtt?.kind ?? "document",
        })
        .eq("id", message.id);
    } catch {
      // best-effort
    }
  }

  // F4/F5 — Conciliación de estados huérfanos que hayan llegado antes del mensaje principal
  const { data: orphanStatuses } = await (supabaseAdmin as any)
    .from("message_status_events")
    .select("id, status")
    .eq("company_id", connection.company_id)
    .eq("external_message_id", event.externalMessageId)
    .is("mensagem_id", null);

  if (orphanStatuses && orphanStatuses.length > 0) {
    await (supabaseAdmin as any)
      .from("message_status_events")
      .update({ mensagem_id: message.id })
      .in("id", orphanStatuses.map((s: any) => s.id));

    let highestStatus: MessageStatusEvent["status"] | null = null;
    let maxPriority = 0;
    for (const orphan of orphanStatuses) {
      const prio = STATUS_PRIORITY[orphan.status] ?? 0;
      if (prio > maxPriority) {
        maxPriority = prio;
        highestStatus = orphan.status as MessageStatusEvent["status"];
      }
    }

    if (
      highestStatus &&
      maxPriority > (STATUS_PRIORITY[event.direction === "incoming" ? "recebido" : "enviado"] ?? 0)
    ) {
      await (supabaseAdmin as any)
        .from("mensagens")
        .update({ status_envio: STATUS_MAP[highestStatus] ?? highestStatus })
        .eq("id", message.id);
    }
  }

  const occurredMs = event.occurredAt ? new Date(event.occurredAt).getTime() : NaN;
  const isHistorical =
    Boolean(event.isHistorySync) ||
    (!isNaN(occurredMs) && occurredMs > 0 && Date.now() - occurredMs > 15 * 60 * 1000);

  // F7 — Conexión con CRM / Kanban / IA para mensajes entrantes
  if (event.direction === "incoming") {
    try {
      const isGroupMessage = Boolean((event.raw as any)?.data?.is_group || event.phone.includes("@g.us"));
      if (connection.channel === "whatsapp" && !isGroupMessage) {
        const { matchSecretaryForPhone, handleSecretaryMessage } = await import("@/lib/ai-secretary.server");
        const secMatch = await matchSecretaryForPhone(supabaseAdmin, connection.company_id, event.phone);
        if (secMatch.matched && secMatch.agent) {
          if (!isHistorical) {
            const audioAtt = event.attachments.find((a) => a.kind === "audio");
            const isAudioSec = Boolean(audioAtt);
            const secText =
              event.text ||
              (isAudioSec
                ? "[ÁUDIO]"
                : event.attachments.length
                  ? `[${event.attachments[0].kind.toUpperCase()}]`
                  : "");
            await handleSecretaryMessage(supabaseAdmin, {
              companyId: connection.company_id,
              agent: secMatch.agent,
              ownerPhone: event.phone,
              text: secText,
              instanceId: connection.id,
              isAudioMessage: isAudioSec,
              audioUrl: audioAtt?.storageUrl || audioAtt?.providerUrl || safeMidiaUrl || null,
              audioMime: audioAtt?.mimeType ?? null,
            });
          }
          return;
        }
      }

      const { upsertCard, getStagesBrief, pickLeadOwner } = await import("@/lib/crm-engine.server");
      const stages = await getStagesBrief(supabaseAdmin, connection.company_id);
      const isAudio = event.attachments.some((a) => a.kind === "audio");
      const trimmedText = typeof event.text === "string" ? event.text.trim() : "";
      const summaryText =
        trimmedText ||
        (isAudio
          ? "[ÁUDIO]"
          : event.attachments.length
            ? `[${event.attachments[0].kind.toUpperCase()}]`
            : "");

      const currentCard = await upsertCard(
        supabaseAdmin,
        connection.company_id,
        connection.user_id,
        event.phone,
        event.contactName || null,
        summaryText,
        stages,
        "whatsapp",
        { occurredAt: event.occurredAt, isHistorySync: isHistorical },
      );

      // Captura y asociación de Anuncios Meta Ads (CTWA), UTMs y Sesiones de Clic
      if (currentCard) {
        try {
          const {
            extractTrackingFromText,
            extractAdContext,
            extractTrackingProtocolCode,
            deriveCanal,
          } = await import("@/lib/tracking-utils");

          const t = extractTrackingFromText(event.text);
          const adCtx = extractAdContext(event.raw);
          const protocolCode = extractTrackingProtocolCode(event.text);
          const patch: Record<string, any> = {};

          const setIfEmpty = (col: string, val: string | null | undefined) => {
            if (val && !(currentCard as any)[col]) patch[col] = String(val).slice(0, 500);
          };

          // 1. Código de protocolo (#ABC12) de Link Rastreable
          if (protocolCode) {
            try {
              const { data: clickSession } = await (supabaseAdmin as any)
                .from("lead_click_session")
                .select("*")
                .eq("company_id", connection.company_id)
                .eq("code", protocolCode)
                .maybeSingle();

              if (clickSession) {
                if (clickSession.fbclid) patch.fbclid = clickSession.fbclid;
                if (clickSession.gclid) patch.gclid = clickSession.gclid;
                if (clickSession.utm_source) patch.utm_source = clickSession.utm_source;
                if (clickSession.utm_medium) patch.utm_medium = clickSession.utm_medium;
                if (clickSession.utm_campaign) patch.utm_campaign = clickSession.utm_campaign;
                if (clickSession.utm_term) patch.utm_term = clickSession.utm_term;
                if (clickSession.utm_content) patch.utm_content = clickSession.utm_content;
                if (clickSession.referrer) patch.referrer = clickSession.referrer;
                if (clickSession.first_page && !(currentCard as any).first_page) patch.first_page = clickSession.first_page;

                const prevExtras =
                  currentCard.campos_extras && typeof currentCard.campos_extras === "object"
                    ? currentCard.campos_extras
                    : {};
                patch.campos_extras = {
                  ...prevExtras,
                  browser_tracking: {
                    fbc: clickSession.fbc,
                    fbp: clickSession.fbp,
                    client_ip: clickSession.client_ip,
                    client_user_agent: clickSession.client_user_agent,
                    captured_at: clickSession.created_at,
                  },
                };
              }
            } catch {
              // lead_click_session fallback
            }
          }

          // 2. UTMs y Click IDs en texto
          setIfEmpty("utm_source", t.utm_source);
          setIfEmpty("utm_medium", t.utm_medium);
          setIfEmpty("utm_campaign", t.utm_campaign);
          setIfEmpty("utm_term", t.utm_term);
          setIfEmpty("utm_content", t.utm_content);
          setIfEmpty("gclid", t.gclid);
          setIfEmpty("fbclid", t.fbclid);

          // 3. Contexto de Anuncio Click-to-WhatsApp (Meta Ads)
          if (adCtx) {
            if (adCtx.ctwaClid) patch.ctwa_clid = adCtx.ctwaClid;
            else setIfEmpty("ctwa_clid", t.ctwa_clid);

            if (adCtx.sourceUrl) {
              patch.referrer = adCtx.sourceUrl;
              if (!(currentCard as any).first_page) patch.first_page = adCtx.sourceUrl;
            }
            if (adCtx.sourceId) {
              patch.utm_campaign = adCtx.sourceId;
              patch.utm_source = "meta_ads";
              patch.origem = adCtx.title ? `Meta Ads: ${adCtx.title}` : `Meta Ads: Anúncio ${adCtx.sourceId}`;
            }

            const prevExtras =
              patch.campos_extras ||
              (currentCard.campos_extras && typeof currentCard.campos_extras === "object"
                ? currentCard.campos_extras
                : {});
            const prevAdRef =
              prevExtras.ad_referral && typeof prevExtras.ad_referral === "object"
                ? prevExtras.ad_referral
                : null;
            const sameSourceAsPrev = Boolean(
              adCtx.sourceId &&
              prevAdRef?.source_id &&
              String(prevAdRef.source_id) === String(adCtx.sourceId),
            );
            let archivedThumb: { url: string | null; storageKey: string | null; archived: boolean } = {
              url: adCtx.thumbnailUrl,
              storageKey: null,
              archived: false,
            };
            if (adCtx.thumbnailUrl || adCtx.sourceId) {
              try {
                const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
                archivedThumb = await archiveAdCreativeThumbnail({
                  companyId: connection.company_id,
                  sourceId: adCtx.sourceId,
                  remoteUrl: adCtx.thumbnailUrl,
                });
              } catch {
                // fallback silencioso a thumbnailUrl original
              }
            }
            const resolvedThumbUrl =
              archivedThumb.url ||
              (sameSourceAsPrev ? prevAdRef?.thumbnail_url : null) ||
              adCtx.thumbnailUrl ||
              null;
            const resolvedThumbKey =
              archivedThumb.storageKey ||
              (sameSourceAsPrev ? prevAdRef?.archived_thumbnail_key : null) ||
              null;
            patch.campos_extras = {
              ...prevExtras,
              ad_referral: {
                ...(sameSourceAsPrev ? prevAdRef : {}),
                source_id: adCtx.sourceId,
                source_url: adCtx.sourceUrl,
                headline: adCtx.title,
                body: adCtx.body,
                thumbnail_url: resolvedThumbUrl,
                ...(adCtx.thumbnailUrl && archivedThumb.archived ? { original_thumbnail_url: adCtx.thumbnailUrl } : {}),
                ...(resolvedThumbKey ? { archived_thumbnail_key: resolvedThumbKey } : {}),
                ctwa_clid: adCtx.ctwaClid,
                captured_at: new Date().toISOString(),
              },
            };
          } else {
            setIfEmpty("ctwa_clid", t.ctwa_clid);
          }

          const hasCtwa = Boolean(adCtx?.ctwaClid || adCtx?.sourceUrl || adCtx?.sourceId || patch.ctwa_clid || patch.fbclid);
          const canal = deriveCanal(t, hasCtwa);
          const canalAtual = (currentCard as any).canal_entrada;
          if (canal !== "whatsapp_direto" && (!canalAtual || canalAtual === "whatsapp_direto" || canalAtual === "whatsapp")) {
            patch.canal_entrada = canal;
          }

          if (Object.keys(patch).length > 0) {
            await (supabaseAdmin as any)
              .from("crm_cards")
              .update(patch)
              .eq("id", currentCard.id)
              .eq("company_id", connection.company_id);
            Object.assign(currentCard, patch);
          }

          // Resolver en segundo plano nombres reales de Meta Ads si hay sourceId
          if (adCtx?.sourceId) {
            void import("@/lib/meta-capi.server")
              .then(({ enrichCardWithMetaAdDetails }) =>
                enrichCardWithMetaAdDetails(connection.company_id, currentCard.id, adCtx.sourceId!),
              )
              .catch(() => null);
          }

          if (hasCtwa && !isHistorical) {
            void import("@/lib/meta-capi.server")
              .then(({ sendMetaConversionForLead }) =>
                sendMetaConversionForLead({
                  companyId: connection.company_id,
                  cardId: currentCard.id,
                  eventName: "LeadSubmitted",
                  dedupKey: `${currentCard.id}_initial_LeadSubmitted`,
                }),
              )
              .catch(() => null);
          }
        } catch (trackErr: any) {
          console.warn("[ingest.tracking] Error al extraer rastreo de anuncio:", trackErr?.message);
        }

        if (!isHistorical) {
          // Latido orgánico: al recibir un mensaje, drena en segundo plano 1 o 2 leads que cumplieron 30m de silencio
          void import("@/lib/crm-lead-analyzer.server")
            .then(({ sweepOpportunisticInactiveLeads }) =>
              sweepOpportunisticInactiveLeads(connection.company_id, 2),
            )
            .catch(() => null);
        }
      }

      if (!isHistorical && currentCard && !currentCard.owner_id) {
        const { data: stageConfig } = await (supabaseAdmin as any)
          .from("crm_stage")
          .select("modo_atendimento")
          .eq("id", currentCard.stage_id)
          .maybeSingle();

        if (stageConfig?.modo_atendimento === "manual") {
          const ownerId = await pickLeadOwner(supabaseAdmin, connection.company_id, currentCard.stage_id);
          if (ownerId) {
            await (supabaseAdmin as any)
              .from("crm_cards")
              .update({ owner_id: ownerId })
              .eq("id", currentCard.id)
              .eq("company_id", connection.company_id);
          }
        }
      }

      if (!isHistorical) {
        let optedOut = false;
        if (event.text?.trim()) {
          const { recordInboundOptOut } = await import("@/lib/optout.server");
          optedOut = await recordInboundOptOut(supabaseAdmin, {
            companyId: connection.company_id,
            numero: event.phone,
            text: event.text,
            origem: connection.provider || "whatsapp_inbound",
          });
        }

        if (optedOut) {
          return;
        }

        const isUntranscribedAudio = isAudio && (!event.text || !event.text.trim() || summaryText === "[ÁUDIO]");

        const interactiveReplyId =
          (event.raw as any)?.interactive?.button_reply?.id ||
          (event.raw as any)?.interactive?.list_reply?.id ||
          null;

        const { recordInboundAutomationEvent } = await import("@/lib/automations/inbound-events.server");
        await recordInboundAutomationEvent({
          companyId: connection.company_id,
          messageId: message.id,
          source: connection.provider || "dapi",
          instanceId: connection.id,
          occurredAt: event.occurredAt,
          payload: {
            cardId: currentCard?.id || null,
            messageId: message.id,
            phone: event.phone,
            text: summaryText,
            interactiveReplyId: interactiveReplyId ? String(interactiveReplyId) : null,
            channel: connection.channel,
            instanceId: connection.id,
            provider: connection.provider,
            externalConversationId: event.phone,
            author: "contact",
            direction: "incoming",
            kind: event.attachments?.[0]?.kind || "text",
            isGroup: Boolean((event.raw as any)?.data?.is_group || event.phone.includes("@g.us")),
            stageId: currentCard?.stage_id || null,
            responderEmAudio: isAudio,
            isAudioMessage: isUntranscribedAudio,
          },
        });
      }
    } catch (automationError) {
      console.error("[ingest.automation] Error al registrar automatización:", automationError);
      throw automationError;
    }
  } else if (event.direction === "outgoing") {
    try {
      if (isHistorical) {
        const { upsertCard, getStagesBrief } = await import("@/lib/crm-engine.server");
        const stages = await getStagesBrief(supabaseAdmin, connection.company_id);
        await upsertCard(
          supabaseAdmin,
          connection.company_id,
          connection.user_id,
          event.phone,
          event.contactName || null,
          event.text || "[Mensaje enviado]",
          stages,
          "whatsapp",
          { occurredAt: event.occurredAt, isHistorySync: true },
        );
      } else {
        const nowIso = new Date().toISOString();
        const previewOut = (event.text || "[Mensaje enviado]").slice(0, 240);

        // Coexistence / eco del celular: cuando un humano responde desde la app WhatsApp Business,
        // pausar la IA (incluyendo user_id NOT NULL) y cancelar workflows activos/en espera.
        if (event.author === "phone" && event.phone && !event.phone.includes("@g.us")) {
          try {
            let pauseUserId: string | null = connection.user_id || null;
            if (!pauseUserId) {
              const { data: compRow } = await (supabaseAdmin as any)
                .from("company")
                .select("created_by")
                .eq("id", connection.company_id)
                .maybeSingle();
              pauseUserId = compRow?.created_by || null;
            }
            if (!pauseUserId) {
              const { data: memberRow } = await (supabaseAdmin as any)
                .from("company_user")
                .select("user_id")
                .eq("company_id", connection.company_id)
                .eq("ativo", true)
                .limit(1)
                .maybeSingle();
              pauseUserId = memberRow?.user_id || null;
            }
            if (pauseUserId) {
              const { error: pauseUpsertErr } = await (supabaseAdmin as any).from("contact_pause").upsert(
                {
                  company_id: connection.company_id,
                  user_id: pauseUserId,
                  numero: event.phone,
                  pausado: true,
                  pausado_por: "phone_echo",
                  pausado_em: nowIso,
                  updated_at: nowIso,
                },
                { onConflict: "company_id,numero" },
              );
              if (pauseUpsertErr) {
                console.warn("[ingest.outgoing] Error upsert contact_pause tras eco:", pauseUpsertErr.message);
              }
            }
          } catch (pauseErr: any) {
            console.warn("[ingest.outgoing] Error pausando IA tras eco del celular:", pauseErr?.message);
          }
          try {
            const { cancelActiveWorkflowsForConversation } = await import("@/lib/automations/conversation-control.server");
            await cancelActiveWorkflowsForConversation({
              companyId: connection.company_id,
              externalConversationId: event.phone,
              instanceId: connection.id,
              reason: "Respuesta manual desde WhatsApp Business",
            });
          } catch {
            // best-effort
          }
        }

        const { data: updatedCards } = await (supabaseAdmin as any)
          .from("crm_cards")
          .update({
            ultima_mensagem: previewOut,
            ultima_direcao: "saida",
            ultima_em: nowIso,
            updated_at: nowIso,
          })
          .eq("company_id", connection.company_id)
          .eq("numero", event.phone)
          .select("id");

        if (
          (!updatedCards || updatedCards.length === 0) &&
          event.author === "phone" &&
          event.phone &&
          !event.phone.includes("@g.us")
        ) {
          const { upsertCard, getStagesBrief } = await import("@/lib/crm-engine.server");
          const stages = await getStagesBrief(supabaseAdmin, connection.company_id);
          const createdCard = await upsertCard(
            supabaseAdmin,
            connection.company_id,
            connection.user_id,
            event.phone,
            event.contactName || null,
            previewOut,
            stages,
            "whatsapp",
          );
          if (createdCard?.id) {
            await (supabaseAdmin as any)
              .from("crm_cards")
              .update({ ultima_direcao: "saida", ultima_em: nowIso, updated_at: nowIso })
              .eq("id", createdCard.id)
              .eq("company_id", connection.company_id);
          }
        }

        void import("@/lib/crm-lead-analyzer.server")
          .then(({ sweepOpportunisticInactiveLeads }) =>
            sweepOpportunisticInactiveLeads(connection.company_id, 2),
          )
          .catch(() => null);
      }
    } catch (outErr: any) {
      console.warn("[ingest.outgoing] Error actualizando card/análisis:", outErr?.message);
    }
  }
}

async function persistStatus(
  event: MessageStatusEvent,
  connection: Awaited<ReturnType<typeof resolveConnection>>,
) {
  const { data: message } = await (supabaseAdmin as any)
    .from("mensagens")
    .select("id, status_envio")
    .eq("company_id", connection.company_id)
    .eq("whatsapp_message_id", event.externalMessageId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error: statusEventError } = await (supabaseAdmin as any).from("message_status_events").upsert(
    {
      company_id: connection.company_id,
      mensagem_id: message?.id ?? null,
      external_message_id: event.externalMessageId,
      status: event.status,
      error_code: event.errorCode ?? null,
      error_message: event.errorMessage ?? null,
      raw_payload: event.raw,
      occurred_at: event.occurredAt,
    },
    { onConflict: "company_id,external_message_id,status,occurred_at", ignoreDuplicates: true },
  );

  if (statusEventError) {
    console.warn("[persistStatus] Error registrando status_event:", statusEventError.message);
  }

  // F4/F5 — Regla de avance de estado: nunca retroceder a un estado de menor prioridad
  if (message?.id) {
    const currentStatus = message.status_envio || "pendente";
    const currentPriority = STATUS_PRIORITY[currentStatus] ?? 0;
    const newPriority = STATUS_PRIORITY[event.status] ?? 0;

    if (newPriority >= currentPriority || event.status === "failed") {
      await (supabaseAdmin as any)
        .from("mensagens")
        .update({ status_envio: STATUS_MAP[event.status] })
        .eq("id", message.id);
    }
  }

  // Actualizar métricas reales de campañas (Entregues / Lidas / Fallos async) de forma 100% idempotente
  if (
    event.externalMessageId &&
    (event.status === "delivered" || event.status === "read" || event.status === "failed")
  ) {
    try {
      await (supabaseAdmin as any).rpc("record_campaign_target_status", {
        p_company_id: connection.company_id,
        p_wamid: event.externalMessageId,
        p_status: event.status,
        p_error: event.errorMessage || (event.errorCode ? `Meta #${event.errorCode}` : null),
      });
    } catch {
      // best-effort
    }
  }
}

async function persistNormalized(
  event: NormalizedMessagingEvent,
  connection: Awaited<ReturnType<typeof resolveConnection>>,
) {
  if (event.type === "message") return persistMessage(event, connection);
  return persistStatus(event, connection);
}

/**
 * Entrada única para el receptor de eventos de mensajería.
 * F1: Manejo robusto de reintentos. Si el evento falló anteriormente, se reprocesa
 * en lugar de devolver duplicate silenciosamente.
 */
export async function ingestMessagingEvent(request: IngestRequest) {
  const connection = await resolveConnection(request.provider, request.externalConnectionId);

  let inboxEventId: string | null = null;
  const { data: insertedEvent, error: insertError } = await (supabaseAdmin as any)
    .from("messaging_inbox_events")
    .insert({
      company_id: connection.company_id,
      provider: request.provider,
      external_event_id: request.externalEventId,
      external_connection_id: request.externalConnectionId ?? connection.external_connection_id,
      raw_payload: request.raw,
      status: "received",
    })
    .select("id")
    .maybeSingle();

  if (insertError) {
    if (insertError.code === "23505") {
      // Evento ya existe: consultar su estado + received_at para evitar doble ejecución concurrente en vuelo
      const { data: existingEvent } = await (supabaseAdmin as any)
        .from("messaging_inbox_events")
        .select("id, status, received_at")
        .eq("provider", request.provider)
        .eq("external_event_id", request.externalEventId)
        .maybeSingle();

      if (!existingEvent) {
        return { ok: true, duplicate: true, processed: 0 };
      }

      // Si ya fue procesado con éxito o ignorado deliberadamente, responder duplicado
      if (existingEvent.status === "processed" || existingEvent.status === "ignored") {
        return { ok: true, duplicate: true, processed: 0 };
      }

      const IN_FLIGHT_LEASE_MS = 60_000;
      const nowIso = new Date().toISOString();
      const staleIso = new Date(Date.now() - IN_FLIGHT_LEASE_MS).toISOString();
      const receivedMs = existingEvent.received_at ? Date.parse(existingEvent.received_at) : 0;
      if (existingEvent.status === "received" && receivedMs > 0 && Date.now() - receivedMs < IN_FLIGHT_LEASE_MS) {
        return { ok: true, duplicate: true, processed: 0 };
      }

      // Reclamación atómica CAS: solo un worker puede reabrir una fila 'failed' o 'received' expirada (>60s)
      const { data: reclaimed } = await (supabaseAdmin as any)
        .from("messaging_inbox_events")
        .update({ status: "received", received_at: nowIso, error_message: null })
        .eq("id", existingEvent.id)
        .or(`status.eq.failed,and(status.eq.received,received_at.lt.${staleIso}),and(status.eq.received,received_at.is.null)`)
        .select("id")
        .maybeSingle();

      if (!reclaimed) {
        return { ok: true, duplicate: true, processed: 0 };
      }
      inboxEventId = reclaimed.id;
    } else {
      throw new Error(`No se pudo registrar el evento: ${insertError.message}`);
    }
  } else {
    inboxEventId = insertedEvent?.id ?? null;
  }

  try {
    let normalized = await getMessagingProvider(request.provider).normalizeEvent(request.raw);
    if (request.provider === "dapi" || request.provider === "dapi_official") {
      const [{ archiveProviderAttachment }, { dapiDownloadMedia }, { fetchSafeWithRedirects, readResponseBytesCapped }] = await Promise.all([
        import("@/lib/messaging/media-archive.server"),
        import("@/lib/dapi.server"),
        import("@/lib/storage/media-fetch.server"),
      ]);
      normalized = await Promise.all(
        normalized.map(async (event) => {
          // Durante history sync masivo no bloquear el webhook descargando archivos antiguos;
          // chat-media.ts los sirve y archiva en R2 bajo demanda en la primera apertura.
          if (event.type !== "message" || !event.attachments.length || event.isHistorySync) return event;
          const attachments = await Promise.all(
            event.attachments.map(async (attachment) => {
              if (attachment.storageKey) return attachment;
              try {
                return await archiveProviderAttachment({
                  companyId: connection.company_id,
                  occurredAt: event.occurredAt,
                  attachment,
                  download: async (item) => {
                    const MAX_INGEST_MEDIA_BYTES = 25 * 1024 * 1024;
                    const url = item.providerUrl || "";
                    if (url.startsWith("data:")) {
                      const commaIdx = url.indexOf(",");
                      const meta = commaIdx !== -1 ? url.slice(0, commaIdx) : "";
                      const b64 = commaIdx !== -1 ? url.slice(commaIdx + 1) : "";
                      if (b64.length > Math.ceil((MAX_INGEST_MEDIA_BYTES * 4) / 3) + 16) {
                        throw new Error("Adjunto data URI excede el límite de 25 MB");
                      }
                      const mimeMatch = meta.match(/^data:([^;,]+)/i);
                      return {
                        bytes: new Uint8Array(Buffer.from(b64, "base64")),
                        mimeType: mimeMatch?.[1] || item.mimeType,
                        fileName: item.fileName,
                      };
                    }
                    if (url.startsWith("http")) {
                      const fetched = await fetchSafeWithRedirects(url, {
                        maxHops: 2,
                        timeoutMs: 10_000,
                      });
                      if (fetched.response?.ok) {
                        const bytes = await readResponseBytesCapped(fetched.response, MAX_INGEST_MEDIA_BYTES);
                        if (bytes && bytes.byteLength > 0) {
                          return {
                            bytes,
                            mimeType: fetched.response.headers.get("content-type") || item.mimeType,
                            fileName: item.fileName,
                          };
                        }
                      }
                    }
                    if (item.externalId) {
                      const dapiSessionId = connection.external_connection_id || connection.instance_name;
                      const dl = await dapiDownloadMedia(
                        dapiSessionId,
                        item.externalId,
                        { mimetype: item.mimeType || undefined },
                        connection.instance_token,
                      );
                      if (dl?.base64) {
                        const rawB64 = dl.base64.includes(",") ? dl.base64.split(",")[1] : dl.base64;
                        return {
                          bytes: new Uint8Array(Buffer.from(rawB64, "base64")),
                          mimeType: dl.mimetype || item.mimeType,
                          fileName: item.fileName,
                        };
                      }
                    }
                    throw new Error("No se pudo descargar el adjunto desde D-API");
                  },
                });
              } catch (archErr: any) {
                console.warn("[ingest.dapi] No se pudo archivar adjunto en R2, conservando providerUrl:", archErr?.message);
                return attachment;
              }
            }),
          );
          return { ...event, attachments };
        }),
      );
    } else if (request.provider === "oficial_meta" && connection.instance_token) {
      const [{ archiveProviderAttachment }, { metaWaDownloadMedia }] = await Promise.all([
        import("@/lib/messaging/media-archive.server"),
        import("@/lib/meta-whatsapp.server"),
      ]);
      normalized = await Promise.all(
        normalized.map(async (event) => {
          // Salta descarga síncrona durante history sync para evitar timeouts de Meta;
          // chat-media.ts la resuelve bajo demanda usando message_attachments.provider_attachment_id.
          if (event.type !== "message" || !event.attachments.length || event.isHistorySync) return event;
          const attachments = await Promise.all(
            event.attachments.map(async (attachment) => {
              if (attachment.storageKey || !attachment.externalId) return attachment;
              try {
                return await archiveProviderAttachment({
                  companyId: connection.company_id,
                  occurredAt: event.occurredAt,
                  attachment,
                  download: (item) =>
                    metaWaDownloadMedia(String(item.externalId), String(connection.instance_token)),
                });
              } catch (err: any) {
                console.warn("[ingest oficial_meta] Falha ao arquivar mídia:", err?.message || err);
                return attachment;
              }
            }),
          );
          return { ...event, attachments };
        }),
      );
    }

    for (const event of normalized) await persistNormalized(event, connection);

    if (inboxEventId) {
      await (supabaseAdmin as any)
        .from("messaging_inbox_events")
        .update({
          status: normalized.length ? "processed" : "ignored",
          normalized_count: normalized.length,
          processed_at: new Date().toISOString(),
          error_message: null,
        })
        .eq("id", inboxEventId);
    }

    return { ok: true, duplicate: false, processed: normalized.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (inboxEventId) {
      await (supabaseAdmin as any)
        .from("messaging_inbox_events")
        .update({
          status: "failed",
          error_message: message,
          processed_at: new Date().toISOString(),
        })
        .eq("id", inboxEventId);
    }
    throw error;
  }
}
