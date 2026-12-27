import type {
  DeliveryStatus,
  IncomingMessageEvent,
  MessageAttachment,
  MessageKind,
  MessageStatusEvent,
  MessagingProvider,
  NormalizedMessagingEvent,
} from "@/lib/messaging/contracts";

function isoFromUnix(ts?: string | number | null): string {
  const n = Number(ts);
  if (Number.isFinite(n) && n > 0) {
    return new Date(n > 1e12 ? n : n * 1000).toISOString();
  }
  return new Date().toISOString();
}

function mapStatus(s?: string | null): DeliveryStatus {
  const v = String(s || "").toLowerCase();
  if (v === "delivered") return "delivered";
  if (v === "read") return "read";
  if (v === "failed") return "failed";
  if (v === "sent") return "sent";
  return "queued";
}

function extractMsgBody(msg: any): { kind: MessageKind; text: string; attachments: MessageAttachment[] } {
  const t = String(msg?.type || "text").toLowerCase();
  if (t === "text") return { kind: "text", text: String(msg?.text?.body ?? ""), attachments: [] };
  if (t === "button") return { kind: "text", text: String(msg?.button?.text ?? msg?.button?.payload ?? ""), attachments: [] };
  if (t === "interactive") {
    const txt = msg?.interactive?.button_reply?.title ?? msg?.interactive?.list_reply?.title ?? "";
    return { kind: "text", text: String(txt), attachments: [] };
  }
  if (t === "edit") {
    return {
      kind: "text",
      text: String(msg?.edit?.message?.text?.body ?? msg?.text?.body ?? "[Mensagem editada]"),
      attachments: [],
    };
  }
  if (t === "revoke") return { kind: "text", text: "[Mensagem apagada]", attachments: [] };
  if (t === "media_placeholder") {
    return { kind: "unknown", text: "[Mídia antiga não sincronizada (>14 dias)]", attachments: [] };
  }
  if (t === "location") {
    const loc = msg?.location ?? {};
    const label = [loc.name, loc.address].filter(Boolean).join(" — ");
    return { kind: "location", text: label || `Localização: ${loc.latitude}, ${loc.longitude}`, attachments: [] };
  }
  if (t === "image" || t === "video" || t === "audio" || t === "document" || t === "sticker") {
    const media = msg?.[t] ?? {};
    const kind = t as Exclude<MessageKind, "text">;
    const attachments: MessageAttachment[] = media?.id
      ? [{ kind, externalId: String(media.id), mimeType: media.mime_type ?? null, fileName: media.filename ?? null }]
      : [];
    return { kind, text: String(media.caption ?? ""), attachments };
  }
  return { kind: "unknown", text: "", attachments: [] };
}

export const metaWhatsAppProvider: MessagingProvider = {
  id: "oficial_meta",

  async sendText() {
    throw new Error("Use waSendText via wa-dispatch.server.ts para oficial_meta");
  },
  async sendMedia() {
    throw new Error("Use waSendMedia via wa-dispatch.server.ts para oficial_meta");
  },
  async sendTemplate() {
    throw new Error("Use waSendTemplate via wa-dispatch.server.ts para oficial_meta");
  },

  async normalizeEvent(raw: unknown): Promise<NormalizedMessagingEvent[]> {
    const change: any = raw ?? {};
    const field = String(change?.field || "");
    const value = change?.value ?? change;
    const phoneNumberId = String(value?.metadata?.phone_number_id ?? "");
    const out: NormalizedMessagingEvent[] = [];

    if (field === "messages" || Array.isArray(value?.messages) || Array.isArray(value?.statuses)) {
      const contactsByWaId = new Map<string, string>();
      for (const c of value?.contacts ?? []) {
        const key = String(c?.wa_id || c?.user_id || "");
        if (key && c?.profile?.name) contactsByWaId.set(key, String(c.profile.name));
      }

      for (const m of value?.messages ?? []) {
        const msgType = String(m?.type || "").toLowerCase();
        // reaction / edit / revoke mutan el mensaje original en sitio (no crean burbuja nueva)
        if (msgType === "reaction" || msgType === "edit" || msgType === "revoke") continue;
        const phone = String(m?.from || m?.from_user_id || "").trim();
        const extId = String(m?.id || "");
        if (!phone || !extId) continue;
        const { kind, text, attachments } = extractMsgBody(m);
        const ev: IncomingMessageEvent = {
          type: "message",
          provider: "oficial_meta",
          connectionExternalId: phoneNumberId,
          externalMessageId: extId,
          phone,
          contactName: contactsByWaId.get(phone) ?? null,
          direction: "incoming",
          author: "contact",
          kind,
          text,
          occurredAt: isoFromUnix(m?.timestamp),
          replyToExternalMessageId: m?.context?.id ? String(m.context.id) : null,
          attachments,
          isHistorySync: false,
          raw: m,
        };
        out.push(ev);
      }

      for (const s of value?.statuses ?? []) {
        const extId = String(s?.id || "");
        if (!extId) continue;
        const ev: MessageStatusEvent = {
          type: "status",
          provider: "oficial_meta",
          connectionExternalId: phoneNumberId,
          externalMessageId: extId,
          status: mapStatus(s?.status),
          occurredAt: isoFromUnix(s?.timestamp),
          phone: s?.recipient_id ? String(s.recipient_id) : null,
          errorCode: s?.errors?.[0]?.code ? String(s.errors[0].code) : null,
          errorMessage: s?.errors?.[0]?.title || s?.errors?.[0]?.message || null,
          raw: s,
        };
        out.push(ev);
      }
    }

    if (field === "smb_message_echoes" && Array.isArray(value?.message_echoes)) {
      for (const m of value.message_echoes) {
        const msgType = String(m?.type || "").toLowerCase();
        if (msgType === "reaction" || msgType === "edit" || msgType === "revoke") continue;
        const phone = String(m?.to || m?.to_user_id || "").trim();
        const extId = String(m?.id || "");
        if (!phone || !extId) continue;
        const { kind, text, attachments } = extractMsgBody(m);
        out.push({
          type: "message",
          provider: "oficial_meta",
          connectionExternalId: phoneNumberId,
          externalMessageId: extId,
          phone,
          contactName: null,
          direction: "outgoing",
          author: "phone",
          kind,
          text,
          occurredAt: isoFromUnix(m?.timestamp),
          replyToExternalMessageId: m?.context?.id ? String(m.context.id) : null,
          attachments,
          isHistorySync: false,
          raw: m,
        });
      }
    }

    if (field === "history" && Array.isArray(value?.history)) {
      const bizPhone = String(value?.metadata?.display_phone_number || "").replace(/\D/g, "");
      for (const block of value.history) {
        for (const thread of block?.threads ?? []) {
          const threadPhone = String(thread?.id || thread?.user_id || "").trim();
          for (const m of thread?.messages ?? []) {
            if (String(m?.type || "").toLowerCase() === "reaction") continue;
            const fromClean = String(m?.from || m?.from_user_id || "").replace(/\D/g, "");
            const isOutgoing = Boolean(bizPhone && fromClean === bizPhone) || Boolean(m?.to && !m?.from);
            const phone =
              threadPhone ||
              String(isOutgoing ? m?.to || m?.to_user_id : m?.from || m?.from_user_id || "").trim();
            const extId = String(m?.id || "");
            if (!phone || !extId) continue;
            const { kind, text, attachments } = extractMsgBody(m);
            out.push({
              type: "message",
              provider: "oficial_meta",
              connectionExternalId: phoneNumberId,
              externalMessageId: extId,
              phone,
              contactName: null,
              direction: isOutgoing ? "outgoing" : "incoming",
              author: isOutgoing ? "phone" : "contact",
              kind,
              text,
              occurredAt: isoFromUnix(m?.timestamp),
              replyToExternalMessageId: m?.context?.id ? String(m.context.id) : null,
              attachments,
              isHistorySync: true,
              raw: m,
            });
          }
        }
      }
    }

    return out;
  },
};
