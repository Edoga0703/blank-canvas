import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const transcribeAudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { base64: string; mime?: string }) => {
    if (!input?.base64 || typeof input.base64 !== "string") {
      throw new Error("Áudio ausente.");
    }
    return {
      base64: input.base64,
      mime: typeof input.mime === "string" && input.mime.trim() ? input.mime.trim().slice(0, 64) : "audio/webm",
    };
  })
  .handler(async ({ context, data }) => {
    const { resolveCompanyIdCached } = await import("./company-cache");
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    if (!companyId) {
      throw new Error("Empresa não identificada.");
    }

    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conversas.view");

    const { assertCompanyCanUseAi } = await import("./billing/access.server");
    await assertCompanyCanUseAi(companyId);

    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
    if (!(await capacidadeAtiva(context.supabase, companyId, "ia-voz"))) {
      throw new Error("Instale o plugin Transcrição de Áudio na Loja de Plugins.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: globalSettings } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "global_ai_config")
      .maybeSingle();

    const gVal = (globalSettings?.value as any) || {};
    const openAiKey = gVal.openai_api_key || process.env.OPENAI_API_KEY;
    const hasOpenAi = Boolean(openAiKey && !openAiKey.startsWith("dk-"));
    const { buildGpuAuthHeaders, gpuCircuitBreaker, resolveGpuGatewayConfig } = await import("./gpu-gateway.server");
    const gpuCfg = resolveGpuGatewayConfig(gVal);
    const canUseGpu = gpuCfg.configured && gpuCfg.mediaEnabled && gpuCircuitBreaker.canAttempt();

    if (!canUseGpu && !hasOpenAi) {
      return { text: "(Áudio recebido. Transcrição automática de áudio requer Gateway GPU ou chave OpenAI Whisper configurada no Master.)" };
    }

    const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
    if (data.base64.length > Math.ceil(MAX_AUDIO_BYTES * 1.4)) {
      throw new Error("Áudio excede o limite máximo de 15 MB.");
    }

    let bin: Uint8Array<ArrayBuffer>;
    try {
      bin = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    } catch {
      throw new Error("Áudio inválido. Grave novamente.");
    }
    if (bin.byteLength < 1024) {
      throw new Error("Gravação muito curta. Tente novamente.");
    }
    if (bin.byteLength > MAX_AUDIO_BYTES) {
      throw new Error("Áudio excede o limite máximo de 15 MB.");
    }

    const mime = data.mime.split(";")[0];
    const extMap: Record<string, string> = {
      "audio/webm": "webm",
      "audio/mp4": "mp4",
      "audio/mpeg": "mp3",
      "audio/wav": "wav",
      "audio/ogg": "ogg",
    };
    const ext = extMap[mime] || "webm";

    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("response_format", "verbose_json");
    form.append("file", new Blob([bin], { type: mime }), `audio.${ext}`);

    const t0 = Date.now();
    const { recordAiUsageEvent } = await import("./ai-pool.server");

    if (canUseGpu) {
      try {
        const gpuForm = new FormData();
        gpuForm.append("model", "faster-whisper-large-v3-turbo");
        gpuForm.append("response_format", "json");
        gpuForm.append("file", new Blob([bin], { type: mime }), `audio.${ext}`);
        const gpuRes = await fetch(`${gpuCfg.v1Url}/audio/transcriptions`, {
          method: "POST",
          headers: buildGpuAuthHeaders(gpuCfg.apiKey),
          body: gpuForm,
          signal: AbortSignal.timeout(45_000),
        });
        if (gpuRes.ok) {
          const json: any = await gpuRes.json().catch(() => null);
          const txt = String(json?.text || "").trim();
          if (txt) {
            const audioSeconds = Math.max(1, Math.round(Number(json?.duration ?? json?.duration_s) || bin.byteLength / 6000));
            await recordAiUsageEvent({
              companyId,
              userId: context.userId,
              provider: "capigpu",
              model: "faster-whisper-large-v3-turbo",
              feature: "audio_transcribe",
              audioSeconds,
              creditsCharged: Math.max(1, Math.ceil(audioSeconds / 60) * 4),
              latencyMs: Date.now() - t0,
              status: "ok",
            });
            return { text: txt };
          }
        }
      } catch (gpuErr: any) {
        console.warn("[transcribeAudio] CapiGPU Whisper fallback:", gpuErr?.message || gpuErr);
      }
    }

    if (!hasOpenAi) {
      throw new Error("Não foi possível transcrever o áudio no momento.");
    }

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}` },
      body: form,
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      const t = await res.text().catch(() => "");
      console.error("[transcribeAudio] Whisper API error:", res.status, t.slice(0, 200));
      await recordAiUsageEvent({
        companyId,
        userId: context.userId,
        provider: "openai",
        model: "whisper-1",
        feature: "audio_transcribe",
        latencyMs: Date.now() - t0,
        status: res.status === 429 ? "rate_limited" : "error",
        errorMessage: `HTTP ${res.status}: ${t.slice(0, 200)}`,
        creditsCharged: 0,
      });
      throw new Error("Não foi possível transcrever o áudio no momento.");
    }
    const json = await res.json();
    const audioSeconds = Math.max(1, Math.round(Number(json?.duration) || bin.byteLength / 6000));
    await recordAiUsageEvent({
      companyId,
      userId: context.userId,
      provider: "openai",
      model: "whisper-1",
      feature: "audio_transcribe",
      audioSeconds,
      creditsCharged: Math.max(1, Math.ceil(audioSeconds / 60) * 4),
      latencyMs: Date.now() - t0,
      status: "ok",
    });
    return { text: String(json?.text || "").trim() };
  });

/**
 * Transcreve o áudio de uma mensagem do chat (plugin ia-voz).
 * Baixa o arquivo do storage chat-media e envia ao gateway de IA.
 */
export const transcribeChatAudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => {
    const messageId = typeof input?.messageId === "string" ? input.messageId.trim().slice(0, 64) : "";
    if (!messageId) throw new Error("Mensagem ausente.");
    return { messageId };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { resolveCompanyIdCached } = await import("./company-cache");
    const companyId = await resolveCompanyIdCached(supabase, userId);

    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view");

    const { assertCompanyCanUseAi } = await import("./billing/access.server");
    await assertCompanyCanUseAi(companyId);

    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
    if (!(await capacidadeAtiva(supabase, companyId, "ia-voz"))) {
      throw new Error("Instale o plugin Transcrição de Áudio na Loja de Plugins.");
    }

    const { data: msg } = await supabase
      .from("mensagens")
      .select("id,midia_url,midia_tipo,midia_mime,midia_nome,provider,instance_id,whatsapp_message_id")
      .eq("id", data.messageId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!msg || msg.midia_tipo !== "audio") throw new Error("Mensagem de áudio não encontrada.");

    let buf: Uint8Array | null = null;
    let mime = (msg.midia_mime || "audio/ogg").split(";")[0];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1. Tentar carregar de message_attachments (Google Drive se cold_drive; senão Cloudflare R2)
    const { data: att } = await (supabaseAdmin as any)
      .from("message_attachments")
      .select("id, storage_key, storage_account_id, storage_tier, cold_storage_file_id, provider_url, mime_type")
      .eq("mensagem_id", data.messageId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (att?.storage_tier === "cold_drive" && att?.cold_storage_file_id) {
      try {
        const { fetchGoogleDriveFileResponse } = await import("@/lib/storage/google-drive-vault.server");
        const resp = await fetchGoogleDriveFileResponse(att.cold_storage_file_id);
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          buf = new Uint8Array(ab);
          const ct = resp.headers.get("content-type");
          if (ct) mime = ct.split(";")[0];
        }
      } catch (e) {
        console.warn("[transcribe] Erro ao obter áudio do Google Drive:", e);
      }
    } else if (att?.storage_key) {
      try {
        const { resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
        const dlUrl = await resolveR2DownloadUrlAsync(att.storage_key, 3600, att.storage_account_id);
        const resp = await fetch(dlUrl, { signal: AbortSignal.timeout(25_000) });
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          buf = new Uint8Array(ab);
          const ct = resp.headers.get("content-type");
          if (ct) mime = ct.split(";")[0];
        }
      } catch (e) {
        console.warn("[transcribe] Erro ao obter áudio do R2:", e);
      }
    }

    // 2. Tentar decodificar data URI ou baixar de URL direta (att.provider_url ou msg.midia_url) seguindo 302 seguro
    const MAX_AUDIO_URL_BYTES = 15 * 1024 * 1024;
    const candidateAudioUrls: string[] = [];
    if (att?.provider_url && typeof att.provider_url === "string" && att.provider_url.startsWith("http")) {
      candidateAudioUrls.push(att.provider_url);
    }
    if (msg.midia_url && typeof msg.midia_url === "string") {
      if (msg.midia_url.startsWith("data:")) {
        if (!buf) {
          const commaIdx = msg.midia_url.indexOf(",");
          if (commaIdx !== -1) {
            const b64 = msg.midia_url.slice(commaIdx + 1);
            if (b64.length <= Math.ceil((24 * 1024 * 1024 * 4) / 3) + 16) {
              buf = Uint8Array.from(Buffer.from(b64, "base64"));
            }
          }
        }
      } else if (
        (msg.midia_url.startsWith("http://") || msg.midia_url.startsWith("https://")) &&
        !candidateAudioUrls.includes(msg.midia_url)
      ) {
        candidateAudioUrls.push(msg.midia_url);
      }
    }

    if (!buf && candidateAudioUrls.length > 0) {
      const { fetchSafeWithRedirects, readResponseBytesCapped } = await import("@/lib/storage/media-fetch.server");
      for (const candidateUrl of candidateAudioUrls) {
        try {
          const fetched = await fetchSafeWithRedirects(candidateUrl, {
            maxHops: 2,
            timeoutMs: 20_000,
          });
          if (fetched.response?.ok) {
            const downloaded = await readResponseBytesCapped(fetched.response, MAX_AUDIO_URL_BYTES);
            if (downloaded && downloaded.byteLength > 0) {
              buf = downloaded;
              const ct = fetched.response.headers.get("content-type");
              if (ct) mime = ct.split(";")[0];
              // Auto-curación en R2 para que próximas aperturas y transcripciones salgan directo de R2
              if (!att?.storage_key) {
                try {
                  const { storeMediaObject } = await import("@/lib/storage/r2.server");
                  const stored = await storeMediaObject({
                    companyId,
                    bytes: buf,
                    mimeType: mime,
                    fileName: msg.midia_nome || "audio.ogg",
                  });
                  if (att?.id) {
                    await (supabaseAdmin as any)
                      .from("message_attachments")
                      .update({
                        storage_tier: "hot_r2",
                        storage_account_id: stored.storageAccountId ?? null,
                        storage_key: stored.storageKey,
                        storage_url: stored.storageUrl,
                        mime_type: stored.mimeType,
                        file_name: stored.fileName,
                        size_bytes: stored.sizeBytes,
                        sha256: stored.sha256,
                      })
                      .eq("id", att.id)
                      .eq("company_id", companyId);
                  }
                } catch {
                  // best-effort
                }
              }
              break;
            }
          }
        } catch (e) {
          console.warn("[transcribe] Erro ao baixar URL de mídia:", e);
        }
      }
    }

    // 2b. Se ainda não obtido e for áudio D-API, baixar direto pelo wamid
    if (!buf && (!msg.provider || msg.provider === "dapi" || msg.provider === "dapi_official") && msg.whatsapp_message_id) {
      try {
        let inst: { instance_name: string; external_connection_id?: string | null; instance_token?: string | null } | null = null;
        if (msg.instance_id) {
          const { data: exactInst } = await (supabaseAdmin as any)
            .from("whatsapp_instances")
            .select("instance_name,external_connection_id,instance_token")
            .eq("id", msg.instance_id)
            .eq("company_id", companyId)
            .in("provider", ["dapi", "dapi_official"])
            .maybeSingle();
          if (exactInst?.instance_name) inst = exactInst;
        }
        if (inst?.instance_name) {
          const { dapiDownloadMedia } = await import("./dapi.server");
          const dl = await dapiDownloadMedia(
            inst.external_connection_id || inst.instance_name,
            String(msg.whatsapp_message_id),
            { mimetype: mime },
            inst.instance_token,
          );
          if (dl?.base64) {
            const rawB64 = dl.base64.includes(",") ? dl.base64.split(",")[1] : dl.base64;
            buf = Uint8Array.from(Buffer.from(rawB64, "base64"));
            if (dl.mimetype) mime = dl.mimetype.split(";")[0];
          }
        }
      } catch (e) {
        console.warn("[transcribe] Erro ao baixar áudio via D-API:", e);
      }
    }

    // 3. Fallback para bucket legado Supabase Storage
    if (!buf && msg.midia_url) {
      const { storagePathFromUrl } = await import("./chat-media.functions");
      const path = storagePathFromUrl(msg.midia_url);
      if (path) {
        const { data: file } = await supabaseAdmin.storage.from("chat-media").download(path);
        if (file) {
          buf = new Uint8Array(await file.arrayBuffer());
        }
      }
    }

    if (!buf) throw new Error("Áudio indisponível para transcrição.");
    if (buf.byteLength < 512) throw new Error("Áudio muito curto.");
    if (buf.byteLength > 24 * 1024 * 1024) throw new Error("Áudio muito grande para transcrever.");

    const { data: globalSettings } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "global_ai_config")
      .maybeSingle();

    const gVal = (globalSettings?.value as any) || {};
    const openAiKey = gVal.openai_api_key || process.env.OPENAI_API_KEY;
    const hasOpenAi = Boolean(openAiKey && !openAiKey.startsWith("dk-"));
    const { buildGpuAuthHeaders, gpuCircuitBreaker, resolveGpuGatewayConfig } = await import("./gpu-gateway.server");
    const gpuCfg = resolveGpuGatewayConfig(gVal);
    const canUseGpu = gpuCfg.configured && gpuCfg.mediaEnabled && gpuCircuitBreaker.canAttempt();

    if (!canUseGpu && !hasOpenAi) {
      return { text: "(Áudio recebido no chat. Transcrição automática de áudio requer Gateway GPU ou chave OpenAI Whisper configurada no Master.)" };
    }

    mime = mime || (msg.midia_mime || "audio/ogg").split(";")[0];
    const extMap: Record<string, string> = {
      "audio/webm": "webm",
      "audio/mp4": "mp4",
      "audio/mpeg": "mp3",
      "audio/wav": "wav",
      "audio/ogg": "ogg",
      "audio/opus": "ogg",
    };
    const ext = extMap[mime] || "ogg";

    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("response_format", "verbose_json");
    form.append("file", new Blob([buf as any], { type: mime }), `audio.${ext}`);

    const t0 = Date.now();
    const { recordAiUsageEvent } = await import("./ai-pool.server");

    if (canUseGpu) {
      try {
        const gpuForm = new FormData();
        gpuForm.append("model", "faster-whisper-large-v3-turbo");
        gpuForm.append("response_format", "json");
        gpuForm.append("file", new Blob([buf as any], { type: mime }), `audio.${ext}`);
        const gpuRes = await fetch(`${gpuCfg.v1Url}/audio/transcriptions`, {
          method: "POST",
          headers: buildGpuAuthHeaders(gpuCfg.apiKey),
          body: gpuForm,
          signal: AbortSignal.timeout(45_000),
        });
        if (gpuRes.ok) {
          const json: any = await gpuRes.json().catch(() => null);
          const text = String(json?.text || "").trim();
          if (text) {
            const audioSeconds = Math.max(1, Math.round(Number(json?.duration ?? json?.duration_s) || buf.byteLength / 6000));
            await recordAiUsageEvent({
              companyId,
              userId,
              provider: "capigpu",
              model: "faster-whisper-large-v3-turbo",
              feature: "audio_transcribe",
              audioSeconds,
              creditsCharged: Math.max(1, Math.ceil(audioSeconds / 60) * 4),
              latencyMs: Date.now() - t0,
              status: "ok",
            });
            return { text };
          }
        }
      } catch (gpuErr: any) {
        console.warn("[transcribeChatAudio] CapiGPU Whisper fallback:", gpuErr?.message || gpuErr);
      }
    }

    if (!hasOpenAi) {
      throw new Error("Não foi possível transcrever o áudio no momento.");
    }

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}` },
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      console.error("[transcribeChatAudio] Whisper API error:", res.status, t.slice(0, 200));
      await recordAiUsageEvent({
        companyId,
        userId,
        provider: "openai",
        model: "whisper-1",
        feature: "audio_transcribe",
        latencyMs: Date.now() - t0,
        status: res.status === 429 ? "rate_limited" : "error",
        errorMessage: `HTTP ${res.status}: ${t.slice(0, 200)}`,
        creditsCharged: 0,
      });
      throw new Error("Não foi possível transcrever o áudio no momento.");
    }
    const json = await res.json();
    const audioSeconds = Math.max(1, Math.round(Number(json?.duration) || buf.byteLength / 6000));
    await recordAiUsageEvent({
      companyId,
      userId,
      provider: "openai",
      model: "whisper-1",
      feature: "audio_transcribe",
      audioSeconds,
      creditsCharged: Math.max(1, Math.ceil(audioSeconds / 60) * 4),
      latencyMs: Date.now() - t0,
      status: "ok",
    });
    const text = String(json?.text || "").trim();
    if (!text) throw new Error("Não entendi o áudio.");
    return { text };
  });
