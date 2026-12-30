// Compreensão de mídia recebida pelo WhatsApp para o agente de IA:
// transcreve áudios, descreve imagens/vídeos e lê documentos (PDF) via Gateway GPU próprio (CapiGPU)
// com failover transparente para provedores diretos (OpenAI/Gemini).
// Conexão ao Lovable Gateway desativada para proteger créditos do workspace.

import { getGlobalAiConfigCached } from "./ai-pool.server";
import {
  buildGpuAuthHeaders,
  gpuCircuitBreaker,
  resolveGpuGatewayConfig,
  type ResolvedGpuGatewayConfig,
} from "./gpu-gateway.server";

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function getMasterAiKeys(): Promise<{
  openAiKey: string;
  geminiKey: string;
  gpuCfg: ResolvedGpuGatewayConfig;
}> {
  try {
    const gVal = await getGlobalAiConfigCached();
    const openAiKey = (gVal.openai_api_key || process.env.OPENAI_API_KEY || "").trim();
    const geminiKey = (gVal.gemini_api_key || process.env.GEMINI_API_KEY || "").trim();
    return {
      openAiKey: openAiKey.startsWith("dk-") ? "" : openAiKey,
      geminiKey,
      gpuCfg: resolveGpuGatewayConfig(gVal),
    };
  } catch {
    const open = (process.env.OPENAI_API_KEY || "").trim();
    return {
      openAiKey: open.startsWith("dk-") ? "" : open,
      geminiKey: (process.env.GEMINI_API_KEY || "").trim(),
      gpuCfg: resolveGpuGatewayConfig({}),
    };
  }
}

async function download(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  try {
    const MAX_MEDIA_UNDERSTANDING_BYTES = 15 * 1024 * 1024;
    if (!url) return null;
    if (url.startsWith("data:")) {
      const commaIdx = url.indexOf(",");
      if (commaIdx === -1) return null;
      const meta = url.slice(0, commaIdx);
      const b64 = url.slice(commaIdx + 1);
      if (b64.length > Math.ceil((MAX_MEDIA_UNDERSTANDING_BYTES * 4) / 3) + 16) return null;
      const mimeMatch = meta.match(/^data:([^;,]+)/i);
      const mime = mimeMatch?.[1] || "application/octet-stream";
      const buf = new Uint8Array(Buffer.from(b64, "base64"));
      if (!buf.byteLength || buf.byteLength > MAX_MEDIA_UNDERSTANDING_BYTES) return null;
      return { bytes: buf, mime };
    }

    const absolute = url.startsWith("http")
      ? url
      : `${process.env["PUBLIC_APP_URL"] || process.env["PUBLIC_BASE_URL"] || ""}${url}`;
    if (!absolute.startsWith("http")) return null;
    const { isSafeUrl } = await import("@/lib/public-security.server");
    if (!isSafeUrl(absolute)) return null;
    const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
    await assertSafeWebhookUrlWithDns(absolute);
    const res = await fetch(absolute, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const declaredLen = Number(res.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_MEDIA_UNDERSTANDING_BYTES) return null;
    const reader = res.body?.getReader();
    let buf: Uint8Array;
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > MAX_MEDIA_UNDERSTANDING_BYTES) {
              await reader.cancel().catch(() => null);
              return null;
            }
            chunks.push(value);
          }
        }
      } finally {
        reader.releaseLock();
      }
      buf = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        buf.set(c, offset);
        offset += c.byteLength;
      }
    } else {
      buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > MAX_MEDIA_UNDERSTANDING_BYTES) return null;
    }
    if (!buf.byteLength) return null;
    return { bytes: buf, mime: res.headers.get("content-type") || "application/octet-stream" };
  } catch {
    return null;
  }
}

const MAX_GEMINI_INLINE_BYTES = 8 * 1024 * 1024; // 8 MB

async function callGeminiMultimodal(params: {
  geminiKey: string;
  prompt: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<string | null> {
  const { geminiKey, prompt, mimeType, bytes } = params;
  if (!geminiKey || !bytes.byteLength || bytes.byteLength > MAX_GEMINI_INLINE_BYTES) {
    return null;
  }
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType,
                    data: toBase64(bytes),
                  },
                },
              ],
            },
          ],
        }),
      },
    );
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const out = (json?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Transcreve um áudio recebido via Gateway GPU (faster-whisper) primeiro, com failover para OpenAI Whisper / Gemini. */
export async function transcribeIncomingAudio(url: string, mime?: string | null): Promise<string | null> {
  const { openAiKey, geminiKey, gpuCfg } = await getMasterAiKeys();
  const canUseGpu = gpuCfg.configured && gpuCfg.mediaEnabled && gpuCircuitBreaker.canAttempt();
  if (!canUseGpu && !openAiKey && !geminiKey) return null;

  const file = await download(url);
  if (!file || file.bytes.byteLength < 512) return null;
  const finalMime = (mime || file.mime || "audio/ogg").split(";")[0];
  const extMap: Record<string, string> = {
    "audio/ogg": "ogg",
    "audio/opus": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "mp4",
    "audio/webm": "webm",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
  };
  const ext = extMap[finalMime] || "ogg";

  if (canUseGpu) {
    const form = new FormData();
    form.append("model", "faster-whisper-large-v3-turbo");
    form.append("response_format", "json");
    form.append("file", new Blob([file.bytes.buffer as ArrayBuffer], { type: finalMime }), `audio.${ext}`);

    try {
      const res = await fetch(`${gpuCfg.v1Url}/audio/transcriptions`, {
        method: "POST",
        headers: buildGpuAuthHeaders(gpuCfg.apiKey),
        signal: AbortSignal.timeout(45_000),
        body: form,
      });
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const txt = (json?.text || "").trim();
        if (txt) return txt;
      }
    } catch {
      // Failover silencioso para OpenAI Whisper / Gemini sem derrubar circuit breaker do LLM por falha isolada de áudio
    }
  }

  if (openAiKey) {
    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("file", new Blob([file.bytes.buffer as ArrayBuffer], { type: finalMime }), `audio.${ext}`);

    try {
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openAiKey}` },
        signal: AbortSignal.timeout(30_000),
        body: form,
      });
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const txt = (json?.text || "").trim();
        if (txt) return txt;
      }
    } catch {}
  }

  if (geminiKey) {
    const geminiMime = finalMime.startsWith("audio/") ? finalMime : "audio/ogg";
    return await callGeminiMultimodal({
      geminiKey,
      prompt:
        "Transcribe con fidelidad todo el contenido hablado en este audio al texto exacto, sin agregar comentarios ni inventar palabras.",
      mimeType: geminiMime,
      bytes: file.bytes,
    });
  }

  return null;
}

/** Descreve uma imagem ou lê um documento PDF (até 8 MB) via Gateway GPU (Qwen3-VL + PDF 2 capas) com failover OpenAI/Gemini. */
export async function describeIncomingFile(
  url: string,
  tipo: "image" | "video" | "document",
  mime?: string | null,
  caption?: string | null,
  options?: { provider?: string; model?: string; customPrompt?: string; bytes?: Uint8Array },
): Promise<string | null> {
  if (tipo === "video") return null; // Vídeo requer processamento assíncrono complexo

  const { openAiKey, geminiKey, gpuCfg } = await getMasterAiKeys();
  const canUseGpu = gpuCfg.configured && gpuCfg.mediaEnabled && gpuCircuitBreaker.canAttempt();
  if (!canUseGpu && !openAiKey && !geminiKey) return null;

  const file = options?.bytes
    ? { bytes: options.bytes, mime: mime || "application/octet-stream" }
    : await download(url);
  if (!file || !file.bytes.byteLength || file.bytes.byteLength > MAX_GEMINI_INLINE_BYTES) return null;
  const finalMime = (mime || file.mime || "application/octet-stream").split(";")[0].toLowerCase();

  const defaultInstruction =
    tipo === "document"
      ? "Analiza este documento enviado por el cliente. Si es un comprobante de pago, factura, presupuesto o contrato, extrae de manera estructurada con subtítulos, viñetas y negritas: Tipo de documento, Estatus, Montos y monedas, Número de referencia/factura, Bancos o entidades emisora y receptora, Fecha/hora y Partes involucradas. Responde en el mismo idioma del documento (español por defecto) con formato limpio, espaciado y profesional."
      : "Analiza y describe de forma estructurada esta imagen enviada por el cliente. Si es un comprobante de pago (ej. Pago Móvil, Transferencia bancaria, Zelle), factura o recibo, extrae detalladamente con subtítulos, viñetas y negritas: Estatus de la transacción, Monto y moneda, Banco emisor y receptor, Número de referencia, Fecha y hora, y Datos de las partes (teléfono, cédula o beneficiario). Si es un producto o foto general, describe lo que aparece con textos y detalles útiles. Responde en el mismo idioma del contenido (español por defecto) con formato limpio, ordenado y espaciado.";
  const customPrompt = String(options?.customPrompt || "").trim();
  const basePrompt = customPrompt || defaultInstruction;
  const promptText = caption ? `${basePrompt}\nLegenda do cliente: ${caption}` : basePrompt;

  if (tipo === "document") {
    if (finalMime !== "application/pdf" || file.bytes.byteLength > MAX_GEMINI_INLINE_BYTES) {
      return null;
    }
    // Camada 1 + 2 via Gateway GPU (pypdfium2 texto nativo -> rasterização máx. 2 páginas -> Qwen3-VL Vision)
    if (canUseGpu) {
      try {
        const form = new FormData();
        form.append("file", new Blob([file.bytes.buffer as ArrayBuffer], { type: "application/pdf" }), "documento.pdf");
        form.append("prompt", promptText);
        form.append("max_pages", "2");
        const res = await fetch(`${gpuCfg.v1Url}/pdf/extract`, {
          method: "POST",
          headers: buildGpuAuthHeaders(gpuCfg.apiKey),
          signal: AbortSignal.timeout(60_000),
          body: form,
        });
        if (res.ok) {
          const json: any = await res.json().catch(() => null);
          const out = String(json?.analysis || json?.text || "").trim();
          if (out) return out;
        }
      } catch {
        // Fallback automático para Gemini abaixo
      }
    }
    if (!geminiKey) return null;
    return await callGeminiMultimodal({
      geminiKey,
      prompt: promptText,
      mimeType: "application/pdf",
      bytes: file.bytes,
    });
  }

  const tryGpuVision = async (): Promise<string | null> => {
    if (!canUseGpu) return null;
    const imgMime = finalMime.startsWith("image/") ? finalMime : "image/jpeg";
    const dataUrl = `data:${imgMime};base64,${toBase64(file.bytes)}`;
    const content: any[] = [
      { type: "text", text: promptText },
      { type: "image_url", image_url: { url: dataUrl } },
    ];
    try {
      const res = await fetch(`${gpuCfg.v1Url}/chat/completions`, {
        method: "POST",
        headers: {
          ...buildGpuAuthHeaders(gpuCfg.apiKey),
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: gpuCfg.model,
          messages: [{ role: "user", content }],
          max_tokens: 2048,
        }),
      });
      if (!res.ok) return null;
      const json: any = await res.json().catch(() => null);
      const out = (json?.choices?.[0]?.message?.content || "").trim();
      return out || null;
    } catch {
      return null;
    }
  };

  const tryOpenAiVision = async (): Promise<string | null> => {
    if (!openAiKey) return null;
    const dataUrl = `data:${finalMime};base64,${toBase64(file.bytes)}`;
    const content: any[] = [
      { type: "text", text: promptText },
      { type: "image_url", image_url: { url: dataUrl } },
    ];
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content }],
        }),
      });
      if (!res.ok) return null;
      const json: any = await res.json().catch(() => null);
      const out = (json?.choices?.[0]?.message?.content || "").trim();
      return out || null;
    } catch {
      return null;
    }
  };

  const tryGeminiVision = async (): Promise<string | null> => {
    if (!geminiKey) return null;
    const imgMime = finalMime.startsWith("image/") ? finalMime : "image/jpeg";
    return await callGeminiMultimodal({
      geminiKey,
      prompt: promptText,
      mimeType: imgMime,
      bytes: file.bytes,
    });
  };

  if (canUseGpu) {
    const gpuOut = await tryGpuVision();
    if (gpuOut) return gpuOut;
  }

  if (options?.provider === "gemini" && geminiKey) {
    return (await tryGeminiVision()) ?? (await tryOpenAiVision());
  }
  return (await tryOpenAiVision()) ?? (await tryGeminiVision());
}

/** Gera áudio (base64) a partir de um texto, via OpenAI TTS direto se houver chave. */
export async function textToSpeechBase64(texto: string): Promise<string | null> {
  const { openAiKey } = await getMasterAiKeys();
  if (!openAiKey) return null;

  try {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: "tts-1",
        input: texto.slice(0, 1500),
        voice: "alloy",
        response_format: "mp3",
      }),
    });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.byteLength) return null;
    return toBase64(bytes);
  } catch {
    return null;
  }
}

/**
 * Converte a mídia recebida em texto que o agente de IA consegue entender.
 * Retorna null quando não há nada aproveitável.
 */
export async function understandIncomingMedia(params: {
  url: string | null;
  tipo: string | null;
  mime?: string | null;
  caption?: string | null;
}): Promise<{ texto: string; isAudio: boolean } | null> {
  const { url, tipo, mime, caption } = params;
  if (!url || !tipo) return null;
  try {
    if (tipo === "audio") {
      const t = await transcribeIncomingAudio(url, mime);
      if (!t) return null;
      return { texto: t, isAudio: true };
    }
    if (tipo === "image" || tipo === "video" || tipo === "document") {
      const d = await describeIncomingFile(url, tipo, mime, caption);
      if (!d) return null;
      const rotulo = tipo === "document" ? "documento" : tipo === "video" ? "vídeo" : "imagem";
      const legenda = caption ? `\nLegenda: ${caption}` : "";
      return { texto: `[O cliente enviou uma ${rotulo}. Conteúdo: ${d}]${legenda}`, isAudio: false };
    }
  } catch (e: any) {
    console.warn("[media-understanding] failed:", e?.message);
  }
  return null;
}

/**
 * Obtiene la descripción de una imagen/documento desde el caché (raw_payload.ai_media_description)
 * o la analiza UNA ÚNICA VEZ y la persiste en PostgreSQL para futuros contextos.
 */
export async function getOrAnalyzeMessageMedia(
  supabaseAdmin: any,
  msg: {
    id: string;
    midia_url?: string | null;
    midia_tipo?: string | null;
    midia_mime?: string | null;
    texto?: string | null;
    raw_payload?: any;
  },
  companyId: string,
  options?: { provider?: string; model?: string },
): Promise<string | null> {
  if (!msg.midia_url || (msg.midia_tipo !== "image" && msg.midia_tipo !== "document")) {
    return null;
  }

  // 1. Verificar si ya fue analizado previamente (Caché persistido en BD)
  const cached =
    msg.raw_payload?.ai_media_description ||
    (typeof msg.raw_payload === "object" && msg.raw_payload !== null
      ? (msg.raw_payload as any).ai_media_description
      : null);

  if (cached && typeof cached === "string" && cached.trim().length > 0) {
    return cached.trim();
  }

  // 2. Si no está en caché, analizar una única vez y registrar consumo en ai_pool/créditos
  const startedAt = Date.now();
  try {
    const desc = await describeIncomingFile(
      msg.midia_url,
      msg.midia_tipo as "image" | "document",
      msg.midia_mime,
      msg.texto,
      options,
    );

    if (desc && desc.trim().length > 0) {
      const cleanDesc = desc.trim();
      const currentPayload =
        typeof msg.raw_payload === "object" && msg.raw_payload !== null
          ? { ...msg.raw_payload }
          : {};
      currentPayload.ai_media_description = cleanDesc;
      currentPayload.ai_media_analyzed_at = new Date().toISOString();

      if (msg.id && supabaseAdmin) {
        await supabaseAdmin
          .from("mensagens")
          .update({ raw_payload: currentPayload })
          .eq("id", msg.id);
      }

      if (companyId) {
        try {
          const { recordAiUsageEvent } = await import("./ai-pool.server");
          await recordAiUsageEvent({
            companyId,
            provider: options?.provider || "vision",
            model: options?.model || "media-understanding",
            feature: "media_understanding",
            status: "ok",
            latencyMs: Date.now() - startedAt,
            inputTokens: 0,
            outputTokens: Math.ceil(cleanDesc.length / 4),
            creditsCharged: 1,
            creditRef: msg.id || null,
          });
        } catch (usageErr: any) {
          console.warn("[media-understanding] usage telemetry error:", usageErr?.message);
        }
      }

      if (msg.raw_payload && typeof msg.raw_payload === "object") {
        msg.raw_payload.ai_media_description = cleanDesc;
      }

      return cleanDesc;
    }
  } catch (err: any) {
    console.warn("[getOrAnalyzeMessageMedia] Error analyzing media:", err?.message);
  }

  return null;
}
