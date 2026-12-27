import { getMetaWhatsAppConfig } from "@/lib/meta-whatsapp-config.server";

const FETCH_TIMEOUT_MS = 15_000;
const ALLOWED_MEDIA_HOST_SUFFIXES = [".fbsbx.com", ".facebook.com", ".whatsapp.net", ".fbcdn.net"];
const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_MEDIA_REDIRECTS = 2;

async function graphBase(): Promise<string> {
  const cfg = await getMetaWhatsAppConfig();
  return `https://graph.facebook.com/${cfg.graphVersion || "v25.0"}`;
}

function assertMetaMediaUrl(rawUrl: string): string {
  const u = new URL(rawUrl);
  if (u.protocol !== "https:") throw new Error("URL de mídia Meta bloqueada (não-HTTPS)");
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  const allowed = ALLOWED_MEDIA_HOST_SUFFIXES.some((s) => host === s.slice(1) || host.endsWith(s));
  if (!allowed) throw new Error(`Host de mídia Meta não permitido: ${host}`);
  return u.toString();
}

async function graphRequest<T = any>(
  path: string,
  init: { method?: string; token: string; body?: unknown; timeoutMs?: number },
): Promise<T> {
  const base = await graphBase();
  const url = path.startsWith("http") ? path : `${base}${path.startsWith("/") ? "" : "/"}${path}`;
  const res = await fetch(url, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${init.token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(init.timeoutMs ?? FETCH_TIMEOUT_MS),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const metaErr = json?.error;
    const baseMsg = metaErr?.error_user_msg || metaErr?.message || `Meta Graph API HTTP ${res.status}`;
    const titlePrefix =
      metaErr?.error_user_title && metaErr?.error_user_msg && !baseMsg.includes(metaErr.error_user_title)
        ? `${metaErr.error_user_title}: `
        : "";
    const codeParts: string[] = [];
    if (metaErr?.code) codeParts.push(`code ${metaErr.code}`);
    if (metaErr?.error_subcode) codeParts.push(`subcode ${metaErr.error_subcode}`);
    const codeSuffix = codeParts.length > 0 ? ` (${codeParts.join(", ")})` : "";
    throw new Error(`${titlePrefix}${baseMsg}${codeSuffix}`);
  }
  return json as T;
}

function normalizeRecipient(numero: string): string {
  const trimmed = String(numero || "").trim();
  // Preserva BSUID alfanumérico caso venha de usuário com username
  if (/[a-zA-Z]/.test(trimmed) && !trimmed.includes("@")) return trimmed;
  return trimmed.replace(/\D/g, "");
}

function withContext(replyToExternalMessageId?: string | null) {
  if (replyToExternalMessageId && replyToExternalMessageId.startsWith("wamid.")) {
    return { context: { message_id: replyToExternalMessageId } };
  }
  return {};
}

export async function metaWaUploadMedia(params: {
  phoneNumberId: string;
  token: string;
  bytes: Uint8Array;
  mimeType: string;
  fileName?: string;
}): Promise<string> {
  const base = await graphBase();
  const cleanMime = params.mimeType.split(";")[0].trim() || "audio/ogg";
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", cleanMime);
  form.append(
    "file",
    new Blob([Buffer.from(params.bytes)], { type: cleanMime }),
    params.fileName || "media.ogg",
  );

  const res = await fetch(`${base}/${encodeURIComponent(params.phoneNumberId)}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${params.token}` },
    body: form,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json?.id) {
    throw new Error(json?.error?.message || `Falha ao subir mídia Meta (HTTP ${res.status})`);
  }
  return String(json.id);
}

export async function metaWaSendText(params: {
  phoneNumberId: string;
  token: string;
  to: string;
  text: string;
  replyToExternalMessageId?: string | null;
}) {
  const res = await graphRequest<{ messages?: Array<{ id: string }> }>(
    `/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      token: params.token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeRecipient(params.to),
        type: "text",
        ...withContext(params.replyToExternalMessageId),
        text: { preview_url: true, body: params.text },
      },
    },
  );
  const messageId = res?.messages?.[0]?.id ?? "";
  return { ok: true, id: messageId, messageId, key: { id: messageId }, raw: res };
}

export async function metaWaSendMedia(params: {
  phoneNumberId: string;
  token: string;
  to: string;
  type: "image" | "video" | "document" | "audio";
  url?: string;
  mediaId?: string;
  caption?: string;
  fileName?: string;
  mimeType?: string;
  replyToExternalMessageId?: string | null;
}) {
  let mediaId = params.mediaId;
  let link = params.url;

  // P0-5: Se for data: URI (ex: áudio WebM->OGG base64), subir para /{phone_number_id}/media
  if (!mediaId && link && link.startsWith("data:")) {
    const match = /^data:([^;,]+)(?:;[^,]+)*;base64,(.+)$/i.exec(link);
    if (!match) throw new Error("Data URI inválida para envio via Meta Cloud API");
    const estimatedBytes = Math.floor((match[2].length * 3) / 4);
    if (estimatedBytes > MAX_MEDIA_BYTES) {
      throw new Error(`Mídia excede o limite máximo de ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB para Meta Cloud API`);
    }
    const mimeType = params.mimeType || match[1] || "audio/ogg";
    const bytes = new Uint8Array(Buffer.from(match[2], "base64"));
    const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "mp4" : "bin";
    mediaId = await metaWaUploadMedia({
      phoneNumberId: params.phoneNumberId,
      token: params.token,
      bytes,
      mimeType,
      fileName: params.fileName || `upload.${ext}`,
    });
    link = undefined;
  }

  const mediaPayload: Record<string, any> = mediaId ? { id: mediaId } : { link };
  if (params.caption && (params.type === "image" || params.type === "video" || params.type === "document")) {
    mediaPayload.caption = params.caption;
  }
  if (params.fileName && params.type === "document") {
    mediaPayload.filename = params.fileName;
  }

  const res = await graphRequest<{ messages?: Array<{ id: string }> }>(
    `/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      token: params.token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeRecipient(params.to),
        type: params.type,
        ...withContext(params.replyToExternalMessageId),
        [params.type]: mediaPayload,
      },
    },
  );
  const messageId = res?.messages?.[0]?.id ?? "";
  return { ok: true, id: messageId, messageId, key: { id: messageId }, raw: res };
}

export async function metaWaSendLocation(params: {
  phoneNumberId: string;
  token: string;
  to: string;
  latitude: number;
  longitude: number;
  name?: string | null;
  address?: string | null;
  replyToExternalMessageId?: string | null;
}) {
  const res = await graphRequest<{ messages?: Array<{ id: string }> }>(
    `/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      token: params.token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeRecipient(params.to),
        type: "location",
        ...withContext(params.replyToExternalMessageId),
        location: {
          latitude: params.latitude,
          longitude: params.longitude,
          ...(params.name ? { name: params.name } : {}),
          ...(params.address ? { address: params.address } : {}),
        },
      },
    },
  );
  const messageId = res?.messages?.[0]?.id ?? "";
  return { ok: true, id: messageId, messageId, key: { id: messageId }, raw: res };
}

export async function metaWaSendTemplate(params: {
  phoneNumberId: string;
  token: string;
  to: string;
  name: string;
  language: string;
  components?: unknown[];
}) {
  const res = await graphRequest<{ messages?: Array<{ id: string }> }>(
    `/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      token: params.token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeRecipient(params.to),
        type: "template",
        template: {
          name: params.name,
          language: { code: params.language || "pt_BR" },
          ...(params.components?.length ? { components: params.components } : {}),
        },
      },
    },
  );
  const messageId = res?.messages?.[0]?.id ?? "";
  return { ok: true, id: messageId, messageId, key: { id: messageId }, raw: res };
}

export async function metaWaSendInteractive(params: {
  phoneNumberId: string;
  token: string;
  to: string;
  title?: string;
  body: string;
  footer?: string;
  imageUrl?: string;
  listButtonText?: string;
  options: Array<{
    id: string;
    label: string;
    type?: "quick_reply" | "url" | "call" | "copy";
    url?: string;
  }>;
  replyToExternalMessageId?: string | null;
}) {
  const opts = params.options || [];
  const safeBody = String(params.body || "").trim();
  if (opts.length === 0 || !safeBody) {
    throw new Error("metaWaSendInteractive requiere texto y al menos 1 opción");
  }

  const allQuickReply = opts.every((o) => !o.type || o.type === "quick_reply");
  const isSingleCtaUrl =
    opts.length === 1 &&
    opts[0].type === "url" &&
    /^https:\/\//i.test(String(opts[0].url || "").trim());

  // Meta Cloud API rechaza botones reply duplicados tras recortar a 20 caracteres (#131009).
  // Si hay colisión en 20 chars pero no en 24 chars, escalamos limpiamente a lista interactiva.
  const buttonTitles20 = opts.map((o) => String(o.label || o.id).trim().slice(0, 20));
  const buttonTitlesUnique20 = new Set(buttonTitles20.map((t) => t.toLowerCase())).size === opts.length;
  const rowTitles24 = opts.map((o) => String(o.label || o.id).trim().slice(0, 24));
  const rowTitlesUnique24 = new Set(rowTitles24.map((t) => t.toLowerCase())).size === opts.length;

  let interactive: Record<string, any>;

  if (isSingleCtaUrl) {
    const opt = opts[0];
    interactive = {
      type: "cta_url",
      ...(params.imageUrl && /^https:\/\//i.test(params.imageUrl)
        ? { header: { type: "image", image: { link: params.imageUrl } } }
        : params.title
          ? { header: { type: "text", text: params.title.slice(0, 60) } }
          : {}),
      body: { text: safeBody.slice(0, 1024) },
      ...(params.footer ? { footer: { text: params.footer.slice(0, 60) } } : {}),
      action: {
        name: "cta_url",
        parameters: {
          display_text: String(opt.label || "Abrir").trim().slice(0, 20),
          url: String(opt.url).trim(),
        },
      },
    };
  } else if (allQuickReply && opts.length <= 3 && buttonTitlesUnique20) {
    interactive = {
      type: "button",
      ...(params.imageUrl && /^https:\/\//i.test(params.imageUrl)
        ? { header: { type: "image", image: { link: params.imageUrl } } }
        : params.title
          ? { header: { type: "text", text: params.title.slice(0, 60) } }
          : {}),
      body: { text: safeBody.slice(0, 1024) },
      ...(params.footer ? { footer: { text: params.footer.slice(0, 60) } } : {}),
      action: {
        buttons: opts.map((o, idx) => ({
          type: "reply",
          reply: {
            id: String(o.id).slice(0, 256),
            title: buttonTitles20[idx],
          },
        })),
      },
    };
  } else if (allQuickReply && rowTitlesUnique24) {
    interactive = {
      type: "list",
      ...(params.title ? { header: { type: "text", text: params.title.slice(0, 60) } } : {}),
      body: { text: safeBody.slice(0, 1024) },
      ...(params.footer ? { footer: { text: params.footer.slice(0, 60) } } : {}),
      action: {
        button: String(params.listButtonText || "Ver opciones").slice(0, 20),
        sections: [
          {
            title: String(params.title || "Opciones").slice(0, 24),
            rows: opts.slice(0, 10).map((o, idx) => ({
              id: String(o.id).slice(0, 200),
              title: rowTitles24[idx],
            })),
          },
        ],
      },
    };
  } else {
    throw new Error("UNSUPPORTED_META_INTERACTIVE_MIX");
  }

  const res = await graphRequest<{ messages?: Array<{ id: string }> }>(
    `/${encodeURIComponent(params.phoneNumberId)}/messages`,
    {
      token: params.token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizeRecipient(params.to),
        type: "interactive",
        ...withContext(params.replyToExternalMessageId),
        interactive,
      },
    },
  );
  const messageId = res?.messages?.[0]?.id ?? "";
  return { ok: true, id: messageId, messageId, key: { id: messageId }, raw: res };
}

export async function metaWaDownloadMedia(mediaId: string, token: string): Promise<{
  bytes: Uint8Array;
  mimeType?: string | null;
  fileName?: string | null;
}> {
  const meta = await graphRequest<{ url?: string; mime_type?: string }>(`/${encodeURIComponent(mediaId)}`, { token });
  if (!meta?.url) throw new Error(`Media URL ausente para ${mediaId}`);

  let currentUrl = assertMetaMediaUrl(meta.url);
  const initialHost = new URL(currentUrl).hostname.toLowerCase();
  let binRes: Response | null = null;

  for (let hop = 0; hop <= MAX_MEDIA_REDIRECTS; hop++) {
    const currentHost = new URL(currentUrl).hostname.toLowerCase();
    const headers: Record<string, string> =
      currentHost === initialHost ? { Authorization: `Bearer ${token}` } : {};

    const res = await fetch(currentUrl, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) {
      const location = res.headers.get("location");
      if (!location || hop === MAX_MEDIA_REDIRECTS) {
        throw new Error(`Redirecionamento inválido ou excessivo ao baixar mídia Meta (HTTP ${res.status})`);
      }
      currentUrl = assertMetaMediaUrl(new URL(location, currentUrl).toString());
      continue;
    }

    binRes = res;
    break;
  }

  if (!binRes || !binRes.ok) {
    throw new Error(`Falha ao baixar mídia Meta HTTP ${binRes?.status ?? 0}`);
  }

  const contentLength = Number(binRes.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_MEDIA_BYTES) {
    throw new Error(`Mídia Meta excede o limite de 25 MB (${contentLength} bytes)`);
  }

  let bytes: Uint8Array;
  if (binRes.body) {
    const reader = binRes.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > MAX_MEDIA_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error("Mídia Meta excede o limite de 25 MB durante o download");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const rawBuf = new Uint8Array(await binRes.arrayBuffer());
    if (rawBuf.byteLength > MAX_MEDIA_BYTES) {
      throw new Error(`Mídia Meta excede o limite de 25 MB (${rawBuf.byteLength} bytes)`);
    }
    bytes = rawBuf;
  }

  return {
    bytes,
    mimeType: meta.mime_type ?? binRes.headers.get("content-type"),
    fileName: null,
  };
}

export async function metaWaExchangeCode(code: string): Promise<{ accessToken: string; expiresIn?: number }> {
  const cfg = await getMetaWhatsAppConfig();
  if (!cfg.appId || !cfg.appSecret) {
    throw new Error("App de WhatsApp Oficial não configurada.");
  }
  const base = await graphBase();
  const form = new URLSearchParams({
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    code,
  });
  const res = await fetch(`${base}/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json?.access_token) {
    throw new Error(json?.error?.message || `Falha ao trocar code OAuth (HTTP ${res.status})`);
  }
  if (typeof json.expires_in === "number" && json.expires_in > 0 && json.expires_in < 86400) {
    console.warn(
      `[meta-whatsapp] Atenção: token OAuth retornado com expires_in curto (${json.expires_in}s). Verifique se o config_id está em "Never expire".`,
    );
  }
  return { accessToken: String(json.access_token), expiresIn: json.expires_in };
}

export async function metaWaSubscribeWaba(wabaId: string, token: string) {
  return graphRequest<{ success?: boolean }>(`/${encodeURIComponent(wabaId)}/subscribed_apps`, {
    method: "POST",
    token,
  });
}

export async function metaWaUnsubscribeWaba(wabaId: string, token: string) {
  return graphRequest<{ success?: boolean }>(`/${encodeURIComponent(wabaId)}/subscribed_apps`, {
    method: "DELETE",
    token,
  });
}

export async function metaWaGetAppUserId(token: string): Promise<string | null> {
  try {
    const res = await graphRequest<{ id?: string }>(`/me?fields=id`, { method: "GET", token });
    const id = String(res?.id ?? "").trim();
    return id || null;
  } catch {
    return null;
  }
}

/**
 * Registra un número nuevo de WhatsApp Cloud API estándar (NO Coexistencia).
 * En Coexistencia (is_on_biz_app === true) NUNCA debe llamarse /register.
 */
export async function metaWaRegisterPhoneNumber(
  phoneNumberId: string,
  token: string,
  pin = "000000",
): Promise<{ ok: boolean; error?: string }> {
  try {
    await graphRequest<{ success?: boolean }>(`/${encodeURIComponent(phoneNumberId)}/register`, {
      method: "POST",
      token,
      body: { messaging_product: "whatsapp", pin },
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function metaWaGetPhoneStatus(phoneNumberId: string, token: string) {
  return graphRequest<{
    id?: string;
    display_phone_number?: string;
    verified_name?: string;
    is_on_biz_app?: boolean;
    platform_type?: string;
    quality_rating?: string;
  }>(
    `/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type,quality_rating`,
    { method: "GET", token },
  );
}

export type MetaWabaPhoneNumber = {
  id: string;
  display_phone_number?: string;
  verified_name?: string;
  is_on_biz_app?: boolean;
  platform_type?: string;
};

export async function metaWaListWabaPhoneNumbers(
  wabaId: string,
  token: string,
): Promise<MetaWabaPhoneNumber[]> {
  const res = await graphRequest<{ data?: MetaWabaPhoneNumber[] }>(
    `/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type&limit=25`,
    { method: "GET", token },
  );
  return Array.isArray(res?.data) ? res.data : [];
}

/** Dispara os 2 syncs únicos obrigatórios de Coexistência (janela máxima de 24h pós-onboarding). */
export async function metaWaTriggerCoexistenceSync(phoneNumberId: string, token: string) {
  const results: Record<string, { ok: boolean; error?: string }> = {};
  for (const syncType of ["smb_app_state_sync", "history"] as const) {
    try {
      await graphRequest(`/${encodeURIComponent(phoneNumberId)}/smb_app_data`, {
        method: "POST",
        token,
        body: { messaging_product: "whatsapp", sync_type: syncType },
      });
      results[syncType] = { ok: true };
    } catch (err: any) {
      results[syncType] = { ok: false, error: err?.message || String(err) };
    }
  }
  return results;
}

export function isDirectMetaWaToken(token?: string | null): boolean {
  const t = String(token || "").trim();
  return /^EAA[A-Za-z0-9_-]{20,}$/.test(t);
}

export async function metaWaCreateTemplate(
  wabaId: string,
  token: string,
  payload: { name: string; category: string; language: string; components: unknown[] },
) {
  return graphRequest<{ id?: string; status?: string }>(`/${encodeURIComponent(wabaId)}/message_templates`, {
    method: "POST",
    token,
    body: payload,
  });
}

export async function metaWaEditTemplate(
  metaTemplateId: string,
  token: string,
  payload: { category?: string; components: unknown[] },
) {
  return graphRequest<{ success?: boolean; id?: string }>(`/${encodeURIComponent(metaTemplateId)}`, {
    method: "POST",
    token,
    body: payload,
  });
}

export async function metaWaListTemplates(wabaId: string, token: string, limit = 100) {
  const all: any[] = [];
  let nextPath: string | null = `/${encodeURIComponent(wabaId)}/message_templates?limit=${limit}`;
  let pages = 0;

  while (nextPath && pages < 10) {
    pages++;
    let res: { data?: any[]; paging?: { next?: string } };
    if (nextPath.startsWith("http://") || nextPath.startsWith("https://")) {
      const r = await fetch(nextPath, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) break;
      res = (await r.json().catch(() => ({}))) as any;
    } else {
      res = await graphRequest<{ data?: any[]; paging?: { next?: string } }>(nextPath, {
        method: "GET",
        token,
      });
    }
    if (Array.isArray(res?.data) && res.data.length > 0) {
      all.push(...res.data);
    }
    nextPath = typeof res?.paging?.next === "string" && res.paging.next.trim() ? res.paging.next.trim() : null;
  }
  return all;
}

export async function metaWaGetTemplateById(templateId: string, token: string) {
  return graphRequest<any>(`/${encodeURIComponent(templateId)}`, {
    method: "GET",
    token,
  });
}

export async function metaWaListTemplatesByName(wabaId: string, token: string, name: string) {
  const qs = new URLSearchParams({ name: String(name || "").trim(), limit: "25" });
  const res = await graphRequest<{ data?: any[] }>(
    `/${encodeURIComponent(wabaId)}/message_templates?${qs.toString()}`,
    { method: "GET", token },
  );
  return Array.isArray(res?.data) ? res.data : [];
}

export async function metaWaDeleteTemplate(
  wabaId: string,
  token: string,
  name: string,
  hsmId?: string | null,
) {
  const qs = new URLSearchParams({ name });
  if (hsmId && String(hsmId).trim()) {
    qs.set("hsm_id", String(hsmId).trim());
  }
  return graphRequest<{ success?: boolean }>(
    `/${encodeURIComponent(wabaId)}/message_templates?${qs.toString()}`,
    { method: "DELETE", token },
  );
}

/**
 * En Coexistencia, si la app móvil de WhatsApp Business no se abre en ~14 días,
 * Meta desconecta la API automáticamente. Helper puro para alertas preventivas.
 */
export function isCoexistenceInactivityAtRisk(
  lastPhoneActivityAt: string | null | undefined,
  warnAfterDays = 11,
  nowMs = Date.now(),
): { atRisk: boolean; daysInactive: number | null } {
  if (!lastPhoneActivityAt) return { atRisk: false, daysInactive: null };
  const ts = Date.parse(lastPhoneActivityAt);
  if (!Number.isFinite(ts)) return { atRisk: false, daysInactive: null };
  const daysInactive = Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
  return { atRisk: daysInactive >= warnAfterDays, daysInactive };
}
