import type {
  MessagingProvider,
  NormalizedMessagingEvent,
  SendMediaInput,
  SendResult,
  SendTemplateInput,
  SendTextInput,
} from "@/lib/messaging/contracts";
import {
  dapiSendText,
  dapiSendMedia,
  dapiSendTemplate,
} from "@/lib/dapi.server";
import { formatLocationMessageText } from "@/lib/location-format";

function sent(messageId: string, raw?: unknown): SendResult {
  if (!messageId) throw new Error("D-API no devolvió identificador de mensaje.");
  return {
    provider: "dapi",
    externalMessageId: messageId,
    status: "sent",
    raw,
  };
}

function parseParticipant(participant: any, rawData?: any): { jid: string; phone: string; name: string | null } {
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
    const jid = String(participant.jid || participant.id || participant.phone || participant.number || participant.remoteJid || "").trim();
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

function extractText(data: any): string {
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

  // 3. Respuestas a Listas y Botones Interactivos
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
    const btnText = String(reply.title || reply.text || reply.id || reply.selected_button_id || "").trim();
    if (btnText) return btnText;
    if (data.interactive?.nfm_reply?.body) return String(data.interactive.nfm_reply.body).trim();
  }

  if (data.type === "order" && data.order) {
    const itemCount = Array.isArray(data.order.product_items) ? data.order.product_items.length : 0;
    const orderText = String(data.order.text || "").trim();
    return orderText || (itemCount > 0 ? `🛒 Pedido (${itemCount})` : "🛒 Pedido");
  }

  // 4. Texto estándar y subtítulos multimedia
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

export const dapiProvider: MessagingProvider = {
  id: "dapi",

  async sendText(input: SendTextInput): Promise<SendResult> {
    const res = await dapiSendText(
      input.connectionExternalId,
      input.to,
      input.text,
      input.replyToExternalMessageId,
    );
    return sent(res.id, res.raw);
  },

  async sendMedia(input: SendMediaInput): Promise<SendResult> {
    const res = await dapiSendMedia(input.connectionExternalId, input.to, {
      url: input.mediaUrl,
      type: input.kind === "audio" ? "audio" : input.kind === "image" ? "image" : input.kind === "video" ? "video" : "document",
      caption: input.caption || undefined,
      fileName: input.fileName || undefined,
      mime: input.mimeType || undefined,
      ptt: input.kind === "audio",
    });
    return sent(res.id, res.raw);
  },

  async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
    const res = await dapiSendTemplate(input.connectionExternalId, input.to, {
      name: input.name,
      language: input.language,
      components: input.components,
    });
    return sent(res.id, res.raw);
  },

  async normalizeEvent(raw: unknown): Promise<NormalizedMessagingEvent[]> {
    const body = raw as any;
    if (!body || !body.event) return [];

    const eventName = String(body.event);
    const sessionId = String(body.sessionId || body.session || "");
    const data = body.data || {};
    const externalMessageId = String(data.id || data.message_id || body.traceId || "");

    // Eventos de estado de entrega / lectura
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

      const target = parseParticipant(data.to || data.from || data.recipient, data);

      return [
        {
          type: "status",
          provider: "dapi",
          connectionExternalId: sessionId,
          externalMessageId: String(data.message_id || data.id || externalMessageId),
          status,
          occurredAt: body.timestamp || new Date().toISOString(),
          phone: target.phone,
          raw: body,
        },
      ];
    }

    // Eventos de mensajes entrantes y salientes
    const isMsgEv =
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
      if (isMsgEv) {
      const fromMe =
        Boolean(data.fromMe ?? data.from_me ?? data.key?.fromMe) ||
        eventName === "messages.sent" ||
        eventName === "message.sent" ||
        eventName === "history.messages.sent" ||
        data.coexistence === "echo" ||
        data.origin?.type === "whatsapp_business_app";
      const senderPart = parseParticipant(data.from || data.sender || data.key?.remoteJid || data.remoteJid, data);
      const recipientPart = parseParticipant(data.to || data.recipient_id || data.recipient, data);

      const isGroup = Boolean(
        data.is_group ||
        data.isGroup ||
        (senderPart.jid && senderPart.jid.endsWith("@g.us")) ||
        (recipientPart.jid && recipientPart.jid.endsWith("@g.us")) ||
        (typeof data.from === "string" && data.from.endsWith("@g.us")) ||
        (data.chat_id && String(data.chat_id).endsWith("@g.us"))
      );
      if (isGroup) return [];

      const activePart = fromMe ? recipientPart : senderPart;
      const phone = activePart.phone;
      if (!phone) return [];

      const contactName = fromMe
        ? String(data.to_name || data.chatName || recipientPart.name || "").trim() || null
        : String(
            data.from_name ||
            data.pushName ||
            senderPart.name ||
            recipientPart.name ||
            ""
          ).trim() || null;

      let kind: any = "text";
      const attachments: any[] = [];
      const dataType = resolveDapiMediaType(data);

      if (["image", "audio", "video", "document", "sticker"].includes(dataType)) {
        const attachmentKind = dataType === "sticker" ? "sticker" : dataType;
        kind = attachmentKind;
        attachments.push({
          kind: attachmentKind,
          externalId: externalMessageId,
          providerUrl: data.media_url || data.media_data?.early_media_url || null,
          mimeType: data.media_data?.mimetype || data.mimetype || (dataType === "sticker" ? "image/webp" : null),
          fileName: data.media_data?.filename || data.filename || (dataType === "sticker" ? "sticker.webp" : null),
        });
      }

      let text = extractText(data);
      if (!text && (data.type === "media_placeholder" || data.media_placeholder)) {
        text = "[Mídia do histórico]";
      }

      const rawTs = data.messageTimestamp || data.timestamp || body.timestamp;
      const numTs = typeof rawTs === "number" ? rawTs : (typeof rawTs === "string" && /^\d+$/.test(rawTs.trim()) ? Number(rawTs.trim()) : NaN);
      const occurredAtDate = !isNaN(numTs) && numTs > 0
        ? new Date(numTs < 10_000_000_000 ? numTs * 1000 : numTs)
        : (rawTs && !isNaN(new Date(rawTs).getTime()) ? new Date(rawTs) : new Date());
      const safeOccurredAt = occurredAtDate.toISOString();

      const isHistorySync =
        Boolean(data.isHistorySync || data.isHistory || data.is_history || body.isHistorySync) ||
        data.coexistence === "history" ||
        body.coexistence === "history" ||
        eventName.startsWith("history") ||
        eventName === "coexistence.history" ||
        Date.now() - occurredAtDate.getTime() > 15 * 60 * 1000;

      const anyContextInfo =
        data.contextInfo ||
        data.context_info ||
        data.message?.contextInfo ||
        data.message?.extendedTextMessage?.contextInfo ||
        data.message?.imageMessage?.contextInfo ||
        data.message?.videoMessage?.contextInfo ||
        data.message?.audioMessage?.contextInfo ||
        data.message?.documentMessage?.contextInfo ||
        data.message?.stickerMessage?.contextInfo ||
        data.message?.locationMessage?.contextInfo ||
        data.raw_message?.contextInfo ||
        data.raw_message?.extendedTextMessage?.contextInfo ||
        data.raw_message?.imageMessage?.contextInfo ||
        data.raw_message?.videoMessage?.contextInfo ||
        data.raw_message?.audioMessage?.contextInfo ||
        data.raw_message?.documentMessage?.contextInfo ||
        null;

      return [
        {
          type: "message",
          provider: "dapi",
          connectionExternalId: sessionId,
          externalMessageId,
          phone,
          contactName,
          direction: fromMe ? "outgoing" : "incoming",
          author: fromMe ? "phone" : "contact",
          kind,
          text,
          occurredAt: safeOccurredAt,
          isHistorySync,
          replyToExternalMessageId:
            data.quotedMessageId ||
            data.quoted_message_id ||
            data.replyToId ||
            data.reply_to?.id ||
            data.context?.id ||
            data.context?.message_id ||
            data.context_info?.quoted_message_id ||
            data.context_info?.stanza_id ||
            anyContextInfo?.quoted_message_id ||
            anyContextInfo?.quotedMessageId ||
            anyContextInfo?.message_id ||
            anyContextInfo?.stanzaId ||
            anyContextInfo?.stanza_id ||
            data.quotedMessage?.id ||
            null,
          attachments,
          raw: body,
        },
      ];
    }

    return [];
  },
};
