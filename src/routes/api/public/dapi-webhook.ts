import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function deterministicEventId(prefix: string, seed: unknown): string {
  const hash = createHash("sha256")
    .update(typeof seed === "string" ? seed : JSON.stringify(seed ?? ""))
    .digest("hex")
    .slice(0, 24);
  return `${prefix}_${hash}`;
}
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ingestMessagingEvent } from "@/lib/messaging/ingest.server";
import { dapiDownloadMedia, dapiGetCloudAccessToken, dapiGetGroupInfo } from "@/lib/dapi.server";
import { transcribeIncomingAudio } from "@/lib/media-understanding.server";
import { findConnectedOfficialSibling } from "@/lib/whatsapp-helpers";
import { formatLocationMessageText } from "@/lib/location-format";
import { phoneVariants } from "@/lib/br-phone";

function extractDapiContextInfo(data: any): any {
  return (
    data?.contextInfo ||
    data?.context_info ||
    data?.message?.contextInfo ||
    data?.message?.extendedTextMessage?.contextInfo ||
    data?.message?.imageMessage?.contextInfo ||
    data?.message?.videoMessage?.contextInfo ||
    data?.message?.audioMessage?.contextInfo ||
    data?.message?.documentMessage?.contextInfo ||
    data?.message?.stickerMessage?.contextInfo ||
    data?.message?.locationMessage?.contextInfo ||
    null
  );
}

function isProtectedMetaMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
    return (
      host === "fbsbx.com" ||
      host.endsWith(".fbsbx.com") ||
      host === "graph.facebook.com" ||
      host === "whatsapp.net" ||
      host.endsWith(".whatsapp.net") ||
      host === "fbcdn.net" ||
      host.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}

async function fetchMetaBinaryAsDataUri(
  dlUrl: string,
  metaToken: string,
  fallbackMime: string | null,
): Promise<{ mediaUrl: string | null; mimeType: string | null }> {
  const MAX_META_BIN_BYTES = 16 * 1024 * 1024;
  try {
    if (!isProtectedMetaMediaUrl(dlUrl)) {
      console.warn("[dapi-webhook] Blocked non-Meta media URL");
      return { mediaUrl: null, mimeType: fallbackMime };
    }
    const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
    const safeUrl = (await assertSafeWebhookUrlWithDns(dlUrl)).toString();
    const binRes = await fetch(safeUrl, {
      headers: { Authorization: `Bearer ${metaToken.trim()}` },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!binRes.ok || !binRes.body) return { mediaUrl: null, mimeType: fallbackMime };
    const contentLen = Number(binRes.headers.get("content-length") || "0");
    if (Number.isFinite(contentLen) && contentLen > MAX_META_BIN_BYTES) {
      await binRes.body.cancel().catch(() => {});
      return { mediaUrl: null, mimeType: fallbackMime };
    }
    const reader = binRes.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_META_BIN_BYTES) {
        await reader.cancel().catch(() => {});
        return { mediaUrl: null, mimeType: fallbackMime };
      }
      chunks.push(value);
    }
    if (total === 0) return { mediaUrl: null, mimeType: fallbackMime };
    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const resolvedMime =
      (binRes.headers.get("content-type") || fallbackMime || "application/octet-stream")
        .split(";")[0]
        .trim();
    const b64 = merged.toString("base64");
    return { mediaUrl: `data:${resolvedMime};base64,${b64}`, mimeType: resolvedMime };
  } catch {
    return { mediaUrl: null, mimeType: fallbackMime };
  }
}

async function downloadMetaGraphMediaDirect(
  mediaId: string,
  metaToken: string,
  fallbackMime: string | null,
  directProtectedUrl?: string | null,
): Promise<{ mediaUrl: string | null; mimeType: string | null }> {
  try {
    if (directProtectedUrl && isProtectedMetaMediaUrl(directProtectedUrl)) {
      const directBin = await fetchMetaBinaryAsDataUri(directProtectedUrl, metaToken, fallbackMime);
      if (directBin.mediaUrl) return directBin;
    }
    const metaInfoRes = await fetch(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(mediaId)}`,
      {
        headers: { Authorization: `Bearer ${metaToken.trim()}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!metaInfoRes.ok) return { mediaUrl: null, mimeType: fallbackMime };
    const metaInfo: any = await metaInfoRes.json().catch(() => null);
    const dlUrl = metaInfo?.url ? String(metaInfo.url) : "";
    if (!dlUrl) return { mediaUrl: null, mimeType: fallbackMime };
    const resolvedFallback = metaInfo?.mime_type ? String(metaInfo.mime_type) : fallbackMime;
    return await fetchMetaBinaryAsDataUri(dlUrl, metaToken, resolvedFallback);
  } catch {
    return { mediaUrl: null, mimeType: fallbackMime };
  }
}

async function downloadMetaRawMediaIfPresent(
  sessionId: string,
  m: any,
  msgType: string,
  msgId: string,
  instMeta?: { instanceToken?: string | null; externalConnectionId?: string | null },
): Promise<{ mediaUrl: string | null; mimeType: string | null; fileName: string | null }> {
  if (!["image", "video", "audio", "document", "sticker"].includes(msgType)) {
    return { mediaUrl: null, mimeType: null, fileName: null };
  }
  const mediaObj = m?.[msgType] || {};
  let mimeType = mediaObj?.mime_type ? String(mediaObj.mime_type) : msgType === "sticker" ? "image/webp" : null;
  const fileName = mediaObj?.filename ? String(mediaObj.filename) : null;
  const targetMediaId = String(mediaObj?.id || msgId || "").trim();
  const rawUrl: string | null = mediaObj?.url ? String(mediaObj.url) : null;
  let mediaUrl: string | null = rawUrl && !isProtectedMetaMediaUrl(rawUrl) ? rawUrl : null;

  if (!mediaUrl && targetMediaId) {
    let metaToken =
      instMeta?.instanceToken && instMeta.instanceToken.startsWith("EAA") ? instMeta.instanceToken : null;
    if (!metaToken) {
      const tok = await dapiGetCloudAccessToken(instMeta?.externalConnectionId || sessionId).catch(() => null);
      if (tok?.accessToken) metaToken = tok.accessToken;
    }
    if (metaToken) {
      const direct = await downloadMetaGraphMediaDirect(targetMediaId, metaToken, mimeType, rawUrl);
      if (direct.mediaUrl) {
        mediaUrl = direct.mediaUrl;
        mimeType = direct.mimeType || mimeType;
      }
    }
  }
  if (!mediaUrl && targetMediaId) {
    try {
      const downloaded = await dapiDownloadMedia(
        sessionId,
        targetMediaId,
        { mimetype: mimeType, url: rawUrl },
        instMeta?.instanceToken,
      );
      if (downloaded?.base64) {
        const rawB64 = String(downloaded.base64);
        mimeType = downloaded.mimetype || mimeType || "application/octet-stream";
        mediaUrl = rawB64.startsWith("data:") ? rawB64 : `data:${mimeType};base64,${rawB64}`;
      } else if (downloaded?.media_url && !isProtectedMetaMediaUrl(downloaded.media_url)) {
        mediaUrl = downloaded.media_url;
      }
    } catch {
      // ignore
    }
  }
  return { mediaUrl, mimeType, fileName };
}

/**
 * Helper forense para extraer JID, número telefónico y nombre desde cualquier formato
 * de participante en D-API (objeto { jid, name } o string "5511...@s.whatsapp.net").
 */
function parseDapiParticipant(
  participant: any,
  rawData?: any,
): { jid: string; phone: string; name: string | null } {
  const extractCleanPhone = (val: any): string => {
    if (!val || typeof val !== "string") return "";
    const trimmed = val.trim();
    if (trimmed.endsWith("@lid") || trimmed.endsWith("@g.us")) return "";
    return trimmed.split("@")[0].split(":")[0].replace(/\D/g, "");
  };

  const extractLidDigits = (val: any): string => {
    if (!val || typeof val !== "string") return "";
    const trimmed = val.trim();
    if (!trimmed.endsWith("@lid")) return "";
    return trimmed.split("@")[0].split(":")[0].replace(/\D/g, "");
  };

  const altPhone =
    extractCleanPhone(rawData?.sender_pn) ||
    extractCleanPhone(rawData?.senderPn) ||
    extractCleanPhone(rawData?.participantPn) ||
    extractCleanPhone(rawData?.key?.senderPn) ||
    extractCleanPhone(rawData?.key?.participantPn) ||
    extractCleanPhone(rawData?.remoteJidAlt) ||
    extractCleanPhone(rawData?.chat?.phone) ||
    extractCleanPhone(rawData?.phone) ||
    extractCleanPhone(rawData?.number);

  if (!participant && !altPhone) return { jid: "", phone: "", name: null };

  if (typeof participant === "string") {
    const jid = participant.trim();
    const phone = extractCleanPhone(jid) || altPhone || extractLidDigits(jid);
    return { jid, phone, name: null };
  }

  if (typeof participant === "object" && participant !== null) {
    const jid = String(
      participant.jid || participant.remoteJid || participant.id || participant.phone || participant.number || "",
    ).trim();
    const rawName = participant.name || participant.pushName || participant.notify || null;
    const name = rawName ? String(rawName).trim() : null;
    const phone =
      extractCleanPhone(participant.phone) ||
      extractCleanPhone(participant.number) ||
      extractCleanPhone(participant.sender_pn) ||
      extractCleanPhone(participant.senderPn) ||
      extractCleanPhone(jid) ||
      altPhone ||
      extractLidDigits(jid);
    return { jid, phone, name };
  }

  return { jid: "", phone: altPhone, name: null };
}

function resolveDapiMediaType(data: any): "text" | "image" | "audio" | "video" | "document" | "sticker" {
  const raw = String(data?.type || data?.mediaType || "").toLowerCase().trim();
  if (raw === "image" || raw === "photo") return "image";
  if (raw === "audio" || raw === "ptt" || raw === "voice" || raw === "myaudio") return "audio";
  if (raw === "video" || raw === "gif") return "video";
  if (raw === "document" || raw === "file") return "document";
  if (raw === "sticker") return "sticker";

  const m = data?.message;
  if (m && typeof m === "object") {
    if (m.imageMessage) return "image";
    if (m.audioMessage || m.pttMessage) return "audio";
    if (m.videoMessage) return "video";
    if (m.documentMessage || m.documentWithCaptionMessage) return "document";
    if (m.stickerMessage) return "sticker";
  }
  if (data?.media_url || data?.media_data?.url || data?.media_data?.direct_path) {
    const mime = String(data?.media_data?.mimetype || data?.mimetype || "").toLowerCase();
    if (mime.startsWith("image/webp")) return "sticker";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("audio/")) return "audio";
    if (mime.startsWith("video/")) return "video";
    return "document";
  }
  return "text";
}

async function isAutomatedOrExistingEcho(params: {
  companyId: string;
  phone: string;
  messageId: string;
  safeText: string;
  mediaType?: string;
  instanceId?: string | null;
}): Promise<{ matched: boolean; rowId: string | null }> {
  const { companyId, phone, messageId, safeText, mediaType, instanceId } = params;

  // 1. Por ID exacto de mensaje en WhatsApp
  if (messageId && !messageId.startsWith("dapi_") && !messageId.startsWith("coex_echo_")) {
    const { data: existingById } = await supabaseAdmin
      .from("mensagens")
      .select("id")
      .eq("company_id", companyId)
      .eq("whatsapp_message_id", messageId)
      .limit(1)
      .maybeSingle();
    if (existingById?.id) return { matched: true, rowId: existingById.id };
  }

  const phoneCandidates = phone.includes("@g.us")
    ? [phone]
    : Array.from(new Set([phone, ...phoneVariants(phone)].filter(Boolean)));

  // 2. Mensaje de texto recién despachado por el CRM/IA (o por otra conexión del mismo número, ej. Meta Oficial <-> QR)
  if (safeText) {
    const raceCutoff = new Date(Date.now() - 25_000).toISOString();
    const { data: recentOutMsgs } = await supabaseAdmin
      .from("mensagens")
      .select("id, instance_id, autor, status_envio, whatsapp_message_id")
      .eq("company_id", companyId)
      .in("numero", phoneCandidates)
      .eq("direcao", "saida")
      .eq("texto", safeText)
      .gte("created_at", raceCutoff)
      .order("created_at", { ascending: false })
      .limit(5);

    const matchedText = (recentOutMsgs ?? []).find(
      (m: any) =>
        m.status_envio === "pendente" ||
        !m.whatsapp_message_id ||
        m.autor === "ia" ||
        m.autor === "automacao" ||
        (instanceId && m.instance_id && m.instance_id !== instanceId),
    );
    if (matchedText?.id) return { matched: true, rowId: matchedText.id };
  }

  // 3. Mensaje multimedia (foto/video/audio/documento) recién despachado por el CRM/IA o instancia hermana
  if (mediaType && mediaType !== "text") {
    const mediaCutoff = new Date(Date.now() - 25_000).toISOString();
    const { data: recentMediaMsgs } = await supabaseAdmin
      .from("mensagens")
      .select("id, instance_id, autor, status_envio, whatsapp_message_id")
      .eq("company_id", companyId)
      .in("numero", phoneCandidates)
      .eq("direcao", "saida")
      .eq("midia_tipo", mediaType)
      .gte("created_at", mediaCutoff)
      .order("created_at", { ascending: false })
      .limit(5);

    const matchedMedia = (recentMediaMsgs ?? []).find(
      (m: any) =>
        m.status_envio === "pendente" ||
        !m.whatsapp_message_id ||
        m.autor === "ia" ||
        m.autor === "automacao" ||
        (instanceId && m.instance_id && m.instance_id !== instanceId),
    );
    if (matchedMedia?.id) return { matched: true, rowId: matchedMedia.id };
  }

  return { matched: false, rowId: null };
}

function extractDapiText(data: any): string {
  if (!data) return "";

  // 1. Ubicación (Activa <ChatLocation /> en conversas.tsx)
  const loc =
    data.location ||
    data.message?.locationMessage ||
    data.message?.liveLocationMessage ||
    (data.type === "location" ? (data.data && typeof data.data === "object" ? data.data : data) : null);
  const rawLat = loc?.latitude ?? loc?.degreesLatitude ?? loc?.degrees_latitude ?? data.latitude ?? data.degrees_latitude;
  const rawLng = loc?.longitude ?? loc?.degreesLongitude ?? loc?.degrees_longitude ?? data.longitude ?? data.degrees_longitude;
  const lat = rawLat !== undefined && rawLat !== null && rawLat !== "" ? Number(rawLat) : NaN;
  const lng = rawLng !== undefined && rawLng !== null && rawLng !== "" ? Number(rawLng) : NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return formatLocationMessageText({
      latitude: lat,
      longitude: lng,
      name: loc?.name || data.caption || null,
      address: loc?.address || null,
    });
  }

  // 2. Tarjeta de Contacto vCard (Activa <ChatVCard /> en conversas.tsx)
  const vcard =
    data.vcard ||
    data.contact?.vcard ||
    data.contacts?.[0]?.vcard ||
    data.message?.contactMessage?.vcard ||
    data.message?.contactsArrayMessage?.contacts?.[0]?.vcard;
  if (typeof vcard === "string" && vcard.includes("BEGIN:VCARD")) {
    return vcard.trim();
  }
  if (data.type === "contact" || data.type === "contacts" || data.contact) {
    const c = data.contact || data.contacts?.[0] || data;
    const cName = c?.fullName || c?.name?.formatted_name || c?.displayName || "Contato";
    const cPhone = c?.phoneNumber || c?.phones?.[0]?.phone || c?.wa_id || "";
    if (cPhone) return `👤 *${cName}*\n📞 ${cPhone}`;
  }

  // 3. Respuestas a Listas y Botones Interactivos (Oficial y No Oficial)
  if (data.type === "list_response" || data.interactive?.type === "list_reply") {
    const reply = data.interactive?.list_reply || data.data || {};
    return String(reply.title || reply.id || reply.selected_row_id || "").trim();
  }
  if (
    data.type === "button_response" ||
    data.type === "interactive" ||
    data.interactive?.type === "button_reply"
  ) {
    const reply = data.interactive?.button_reply || data.button || data.data || {};
    return String(reply.title || reply.text || reply.id || reply.selected_button_id || "").trim();
  }

  // 4. Texto estándar o leyenda multimedia
  if (typeof data.message === "string") return data.message.trim();
  if (typeof data.text === "string") return data.text.trim();
  if (typeof data.body === "string") return data.body.trim();
  if (typeof data.caption === "string") return data.caption.trim();
  if (typeof data.media_data?.caption === "string") return data.media_data.caption.trim();

  if (data.message && typeof data.message === "object") {
    const m = data.message;
    if (typeof m.conversation === "string") return m.conversation.trim();
    if (typeof m.extendedTextMessage?.text === "string") return m.extendedTextMessage.text.trim();
    if (typeof m.text === "string") return m.text.trim();
    if (typeof m.imageMessage?.caption === "string") return m.imageMessage.caption.trim();
    if (typeof m.videoMessage?.caption === "string") return m.videoMessage.caption.trim();
    if (typeof m.documentMessage?.caption === "string") return m.documentMessage.caption.trim();
  }

  return "";
}

async function syncHistoricalContactName(params: {
  companyId: string;
  userId: string | null;
  phone: string;
  name: string | null;
}) {
  const cleanPhone = String(params.phone || "").replace(/\D/g, "");
  const cleanName = String(params.name || "").trim().slice(0, 120);
  if (!cleanPhone || cleanPhone.length < 7 || !cleanName) return;
  if (/^\d+$/.test(cleanName) || /^contato\s+\d+$/i.test(cleanName)) return;

  try {
    const { data: card } = await (supabaseAdmin as any)
      .from("crm_cards")
      .select("id, nome")
      .eq("company_id", params.companyId)
      .eq("numero", cleanPhone)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (card?.id) {
      const curr = String(card.nome || "").trim();
      const isGeneric = !curr || /^\d+$/.test(curr.replace(/\D/g, "")) && curr.replace(/\D/g, "").length >= 7 || /^contato\s+\d+$/i.test(curr);
      if (isGeneric) {
        await (supabaseAdmin as any)
          .from("crm_cards")
          .update({ nome: cleanName })
          .eq("id", card.id);
      }
    }
  } catch {
    // best-effort contact name sync
  }
}

function extractMetaRawMessageText(m: any): { type: string; text: string } {
  const mType = String(m?.type || "text").toLowerCase();
  if (mType === "text" && m?.text?.body) return { type: "text", text: String(m.text.body).trim() };
  if (mType === "button" && m?.button?.text) return { type: "text", text: String(m.button.text).trim() };
  if (mType === "interactive") {
    const ir = m?.interactive?.button_reply || m?.interactive?.list_reply;
    if (ir) return { type: "text", text: String(ir?.title || ir?.id || "[Interativo]").trim() };
    const nfm = m?.interactive?.nfm_reply;
    if (nfm) return { type: "text", text: String(nfm?.body || "[Formulário]").trim() };
    return { type: "text", text: "[Interativo]" };
  }
  if (mType === "media_placeholder") {
    return { type: "text", text: "[Mídia do histórico]" };
  }
  if (["image", "video", "audio", "document", "sticker"].includes(mType)) {
    const mediaObj = m?.[mType] || {};
    return { type: mType, text: String(mediaObj?.caption || "").trim() };
  }
  if (mType === "location" && m?.location) {
    return {
      type: "text",
      text: formatLocationMessageText({
        latitude: Number(m.location.latitude),
        longitude: Number(m.location.longitude),
        name: m.location.name ?? null,
        address: m.location.address ?? null,
      }),
    };
  }
  if (mType === "contacts" && Array.isArray(m?.contacts) && m.contacts[0]) {
    const c = m.contacts[0];
    const cName = c?.name?.formatted_name || "Contato";
    const cPhone = c?.phones?.[0]?.phone || c?.phones?.[0]?.wa_id || "";
    return { type: "text", text: cPhone ? `👤 *${cName}*\n📞 ${cPhone}` : cName };
  }
  if (mType === "order" && m?.order) {
    const itemCount = Array.isArray(m.order.product_items) ? m.order.product_items.length : 0;
    const orderText = String(m.order.text || "").trim();
    return {
      type: "order",
      text: orderText || (itemCount > 0 ? `🛒 Pedido (${itemCount})` : "🛒 Pedido"),
    };
  }
  if (mType === "unsupported") {
    return { type: "unsupported", text: "" };
  }
  const fallbackText = String(m?.text?.body || m?.caption || "").trim();
  return { type: mType || "text", text: fallbackText };
}

function verifyDapiHmacSignature(rawBody: string, headerSig: string, secret: string): boolean {
  if (!secret || !headerSig) return false;
  const clean = headerSig.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(clean, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/public/dapi-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const token = (request.headers.get("x-webhook-token") || url.searchParams.get("t") || "").trim();
          const dapiSignature = (request.headers.get("x-dapi-signature") || "").trim();
          const serverSecret = (process.env.DAPI_WEBHOOK_SECRET || "").trim();

          const MAX_DAPI_WEBHOOK_BYTES = 5 * 1024 * 1024;
          const contentLength = Number(request.headers.get("content-length") || "0");
          if (Number.isFinite(contentLength) && contentLength > MAX_DAPI_WEBHOOK_BYTES) {
            return new Response("Payload too large", { status: 413 });
          }
          const rawBuf = Buffer.from(await request.arrayBuffer());
          if (rawBuf.byteLength > MAX_DAPI_WEBHOOK_BYTES) {
            return new Response("Payload too large", { status: 413 });
          }
          const rawText = rawBuf.toString("utf8");
          let body: any = {};
          try {
            body = JSON.parse(rawText || "{}");
          } catch {
            return new Response("Invalid JSON payload", { status: 400 });
          }

          const isMetaRaw = body?.object === "whatsapp_business_account" && Array.isArray(body?.entry);
          const sessionIdRaw = String(
            body.sessionId || body.session || body.instance || body.instanceId || body.connectionId || body.data?.connectionId || "",
          ).trim();

          let inst: any = null;
          let instErr: any = null;

          const cols = "id, company_id, user_id, instance_name, provider, status, paused, webhook_token, instance_token, numero, phone_number_id, external_connection_id";
          if (sessionIdRaw) {
            const q1 = await (supabaseAdmin as any)
              .from("whatsapp_instances")
              .select(cols)
              .eq("instance_name", sessionIdRaw)
              .limit(1)
              .maybeSingle();
            inst = q1.data;
            instErr = q1.error;

            if (!inst && !instErr) {
              const q2 = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select(cols)
                .eq("external_connection_id", sessionIdRaw)
                .limit(1)
                .maybeSingle();
              inst = q2.data;
              instErr = q2.error;
            }
          }

          if (!inst && token) {
            const qTok = await (supabaseAdmin as any)
              .from("whatsapp_instances")
              .select(cols)
              .eq("webhook_token", token)
              .limit(1)
              .maybeSingle();
            inst = qTok.data;
            instErr = qTok.error;
          }

          if (!inst && isMetaRaw) {
            const firstMetaPhoneId = body.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id;
            if (firstMetaPhoneId) {
              const qPhone = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select(cols)
                .eq("phone_number_id", String(firstMetaPhoneId))
                .limit(1)
                .maybeSingle();
              inst = qPhone.data;
              instErr = qPhone.error;
            }
          }

          const sessionId = sessionIdRaw || inst?.instance_name || "";
          if (!sessionId && !isMetaRaw) {
            return new Response("Missing sessionId in webhook body", { status: 400 });
          }

          const matches = (candidate: string) => {
            if (!candidate || !token) return false;
            const a = Buffer.from(candidate);
            const b = Buffer.from(token);
            return a.length === b.length && timingSafeEqual(a, b);
          };

          if (instErr || !inst) {
            if (String(body.event || "") === "session.created") {
              if (!serverSecret || (!matches(serverSecret) && !verifyDapiHmacSignature(rawText, dapiSignature, serverSecret))) {
                return new Response("Unauthorized session.created webhook", { status: 401 });
              }
              const metaCompanyId = String(body.metadata?.companyId || body.data?.metadata?.companyId || "").trim();
              const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
              if (!metaCompanyId || !uuidRe.test(metaCompanyId)) {
                return new Response("Invalid metadata.companyId", { status: 400 });
              }
              const { data: compExists } = await (supabaseAdmin as any)
                .from("company")
                .select("id")
                .eq("id", metaCompanyId)
                .maybeSingle();
              if (!compExists) {
                return new Response("Company not found", { status: 404 });
              }
              let metaUserId: string | null = String(body.metadata?.userId || body.data?.metadata?.userId || "").trim() || null;
              if (!metaUserId || !uuidRe.test(metaUserId)) {
                const { data: activeMember } = await (supabaseAdmin as any)
                  .from("company_user")
                  .select("user_id")
                  .eq("company_id", metaCompanyId)
                  .eq("ativo", true)
                  .order("created_at", { ascending: true })
                  .limit(1)
                  .maybeSingle();
                metaUserId = activeMember?.user_id ?? null;
              }
              const resolvedSessionId = String(sessionIdRaw || body.data?.sessionId || body.data?.connectionId || "").trim();
              if (!resolvedSessionId) {
                return new Response("Missing sessionId for session.created", { status: 400 });
              }
              const phoneDigits = String(body.data?.phoneNumber || body.data?.numero || "").replace(/\D/g, "") || null;
              const nowIso = new Date().toISOString();
              const { error: upsertErr } = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .upsert(
                  {
                    company_id: metaCompanyId,
                    user_id: metaUserId,
                    instance_name: resolvedSessionId,
                    display_name: "WhatsApp Oficial Meta",
                    status: String(body.data?.status || "connected"),
                    provider: "dapi_official",
                    provider_type: "dapi_official",
                    external_connection_id: body.data?.connectionId ? String(body.data.connectionId) : null,
                    waba_id: body.data?.wabaId ? String(body.data.wabaId) : null,
                    phone_number_id: body.data?.phoneNumberId ? String(body.data.phoneNumberId) : null,
                    ...(body.data?.accessToken ? { instance_token: String(body.data.accessToken) } : {}),
                    ...(phoneDigits ? { numero: phoneDigits } : {}),
                    webhook_token: crypto.randomUUID(),
                    last_state_at: nowIso,
                    updated_at: nowIso,
                  },
                  { onConflict: "instance_name" },
                );
              if (upsertErr) {
                console.warn("[dapi-webhook] session.created upsert error:", upsertErr.message);
                return new Response("Failed to persist session.created", { status: 500 });
              }
              return new Response(JSON.stringify({ ok: true, event: "session.created", created: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }

            console.warn(`[dapi-webhook] Instancia no encontrada para sessionId=${sessionId}`);
            return new Response("Unauthorized or unknown session", { status: 401 });
          }

          // Se exige al menos un secreto configurado; cualquiera de los dos permite autenticar la entrega (token o X-DAPI-Signature).
          const instanceSecret = String(inst.webhook_token || "").trim();
          const tokenOk = matches(serverSecret) || matches(instanceSecret);
          const sigOk =
            verifyDapiHmacSignature(rawText, dapiSignature, serverSecret) ||
            verifyDapiHmacSignature(rawText, dapiSignature, instanceSecret);
          if ((!serverSecret && !instanceSecret) || (!tokenOk && !sigOk)) {
            console.warn(`[dapi-webhook] Autenticación inválida para sessionId=${sessionId}`);
            return new Response("Unauthorized webhook token", { status: 401 });
          }

          const eventName = String(body.event || "");
          const data = body.data || {};

          // 0. Manejo de payloads Meta Cloud API passthrough (Coexistencia: history, smb_app_state_sync, smb_message_echoes, messages)
          if (isMetaRaw) {
            let processedMetaCount = 0;
            const ownPhoneDigits = String((inst as any).numero || "").replace(/\D/g, "");

            for (const entry of body.entry || []) {
              for (const change of entry?.changes || []) {
                const field = String(change?.field || "");
                const val = change?.value || {};
                const metaDisplayPhone = String(val?.metadata?.display_phone_number || ownPhoneDigits).replace(/\D/g, "");

                // 0a. Sync de contactos (smb_app_state_sync)
                if (field === "smb_app_state_sync" && Array.isArray(val?.state_sync)) {
                  for (const item of val.state_sync) {
                    if (item?.type === "contact" && item?.contact) {
                      const cPhone = String(item.contact.phone_number || "").replace(/\D/g, "");
                      const cName = String(item.contact.full_name || item.contact.first_name || "").trim();
                      if (cPhone && cName) {
                        await syncHistoricalContactName({
                          companyId: inst.company_id,
                          userId: inst.user_id ?? null,
                          phone: cPhone,
                          name: cName,
                        });
                      }
                    }
                  }
                  continue;
                }

                // 0b. Sync de historial de 6 meses (history)
                if (field === "history" && Array.isArray(val?.history_sync?.threads)) {
                  for (const thread of val.history_sync.threads) {
                    const threadPhone = String(thread?.contact_phone_number || thread?.id || "").replace(/\D/g, "");
                    for (const m of thread?.messages || []) {
                      const fromDigits = String(m?.from || "").replace(/\D/g, "");
                      const toDigits = String(m?.to || "").replace(/\D/g, "");
                      const isFromMe =
                        typeof m?.history_context?.from_me === "boolean"
                          ? m.history_context.from_me
                          : Boolean(
                              (metaDisplayPhone && fromDigits === metaDisplayPhone) ||
                                (threadPhone && fromDigits && fromDigits !== threadPhone),
                            );
                      const contactPhone = isFromMe ? (threadPhone || toDigits) : (fromDigits || threadPhone);
                      if (!contactPhone) continue;

                      const parsedMsg = extractMetaRawMessageText(m);
                      const msgId = String(m?.id || deterministicEventId("coex_hist", { i: inst.id, m }));
                      await ingestMessagingEvent({
                        provider: "dapi",
                        externalConnectionId: sessionId || inst.instance_name,
                        externalEventId: `dapi_coex_hist_${msgId}`,
                        raw: {
                          event: "coexistence.history",
                          sessionId: sessionId || inst.instance_name,
                          isHistorySync: true,
                          timestamp: m?.timestamp,
                          data: {
                            id: msgId,
                            fromMe: isFromMe,
                            from: isFromMe ? metaDisplayPhone || ownPhoneDigits : contactPhone,
                            to: isFromMe ? contactPhone : metaDisplayPhone || ownPhoneDigits,
                            type: parsedMsg.type,
                            text: parsedMsg.text,
                            message: parsedMsg.text,
                            context: m?.context ?? undefined,
                            timestamp: m?.timestamp,
                            coexistence: "history",
                            isHistorySync: true,
                          },
                        },
                      });
                      processedMetaCount++;
                    }
                  }
                  continue;
                }

                // 0c. Mensajes enviados desde el WhatsApp Business App (smb_message_echoes)
                if (field === "smb_message_echoes" && Array.isArray(val?.message_echoes)) {
                  for (const m of val.message_echoes) {
                    const toDigits = String(m?.to || "").replace(/\D/g, "");
                    if (!toDigits) continue;
                    const parsedMsg = extractMetaRawMessageText(m);
                    const msgId = String(m?.id || deterministicEventId("coex_echo", { i: inst.id, m }));
                    const echoCheck = await isAutomatedOrExistingEcho({
                      companyId: inst.company_id,
                      phone: toDigits,
                      messageId: msgId,
                      safeText: parsedMsg.text,
                      mediaType: parsedMsg.type,
                      instanceId: inst.id,
                    });
                    if (echoCheck.matched) continue;
                    const resolvedMedia = await downloadMetaRawMediaIfPresent(
                      sessionId || inst.instance_name,
                      m,
                      parsedMsg.type,
                      msgId,
                      {
                        instanceToken: inst.instance_token,
                        externalConnectionId: (inst as any).external_connection_id,
                      },
                    );
                    await ingestMessagingEvent({
                      provider: "dapi",
                      externalConnectionId: sessionId || inst.instance_name,
                      externalEventId: `dapi_coex_echo_${msgId}`,
                      raw: {
                        event: "messages.received",
                        sessionId: sessionId || inst.instance_name,
                        timestamp: m?.timestamp,
                        data: {
                          id: msgId,
                          fromMe: true,
                          coexistence: "echo",
                          from: metaDisplayPhone || ownPhoneDigits,
                          to: toDigits,
                          type: parsedMsg.type,
                          text: parsedMsg.text,
                          message: parsedMsg.text,
                          context: m?.context ?? undefined,
                          media_url: resolvedMedia.mediaUrl,
                          mimetype: resolvedMedia.mimeType,
                          filename: resolvedMedia.fileName,
                          timestamp: m?.timestamp,
                        },
                      },
                    });
                    processedMetaCount++;
                  }
                  continue;
                }

                // 0d. Mensajes y estados estándar en meta_passthrough
                if (field === "messages") {
                  const contactsMap = new Map<string, string>();
                  for (const c of val?.contacts || []) {
                    const wa = String(c?.wa_id || "").replace(/\D/g, "");
                    const nm = String(c?.profile?.name || "").trim();
                    if (wa && nm) contactsMap.set(wa, nm);
                  }
                  for (const m of val?.messages || []) {
                    const mRawType = String(m?.type || "").toLowerCase();
                    if (mRawType === "reaction" && m?.reaction?.message_id) {
                      const targetMsgId = String(m.reaction.message_id).trim();
                      const emoji = m.reaction.emoji ? String(m.reaction.emoji) : null;
                      if (targetMsgId) {
                        const targetClean = targetMsgId.replace(/^wamid\./i, "");
                        const candidates = Array.from(new Set([targetMsgId, targetClean])).filter(Boolean);
                        await supabaseAdmin
                          .from("mensagens")
                          .update({ reacao: emoji } as any)
                          .eq("company_id", inst.company_id)
                          .in("whatsapp_message_id", candidates);
                        processedMetaCount++;
                      }
                      continue;
                    }
                    if (mRawType === "revoke" || (mRawType === "unsupported" && m?.revoke?.original_message_id)) {
                      const revokedId = String(m?.revoke?.original_message_id || m?.original_message_id || "").trim();
                      if (revokedId) {
                        await supabaseAdmin
                          .from("mensagens")
                          .update({
                            deletado_em: new Date().toISOString(),
                            texto: "🚫 Mensagem apagada",
                            midia_url: null,
                            midia_tipo: null,
                          } as any)
                          .eq("company_id", inst.company_id)
                          .eq("whatsapp_message_id", revokedId);
                        processedMetaCount++;
                      }
                      continue;
                    }
                    if (mRawType === "edit" && m?.edit?.original_message_id) {
                      const editedId = String(m.edit.original_message_id).trim();
                      const editedBody = extractMetaRawMessageText(m.edit.message || m.edit);
                      if (editedId && editedBody.text) {
                        await supabaseAdmin
                          .from("mensagens")
                          .update({
                            texto: editedBody.text,
                            editado_em: new Date().toISOString(),
                          } as any)
                          .eq("company_id", inst.company_id)
                          .eq("whatsapp_message_id", editedId);
                        processedMetaCount++;
                      }
                      continue;
                    }

                    const fromDigits = String(m?.from || "").replace(/\D/g, "");
                    if (!fromDigits) continue;
                    const parsedMsg = extractMetaRawMessageText(m);
                    const msgId = String(m?.id || deterministicEventId("meta_msg", { i: inst.id, m }));
                    const resolvedMedia = await downloadMetaRawMediaIfPresent(
                      sessionId || inst.instance_name,
                      m,
                      parsedMsg.type,
                      msgId,
                      {
                        instanceToken: inst.instance_token,
                        externalConnectionId: (inst as any).external_connection_id,
                      },
                    );
                    let finalText = parsedMsg.text;
                    const metaMsgTsNum = m?.timestamp ? Number(m.timestamp) : NaN;
                    const metaMsgTsMs = Number.isFinite(metaMsgTsNum) ? (metaMsgTsNum > 1e12 ? metaMsgTsNum : metaMsgTsNum * 1000) : NaN;
                    const isHistoricalMsg = Number.isFinite(metaMsgTsMs) && Date.now() - metaMsgTsMs > 10 * 60 * 1000;
                    if (!isHistoricalMsg && parsedMsg.type === "audio" && resolvedMedia.mediaUrl) {
                      const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
                      if (await capacidadeAtiva(supabaseAdmin as any, inst.company_id, "ia-voz")) {
                        const transcribed = await transcribeIncomingAudio(resolvedMedia.mediaUrl, resolvedMedia.mimeType).catch(() => null);
                        if (transcribed) finalText = transcribed;
                      }
                    }
                    await ingestMessagingEvent({
                      provider: inst.provider === "dapi_official" ? "dapi_official" : "dapi",
                      externalConnectionId: sessionId || inst.instance_name,
                      externalEventId: `dapi_meta_msg_${msgId}`,
                      raw: {
                        event: "messages.received",
                        sessionId: sessionId || inst.instance_name,
                        timestamp: m?.timestamp,
                        data: {
                          id: msgId,
                          fromMe: false,
                          from: fromDigits,
                          from_name: contactsMap.get(fromDigits) || undefined,
                          to: metaDisplayPhone || ownPhoneDigits,
                          type: parsedMsg.type,
                          text: finalText,
                          message: finalText,
                          context: m?.context ?? undefined,
                          referral: m?.referral ?? undefined,
                          errors: Array.isArray(m?.errors) && m.errors.length ? m.errors : undefined,
                          media_url: resolvedMedia.mediaUrl,
                          mimetype: resolvedMedia.mimeType,
                          filename: resolvedMedia.fileName,
                          timestamp: m?.timestamp,
                        },
                      },
                    });
                    processedMetaCount++;
                  }
                  for (const st of val?.statuses || []) {
                    const stMsgId = String(st?.id || "");
                    if (!stMsgId) continue;
                    await ingestMessagingEvent({
                      provider: "dapi",
                      externalConnectionId: sessionId || inst.instance_name,
                      externalEventId: `dapi_meta_status_${stMsgId}_${st?.status || "sent"}`,
                      raw: {
                        event: "message.status",
                        sessionId: sessionId || inst.instance_name,
                        timestamp: st?.timestamp,
                        data: {
                          message_id: stMsgId,
                          status: st?.status || "sent",
                          to: st?.recipient_id,
                        },
                      },
                    });
                  }
                }
              }
            }

            return new Response(JSON.stringify({ ok: true, metaPassthroughProcessed: processedMetaCount }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 0.5. session.created (D-API Hosted Connect — hidrata credenciales WABA/PhoneID/AccessToken automáticamente)
          if (eventName === "session.created") {
            const updates: Record<string, any> = {
              status: String(data.status || "connected"),
              updated_at: new Date().toISOString(),
              last_state_at: new Date().toISOString(),
            };
            if (data.connectionId) updates.external_connection_id = String(data.connectionId);
            if (data.wabaId) updates.waba_id = String(data.wabaId);
            if (data.phoneNumberId) updates.phone_number_id = String(data.phoneNumberId);
            if (data.accessToken) updates.instance_token = String(data.accessToken);
            const cleanNum = String(data.phoneNumber || "").replace(/\D/g, "");
            if (cleanNum) updates.numero = cleanNum;
            await supabaseAdmin.from("whatsapp_instances").update(updates as any).eq("id", inst.id);
            return new Response(JSON.stringify({ ok: true, event: "session.created" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 0.6. history_sync (Backfill agrupado de D-API)
          if (eventName === "history_sync") {
            let syncedMsgs = 0;
            const contacts = Array.isArray(data.contacts) ? data.contacts : [];
            for (const c of contacts) {
              const cPhone = String(c?.jid || c?.phone || "").split("@")[0].split(":")[0].replace(/\D/g, "");
              const cName = String(c?.full_name || c?.push_name || c?.name || "").trim();
              if (cPhone && cName) {
                await syncHistoricalContactName({
                  companyId: inst.company_id,
                  userId: inst.user_id ?? null,
                  phone: cPhone,
                  name: cName,
                });
              }
            }
            const histMsgs = Array.isArray(data.messages) ? data.messages : [];
            for (const m of histMsgs) {
              const mId = String(m?.id || m?.message_id || m?.key?.id || deterministicEventId("hsync", { s: sessionId, m }));
              try {
                await ingestMessagingEvent({
                  provider: "dapi",
                  externalConnectionId: sessionId,
                  externalEventId: `dapi_hsync_${mId}`,
                  raw: {
                    event: "history.message.upsert",
                    sessionId,
                    isHistorySync: true,
                    timestamp: m?.timestamp || body.timestamp,
                    data: { ...m, isHistorySync: true },
                  },
                });
                syncedMsgs++;
              } catch { /* continue batch */ }
            }
            return new Response(JSON.stringify({ ok: true, event: "history_sync", syncedMsgs }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 0.7. contacts.upsert / contacts.update / chats.upsert / chats.update / smb_app_state_sync
          if (
            eventName === "contacts.upsert" ||
            eventName === "contacts.update" ||
            eventName === "smb_app_state_sync"
          ) {
            const list = Array.isArray(data) ? data : Array.isArray(data?.contacts) ? data.contacts : [data];
            for (const c of list) {
              const cPhone = String(c?.phone || c?.phone_number || c?.jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
              const cName = String(c?.full_name || c?.first_name || c?.push_name || c?.name || "").trim();
              if (cPhone && cName) {
                await syncHistoricalContactName({
                  companyId: inst.company_id,
                  userId: inst.user_id ?? null,
                  phone: cPhone,
                  name: cName,
                });
              }
            }
            return new Response(JSON.stringify({ ok: true, event: eventName }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          if (eventName === "chats.upsert" || eventName === "chats.update") {
            return new Response(JSON.stringify({ ok: true, event: eventName }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          if (
            eventName.startsWith("groups_participants.") ||
            eventName.startsWith("group_participants.") ||
            eventName === "groups.update" ||
            eventName === "group.update"
          ) {
            const groupJid = String(data?.groupId || data?.jid || data?.id || data?.chat_id || "").trim();
            if (groupJid && groupJid.endsWith("@g.us")) {
              try {
                const { isGroupInstanceEnabledServer } = await import("@/lib/group-prefs.server");
                if (await isGroupInstanceEnabledServer(supabaseAdmin, inst.company_id, inst.id)) {
                  const info = await dapiGetGroupInfo(sessionId, groupJid, inst.instance_token).catch(() => null);
                  if (info) {
                    const nome = String(info.subject || info.name || "").trim();
                    const foto = String(info.profilePictureUrl || info.picture || "").trim() || null;
                    const count = Array.isArray(info.participants) ? info.participants.length : typeof info.size === "number" ? info.size : null;
                    await (supabaseAdmin as any).from("whatsapp_grupo").upsert(
                      {
                        company_id: inst.company_id,
                        instance_id: inst.id,
                        jid: groupJid,
                        ...(nome ? { nome } : {}),
                        ...(foto ? { foto_url: foto } : {}),
                        ...(count !== null ? { participantes: count } : {}),
                        updated_at: new Date().toISOString(),
                      },
                      { onConflict: "company_id,jid" },
                    );
                  }
                }
              } catch { /* best-effort */ }
            }
            return new Response(JSON.stringify({ ok: true, event: eventName }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 1. Manejo de estados de conexión (connection.status, connection.qrcode, connection.paircode)
          if (eventName === "connection.status") {
            const rawStatus = String(data.status || data.state || "").toLowerCase();
            let newStatus = "connecting";
            if (rawStatus === "connected" || rawStatus === "open") {
              newStatus = "connected";
            } else if (rawStatus === "disconnected" || rawStatus === "logged_out" || rawStatus === "close") {
              newStatus = "disconnected";
            }

            const updates: Record<string, any> = {
              status: newStatus,
              updated_at: new Date().toISOString(),
              last_state_at: new Date().toISOString(),
            };
            const phoneStr = String(data.phoneNumber || data.phone || data.numero || "").replace(/\D/g, "");
            if (phoneStr) {
              updates.numero = phoneStr;
            }

            await supabaseAdmin
              .from("whatsapp_instances")
              .update(updates as any)
              .eq("id", inst.id);

            if (newStatus === "connected" && (inst.provider === "dapi" || inst.provider === "dapi_official")) {
              try {
                const { isGroupInstanceEnabledServer } = await import("@/lib/group-prefs.server");
                const { dapiSetIgnoreSettings } = await import("@/lib/dapi.server");
                const groupsEnabledHere = await isGroupInstanceEnabledServer(supabaseAdmin, inst.company_id, inst.id);
                await dapiSetIgnoreSettings(
                  sessionId || inst.instance_name,
                  {
                    ignoreGroups: !groupsEnabledHere,
                    ignoreStatus: true,
                  },
                  inst.instance_token,
                );
              } catch {
                // best-effort
              }
            }

            return new Response(JSON.stringify({ ok: true, event: "connection.status", status: newStatus }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 1b. Eventos de QR Code por Webhook [Solo API No Oficial]
          // Nota: whatsapp_instances no persiste qr_code en BD; el QR en vivo se consulta directo desde D-API.
          if (eventName === "connection.qrcode" || eventName === "connection.paircode") {
            return new Response(JSON.stringify({ ok: true, event: eventName }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 1c. Mensajes eliminados ("Apagar para todos") [Ambas en recepción]
          if (
            eventName === "message.deleted" ||
            eventName === "messages.delete" ||
            data.type === "revoked" ||
            data.message?.protocolMessage?.type === 0 ||
            data.message?.protocolMessage?.type === "REVOKE"
          ) {
            const revokedId = String(
              data.target_message_id ||
                data.deletedMessageId ||
                data.message?.protocolMessage?.key?.id ||
                data.id ||
                data.message_id ||
                "",
            ).trim();
            if (revokedId) {
              await supabaseAdmin
                .from("mensagens")
                .update({
                  deletado_em: new Date().toISOString(),
                  texto: "🚫 Mensagem apagada",
                  midia_url: null,
                  midia_tipo: null,
                } as any)
                .eq("company_id", inst.company_id)
                .eq("whatsapp_message_id", revokedId);
            }
            return new Response(JSON.stringify({ ok: true, event: "message.deleted" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 1d. Mensajes editados por el cliente o asesor [Solo API No Oficial]
          if (
            eventName === "message.edited" ||
            eventName === "messages.edited" ||
            data.type === "edited" ||
            Boolean(data.message?.editedMessage) ||
            data.message?.protocolMessage?.type === 14 ||
            data.message?.protocolMessage?.type === "MESSAGE_EDIT"
          ) {
            const editedId = String(
              data.target_message_id ||
                data.editedMessageId ||
                data.message?.editedMessage?.message?.protocolMessage?.key?.id ||
                data.message?.protocolMessage?.key?.id ||
                data.id ||
                "",
            ).trim();
            const newText = extractDapiText(
              data.message?.editedMessage?.message?.protocolMessage?.editedMessage ||
                data.message?.protocolMessage?.editedMessage ||
                data,
            );
            if (editedId && newText) {
              await supabaseAdmin
                .from("mensagens")
                .update({
                  texto: newText,
                  editado_em: new Date().toISOString(),
                } as any)
                .eq("company_id", inst.company_id)
                .eq("whatsapp_message_id", editedId);
            }
            return new Response(JSON.stringify({ ok: true, event: "message.edited" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 1e. Reacciones a mensajes (👍, ❤️, etc.) [Ambas: D-API, Baileys, Meta]
          const isReactionEvent =
            eventName === "message.reaction" ||
            eventName === "messages.reaction" ||
            eventName === "message.reactions" ||
            eventName === "messages.reactions" ||
            eventName === "reaction" ||
            eventName === "reactions" ||
            data.type === "reaction" ||
            data.type === "reaction_add" ||
            data.type === "reaction_remove" ||
            Boolean(data.reaction) ||
            Boolean(data.message?.reactionMessage) ||
            Boolean(data.reactionMessage);

          if (isReactionEvent) {
            const reactionObj = data.reaction || data.message?.reactionMessage || data.reactionMessage || data;
            const targetMsgId = String(
              data.target_message_id ||
                data.targetMessageId ||
                reactionObj.message_id ||
                reactionObj.messageId ||
                reactionObj.key?.id ||
                data.key?.id ||
                ""
            ).trim();

            const rawEmoji =
              reactionObj.emoji ??
              reactionObj.text ??
              data.reaction?.emoji ??
              data.reaction?.text ??
              data.emoji ??
              "";
            const emoji = String(rawEmoji || "").trim() || null;

            if (targetMsgId) {
              const targetClean = targetMsgId.replace(/^wamid\./i, "");
              const candidates = Array.from(new Set([targetMsgId, targetClean])).filter(Boolean);
              const { data: updatedByWaId, error: reactErr } = await supabaseAdmin
                .from("mensagens")
                .update({ reacao: emoji } as any)
                .eq("company_id", inst.company_id)
                .in("whatsapp_message_id", candidates)
                .select("id");

              if (reactErr) {
                console.warn("[dapi-webhook] reaction update by whatsapp_message_id error:", reactErr.message);
              }

              const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetMsgId);
              if ((!updatedByWaId || updatedByWaId.length === 0) && isUuid) {
                const { error: uuidReactErr } = await supabaseAdmin
                  .from("mensagens")
                  .update({ reacao: emoji } as any)
                  .eq("company_id", inst.company_id)
                  .eq("id", targetMsgId);
                if (uuidReactErr) {
                  console.warn("[dapi-webhook] reaction update by id error:", uuidReactErr.message);
                }
              }
            }

            return new Response(JSON.stringify({ ok: true, event: "message.reaction" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 2. Manejo de estados de entrega y lectura (message.delivered, message.read, message.status, messages.status)
          if (
            eventName === "message.delivered" ||
            eventName === "message.read" ||
            eventName === "message.status" ||
            eventName === "messages.status"
          ) {
            let status: "sent" | "delivered" | "read" | "failed" = "delivered";
            if (eventName === "message.read") {
              status = "read";
            } else if (eventName === "message.delivered") {
              status = "delivered";
            } else {
              const rawStatus = String(data.status || "").toLowerCase();
              if (rawStatus === "read" || rawStatus === "played") status = "read";
              else if (rawStatus === "delivered" || rawStatus === "received") status = "delivered";
              else if (rawStatus === "sent") status = "sent";
              else if (rawStatus === "failed" || rawStatus === "error") status = "failed";
            }

            const externalMessageId = String(data.message_id || data.id || body.traceId || "");
            if (externalMessageId) {
              await ingestMessagingEvent({
                provider: "dapi",
                externalConnectionId: sessionId,
                externalEventId: `dapi_status_${eventName}_${externalMessageId}_${status}`,
                raw: body,
              });
            }
            return new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          // 3. Manejo de mensajes (messages.received, messages.sent, history.message.*, coexistence.history)
          const isMsgEvent =
            eventName === "messages.received" ||
            eventName === "message.received" ||
            eventName === "messages.upsert" ||
            eventName === "message.upsert" ||
            eventName === "messages.sent" ||
            eventName === "message.sent" ||
            eventName === "messages.create" ||
            eventName === "message.create" ||
            eventName === "messages" ||
            eventName === "history.message.upsert" ||
            eventName === "history.message.received" ||
            eventName === "history.messages.sent" ||
            eventName === "coexistence.history" ||
            eventName === "history";
          if (isMsgEvent) {
            const rawMsgTs = data.messageTimestamp || data.timestamp || body.timestamp;
            const parsedNumTs =
              typeof rawMsgTs === "number"
                ? rawMsgTs
                : typeof rawMsgTs === "string" && /^\d+$/.test(rawMsgTs.trim())
                  ? Number(rawMsgTs.trim())
                  : NaN;
            const resolvedMsgMs = !isNaN(parsedNumTs) && parsedNumTs > 0
              ? (parsedNumTs < 10_000_000_000 ? parsedNumTs * 1000 : parsedNumTs)
              : (rawMsgTs && !isNaN(new Date(rawMsgTs).getTime()) ? new Date(rawMsgTs).getTime() : 0);
            const isHistoricalMsg =
              Boolean(data.isHistorySync || data.isHistory || data.is_history || body.isHistorySync) ||
              data.coexistence === "history" ||
              body.coexistence === "history" ||
              eventName.startsWith("history") ||
              eventName === "coexistence.history" ||
              (resolvedMsgMs > 0 && Date.now() - resolvedMsgMs > 15 * 60 * 1000);

            const fromMe =
              Boolean(data.fromMe ?? data.from_me ?? data.key?.fromMe) ||
              eventName === "messages.sent" ||
              eventName === "message.sent" ||
              eventName === "history.messages.sent" ||
              data.coexistence === "echo" ||
              data.origin?.type === "whatsapp_business_app";
            const senderPart = parseDapiParticipant(data.from || data.sender || data.key?.remoteJid || data.remoteJid, data);
            const recipientPart = parseDapiParticipant(data.to || data.recipient_id || data.recipient, data);

            const pickGroupJid = (...vals: any[]): string | null => {
              for (const v of vals) {
                if (typeof v === "string" && v.trim().endsWith("@g.us")) return v.trim();
              }
              return null;
            };
            const resolvedGroupJid = pickGroupJid(
              data.chat_id,
              data.chatId,
              data.groupId,
              data.group_id,
              data.key?.remoteJid,
              data.remoteJid,
              senderPart.jid,
              recipientPart.jid,
              data.from,
              data.to,
            );
            const isGroup = Boolean(data.is_group || data.isGroup || resolvedGroupJid);
            if (isGroup) {
              const { isGroupInstanceEnabledServer } = await import("@/lib/group-prefs.server");
              if (await isGroupInstanceEnabledServer(supabaseAdmin, inst.company_id, inst.id)) {
                const groupJid = resolvedGroupJid;
                if (groupJid) {
                  const groupMsgId = String(data.id || data.message_id || data.key?.id || deterministicEventId("grp", { g: groupJid, data }));
                  const groupDataType = resolveDapiMediaType(data);
                  const groupText = extractDapiText(data);

                  if (fromMe) {
                    const echoCheck = await isAutomatedOrExistingEcho({
                      companyId: inst.company_id,
                      phone: groupJid,
                      messageId: groupMsgId,
                      safeText: groupText,
                      mediaType: groupDataType,
                      instanceId: inst.id,
                    });
                    if (echoCheck.matched) {
                      if (echoCheck.rowId) {
                        await supabaseAdmin
                          .from("mensagens")
                          .update({
                            status_envio: "enviado",
                            ...(groupMsgId && !groupMsgId.startsWith("grp_") ? { whatsapp_message_id: groupMsgId } : {}),
                          } as any)
                          .eq("id", echoCheck.rowId);
                      }
                      return new Response(JSON.stringify({ ok: true, groupEcho: true }), {
                        status: 200,
                        headers: { "Content-Type": "application/json" },
                      });
                    }
                  }

                  let groupMediaUrl: string | null = data.media_url || data.media_data?.early_media_url || null;
                  let groupMime: string | null = data.media_data?.mimetype || data.mimetype || (groupDataType === "sticker" ? "image/webp" : null);
                  const groupFileName: string | null =
                    data.fileName ||
                    data.filename ||
                    data.media_data?.fileName ||
                    data.message?.documentMessage?.fileName ||
                    null;

                  if (["image", "audio", "video", "document", "sticker"].includes(groupDataType) && !groupMediaUrl) {
                    const rawMsg =
                      data.message?.imageMessage ||
                      data.message?.audioMessage ||
                      data.message?.pttMessage ||
                      data.message?.videoMessage ||
                      data.message?.documentMessage ||
                      data.message?.stickerMessage ||
                      {};
                    const downloaded = await dapiDownloadMedia(sessionId, groupMsgId, {
                      direct_path: data.direct_path || data.directPath || data.media_data?.direct_path || rawMsg.directPath || null,
                      media_key: data.media_key || data.mediaKey || data.media_data?.media_key || rawMsg.mediaKey || null,
                      mimetype: groupMime || rawMsg.mimetype || null,
                      url: data.url || data.media_data?.url || rawMsg.url || null,
                    }).catch(() => null);
                    if (downloaded?.base64) {
                      const rawB64 = String(downloaded.base64);
                      groupMime = downloaded.mimetype || groupMime || "application/octet-stream";
                      groupMediaUrl = rawB64.startsWith("data:") ? rawB64 : `data:${groupMime};base64,${rawB64}`;
                    } else if (downloaded?.media_url) {
                      groupMediaUrl = downloaded.media_url;
                    }
                  }

                  const { data: existingGroup } = await (supabaseAdmin as any)
                    .from("whatsapp_grupo")
                    .select("nome,foto_url,participantes")
                    .eq("company_id", inst.company_id)
                    .eq("jid", groupJid)
                    .maybeSingle();

                  const webhookGroupName = String(data.chatName || data.groupName || data.chat?.name || "").trim();
                  let resolvedGroupName =
                    (webhookGroupName && webhookGroupName !== groupJid ? webhookGroupName : null) ||
                    (existingGroup?.nome && existingGroup.nome !== groupJid ? existingGroup.nome : null);
                  let resolvedGroupFoto = existingGroup?.foto_url ?? null;
                  let resolvedParticipantes = existingGroup?.participantes ?? null;

                  if (!resolvedGroupName) {
                    const info = await dapiGetGroupInfo(sessionId, groupJid, inst.instance_token).catch(() => null);
                    if (info) {
                      const infoName = String(info.subject || info.name || "").trim();
                      if (infoName && infoName !== groupJid) resolvedGroupName = infoName;
                      const infoPic = String(info.profilePictureUrl || info.picture || "").trim();
                      if (infoPic) resolvedGroupFoto = infoPic;
                      if (Array.isArray(info.participants)) resolvedParticipantes = info.participants.length;
                    }
                  }

                  const nowIso = new Date().toISOString();
                  await (supabaseAdmin as any).from("whatsapp_grupo").upsert(
                    {
                      company_id: inst.company_id,
                      instance_id: inst.id,
                      jid: groupJid,
                      nome: resolvedGroupName || groupJid,
                      ...(resolvedGroupFoto ? { foto_url: resolvedGroupFoto } : {}),
                      ...(resolvedParticipantes !== null ? { participantes: resolvedParticipantes } : {}),
                      ultima_em: nowIso,
                      updated_at: nowIso,
                    },
                    { onConflict: "company_id,jid" },
                  );

                  const memberPart = parseDapiParticipant(
                    data.participant || data.key?.participant || data.author || data.sender || data.from,
                    data,
                  );
                  const participantSenderName = String(
                    data.pushName ||
                    data.from_name ||
                    memberPart.name ||
                    senderPart.name ||
                    memberPart.phone ||
                    senderPart.phone ||
                    "",
                  ).trim() || null;

                  const fallbackMediaText =
                    groupDataType === "image"
                      ? "📷 Foto"
                      : groupDataType === "video"
                        ? "🎥 Vídeo"
                        : groupDataType === "audio"
                          ? "🎤 Áudio"
                          : groupDataType === "sticker"
                            ? "Sticker"
                            : groupDataType === "document"
                              ? `📎 ${groupFileName || "Documento"}`
                              : "";

                  await (supabaseAdmin as any).from("mensagens").upsert(
                    {
                      company_id: inst.company_id,
                      user_id: fromMe ? null : inst.user_id,
                      instance_id: inst.id,
                      numero: groupJid,
                      grupo_jid: groupJid,
                      contato_nome: fromMe ? null : participantSenderName,
                      remetente_nome: fromMe ? "WhatsApp externo" : null,
                      direcao: fromMe ? "saida" : "entrada",
                      autor: fromMe ? "humano" : "contato",
                      texto: groupText || fallbackMediaText,
                      ...(groupDataType !== "text" ? { midia_tipo: groupDataType } : {}),
                      ...(groupMediaUrl ? { midia_url: groupMediaUrl } : {}),
                      ...(groupMime ? { midia_mime: groupMime } : {}),
                      ...(groupFileName ? { midia_nome: groupFileName } : {}),
                      provider: inst.provider || "dapi",
                      whatsapp_message_id: groupMsgId,
                      status_envio: fromMe ? "enviado" : "recebido",
                      created_at: nowIso,
                    },
                    { onConflict: "company_id,provider,whatsapp_message_id" },
                  );
                }
              }
              return new Response(JSON.stringify({ ok: true, groupProcessed: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }

            const messageId = String(data.id || data.message_id || data.key?.id || body.traceId || deterministicEventId("dapi", { s: sessionId, data }));
            const activeParticipant = fromMe ? recipientPart : senderPart;
            const phone = activeParticipant.phone;

            if (!phone) {
              return new Response(JSON.stringify({ ok: true, ignored: true, reason: "no_phone" }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }

            const contactName = String(
              data.from_name ||
              data.pushName ||
              senderPart.name ||
              recipientPart.name ||
              ""
            ).trim() || null;

            // Manejo de eco y mensajes salientes (fromMe === true / messages.sent)
            if (fromMe) {
              const text = extractDapiText(data);
              const outDataType = resolveDapiMediaType(data);
              const echoCheck = await isAutomatedOrExistingEcho({
                companyId: inst.company_id,
                phone,
                messageId,
                safeText: text,
                mediaType: outDataType,
                instanceId: inst.id,
              });

              if (echoCheck.matched) {
                if (echoCheck.rowId) {
                  await supabaseAdmin
                    .from("mensagens")
                    .update({
                      status_envio: "enviado",
                      ...(messageId && !messageId.startsWith("dapi_") ? { whatsapp_message_id: messageId } : {}),
                    } as any)
                    .eq("id", echoCheck.rowId);
                }
                return new Response(JSON.stringify({ ok: true, echo: true }), {
                  status: 200,
                  headers: { "Content-Type": "application/json" },
                });
              }

              // Mensaje saliente nuevo (enviado desde celular físico, API o script externo):
              // Procesar multimedia si está presente
              let mediaUrl: string | null = data.media_url || data.media_data?.early_media_url || null;
              let mimeType: string | null = data.media_data?.mimetype || data.mimetype || (outDataType === "sticker" ? "image/webp" : null);

              if (["image", "audio", "video", "document", "sticker"].includes(outDataType)) {
                if (!mediaUrl) {
                  const downloaded = await dapiDownloadMedia(sessionId, messageId, {
                    direct_path: data.direct_path || data.media_data?.direct_path || null,
                    media_key: data.media_key || data.media_data?.media_key || null,
                    mimetype: mimeType,
                    url: data.url || data.media_data?.url || null,
                  });
                  if (downloaded?.base64) {
                    const rawB64 = String(downloaded.base64);
                    mimeType = downloaded.mimetype || mimeType || "application/octet-stream";
                    mediaUrl = rawB64.startsWith("data:") ? rawB64 : `data:${mimeType};base64,${rawB64}`;
                  } else if (downloaded?.media_url) {
                    mediaUrl = downloaded.media_url;
                  }
                }
              }

              const echoContextInfo = extractDapiContextInfo(data);
              const enrichedBody = {
                ...body,
                isHistorySync: isHistoricalMsg,
                data: {
                  ...data,
                  fromMe: true,
                  id: messageId,
                  text,
                  message: typeof data.message === "object" && data.message !== null ? data.message : text,
                  raw_message: data.message,
                  contextInfo: echoContextInfo,
                  media_url: mediaUrl,
                  mimetype: mimeType,
                  isHistorySync: isHistoricalMsg,
                },
              };

              await ingestMessagingEvent({
                provider: "dapi",
                externalConnectionId: sessionId,
                externalEventId: `dapi_out_${messageId}`,
                raw: enrichedBody,
              });

              // Pausar IA para este contacto (Helpdesk handoff) únicamente en respuestas reales en vivo, nunca durante backfill histórico
              if (!isHistoricalMsg) {
                const nowIso = new Date().toISOString();
                try {
                  await (supabaseAdmin as any).from("contact_pause").upsert(
                    {
                      company_id: inst.company_id,
                      user_id: (inst as any).user_id ?? null,
                      numero: phone,
                      pausado: true,
                      pausado_por: "humano",
                      pausado_em: nowIso,
                    } as any,
                    { onConflict: "company_id,numero" },
                  );
                } catch { /* noop */ }
              }

              return new Response(JSON.stringify({ ok: true, processedOutgoing: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }

            // Prioridad Meta Oficial: si este número también tiene `dapi_official` conectado,
            // evitar ingesta duplicada y doble respuesta IA en chats 1-a-1 (los grupos @g.us siguen por QR).
            if (!isHistoricalMsg && (inst.provider || "dapi") === "dapi") {
              const officialSibling = await findConnectedOfficialSibling(supabaseAdmin, inst.company_id, inst);
              if (officialSibling) {
                console.log(
                  `[dapi-webhook] Skipping 1:1 inbound on QR (${inst.instance_name}) — handled by active Official Meta (${officialSibling.instance_name})`,
                );
                return new Response(
                  JSON.stringify({
                    ok: true,
                    skippedDuplicateViaOfficial: true,
                    officialInstance: officialSibling.instance_name,
                  }),
                  {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                  },
                );
              }
            }

            // Mensaje entrante del cliente (fromMe === false)
            const dataType = resolveDapiMediaType(data);
            let mediaUrl: string | null = data.media_url || null;
            let mimeType: string | null = data.media_data?.mimetype || data.mimetype || (dataType === "sticker" ? "image/webp" : null);
            let text = extractDapiText(data);

            if (["image", "audio", "video", "document", "sticker"].includes(dataType)) {
              // Si D-API no envió URL directa, descargamos el binario base64 pasando direct_path y media_key
              if (!mediaUrl) {
                const rawMsg =
                  data.message?.imageMessage ||
                  data.message?.audioMessage ||
                  data.message?.videoMessage ||
                  data.message?.documentMessage ||
                  data.message?.stickerMessage ||
                  {};
                const resolvedDirectPath =
                  data.direct_path ||
                  data.directPath ||
                  data.media_data?.direct_path ||
                  data.media_data?.directPath ||
                  rawMsg.directPath ||
                  rawMsg.direct_path ||
                  null;
                const resolvedMediaKey =
                  data.media_key ||
                  data.mediaKey ||
                  data.media_data?.media_key ||
                  data.media_data?.mediaKey ||
                  rawMsg.mediaKey ||
                  rawMsg.media_key ||
                  null;
                const resolvedMime =
                  data.media_data?.mimetype ||
                  data.mimetype ||
                  rawMsg.mimetype ||
                  mimeType ||
                  (dataType === "sticker" ? "image/webp" : dataType === "audio" ? "audio/ogg" : "application/octet-stream");

                const downloaded = await dapiDownloadMedia(sessionId, messageId, {
                  direct_path: resolvedDirectPath,
                  media_key: resolvedMediaKey,
                  mimetype: resolvedMime,
                  url: data.url || data.media_data?.url || rawMsg.url || null,
                });
                if (downloaded?.base64) {
                  const rawB64 = String(downloaded.base64);
                  mimeType = downloaded.mimetype || mimeType || "application/octet-stream";
                  mediaUrl = rawB64.startsWith("data:")
                    ? rawB64
                    : `data:${mimeType};base64,${rawB64}`;
                } else if (downloaded?.media_url) {
                  mediaUrl = downloaded.media_url;
                }
              }

              // Entendimiento de audio por IA (Whisper) — solo para mensajes nuevos en vivo con plugin ia-voz activo
              if (!isHistoricalMsg && dataType === "audio" && mediaUrl) {
                const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
                if (await capacidadeAtiva(supabaseAdmin as any, inst.company_id, "ia-voz")) {
                  const transcribed = await transcribeIncomingAudio(mediaUrl, mimeType);
                  if (transcribed) {
                    text = transcribed;
                  }
                }
              }

              // El análisis de imágenes ya no se ejecuta automáticamente en el webhook para evitar gasto de créditos innecesarios. Se analiza bajo demanda solo si la IA atiende o en análisis de leads.
            }

            // Preservar y elevar metadatos de anuncio (CTWA / referral / contextInfo)
            const contextInfo = extractDapiContextInfo(data);

            const externalAdReply =
              data.externalAdReply ||
              data.external_ad_reply ||
              contextInfo?.externalAdReply ||
              contextInfo?.external_ad_reply ||
              data.context_info?.external_ad_reply ||
              data.message?.extendedTextMessage?.contextInfo?.externalAdReply ||
              data.message?.extendedTextMessage?.contextInfo?.external_ad_reply ||
              null;

            const referral =
              data.referral ||
              data.message?.referral ||
              body.referral ||
              null;

            // Enriquecemos body.data con la URL o dataURI descargada y el texto transcrito/descrito
            // SIN destruir el objeto data.message original ni los metadatos de anuncio CTWA.
            const enrichedBody = {
              ...body,
              isHistorySync: isHistoricalMsg,
              data: {
                ...data,
                id: messageId,
                type: dataType === "text" && String(data?.type || "").toLowerCase() === "unsupported" ? "unsupported" : dataType,
                raw_type: data?.type ?? null,
                text,
                message: typeof data.message === "object" && data.message !== null ? data.message : text,
                raw_message: data.message,
                contextInfo,
                externalAdReply,
                referral,
                media_url: mediaUrl,
                mimetype: mimeType,
                isHistorySync: isHistoricalMsg,
              },
            };

            await ingestMessagingEvent({
              provider: "dapi",
              externalConnectionId: sessionId,
              externalEventId: `dapi_msg_${messageId}`,
              raw: enrichedBody,
            });

            return new Response(JSON.stringify({ ok: true, processed: true }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          return new Response(JSON.stringify({ ok: true, unhandledEvent: eventName }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (err: any) {
          console.error("[dapi-webhook] Fatal error:", err);
          return new Response(JSON.stringify({ error: "Internal server error" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
