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

    if (!openAiKey || openAiKey.startsWith("dk-")) {
      return { text: "(Áudio recebido. Transcrição automática de áudio requer chave OpenAI Whisper configurada no Master.)" };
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
      .select("id,midia_url,midia_tipo,midia_mime")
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
      .select("storage_key, storage_account_id, storage_tier, cold_storage_file_id, provider_url, mime_type")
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

    // 2. Tentar decodificar data URI ou baixar de URL direta
    if (!buf && msg.midia_url) {
      const MAX_AUDIO_URL_BYTES = 15 * 1024 * 1024;
      if (msg.midia_url.startsWith("data:")) {
        const commaIdx = msg.midia_url.indexOf(",");
        if (commaIdx !== -1) {
          const b64 = msg.midia_url.slice(commaIdx + 1);
          if (b64.length <= Math.ceil((24 * 1024 * 1024 * 4) / 3) + 16) {
            buf = Uint8Array.from(Buffer.from(b64, "base64"));
          }
        }
      } else if (msg.midia_url.startsWith("http://") || msg.midia_url.startsWith("https://")) {
        try {
          const { isSafeUrl } = await import("@/lib/agent-sandbox.server");
          const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
          let currentUrl = msg.midia_url;
          let fRes: Response | null = null;
          for (let hop = 0; hop <= 2; hop++) {
            if (!isSafeUrl(currentUrl)) {
              console.warn("[transcribe] URL bloqueada por política SSRF:", currentUrl);
              fRes = null;
              break;
            }
            await assertSafeWebhookUrlWithDns(currentUrl);
            const resp = await fetch(currentUrl, {
              redirect: "manual",
              signal: AbortSignal.timeout(20_000),
            });
            if (resp.status >= 300 && resp.status < 400) {
              const loc = resp.headers.get("location");
              if (!loc || hop === 2) {
                fRes = null;
                break;
              }
              currentUrl = new URL(loc, currentUrl).toString();
              continue;
            }
            fRes = resp;
            break;
          }
          if (fRes?.ok) {
            const declaredLen = Number(fRes.headers.get("content-length") || 0);
            if (!Number.isFinite(declaredLen) || declaredLen <= MAX_AUDIO_URL_BYTES) {
              const reader = fRes.body?.getReader();
              if (reader) {
                const chunks: Uint8Array[] = [];
                let total = 0;
                let exceeded = false;
                try {
                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                      total += value.byteLength;
                      if (total > MAX_AUDIO_URL_BYTES) {
                        exceeded = true;
                        await reader.cancel().catch(() => null);
                        break;
                      }
                      chunks.push(value);
                    }
                  }
                } finally {
                  reader.releaseLock();
                }
                if (!exceeded && total > 0) {
                  buf = new Uint8Array(total);
                  let offset = 0;
                  for (const c of chunks) {
                    buf.set(c, offset);
                    offset += c.byteLength;
                  }
                }
              } else {
                const ab = await fRes.arrayBuffer();
                if (ab.byteLength <= MAX_AUDIO_URL_BYTES) {
                  buf = new Uint8Array(ab);
                }
              }
            }
          }
        } catch (e) {
          console.warn("[transcribe] Erro ao baixar URL de mídia:", e);
        }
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

    if (!openAiKey || openAiKey.startsWith("dk-")) {
      return { text: "(Áudio recebido no chat. Transcrição automática de áudio requer chave OpenAI Whisper configurada no Master.)" };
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
