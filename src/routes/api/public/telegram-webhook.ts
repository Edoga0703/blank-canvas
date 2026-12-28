import { createFileRoute } from "@tanstack/react-router";

// Webhook público do Telegram (Telegram Business + Bot API multi-tenant).
// Despacha diretamente para o motor unificado de mensageria, CRM e automações,
// com vault de mídia isolado no Cloudflare R2 (capiversa-media) sem expor tokens de bot.
export const Route = createFileRoute("/api/public/telegram-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const token = url.searchParams.get("t") ?? "";
        const secret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";

        // P1.9: Validação estrita sem bypass: o header x-telegram-bot-api-secret-token deve existir e bater com o token
        const { safeTokenEqual } = await import("@/lib/public-security.server");
        if (!token || !secret || !safeTokenEqual(secret, token)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const MAX_TG_WEBHOOK_BYTES = 2 * 1024 * 1024;
        const declaredLen = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(declaredLen) && declaredLen > MAX_TG_WEBHOOK_BYTES) {
          return new Response("Payload too large", { status: 413 });
        }
        let rawPayload = "";
        try {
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
                  if (total > MAX_TG_WEBHOOK_BYTES) {
                    await reader.cancel().catch(() => null);
                    return new Response("Payload too large", { status: 413 });
                  }
                  chunks.push(value);
                }
              }
            } finally {
              reader.releaseLock();
            }
            rawPayload = Buffer.concat(chunks, total).toString("utf8");
          } else {
            rawPayload = await request.text();
            if (Buffer.byteLength(rawPayload, "utf8") > MAX_TG_WEBHOOK_BYTES) {
              return new Response("Payload too large", { status: 413 });
            }
          }
        } catch {
          return new Response("Bad payload", { status: 400 });
        }
        let update: any = null;
        try {
          update = JSON.parse(rawPayload);
        } catch {
          return new Response("Bad payload", { status: 400 });
        }

        let connectionId: string | null = null;
        let supabaseAdmin: any = null;

        try {
          const sbModule = await import("@/integrations/supabase/client.server");
          supabaseAdmin = sbModule.supabaseAdmin;

          // 1. Resolução dual de instância (whatsapp_instances + telegram_connections)
          const { data: inst } = await (supabaseAdmin as any)
            .from("whatsapp_instances")
            .select("id, instance_name, display_name, numero, user_id, company_id, webhook_token, instance_token, provider")
            .eq("webhook_token", token)
            .eq("provider", "telegram")
            .maybeSingle();

          const { data: tc } = await (supabaseAdmin as any)
            .from("telegram_connections")
            .select("id, company_id, transport, status, secret_ref, telegram_actor_id")
            .eq("webhook_endpoint_key", token)
            .maybeSingle();

          if (!inst && !tc) return new Response("unknown instance", { status: 200 });

          const companyId = inst?.company_id || tc?.company_id;
          const botToken = (inst?.instance_token || tc?.secret_ref) as string | null;
          connectionId = tc?.id || null;
          const instanceId = inst?.id || null;

          // Auto-heal: garantir registro em telegram_connections para instâncias legadas
          if (!connectionId && inst) {
            try {
              const { data: createdTc } = await (supabaseAdmin as any)
                .from("telegram_connections")
                .upsert(
                  {
                    company_id: inst.company_id,
                    legacy_instance_id: inst.id,
                    transport: "business_bot",
                    telegram_actor_id: inst.numero || inst.instance_name.replace(/^tg_/, ""),
                    display_name: inst.display_name || inst.instance_name,
                    status: "active",
                    webhook_endpoint_key: inst.webhook_token,
                    secret_ref: inst.instance_token,
                    rights: { can_business_reply: true, auto_healed: true },
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: "company_id,transport,telegram_actor_id" },
                )
                .select("id")
                .maybeSingle();

              if (createdTc?.id) connectionId = createdTc.id;
            } catch (healErr) {
              console.warn("[telegram-webhook] Auto-heal telegram_connections aviso:", healErr);
            }
          }

          // P1.9 / P0-3: Registro e Deduplicação no Outbox de Inbound Events (telegram_inbound_events)
          if (connectionId && update?.update_id) {
            const eventKey = String(update.update_id);

            // Verificar se o evento já existe para tratar deduplicação resiliente sem perda
            const { data: existingEvent } = await (supabaseAdmin as any)
              .from("telegram_inbound_events")
              .select("id, state, updated_at, created_at, attempts")
              .eq("connection_id", connectionId)
              .eq("event_key", eventKey)
              .maybeSingle();

            if (existingEvent) {
              if (existingEvent.state === "processed") {
                // Evento já concluído com sucesso em entrega anterior
                return new Response("ok: deduplicated", { status: 200 });
              }

              // Se o evento está em 'failed', 'retry_wait' ou travado em 'processing' há mais de 25 segundos (lease expirado),
              // permitimos reprocessamento
              const lastTime = new Date(existingEvent.updated_at || existingEvent.created_at).getTime();
              const isStale = Date.now() - lastTime > 25000;
              const canRetry = existingEvent.state === "failed" || existingEvent.state === "retry_wait" || isStale;
              if (!canRetry) {
                return new Response("ok: in_flight", { status: 200 });
              }

              const claimTgQuery = (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .update({
                  state: "processing",
                  attempts: (existingEvent.attempts || 0) + 1,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", existingEvent.id)
                .eq("state", existingEvent.state);
              const { data: claimedTg } = await (existingEvent.updated_at
                ? claimTgQuery.eq("updated_at", existingEvent.updated_at)
                : claimTgQuery
              )
                .select("id")
                .maybeSingle();
              if (!claimedTg) {
                return new Response("ok: in_flight", { status: 200 });
              }
            } else {
              const { error: dedupeErr } = await (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .insert({
                  company_id: companyId,
                  connection_id: connectionId,
                  source: "bot_webhook",
                  event_key: eventKey,
                  payload: update,
                  state: "processing",
                  attempts: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                });

              if (dedupeErr) {
                if (
                  dedupeErr.code === "23505" ||
                  String(dedupeErr.message).includes("duplicate") ||
                  String(dedupeErr.message).includes("unique")
                ) {
                  return new Response("ok: deduplicated_race", { status: 200 });
                }
                console.warn("[telegram-webhook] Aviso registrando telegram_inbound_events:", dedupeErr);
              }
            }
          }

          const markProcessed = async () => {
            if (!connectionId || !update?.update_id) return;
            const { error: outboxErr } = await (supabaseAdmin as any)
              .from("telegram_inbound_events")
              .update({ state: "processed", last_error: null, updated_at: new Date().toISOString() })
              .eq("connection_id", connectionId)
              .eq("event_key", String(update.update_id));
            if (outboxErr) {
              console.warn("[telegram-webhook] Falha ao marcar evento como processed:", outboxErr.message);
            }
          };

          // 2. Conexão Telegram Business estabelecida ou revogada (P1.5 / P0-2)
          if (update?.business_connection) {
            const bc = update.business_connection;
            const businessConnectionId = String(bc.id);
            const businessUserId = String(bc.user?.id);
            // Suporte completo Telegram Bot API 7.2+: ler bc.can_reply e bc.rights?.can_reply
            const canReply = Boolean(bc.can_reply ?? (bc as any).rights?.can_reply ?? false);
            const isEnabled = Boolean(bc.is_enabled);

            if (connectionId) {
              await (supabaseAdmin as any).from("telegram_business_bindings").upsert(
                {
                  company_id: companyId,
                  connection_id: connectionId,
                  business_connection_id: businessConnectionId,
                  business_user_id: businessUserId,
                  can_reply: canReply,
                  is_active: isEnabled,
                  rights: {
                    user: bc.user,
                    user_chat_id: (bc as any).user_chat_id,
                    date: bc.date,
                    can_reply: canReply,
                    is_enabled: isEnabled,
                    raw_rights: (bc as any).rights || null,
                  },
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "connection_id,business_connection_id" },
              );

              // Atualizar status formal da conexão: ativa somente com can_reply = true
              const newStatus = (isEnabled && canReply) ? "active" : isEnabled ? "degraded" : "revoked";
              await (supabaseAdmin as any)
                .from("telegram_connections")
                .update({
                  status: newStatus,
                  rights: {
                    can_business_reply: canReply,
                    business_connection_id: businessConnectionId,
                    last_business_event_at: new Date().toISOString(),
                  },
                  updated_at: new Date().toISOString(),
                })
                .eq("id", connectionId)
                .eq("company_id", companyId);

              if (instanceId) {
                await (supabaseAdmin as any)
                  .from("whatsapp_instances")
                  .update({
                    status: (isEnabled && canReply) ? "connected" : "disconnected",
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", instanceId);
              }

              if (update?.update_id) {
                await (supabaseAdmin as any)
                  .from("telegram_inbound_events")
                  .update({ state: "processed", last_error: null, updated_at: new Date().toISOString() })
                  .eq("connection_id", connectionId)
                  .eq("event_key", String(update.update_id));
              }
            }
            return new Response("ok", { status: 200 });
          }

          // 3. Mensagens apagadas no Telegram Business
          if (update?.deleted_business_messages) {
            const dbm = update.deleted_business_messages;
            const rawMessageIds = (dbm.message_ids ?? []).map(String);
            const chatId = String(dbm.chat?.id ?? "");
            if (rawMessageIds.length > 0 && chatId) {
              const scopedMessageIds = [
                ...rawMessageIds.map((id: string) => `tg_${chatId}_${id}`),
                ...rawMessageIds,
              ];
              await (supabaseAdmin as any)
                .from("mensagens")
                .update({ deletado_em: new Date().toISOString() })
                .eq("company_id", companyId)
                .eq("numero", chatId)
                .in("whatsapp_message_id", scopedMessageIds);
            }
            if (connectionId && update?.update_id) {
              await (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .update({ state: "processed", last_error: null, updated_at: new Date().toISOString() })
                .eq("connection_id", connectionId)
                .eq("event_key", String(update.update_id));
            }
            return new Response("ok", { status: 200 });
          }

          // 4. Mensagens editadas (Apenas Telegram Business)
          const editedMsg = update?.edited_business_message;
          if (editedMsg) {
            const chatId = String(editedMsg.chat?.id ?? "");
            const rawProviderMessageId = String(editedMsg.message_id ?? "");
            const newText = editedMsg.text ?? editedMsg.caption ?? "";
            if (chatId && rawProviderMessageId) {
              const targetMessageIds = [
                `tg_${chatId}_${rawProviderMessageId}`,
                rawProviderMessageId,
              ];
              await (supabaseAdmin as any)
                .from("mensagens")
                .update({
                  texto: newText,
                  editado_em: new Date().toISOString(),
                })
                .eq("company_id", companyId)
                .eq("numero", chatId)
                .in("whatsapp_message_id", targetMessageIds);
            }
            if (connectionId && update?.update_id) {
              await (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .update({ state: "processed", last_error: null, updated_at: new Date().toISOString() })
                .eq("connection_id", connectionId)
                .eq("event_key", String(update.update_id));
            }
            return new Response("ok", { status: 200 });
          }

          // 5. Mensagens recebidas: apenas Business Messages no atendimento CRM
          const msg = update?.business_message;
          if (!msg) {
            // Ignorar mensagens simples ao bot direto para não poluir conversas comerciais
            if (connectionId && update?.update_id) {
              await (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .update({ state: "processed" })
                .eq("connection_id", connectionId)
                .eq("event_key", String(update.update_id));
            }
            return new Response("ok: ignored non-business message", { status: 200 });
          }

          const chatId = String(msg.chat?.id ?? "");
          if (!chatId) {
            await markProcessed();
            return new Response("ok", { status: 200 });
          }

          const businessConnectionId = msg.business_connection_id ? String(msg.business_connection_id) : null;
          const isBusiness = Boolean(update?.business_message);

          // Detecção de eco do atendente: se a mensagem foi enviada pelo dono da conta Business pelo app oficial
          let isMerchantEcho = false;
          if (isBusiness && businessConnectionId) {
            const { data: binding } = await (supabaseAdmin as any)
              .from("telegram_business_bindings")
              .select("business_user_id, can_reply")
              .eq("company_id", companyId)
              .eq("business_connection_id", businessConnectionId)
              .maybeSingle();

            if (binding?.business_user_id && String(msg.from?.id) === String(binding.business_user_id)) {
              isMerchantEcho = true;
            }
          }

          // 6. Extração de mídia com R2 Media Vault Pipeline
          let mediaFileId: string | null = null;
          let mediaType: string = "text";
          let mediaMime: string | null = null;
          let mediaFileName: string | null = null;

          if (Array.isArray(msg.photo) && msg.photo.length > 0) {
            const photo = msg.photo[msg.photo.length - 1];
            mediaFileId = photo.file_id;
            mediaType = "image";
            mediaMime = "image/jpeg";
            mediaFileName = `photo_${photo.file_id.slice(-8)}.jpg`;
          } else if (msg.video) {
            mediaFileId = msg.video.file_id;
            mediaType = "video";
            mediaMime = msg.video.mime_type || "video/mp4";
            mediaFileName = msg.video.file_name || `video_${msg.video.file_id.slice(-8)}.mp4`;
          } else if (msg.voice) {
            mediaFileId = msg.voice.file_id;
            mediaType = "audio";
            mediaMime = msg.voice.mime_type || "audio/ogg";
            mediaFileName = `voice_${msg.voice.file_id.slice(-8)}.ogg`;
          } else if (msg.audio) {
            mediaFileId = msg.audio.file_id;
            mediaType = "audio";
            mediaMime = msg.audio.mime_type || "audio/mpeg";
            mediaFileName = msg.audio.file_name || `audio_${msg.audio.file_id.slice(-8)}.mp3`;
          } else if (msg.document) {
            mediaFileId = msg.document.file_id;
            mediaType = "document";
            mediaMime = msg.document.mime_type || "application/octet-stream";
            mediaFileName = msg.document.file_name || `doc_${msg.document.file_id.slice(-8)}`;
          } else if (msg.sticker) {
            mediaFileId = msg.sticker.file_id;
            mediaType = "sticker";
            mediaMime = "image/webp";
            mediaFileName = `sticker_${msg.sticker.file_id.slice(-8)}.webp`;
          }

          const messageUuid = crypto.randomUUID();
          let mediaProxiedUrl: string | null = null;
          let storedAttachment: any = null;

          if (mediaFileId && botToken) {
            const { tgDownloadAndStoreMedia } = await import("@/lib/telegram.server");
            const stored = await tgDownloadAndStoreMedia({
              botToken,
              fileId: mediaFileId,
              companyId,
              fileName: mediaFileName,
              mimeType: mediaMime,
            });

            if (stored) {
              const { generateMediaToken } = await import("@/routes/api/public/chat-media");
              const { sig, exp } = generateMediaToken(messageUuid, companyId);
              mediaProxiedUrl = `/api/public/chat-media?id=${messageUuid}&cid=${companyId}&sig=${sig}&exp=${exp}`;
              storedAttachment = stored;
            }
          }

          const texto: string = msg.text ?? msg.caption ?? "";
          if (!texto && !mediaProxiedUrl && !mediaFileId) {
            await markProcessed();
            return new Response("no content", { status: 200 });
          }

          const fallbackLabel =
            mediaType === "image" ? "[Foto]"
            : mediaType === "video" ? "[Vídeo]"
            : mediaType === "audio" ? "[Áudio]"
            : mediaType === "sticker" ? "[Sticker]"
            : "[Documento]";
          const finalTexto = texto || (mediaProxiedUrl ? "[Mídia]" : fallbackLabel);

          const peerSource = isMerchantEcho ? (msg.chat ?? {}) : (msg.from ?? {});
          const customerName =
            [peerSource.first_name, peerSource.last_name].filter(Boolean).join(" ") ||
            (peerSource.username ? `@${peerSource.username}` : `Telegram ${String(chatId).slice(-4)}`);
          // P0-5: IDs de Telegram são sequenciais por chat (1, 2, 3...).
          // Para garantir unicidade absoluta no índice único (company_id, whatsapp_message_id)
          // e evitar colisões entre chats distintos da mesma empresa, qualificamos com o chatId:
          const rawMessageId = String(msg.message_id ?? `msg_${Date.now()}`);
          const providerMessageId = `tg_${chatId}_${rawMessageId}`;

          const direcao = isMerchantEcho ? "saida" : "entrada";
          const autor = isMerchantEcho ? "humano" : "contato";
          const statusEnvio = isMerchantEcho ? "enviado" : "recebido";

          // 7. Persistir mensagem no banco com rastreamento integral e validação de erros (P0-3)
          const { data: insertedMsg, error: msgInsertErr } = await (supabaseAdmin as any)
            .from("mensagens")
            .insert({
              id: messageUuid,
              company_id: companyId,
              user_id: null,
              instance_id: instanceId,
              numero: String(chatId),
              contato_nome: customerName,
              remetente_nome: isMerchantEcho ? "Telegram (app)" : null,
              provider: "telegram",
              texto: finalTexto,
              midia_url: mediaProxiedUrl,
              midia_tipo: mediaProxiedUrl ? mediaType : (mediaFileId ? mediaType : null),
              midia_mime: storedAttachment?.mimeType || mediaMime,
              midia_nome: storedAttachment?.fileName || mediaFileName,
              direcao,
              whatsapp_message_id: providerMessageId,
              autor,
              status_envio: statusEnvio,
              raw_payload: { telegram: msg, update_id: update?.update_id },
              created_at: new Date().toISOString(),
            })
            .select("id")
            .maybeSingle();

          if (msgInsertErr?.code === "23505") {
            await markProcessed();
            return new Response("ok: duplicate_msg", { status: 200 });
          }

          if (msgInsertErr) {
            throw new Error(`Falha ao persistir mensagem Telegram no banco: ${msgInsertErr.message}`);
          }

          // 8. Se houve upload de mídia para R2, vincular em message_attachments
          if (storedAttachment) {
            const { error: attErr } = await (supabaseAdmin as any)
              .from("message_attachments")
              .upsert(
                {
                  company_id: companyId,
                  mensagem_id: messageUuid,
                  attachment_key: storedAttachment.sha256,
                  kind: mediaType,
                  storage_tier: "hot_r2",
                  storage_key: storedAttachment.storageKey,
                  storage_url: storedAttachment.storageUrl,
                  mime_type: storedAttachment.mimeType,
                  file_name: storedAttachment.fileName,
                  size_bytes: storedAttachment.sizeBytes,
                  sha256: storedAttachment.sha256,
                  storage_account_id: storedAttachment.storageAccountId ?? null,
                },
                { onConflict: "mensagem_id,attachment_key" },
              );
            if (attErr) {
              console.warn("[telegram-webhook] Falha ao vincular message_attachments:", attErr.message);
            }
          }

          // 9. Atualizar ou criar card no CRM qualificado por canal (P1-8)
          let { data: existingCard } = await (supabaseAdmin as any)
            .from("crm_cards")
            .select("id, stage_id, canal_chat")
            .eq("company_id", companyId)
            .eq("numero", String(chatId))
            .eq("canal_chat", "telegram")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (!existingCard) {
            const { data: genericCard } = await (supabaseAdmin as any)
              .from("crm_cards")
              .select("id, stage_id, canal_chat")
              .eq("company_id", companyId)
              .eq("numero", String(chatId))
              .is("canal_chat", null)
              .order("updated_at", { ascending: false })
              .limit(1)
              .maybeSingle();
            if (genericCard) existingCard = genericCard;
          }

          let cardId: string | null = existingCard?.id || null;
          let resolvedStageId: string | null = existingCard?.stage_id || null;
          const nowCardIso = new Date().toISOString();

          if (!existingCard) {
            const { getStagesBrief, pickLeadOwner } = await import("@/lib/crm-engine.server");
            const stages = await getStagesBrief(supabaseAdmin, companyId);
            let firstStage: { id: string; pipeline_id: string; nome: string } | null = stages[0] ?? null;

            if (!firstStage) {
              const { data: fallbackStage } = await (supabaseAdmin as any)
                .from("crm_stage")
                .select("id, pipeline_id, nome")
                .eq("company_id", companyId)
                .order("ordem", { ascending: true })
                .limit(1)
                .maybeSingle();
              firstStage = fallbackStage ?? null;
            }

            let effectiveUserId: string | null = inst?.user_id ?? null;
            if (!effectiveUserId) {
              const { data: activeMember } = await (supabaseAdmin as any)
                .from("company_user")
                .select("user_id")
                .eq("company_id", companyId)
                .eq("ativo", true)
                .order("created_at", { ascending: true })
                .limit(1)
                .maybeSingle();
              effectiveUserId = activeMember?.user_id ?? null;
            }

            let ownerId: string | null = null;
            if (firstStage?.id) {
              const { data: stCfg } = await (supabaseAdmin as any)
                .from("crm_stage")
                .select("modo_atendimento")
                .eq("id", firstStage.id)
                .maybeSingle();
              if (stCfg?.modo_atendimento === "manual") {
                ownerId = await pickLeadOwner(supabaseAdmin, companyId, firstStage.id);
              }
            }

            if (!effectiveUserId) {
              console.warn("[telegram-webhook] Sem usuário ativo na empresa para criar card CRM:", companyId);
            } else {
              const cardPayload: Record<string, any> = {
                company_id: companyId,
                user_id: effectiveUserId,
                numero: String(chatId),
                nome: customerName,
                canal_chat: "telegram",
                canal_entrada: "telegram",
                ultima_mensagem: finalTexto.slice(0, 240),
                ultima_em: nowCardIso,
                primeiro_contato_em: nowCardIso,
              };
              if (firstStage) {
                cardPayload.pipeline_id = firstStage.pipeline_id;
                cardPayload.stage_id = firstStage.id;
                cardPayload.status = firstStage.nome;
                cardPayload.entrou_stage_em = nowCardIso;
              }
              if (ownerId) cardPayload.owner_id = ownerId;

              const { data: newCard, error: newCardErr } = await (supabaseAdmin as any)
                .from("crm_cards")
                .insert(cardPayload)
                .select("id, stage_id")
                .maybeSingle();

              if (newCardErr && newCardErr.code === "23505") {
                const { data: racedCard } = await (supabaseAdmin as any)
                  .from("crm_cards")
                  .select("id, stage_id")
                  .eq("company_id", companyId)
                  .eq("numero", String(chatId))
                  .order("updated_at", { ascending: false })
                  .limit(1)
                  .maybeSingle();
                cardId = racedCard?.id || null;
                resolvedStageId = racedCard?.stage_id || null;
              } else if (newCardErr) {
                console.warn("[telegram-webhook] Falha ao criar card CRM:", newCardErr.message);
              } else {
                cardId = newCard?.id || null;
                resolvedStageId = newCard?.stage_id || null;
                try {
                  const { emitWebhook } = await import("@/lib/webhooks.server");
                  await emitWebhook(companyId, "lead.created", {
                    id: cardId,
                    nome: customerName,
                    numero: String(chatId),
                    canal: "telegram",
                    ultima_mensagem: finalTexto.slice(0, 240),
                  });
                } catch {
                  // best-effort
                }
              }
            }
          } else {
            const patchCard: Record<string, any> = {
              canal_chat: "telegram",
              ultima_mensagem: finalTexto.slice(0, 240),
              ultima_em: nowCardIso,
            };
            if (!isMerchantEcho && customerName) {
              patchCard.nome = customerName;
            }
            const { error: updCardErr } = await (supabaseAdmin as any)
              .from("crm_cards")
              .update(patchCard)
              .eq("id", existingCard.id);
            if (updCardErr) {
              console.warn("[telegram-webhook] Falha ao atualizar card CRM:", updCardErr.message);
            }
          }

          // 10. Despachar para o motor de automatizações multicanal (somente entradas reais de cliente)
          if (!isMerchantEcho && insertedMsg?.id) {
            const safeInstanceId = instanceId || (connectionId ? `tg_conn_${connectionId}` : "telegram");
            const isUntranscribedAudio = mediaType === "audio" && !texto.trim();
            const eventText = texto.trim() ? texto : isUntranscribedAudio ? "[ÁUDIO]" : "";
            const { recordInboundAutomationEvent } = await import("@/lib/automations/inbound-events.server");
            await recordInboundAutomationEvent({
              companyId,
              messageId: insertedMsg.id,
              source: "telegram",
              instanceId: safeInstanceId,
              payload: {
                cardId,
                messageId: insertedMsg.id,
                phone: String(chatId),
                text: eventText,
                channel: "telegram",
                instanceId: instanceId || null,
                provider: "telegram",
                externalConversationId: String(chatId),
                author: "contact",
                direction: "incoming",
                kind: mediaProxiedUrl ? mediaType : "text",
                isGroup: Boolean(msg.chat?.type === "group" || msg.chat?.type === "supergroup"),
                stageId: resolvedStageId,
                responderEmAudio: mediaType === "audio",
                isAudioMessage: isUntranscribedAudio,
              },
            });
          }

          if (connectionId && update?.update_id) {
            const { error: outboxErr } = await (supabaseAdmin as any)
              .from("telegram_inbound_events")
              .update({ state: "processed", last_error: null, updated_at: new Date().toISOString() })
              .eq("connection_id", connectionId)
              .eq("event_key", String(update.update_id));
            if (outboxErr) {
              console.warn("[telegram-webhook] Falha ao marcar evento como processed:", outboxErr.message);
            }
          }
        } catch (e: any) {
          console.error("[telegram-webhook] Erro durante processamento do webhook:", e?.message || e);
          if (connectionId && update?.update_id) {
            try {
              await (supabaseAdmin as any)
                .from("telegram_inbound_events")
                .update({
                  state: "failed",
                  last_error: String(e?.message || e).slice(0, 500),
                  updated_at: new Date().toISOString(),
                })
                .eq("connection_id", connectionId)
                .eq("event_key", String(update.update_id));
            } catch (failErr) {
              console.warn("[telegram-webhook] Falha ao registrar estado failed no outbox:", failErr);
            }
          }
          // Responder 500 para que Telegram reintente entregas fallidas en vez de descartar el mensaje
          return new Response("error", { status: 500 });
        }

        return new Response("ok", { status: 200 });
      },
    },
  },
});
