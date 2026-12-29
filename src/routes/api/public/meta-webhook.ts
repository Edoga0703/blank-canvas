import { createFileRoute } from "@tanstack/react-router";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

function clean(value?: string | null) {
  return value?.normalize("NFKC").trim().replace(/^Bearer\s+/i, "").replace(/^['"]|['"]$/g, "").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "") ?? "";
}

function validSignature(raw: Buffer, signature: string, secrets: string[]) {
  const received = clean(signature).replace(/^sha256=/i, "").toLowerCase();
  if (!received || !/^[a-f0-9]{64}$/.test(received)) return false;
  return secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(raw).digest("hex");
    const a = Buffer.from(received, "hex");
    const b = Buffer.from(expected, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

function eventId(_payload: any, raw: string) {
  // O hash do corpo representa uma entrega concreta. IDs de nível superior da
  // Meta podem ser o ID da Página e se repetir entre webhooks diferentes.
  return `meta:${createHash("sha256").update(raw).digest("hex")}`;
}

function textFor(value: any) {
  const candidate =
    typeof value?.message?.text === "string"
      ? value.message.text
      : typeof value?.message === "string"
      ? value.message
      : typeof value?.text === "string"
      ? value.text
      : typeof value?.postback?.title === "string"
      ? value.postback.title
      : typeof value?.postback?.payload === "string"
      ? value.postback.payload
      : "";
  return candidate.trim();
}

function attachmentFor(value: any) {
  return value?.message?.attachments?.[0] ?? value?.attachments?.data?.[0] ?? value?.attachments?.[0] ?? null;
}

function reactionFor(value: any) {
  const reaction = value?.message?.reaction ?? value?.reaction ?? null;
  return reaction && typeof reaction === "object" ? reaction : null;
}

function statusEvents(value: any) {
  const result: Array<{ id: string; status: string; occurredAt?: number }> = [];
  for (const id of value?.delivery?.mids ?? []) result.push({ id: String(id), status: "delivered", occurredAt: value?.delivery?.watermark ?? value?.timestamp });
  if (value?.message_id) result.push({ id: String(value.message_id), status: String(value.status ?? "updated"), occurredAt: value?.timestamp });
  return result;
}

function compactText(value: unknown, max = 180) {
  // Guarda de tipo: un objeto no debe convertirse en "[object Object]".
  const raw =
    typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value)
    : typeof (value as any)?.text === "string" ? (value as any).text
    : typeof (value as any)?.message === "string" ? (value as any).message
    : typeof (value as any)?.caption === "string" ? (value as any).caption
    : "";
  const text = raw.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function contentLink(instanceName: string, postId?: string | null) {
  const params = new URLSearchParams({ channel: instanceName });
  if (postId) params.set("post", postId);
  return `/app/conteudo?${params.toString()}`;
}

async function pushMetaNotification(admin: any, input: {
  companyId: string;
  tipo: "comentario_meta" | "mencion_meta" | "reacao_meta";
  titulo: string;
  descricao: string;
  link: string;
  refId: string;
}) {
  const { data: existing, error: lookupError } = await admin.from("notificacao").select("id")
    .eq("company_id", input.companyId).eq("tipo", input.tipo).eq("ref_id", input.refId).limit(1).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing?.id) return;
  const { error } = await admin.rpc("push_notificacao", {
    _company_id: input.companyId,
    _tipo: input.tipo,
    _titulo: input.titulo,
    _descricao: input.descricao,
    _link: input.link,
    _ref_id: input.refId,
  });
  if (error) throw error;
}

export const Route = createFileRoute("/api/public/meta-webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const { getMetaWebhookVerifyToken } = await import("@/lib/meta-config.server");
        const { safeTokenEqual } = await import("@/lib/public-security.server");
        const expected = clean(await getMetaWebhookVerifyToken());
        if (url.searchParams.get("hub.mode") === "subscribe" && expected && safeTokenEqual(clean(url.searchParams.get("hub.verify_token")), expected)) {
          return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
        }
        return new Response("Forbidden", { status: 403 });
      },

      POST: async ({ request }) => {
        const MAX_META_WEBHOOK_BYTES = 5 * 1024 * 1024;
        const contentLength = Number(request.headers.get("content-length") ?? 0);
        if (contentLength > MAX_META_WEBHOOK_BYTES) {
          return new Response("Payload too large", { status: 413 });
        }
        const rawBuf = Buffer.from(await request.arrayBuffer());
        if (rawBuf.byteLength > MAX_META_WEBHOOK_BYTES) {
          return new Response("Payload too large", { status: 413 });
        }
        const raw = rawBuf.toString("utf8");
        const { getMetaAppSecrets, isMetaAllowUnsigned } = await import("@/lib/meta-config.server");
        const secrets = (await getMetaAppSecrets()).map(clean).filter(Boolean);
        const allowUnsigned = await isMetaAllowUnsigned();
        if (!allowUnsigned && (!secrets.length || !validSignature(rawBuf, request.headers.get("x-hub-signature-256") ?? "", secrets))) {
          console.warn("[meta-webhook] chamada rejeitada: assinatura ausente ou inválida");
          return new Response("Invalid signature", { status: 401 });
        }

        let payload: any;
        try { payload = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
        const object = String(payload?.object ?? "page");
        const channel = object === "instagram" ? "instagram" : "messenger";
        const receivedEventId = eventId(payload, raw);

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const eventProvider = `meta_${channel}`;
          const { data: previous } = await (supabaseAdmin as any).from("messaging_inbox_events")
            .select("id,status,received_at")
            .eq("provider", eventProvider)
            .eq("external_event_id", receivedEventId)
            .maybeSingle();
          if (previous?.status === "processed" || previous?.status === "ignored") {
            return new Response("duplicate", { status: 200 });
          }
          const IN_FLIGHT_LEASE_MS = 60_000;
          const nowIso = new Date().toISOString();
          const staleIso = new Date(Date.now() - IN_FLIGHT_LEASE_MS).toISOString();
          const inboxPayload: any = { external_event_id: receivedEventId, provider: eventProvider, raw_payload: payload, status: "received", received_at: nowIso, processed_at: null, error_message: null };
          if (previous?.id) {
            const prevMs = previous.received_at ? Date.parse(previous.received_at) : 0;
            if (previous.status === "received" && prevMs > 0 && Date.now() - prevMs < IN_FLIGHT_LEASE_MS) {
              return new Response("duplicate", { status: 200 });
            }
            const { data: reclaimed, error: inboxUpdateError } = await (supabaseAdmin as any)
              .from("messaging_inbox_events")
              .update(inboxPayload)
              .eq("id", previous.id)
              .or(`status.eq.failed,and(status.eq.received,received_at.lt.${staleIso}),and(status.eq.received,received_at.is.null)`)
              .select("id")
              .maybeSingle();
            if (inboxUpdateError) throw new Error(`Falha ao reabrir evento Meta: ${inboxUpdateError.message}`);
            if (!reclaimed) return new Response("duplicate", { status: 200 });
          } else {
            const { error: inboxInsertError } = await (supabaseAdmin as any)
              .from("messaging_inbox_events")
              .insert(inboxPayload);
            if (inboxInsertError) {
              // Uma entrega simultânea já assumiu este mesmo corpo. O worker
              // vencedor continuará o processamento; este pode confirmar o
              // recebimento sem disparar CRM, notificações ou IA em duplicidade.
              if (inboxInsertError.code === "23505") return new Response("duplicate", { status: 200 });
              throw new Error(`Falha ao registrar evento Meta: ${inboxInsertError.message}`);
            }
          }

          const webhookStartedAt = Date.now();
          const META_WEBHOOK_BUDGET_MS = 14_000;
          const publicOrigin = (process.env["PUBLIC_APP_URL"] || process.env["APP_URL"] || new URL(request.url).origin).replace(/\/+$/, "");
          let normalizedCount = 0;
          let companyId: string | null = null;
          const unmatchedIds = new Set<string>();

          const entries = Array.isArray(payload?.entry)
            ? payload.entry
            : payload?.sample
            ? [
                {
                  id: String(payload.sample.value?.recipient?.id ?? "0"),
                  messaging: [payload.sample.value],
                },
              ]
            : [];

          for (const entry of entries) {
            if (Date.now() - webhookStartedAt > META_WEBHOOK_BUDGET_MS) {
              console.warn("[meta-webhook] Time budget reached; stopping early to avoid Worker timeout");
              break;
            }
            const messaging = [...(entry?.messaging ?? []), ...(entry?.standby ?? [])].map((ev: any) => ({ ev, field: "messaging", value: ev }));
            const changes = (entry?.changes ?? []).map((change: any) => ({ ev: change, field: String(change?.field ?? "change"), value: change?.value ?? {} }));
            for (const item of [...messaging, ...changes]) {
              if (Date.now() - webhookStartedAt > META_WEBHOOK_BUDGET_MS) break;
              const ev = item.ev;
              const value = item.value ?? {};
              const isEcho = ev?.message?.is_echo === true;
              const pageId = String((isEcho ? ev?.sender?.id : ev?.recipient?.id) ?? entry?.id ?? value?.page_id ?? "");
              const field = item.field;

              const statuses = field === "messaging" ? statusEvents(ev) : [];
              const readWatermark = Number(ev?.read?.watermark ?? 0);
              if (/delivery|read|message_deliveries|message_reads|message_status/i.test(field) || statuses.length || readWatermark) {
                const { data: statusRows } = await (supabaseAdmin as any).from("whatsapp_instances")
                  .select("company_id,provider,status")
                  .eq("phone_number_id", pageId)
                  .like("provider", "meta%")
                  .neq("status", "disconnected")
                  .order("updated_at", { ascending: false })
                  .limit(5);
                const statusInst =
                  (statusRows ?? []).find((row: any) => row.provider === eventProvider && row.status === "connected") ??
                  (statusRows ?? []).find((row: any) => row.provider === eventProvider) ??
                  (statusRows ?? []).find((row: any) => row.status === "connected") ??
                  (statusRows ?? [])[0] ??
                  null;
                if (statusInst?.company_id) {
                  companyId = statusInst.company_id;
                  const { applyMetaMessageStatus, applyMetaReadWatermark } = await import("@/lib/meta-message-status.server");
                  for (const status of statuses) {
                    const timestamp = Number(status.occurredAt ?? 0);
                    const occurredAt = timestamp ? new Date(timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp).toISOString() : new Date().toISOString();
                    if (["sent", "delivered", "read", "failed"].includes(status.status)) {
                      await applyMetaMessageStatus(supabaseAdmin, {
                        companyId: statusInst.company_id,
                        provider: statusInst.provider,
                        externalMessageId: status.id,
                        status: status.status as "sent" | "delivered" | "read" | "failed",
                        occurredAt,
                        rawPayload: ev,
                      });
                    }
                  }
                  const readerId = String(ev?.sender?.id ?? "");
                  if (readWatermark && readerId) {
                    await applyMetaReadWatermark(supabaseAdmin, {
                      companyId: statusInst.company_id,
                      provider: statusInst.provider,
                      contactId: readerId,
                      watermark: readWatermark,
                      rawPayload: ev,
                    });
                  }
                }
                if (field !== "messaging" || !ev?.message) continue;
              }

              // Lead Ads pode chegar no mesmo callback da Página. O endpoint dedicado
              // continua disponível, mas não deixamos o lead depender dessa separação.
              if (field === "leadgen") {
                const leadId = String(value?.leadgen_id ?? "");
                const formId = value?.form_id ? String(value.form_id) : undefined;
                if (leadId && pageId) {
                  const { fetchAndProcessMetaLead } = await import("@/lib/meta-leads.server");
                  const leadResult = await fetchAndProcessMetaLead(supabaseAdmin, pageId, leadId, formId);
                  if (leadResult?.ok) normalizedCount += 1;
                }
                continue;
              }

              // Messenger/Instagram podem entregar uma reação como uma
              // alteração da mensagem original. Atualizamos a reação local
              // sem abrir uma nova conversa nem chamar a IA.
              const reaction = field === "messaging" ? reactionFor(ev) : reactionFor(value);
              if (reaction) {
                const targetMessageId = String(reaction?.mid ?? reaction?.message_id ?? reaction?.messageId ?? "");
                const reactionAction = String(reaction?.action ?? "react").toLowerCase();
                const emoji = reactionAction === "unreact" || reactionAction === "remove" ? null : String(reaction?.emoji ?? "").trim() || null;
                const reactionPageId = pageId;
                if (targetMessageId && reactionPageId) {
                  const { data: reactionRows } = await (supabaseAdmin as any)
                    .from("whatsapp_instances")
                    .select("company_id,provider,status")
                    .eq("phone_number_id", reactionPageId)
                    .like("provider", "meta%")
                    .neq("status", "disconnected")
                    .order("updated_at", { ascending: false })
                    .limit(5);
                  const reactionInst =
                    (reactionRows ?? []).find((r: any) => r.provider === eventProvider && r.status === "connected") ??
                    (reactionRows ?? []).find((r: any) => r.provider === eventProvider) ??
                    (reactionRows ?? []).find((r: any) => r.status === "connected") ??
                    (reactionRows ?? [])[0] ??
                    null;
                  if (reactionInst?.company_id) {
                    companyId = reactionInst.company_id;
                    await (supabaseAdmin as any)
                      .from("mensagens")
                      .update({ reacao: emoji })
                      .eq("company_id", reactionInst.company_id)
                      .eq("whatsapp_message_id", targetMessageId);
                    if (emoji) {
                      const senderId = String(ev?.sender?.id ?? value?.from?.id ?? value?.sender_id ?? "");
                      await pushMetaNotification(supabaseAdmin, {
                        companyId: reactionInst.company_id,
                        tipo: "reacao_meta",
                        titulo: "Nova reação em uma mensagem",
                        descricao: `${emoji} recebido${senderId ? ` do contato ${senderId}` : ""}.`,
                        link: "/app/conversas",
                        refId: `meta:message-reaction:${targetMessageId}:${senderId}:${emoji}:${receivedEventId}`,
                      });
                    }
                    normalizedCount += 1;
                  }
                }
                continue;
              }

              // Likes e reações em publicações geram aviso, mas não abrem conversa nem chamam a IA.
              const itemKind = String(value?.item ?? "").toLowerCase();
              const contentReaction = field !== "messaging" && (
                /reaction|like/i.test(field) || /reaction|like/.test(itemKind) || Boolean(value?.reaction_type)
              );
              if (contentReaction) {
                const action = String(value?.verb ?? value?.action ?? "add").toLowerCase();
                const { data: contentReactionRows } = await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .select("company_id,instance_name,provider,status")
                  .eq("phone_number_id", pageId)
                  .like("provider", "meta%")
                  .neq("status", "disconnected")
                  .order("updated_at", { ascending: false })
                  .limit(5);
                const reactionInst =
                  (contentReactionRows ?? []).find((r: any) => r.provider === eventProvider && r.status === "connected") ??
                  (contentReactionRows ?? []).find((r: any) => r.provider === eventProvider) ??
                  (contentReactionRows ?? []).find((r: any) => r.status === "connected") ??
                  (contentReactionRows ?? [])[0] ??
                  null;
                if (reactionInst?.company_id) {
                  companyId = reactionInst.company_id;
                  if (!/remove|delete|unlike|unreact/.test(action)) {
                    const postId = String(value?.post_id ?? value?.media?.id ?? value?.media_id ?? value?.parent_id ?? "");
                    const actor = compactText(value?.sender_name ?? value?.from?.name ?? value?.from?.username ?? "Alguém", 80);
                    const reactionName = compactText(value?.reaction_type ?? value?.reaction ?? "curtida", 40).toLowerCase();
                    const actorId = String(value?.sender_id ?? value?.from?.id ?? "");
                    await pushMetaNotification(supabaseAdmin, {
                      companyId: reactionInst.company_id,
                      tipo: "reacao_meta",
                      titulo: "Nova interação na publicação",
                      descricao: `${actor} enviou ${reactionName}.`,
                      link: contentLink(String(reactionInst.instance_name), postId),
                      refId: `meta:content-reaction:${postId || pageId}:${actorId}:${reactionName}:${receivedEventId}`,
                    });
                    normalizedCount += 1;
                  }
                }
                continue;
              }

              const senderId = String(ev?.sender?.id ?? value?.from?.id ?? value?.sender_id ?? value?.commenter_id ?? "");
              const isMention = /mention|tag/i.test(field) || (field === "feed" && /mention|tag/i.test(String(value?.item ?? "")));
              const isComment = /comment/i.test(field) || (field === "feed" && /comment/i.test(String(value?.item ?? "")));
              const shouldForwardToAttention = field === "messaging" || isComment;
              if ((!shouldForwardToAttention && !isMention) || !pageId) continue;

              // Prefere o canal conectado do mesmo tipo do evento e ignora canais desconectados/revogados.
              const { data: instRows } = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select("id,instance_name,webhook_token,provider,company_id,instance_token,user_id,phone_number_id,status,updated_at")
                .eq("phone_number_id", pageId)
                .like("provider", "meta%")
                .neq("status", "disconnected")
                .order("updated_at", { ascending: false })
                .limit(5);
              let inst: any =
                (instRows ?? []).find((r: any) => r.provider === `meta_${channel}` && r.status === "connected") ??
                (instRows ?? []).find((r: any) => r.provider === `meta_${channel}`) ??
                (instRows ?? []).find((r: any) => r.status === "connected") ??
                (instRows ?? [])[0] ??
                null;

              if (!inst && /^\d+$/.test(pageId)) {
                const { data: byName } = await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .select("id,instance_name,webhook_token,provider,company_id,instance_token,user_id,phone_number_id,status")
                  .eq("instance_name", `meta_${channel}_${pageId}`)
                  .neq("status", "disconnected")
                  .order("updated_at", { ascending: false })
                  .limit(1)
                  .maybeSingle();
                if (byName) inst = byName;
              }

              if (inst && channel === "instagram" && inst.provider !== "meta_instagram") {
                const { data: correctIg } = await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .select("id,instance_name,webhook_token,provider,company_id,instance_token,user_id,phone_number_id")
                  .eq("company_id", inst.company_id)
                  .eq("provider", "meta_instagram")
                  .eq("status", "connected")
                  .limit(1)
                  .maybeSingle();
                if (correctIg) inst = correctIg;
              }

              if (!inst) {
                unmatchedIds.add(pageId);
                console.warn(`[meta-webhook] evento ${channel} sem canal cadastrado para o ID ${pageId}`);
                continue;
              }
              companyId = inst.company_id;

              // Trata eco (mensagem enviada pela própria empresa via Instagram App / Facebook Suite)
              if (isEcho) {
                const echoRecipientId = String(ev?.recipient?.id ?? "");
                if (echoRecipientId) {
                  const echoText = textFor(value);
                  const echoAttachment = attachmentFor(value);
                  const echoMediaType = String(echoAttachment?.type ?? "").toLowerCase();
                  const echoMediaUrl = echoAttachment?.payload?.url ? String(echoAttachment.payload.url) : null;
                  const rawEchoTs = ev?.timestamp;
                  const numEchoTs = typeof rawEchoTs === "number" ? rawEchoTs : (typeof rawEchoTs === "string" && /^\d+$/.test(rawEchoTs.trim()) ? Number(rawEchoTs.trim()) : NaN);
                  const echoTimestamp = !isNaN(numEchoTs) && numEchoTs > 0 ? (numEchoTs < 10_000_000_000 ? numEchoTs * 1000 : numEchoTs) : Date.now();
                  const echoExternalId = String(ev?.message?.mid ?? `meta_echo_${receivedEventId}_${echoRecipientId}`);
                  const normalizedEchoMediaType =
                    echoMediaType === "file" ? "document" : echoMediaType || null;
                  const echoPlaceholder =
                    normalizedEchoMediaType === "image"
                      ? "📷 Foto"
                      : normalizedEchoMediaType === "video"
                      ? "🎥 Vídeo"
                      : normalizedEchoMediaType === "audio"
                      ? "🎵 Áudio"
                      : normalizedEchoMediaType
                      ? "📎 Documento"
                      : "";
                  const finalEchoText = echoText || echoPlaceholder;

                  // 1) Reconciliación por whatsapp_message_id exacto
                  const cutoff10m = new Date(Date.now() - 10 * 60 * 1000).toISOString();
                  const cutoff2m = new Date(Date.now() - 2 * 60 * 1000).toISOString();
                  let existingEcho: { id: string; whatsapp_message_id?: string | null } | null = null;

                  if (echoExternalId) {
                    const { data: byExtId, error: extErr } = await (supabaseAdmin as any)
                      .from("mensagens")
                      .select("id, whatsapp_message_id")
                      .eq("company_id", inst.company_id)
                      .eq("numero", echoRecipientId)
                      .eq("direcao", "saida")
                      .eq("whatsapp_message_id", echoExternalId)
                      .limit(1)
                      .maybeSingle();
                    if (extErr) console.warn("[meta-webhook] echo lookup by whatsapp_message_id error:", extErr.message);
                    existingEcho = byExtId ?? null;
                  }

                  // 2) Reconciliación por texto exacto en ventana de 10 min
                  if (!existingEcho && echoText.length > 0) {
                    const { data: byText, error: txtErr } = await (supabaseAdmin as any)
                      .from("mensagens")
                      .select("id, whatsapp_message_id")
                      .eq("company_id", inst.company_id)
                      .eq("numero", echoRecipientId)
                      .eq("direcao", "saida")
                      .eq("texto", echoText)
                      .gte("created_at", cutoff10m)
                      .order("created_at", { ascending: false })
                      .limit(1)
                      .maybeSingle();
                    if (txtErr) console.warn("[meta-webhook] echo lookup by texto error:", txtErr.message);
                    existingEcho = byText ?? null;
                  }

                  // 3) Reconciliación para media sin caption en ventana de 2 min
                  if (!existingEcho && normalizedEchoMediaType) {
                    const mediaTypesToMatch =
                      normalizedEchoMediaType === "document"
                        ? ["document", "file"]
                        : [normalizedEchoMediaType];
                    const { data: byMedia, error: mediaErr } = await (supabaseAdmin as any)
                      .from("mensagens")
                      .select("id, whatsapp_message_id")
                      .eq("company_id", inst.company_id)
                      .eq("numero", echoRecipientId)
                      .eq("direcao", "saida")
                      .in("midia_tipo", mediaTypesToMatch)
                      .gte("created_at", cutoff2m)
                      .order("created_at", { ascending: false })
                      .limit(1)
                      .maybeSingle();
                    if (mediaErr) console.warn("[meta-webhook] echo lookup by media error:", mediaErr.message);
                    existingEcho = byMedia ?? null;
                  }

                  if (existingEcho?.id) {
                    if (!existingEcho.whatsapp_message_id && echoExternalId && !echoExternalId.startsWith("meta_echo_")) {
                      await (supabaseAdmin as any)
                        .from("mensagens")
                        .update({ whatsapp_message_id: echoExternalId } as any)
                        .eq("id", existingEcho.id);
                    }
                    continue;
                  }

                  const { data: echoMessage, error: echoError } = await (supabaseAdmin as any).from("mensagens").insert({
                      company_id: inst.company_id,
                      user_id: inst.user_id || null,
                      instance_id: inst.id,
                      numero: echoRecipientId,
                      direcao: "saida",
                      autor: "humano",
                      texto: finalEchoText,
                      provider: inst.provider,
                      whatsapp_message_id: echoExternalId,
                      provider_timestamp: new Date(echoTimestamp).toISOString(),
                      created_at: new Date(echoTimestamp).toISOString(),
                      status_envio: "enviado",
                      midia_url: echoMediaUrl,
                      midia_tipo: normalizedEchoMediaType,
                    } as any).select("id").maybeSingle();
                  if (echoError && echoError.code !== "23505") throw new Error(`Falha ao gravar eco Meta: ${echoError.message}`);
                  if (echoMessage?.id && echoAttachment) {
                    const identity = String(echoAttachment?.payload?.attachment_id ?? echoMediaUrl ?? `${echoExternalId}:0`);
                    const attachmentKey = createHash("sha256").update(identity).digest("hex");
                    const { error: attachmentError } = await (supabaseAdmin as any).from("message_attachments").upsert({
                      company_id: inst.company_id,
                      mensagem_id: echoMessage.id,
                      attachment_key: attachmentKey,
                      provider_attachment_id: echoAttachment?.payload?.attachment_id ? String(echoAttachment.payload.attachment_id) : null,
                      provider_url: echoMediaUrl,
                      kind: normalizedEchoMediaType || "document",
                    } as any, { onConflict: "mensagem_id,attachment_key" });
                    if (attachmentError) throw new Error(`Falha ao registrar anexo do eco Meta: ${attachmentError.message}`);
                  }
                  await (supabaseAdmin as any).from("crm_cards").update({
                    ultima_mensagem: finalEchoText.slice(0, 240),
                    ultima_direcao: "saida",
                    ultima_em: new Date(echoTimestamp).toISOString(),
                  } as any).eq("company_id", inst.company_id).eq("numero", echoRecipientId);
                  normalizedCount += 1;
                }
                continue;
              }

              // Regla 2: Filtro de auto-comentarios (nuestra propia página o cuenta conectada)
              // Incluye entry.id para Instagram Business Account y Page ID para evitar bucles infinitos
              const isSelfComment =
                senderId === pageId ||
                senderId === String(entry?.id ?? "") ||
                senderId === inst.phone_number_id ||
                senderId === inst.instance_name ||
                String(value?.from?.id ?? "") === pageId ||
                String(value?.from?.id ?? "") === String(entry?.id ?? "") ||
                String(value?.from?.id ?? "") === inst.phone_number_id;

              if (!senderId || ((isComment || isMention) && isSelfComment)) {
                if (isSelfComment && isComment) {
                  const selfCommentId = String(value?.comment_id ?? value?.id ?? "");
                  if (selfCommentId && (field !== "feed" || !value?.verb || value.verb === "add")) {
                    const selfPostId = String(value?.post_id ?? value?.media?.id ?? value?.media_id ?? "");
                    const selfParentId = value?.parent_id ? String(value.parent_id) : null;
                    const selfText = textFor(value);
                    const contentNetwork = channel === "instagram" ? "instagram" : "facebook";
                    try {
                      const { persistContentComment } = await import("@/lib/meta-content-sync.server");
                      await persistContentComment(supabaseAdmin as any, {
                        companyId: inst.company_id,
                        network: contentNetwork,
                        externalPostId: selfPostId || null,
                        ownerExternalId: inst.phone_number_id || pageId || null,
                        isOwnOverride: true,
                        parentExternalId: selfParentId && selfParentId !== selfPostId ? selfParentId : null,
                        comment: {
                          id: selfCommentId,
                          text: selfText,
                          message: selfText,
                          timestamp: new Date().toISOString(),
                          created_time: new Date().toISOString(),
                          from: { id: senderId, name: value?.from?.name ?? value?.from?.username ?? null, username: value?.from?.username ?? null },
                          parent_id: selfParentId,
                        },
                      });
                    } catch {}
                  }
                  console.log(`[meta-webhook] Auto-comentario ignorado para evitar bucles infinitos (senderId: ${senderId}, pageId: ${pageId}, entryId: ${entry?.id})`);
                }
                continue;
              }

              let profile: { name: string | null; picture: string | null } = { name: null, picture: null };
              const text = textFor(value);

              if (isMention && !isComment) {
                const objectId = String(value?.mention_id ?? value?.id ?? `meta_${receivedEventId}_${senderId}`);
                const postId = String(value?.post_id ?? value?.media?.id ?? value?.media_id ?? value?.parent_id ?? "");
                let author = compactText(value?.sender_name ?? value?.from?.name ?? value?.from?.username ?? "", 80);
                if (!author && inst.instance_token) {
                  const { metaFetchProfile } = await import("@/lib/meta.server");
                  profile = await metaFetchProfile(inst.instance_token, senderId, channel);
                  author = compactText(profile.name ?? "Alguém", 80);
                }
                if (!author) author = "Alguém";

                await pushMetaNotification(supabaseAdmin, {
                  companyId: inst.company_id,
                  tipo: "mencion_meta",
                  titulo: "Nova menção ou etiqueta",
                  descricao: compactText(text ? `${author}: ${text}` : `${author} interagiu com a publicação.`),
                  link: contentLink(inst.instance_name, postId),
                  refId: `meta:mention:${objectId}`,
                });
                normalizedCount += 1;
                continue;
              }

              if (isComment) {
                const commentId = String(value?.comment_id ?? value?.id ?? "");
                // 1. Acciones no-alta en Facebook (remove, edited, hide, unhide): sincroniza bandeja sin disparar IA/automatizaciones
                // En Instagram (field === 'comments'), Meta no envía campo 'verb'.
                if (field === "feed" && value?.verb && value.verb !== "add") {
                  const verb = String(value.verb).toLowerCase();
                  if (commentId) {
                    const nowIso = new Date().toISOString();
                    if (verb === "remove") {
                      await (supabaseAdmin as any)
                        .from("meta_content_comments")
                        .update({ status: "deleted", updated_at: nowIso })
                        .eq("company_id", inst.company_id)
                        .eq("external_comment_id", commentId);
                    } else if (verb === "edited") {
                      const editedText = compactText(value?.message ?? value?.text ?? "", 2000);
                      if (editedText) {
                        await (supabaseAdmin as any)
                          .from("meta_content_comments")
                          .update({ text: editedText, updated_at: nowIso })
                          .eq("company_id", inst.company_id)
                          .eq("external_comment_id", commentId);
                      }
                    } else if (verb === "hide" || verb === "unhide") {
                      await (supabaseAdmin as any)
                        .from("meta_content_comments")
                        .update({ is_hidden: verb === "hide", updated_at: nowIso })
                        .eq("company_id", inst.company_id)
                        .eq("external_comment_id", commentId);
                    }
                  }
                  console.log(`[meta-webhook] Verbo de comentario FB sincronizado sin IA: "${value.verb}".`);
                  continue;
                }

                if (!commentId) {
                  continue;
                }

                // 2. Deduplicación e idempotencia por comment_id
                const dedupKey = `meta_comment_${commentId}`;
                const { data: existingCommentEvent } = await (supabaseAdmin as any)
                  .from("automation_events")
                  .select("id")
                  .eq("company_id", inst.company_id)
                  .eq("idempotency_key", dedupKey)
                  .limit(1)
                  .maybeSingle();

                if (existingCommentEvent?.id) {
                  // Comentario ya procesado previamente
                  continue;
                }

                const postId = String(value?.post_id ?? value?.media?.id ?? value?.media_id ?? "");
                const parentId = value?.parent_id ? String(value.parent_id) : null;
                const isNestedReply = Boolean(parentId) && parentId !== postId && parentId !== "";

                // Optimización: si el webhook ya provee el nombre/username, omitir llamada costosa a metaFetchProfile
                let author = compactText(value?.sender_name ?? value?.from?.name ?? value?.from?.username ?? "", 80);
                if (!author && inst.instance_token) {
                  const { metaFetchProfile } = await import("@/lib/meta.server");
                  profile = await metaFetchProfile(inst.instance_token, senderId, channel);
                  author = compactText(profile.name ?? (channel === "instagram" ? `Instagram ${senderId.slice(-4)}` : `Messenger ${senderId.slice(-4)}`), 80);
                }
                if (!author) {
                  author = channel === "instagram" ? `Instagram ${senderId.slice(-4)}` : `Messenger ${senderId.slice(-4)}`;
                }

                // 3. Persistir comentario en meta_content_comments en tiempo real para ?tab=comments
                try {
                  const contentNetwork = channel === "instagram" ? "instagram" : "facebook";
                  const { persistContentComment } = await import("@/lib/meta-content-sync.server");
                  const rawTs = ev?.timestamp ?? value?.created_time;
                  const numTs = typeof rawTs === "number" ? rawTs : (typeof rawTs === "string" && /^\d+$/.test(rawTs.trim()) ? Number(rawTs.trim()) : NaN);
                  const tsIso = !isNaN(numTs) && numTs > 0
                    ? new Date(numTs < 10_000_000_000 ? numTs * 1000 : numTs).toISOString()
                    : (rawTs && !isNaN(new Date(rawTs).getTime()) ? new Date(rawTs).toISOString() : new Date().toISOString());

                  await persistContentComment(supabaseAdmin as any, {
                    companyId: inst.company_id,
                    network: contentNetwork,
                    externalPostId: postId || null,
                    ownerExternalId: inst.phone_number_id || pageId || null,
                    parentExternalId: isNestedReply ? parentId : null,
                    comment: {
                      id: commentId,
                      text,
                      message: text,
                      timestamp: tsIso,
                      created_time: tsIso,
                      username: value?.from?.username ?? null,
                      from: {
                        id: senderId,
                        name: author,
                        username: value?.from?.username ?? null,
                      },
                      parent_id: isNestedReply ? parentId : null,
                    },
                  });
                } catch (persistErr: any) {
                  console.warn("[meta-webhook] Aviso persistiendo comentario en bandeja:", persistErr?.message);
                }

                // 4. Notificación en campana / panel para visibilidad del operador
                await pushMetaNotification(supabaseAdmin, {
                  companyId: inst.company_id,
                  tipo: "comentario_meta",
                  titulo: "Novo comentário",
                  descricao: compactText(text ? `${author}: ${text}` : `${author} comentou na publicação.`),
                  link: contentLink(inst.instance_name, postId),
                  refId: `meta:comment:${commentId}`,
                });

                // 4. Cooldown configurable por usuario/post y evaluación de filtros
                const { checkMetaCommentWorkflowEligibility } = await import("@/lib/automations/arbitration.server");
                const eligibility = await checkMetaCommentWorkflowEligibility(supabaseAdmin, {
                  companyId: inst.company_id,
                  senderId,
                  postId,
                  text,
                  channel,
                  instanceId: inst.id,
                  isNestedReply,
                });

                if (eligibility.hasWorkflow && !eligibility.eligible) {
                  console.log(
                    `[meta-webhook] Comentario ${commentId} de ${senderId} en post ${postId} omitido por filtros de automatización (${eligibility.reason || "cooldown/nesting"}).`
                  );
                  // Registrar en automation_events para idempotencia y registro de auditoría sin disparar ejecución
                  try {
                    await (supabaseAdmin as any).from("automation_events").insert({
                      company_id: inst.company_id,
                      event_name: "meta.comment_received.v1",
                      entity_type: "comment",
                      entity_id: commentId,
                      actor_id: senderId,
                      source: `meta_${channel}`,
                      idempotency_key: dedupKey,
                      payload: {
                        commentId,
                        postId,
                        parentId,
                        isNestedReply,
                        text,
                        senderId,
                        senderName: author,
                        channel: channel === "instagram" ? "instagram_dm" : "facebook_messenger",
                        rawChannel: channel,
                        instanceId: inst.id,
                        skippedReason: eligibility.reason,
                      },
                      processing_state: "processed",
                    });
                  } catch {
                    // best-effort registro
                  }

                  normalizedCount += 1;
                  continue;
                }

                // 5. Emitir evento de dominio meta.comment_received.v1
                const rawCommentTs = ev?.timestamp ?? value?.created_time;
                const numCommentTs = typeof rawCommentTs === "number"
                  ? rawCommentTs
                  : (typeof rawCommentTs === "string" && /^\d+$/.test(rawCommentTs.trim()) ? Number(rawCommentTs.trim()) : NaN);
                const commentTsMs = !isNaN(numCommentTs) && numCommentTs > 0
                  ? (numCommentTs < 10_000_000_000 ? numCommentTs * 1000 : numCommentTs)
                  : (rawCommentTs ? new Date(rawCommentTs).getTime() : Date.now());
                const safeCommentTs = isNaN(commentTsMs) ? Date.now() : commentTsMs;

                const { dispatchDomainEvent } = await import("@/lib/automations/events.server");
                const commentDomainEvent = {
                  id: randomUUID(),
                  companyId: inst.company_id,
                  name: "meta.comment_received.v1" as const,
                  occurredAt: new Date(safeCommentTs).toISOString(),
                  actorId: senderId,
                  entity: { type: "comment", id: commentId },
                  source: `meta_${channel}`,
                  idempotencyKey: dedupKey,
                  payload: {
                    commentId,
                    postId,
                    parentId,
                    isNestedReply,
                    text,
                    senderId,
                    senderName: author,
                    channel: channel === "instagram" ? "instagram_dm" : "facebook_messenger",
                    rawChannel: channel,
                    pageId,
                    instanceId: inst.id,
                    companyId: inst.company_id,
                    mediaUrl: contentLink(inst.instance_name, postId),
                    createdAt: new Date(safeCommentTs).toISOString(),
                    verb: value?.verb || "add",
                  },
                };

                const commentRes = await dispatchDomainEvent(commentDomainEvent);
                if (commentRes.triggered > 0) {
                  try {
                    const { drainImmediateAutomationJobs } = await import("@/lib/automations/queue.server");
                    await drainImmediateAutomationJobs({ workerId: "hot_webhook", maxJobs: 8, maxTimeMs: 3000 });
                  } catch (drainErr: any) {
                    console.warn("[hot-drain] Error no bloqueante al drenar jobs:", drainErr?.message);
                  }
                }
                normalizedCount += 1;
                // Comentários públicos terminam aqui; respostas automáticas são gerenciadas pelo motor de workflows
                continue;
              }
              const referral = ev?.referral || ev?.message?.referral || ev?.postback?.referral || value?.referral || null;
              const attachment = attachmentFor(value);
              const mediaType = String(attachment?.type ?? "").toLowerCase();
              if (!text && !attachment && !referral) continue;

              // Evento puro de messaging_referrals (click en anuncio Click-to-Messenger / Click-to-IG sin mensaje aún):
              // capturamos la atribución publicitaria en crm_cards sin insertar burbuja vacía ni borrar ultima_mensagem existente.
              if (!text && !attachment && referral) {
                if (!profile.name && inst.instance_token) {
                  const { metaFetchProfile } = await import("@/lib/meta.server");
                  profile = await metaFetchProfile(inst.instance_token, senderId, channel);
                }
                const contatoNomeRef =
                  profile.name ||
                  (channel === "instagram" ? `Instagram ${senderId.slice(-4)}` : `Messenger ${senderId.slice(-4)}`);
                const { data: existingRefCard } = await (supabaseAdmin as any)
                  .from("crm_cards")
                  .select("id, canal_entrada, campos_extras")
                  .eq("company_id", inst.company_id)
                  .eq("numero", senderId)
                  .limit(1)
                  .maybeSingle();

                let refCard = existingRefCard;
                if (!refCard?.id) {
                  const { upsertCard, getStagesBrief } = await import("@/lib/crm-engine.server");
                  const stagesRef = await getStagesBrief(supabaseAdmin, inst.company_id);
                  refCard = await upsertCard(
                    supabaseAdmin,
                    inst.company_id,
                    inst.user_id || null,
                    senderId,
                    contatoNomeRef,
                    "",
                    stagesRef,
                    channel,
                  );
                }
                if (refCard?.id) {
                  const refStringOnly = referral?.ref ? String(referral.ref) : "";
                  const { extractTrackingFromText } = await import("@/lib/tracking-utils");
                  const tRef = extractTrackingFromText(refStringOnly);
                  const isMetaAdRef = Boolean(referral?.ad_id || referral?.source === "ADS" || tRef.fbclid);
                  const refPatch: any = { canal_chat: channel };
                  if (profile.name) refPatch.nome = profile.name;
                  if (profile.picture) refPatch.foto_url = profile.picture;
                  if (isMetaAdRef) {
                    refPatch.canal_entrada = "ads_meta";
                    refPatch.utm_source = "meta_ads";
                    if (referral?.ad_id) {
                      refPatch.utm_campaign = String(referral.ad_id);
                      refPatch.origem = `Meta Ads (${channel === "instagram" ? "Instagram" : "Messenger"}): Anúncio ${referral.ad_id}`;
                    }
                    const adContextDataRef = referral?.ads_context_data || {};
                    const prevExtrasRef =
                      refCard?.campos_extras && typeof refCard.campos_extras === "object"
                        ? refCard.campos_extras
                        : {};
                    const rawThumbRef = adContextDataRef.photo_url || adContextDataRef.video_url || null;
                    let archivedThumbRef: { url: string | null; storageKey: string | null; archived: boolean } = {
                      url: rawThumbRef,
                      storageKey: null,
                      archived: false,
                    };
                    if (rawThumbRef || referral?.ad_id) {
                      try {
                        const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
                        archivedThumbRef = await archiveAdCreativeThumbnail({
                          companyId: inst.company_id,
                          sourceId: referral?.ad_id ? String(referral.ad_id) : null,
                          remoteUrl: rawThumbRef,
                        });
                      } catch {
                        // fallback a URL original
                      }
                    }
                    refPatch.campos_extras = {
                      ...prevExtrasRef,
                      ad_referral: {
                        source_id: referral?.ad_id ? String(referral.ad_id) : null,
                        headline: adContextDataRef.ad_title || null,
                        thumbnail_url: archivedThumbRef.url || rawThumbRef,
                        ...(rawThumbRef && archivedThumbRef.archived ? { original_thumbnail_url: rawThumbRef } : {}),
                        ...(archivedThumbRef.storageKey ? { archived_thumbnail_key: archivedThumbRef.storageKey } : {}),
                        post_id: adContextDataRef.post_id || null,
                        channel,
                        captured_at: new Date().toISOString(),
                      },
                    };
                  } else if (!refCard?.canal_entrada) {
                    refPatch.canal_entrada = channel;
                  }
                  if (tRef.utm_source) refPatch.utm_source = tRef.utm_source;
                  if (tRef.utm_medium) refPatch.utm_medium = tRef.utm_medium;
                  if (tRef.utm_campaign) refPatch.utm_campaign = tRef.utm_campaign;
                  if (tRef.utm_term) refPatch.utm_term = tRef.utm_term;
                  if (tRef.utm_content) refPatch.utm_content = tRef.utm_content;
                  if (tRef.fbclid) refPatch.fbclid = tRef.fbclid;
                  if (tRef.gclid) refPatch.gclid = tRef.gclid;

                  await (supabaseAdmin as any)
                    .from("crm_cards")
                    .update(refPatch)
                    .eq("id", refCard.id)
                    .eq("company_id", inst.company_id);

                  if (referral?.ad_id) {
                    void import("@/lib/meta-capi.server")
                      .then(({ enrichCardWithMetaAdDetails }) =>
                        enrichCardWithMetaAdDetails(inst.company_id, refCard.id, String(referral.ad_id)),
                      )
                      .catch(() => null);
                  }
                }
                normalizedCount += 1;
                continue;
              }

              const externalId = String(ev?.message?.mid ?? `meta_${receivedEventId}_${senderId}`);
              const sourceTimestamp = ev?.timestamp ?? value?.created_time;
              const numericTs = typeof sourceTimestamp === "number"
                ? sourceTimestamp
                : (typeof sourceTimestamp === "string" && /^\d+$/.test(sourceTimestamp.trim()) ? Number(sourceTimestamp.trim()) : NaN);
              const timestampMs = !isNaN(numericTs) && numericTs > 0
                ? (numericTs < 10_000_000_000 ? numericTs * 1000 : numericTs)
                : (sourceTimestamp ? new Date(sourceTimestamp).getTime() : Date.now());
              const safeTimestampMs = isNaN(timestampMs) ? Date.now() : timestampMs;
              const stableMessageId = String(externalId || `meta:${inst.id}:${senderId}:${safeTimestampMs}`);

              // Verifica se a mensagem já foi processada anteriormente (reintentos de Meta)
              const { data: existingMsg } = await (supabaseAdmin as any)
                .from("mensagens")
                .select("id")
                .eq("company_id", inst.company_id)
                .eq("provider", inst.provider)
                .eq("whatsapp_message_id", stableMessageId)
                .limit(1)
                .maybeSingle();

              if (existingMsg?.id) {
                // Mensagem duplicada/reintento: ignora para não reprocessar nem disparar a IA novamente
                continue;
              }

              if (!profile.name && inst.instance_token) {
                const { metaFetchProfile } = await import("@/lib/meta.server");
                profile = await metaFetchProfile(inst.instance_token, senderId, channel);
              }

              const contatoNome = profile.name || (channel === "instagram" ? `Instagram ${senderId.slice(-4)}` : `Messenger ${senderId.slice(-4)}`);
              const providerMediaUrl = attachment?.payload?.url ? String(attachment.payload.url) : null;

              let resolvedText = text;
              let isUntranscribedAudio = false;
              if (!resolvedText && mediaType === "audio") {
                if (providerMediaUrl) {
                  try {
                    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
                    if (companyId && (await capacidadeAtiva(supabaseAdmin as any, companyId, "ia-voz"))) {
                      const { transcribeIncomingAudio } = await import("@/lib/media-understanding.server");
                      const transcribed = await transcribeIncomingAudio(providerMediaUrl);
                      if (transcribed && transcribed.trim()) {
                        resolvedText = transcribed.trim();
                      }
                    }
                  } catch { /* noop */ }
                }
                if (!resolvedText) {
                  isUntranscribedAudio = true;
                }
              }

              const storedTexto = resolvedText || (mediaType === "audio" ? "[ÁUDIO]" : mediaType ? `[${mediaType.toUpperCase()}]` : "");

              // 1. Inserir em mensagens
              const { data: insertedMsg, error: insertErr } = await (supabaseAdmin as any)
                .from("mensagens")
                .insert({
                  company_id: inst.company_id,
                  user_id: inst.user_id || null,
                  instance_id: inst.id,
                  numero: senderId,
                  contato_nome: contatoNome,
                  direcao: "entrada",
                  autor: "contato",
                  texto: storedTexto,
                  provider: inst.provider,
                  whatsapp_message_id: stableMessageId,
                  provider_timestamp: new Date(safeTimestampMs).toISOString(),
                  created_at: new Date(safeTimestampMs).toISOString(),
                  midia_url: providerMediaUrl,
                  midia_tipo: mediaType || null,
                  status_envio: "recebido",
                })
                .select("id")
                .maybeSingle();

              if (insertErr) {
                if ((insertErr as any).code === "23505") {
                  // Outro worker/reenvio gravou a mesma mensagem entre a busca
                  // e o INSERT. Não acionamos CRM/IA uma segunda vez.
                  continue;
                }
                throw new Error(`Falha ao gravar mensagem Meta ${stableMessageId}: ${insertErr.message}`);
              }
              if (!insertedMsg?.id) throw new Error(`Mensagem Meta ${stableMessageId} não retornou ID após o INSERT.`);

              if (text) {
                const { recordInboundOptOut } = await import("@/lib/optout.server");
                await recordInboundOptOut(supabaseAdmin, {
                  companyId: inst.company_id,
                  numero: senderId,
                  text,
                  origem: inst.provider || "meta_inbound",
                });
              }

              if (attachment) {
                const attachmentIdentity = String(attachment?.payload?.attachment_id ?? providerMediaUrl ?? `${stableMessageId}:0`);
                const attachmentKey = createHash("sha256").update(attachmentIdentity).digest("hex");
                const { error: attachmentError } = await (supabaseAdmin as any).from("message_attachments").upsert({
                  company_id: inst.company_id,
                  mensagem_id: insertedMsg.id,
                  attachment_key: attachmentKey,
                  provider_attachment_id: attachment?.payload?.attachment_id ? String(attachment.payload.attachment_id) : null,
                  provider_url: providerMediaUrl,
                  kind: mediaType || "document",
                }, { onConflict: "mensagem_id,attachment_key" });
                if (attachmentError) throw new Error(`Falha ao registrar anexo Meta: ${attachmentError.message}`);
              }

              // 2. Atualizar ou criar cartão no CRM com canal_chat correto
              const { upsertCard, getStagesBrief, pickLeadOwner } = await import("@/lib/crm-engine.server");
              const stages = await getStagesBrief(supabaseAdmin, inst.company_id);
              const currentCard = await upsertCard(
                supabaseAdmin,
                inst.company_id,
                inst.user_id || null,
                senderId,
                contatoNome,
                text || "",
                stages,
                channel,
              );

              // 3. Extração e preservação de rastreamento (Meta Ads / UTMs / Link Rastreável)
              const patch: any = { canal_chat: channel };
              if (profile.name) patch.nome = profile.name;
              if (profile.picture) patch.foto_url = profile.picture;

              const refString = referral?.ref ? String(referral.ref) : "";
              const fullTrackingText = [text, refString].filter(Boolean).join(" ");

              const {
                extractTrackingFromText,
                extractTrackingProtocolCode,
              } = await import("@/lib/tracking-utils");

              const t = extractTrackingFromText(fullTrackingText);
              const protocolCode = extractTrackingProtocolCode(fullTrackingText);

              const isMetaAd = Boolean(referral?.ad_id || referral?.source === "ADS" || t.fbclid);
              if (isMetaAd) {
                patch.canal_entrada = "ads_meta";
                patch.utm_source = "meta_ads";
                if (referral?.ad_id) {
                  patch.utm_campaign = String(referral.ad_id);
                  patch.origem = `Meta Ads (${channel === "instagram" ? "Instagram" : "Messenger"}): Anúncio ${referral.ad_id}`;
                }
                const adContextData = referral?.ads_context_data || {};
                const prevExtras = currentCard?.campos_extras && typeof currentCard.campos_extras === "object" ? currentCard.campos_extras : {};
                const rawThumb = adContextData.photo_url || adContextData.video_url || null;
                let archivedThumb: { url: string | null; storageKey: string | null; archived: boolean } = {
                  url: rawThumb,
                  storageKey: null,
                  archived: false,
                };
                if (rawThumb || referral?.ad_id) {
                  try {
                    const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
                    archivedThumb = await archiveAdCreativeThumbnail({
                      companyId: inst.company_id,
                      sourceId: referral?.ad_id ? String(referral.ad_id) : null,
                      remoteUrl: rawThumb,
                    });
                  } catch {
                    // fallback a URL original
                  }
                }
                patch.campos_extras = {
                  ...prevExtras,
                  ad_referral: {
                    source_id: referral?.ad_id ? String(referral.ad_id) : null,
                    headline: adContextData.ad_title || null,
                    thumbnail_url: archivedThumb.url || rawThumb,
                    ...(rawThumb && archivedThumb.archived ? { original_thumbnail_url: rawThumb } : {}),
                    ...(archivedThumb.storageKey ? { archived_thumbnail_key: archivedThumb.storageKey } : {}),
                    post_id: adContextData.post_id || null,
                    channel,
                    captured_at: new Date().toISOString(),
                  },
                };
              } else if (!currentCard?.canal_entrada) {
                patch.canal_entrada = channel;
              }

              if (t.utm_source) patch.utm_source = t.utm_source;
              if (t.utm_medium) patch.utm_medium = t.utm_medium;
              if (t.utm_campaign) patch.utm_campaign = t.utm_campaign;
              if (t.utm_term) patch.utm_term = t.utm_term;
              if (t.utm_content) patch.utm_content = t.utm_content;
              if (t.fbclid) patch.fbclid = t.fbclid;
              if (t.gclid) patch.gclid = t.gclid;

              if (protocolCode) {
                try {
                  const { data: clickSession } = await (supabaseAdmin as any)
                    .from("lead_click_session")
                    .select("fbclid,gclid,utm_source,utm_medium,utm_campaign,utm_term,utm_content,referrer,first_page,fbc,fbp,client_ip,client_user_agent,created_at")
                    .eq("company_id", inst.company_id)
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
                    if (clickSession.first_page) patch.first_page = clickSession.first_page;

                    patch.campos_extras = {
                      ...(patch.campos_extras || currentCard?.campos_extras || {}),
                      browser_tracking: {
                        fbc: clickSession.fbc,
                        fbp: clickSession.fbp,
                        client_ip: clickSession.client_ip,
                        client_user_agent: clickSession.client_user_agent,
                        captured_at: clickSession.created_at,
                      },
                    };
                  }
                } catch { /* noop */ }
              }

              await (supabaseAdmin as any)
                .from("crm_cards")
                .update(patch)
                .eq("company_id", inst.company_id)
                .eq("numero", senderId);

              // Enriquecer con nombres reales de campaña Meta Ads en segundo plano
              if (referral?.ad_id && currentCard?.id) {
                void import("@/lib/meta-capi.server")
                  .then(({ enrichCardWithMetaAdDetails }) =>
                    enrichCardWithMetaAdDetails(inst.company_id, currentCard.id, String(referral.ad_id)),
                  )
                  .catch(() => null);
              }

              // Disparar evento de conversión LeadSubmitted si provino de anuncio Meta
              if (isMetaAd && currentCard?.id) {
                void import("@/lib/meta-capi.server")
                  .then(({ sendMetaConversionForLead }) =>
                    sendMetaConversionForLead({
                      companyId: inst.company_id,
                      cardId: currentCard.id,
                      eventName: "LeadSubmitted",
                      dedupKey: `${currentCard.id}_meta_${channel}_LeadSubmitted`,
                    }),
                  )
                  .catch(() => null);
              }

              // 4. Distribuição automática se modo manual
              if (currentCard) {
                const { data: stageConfig } = await (supabaseAdmin as any)
                  .from("crm_stage")
                  .select("modo_atendimento")
                  .eq("id", currentCard.stage_id)
                  .maybeSingle();
                if (stageConfig?.modo_atendimento === "manual" && !currentCard.owner_id) {
                  const ownerId = await pickLeadOwner(supabaseAdmin, inst.company_id, currentCard.stage_id);
                  if (ownerId) {
                    await (supabaseAdmin as any).from("crm_cards").update({ owner_id: ownerId }).eq("id", currentCard.id);
                  }
                }
              }

              // 5. Automação / Atendimento IA (Workflow primero, luego IA con arbitraje)
              const effectiveText = resolvedText || (mediaType === "audio" ? "[ÁUDIO]" : mediaType ? `[${mediaType.toUpperCase()}]` : "");
              if (effectiveText) {
                const channel = inst.provider === "meta_instagram" ? "instagram_dm" : "facebook_messenger";
                const eventPayload = {
                  cardId: currentCard?.id || null,
                  messageId: insertedMsg.id,
                  phone: senderId,
                  text: effectiveText,
                  channel,
                  instanceId: inst.id,
                  provider: inst.provider,
                  externalConversationId: senderId,
                  author: "contact",
                  direction: "incoming",
                  kind: mediaType || "text",
                };

                const { recordInboundAutomationEvent } = await import("@/lib/automations/inbound-events.server");
                await recordInboundAutomationEvent({
                  companyId: inst.company_id,
                  messageId: insertedMsg.id,
                  source: inst.provider,
                  instanceId: inst.id,
                  payload: {
                    ...eventPayload,
                    isGroup: false,
                    stageId: currentCard?.stage_id || null,
                    responderEmAudio: mediaType === "audio",
                    isAudioMessage: isUntranscribedAudio,
                  },
                });
              }

              normalizedCount += 1;
            }
          }

          const ignoredNote = unmatchedIds.size && !normalizedCount
            ? `ignorado: nenhum canal ${channel} cadastrado para o ID ${[...unmatchedIds].join(",")}`
            : null;
          await (supabaseAdmin as any).from("messaging_inbox_events")
            .update({ status: "processed", company_id: companyId, normalized_count: normalizedCount, processed_at: new Date().toISOString(), error_message: ignoredNote })
            .eq("provider", eventProvider)
            .eq("external_event_id", receivedEventId);
          return new Response("EVENT_RECEIVED", { status: 200 });
        } catch (error) {
          console.error("[meta-webhook]", error);
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            await (supabaseAdmin as any).from("messaging_inbox_events")
              .update({ status: "failed", error_message: error instanceof Error ? error.message : String(error), processed_at: new Date().toISOString() })
              .eq("provider", `meta_${channel}`)
              .eq("external_event_id", receivedEventId);
          } catch { /* não esconder o erro original */ }
          return new Response("Webhook processing failed", { status: 500 });
        }
      },
    },
  },
});
