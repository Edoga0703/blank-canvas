/**
 * Cliente servidor para D-API WhatsApp (https://docs.d-api.cloud/whatsapp/introducao) — v1.1.14.
 * Proveedor unificado para WhatsApp No Oficial (QR / Pairing Code) y Oficial SaaS (Meta Cloud API).
 */

const DEFAULT_BASE_URL = "https://api.d-api.cloud/api/v1";

export class DapiHttpError extends Error {
  status: number;
  body: any;
  constructor(message: string, status: number, body?: any) {
    super(message);
    this.name = "DapiHttpError";
    this.status = status;
    this.body = body;
  }
}

export function getDapiEnvConfig(): { baseUrl: string; apiKey: string } {
  const baseUrl = String(process.env.DAPI_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  const apiKey = String(process.env.DAPI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("DAPI_API_KEY não configurada");
  }
  return { baseUrl, apiKey };
}

function getApiKey(customKey?: string | null): string {
  const candidate = String(customKey || "").trim();
  // En sesiones dapi_official (Cloud API), instance_token almacena el token de Meta (EAA... / IGAA... / IGQV...),
  // el cual NO es una API Key de D-API y nunca debe enviarse en el header Authorization de D-API.
  const isMetaGraphToken =
    candidate.startsWith("EAA") ||
    candidate.startsWith("IGAA") ||
    candidate.startsWith("IGQV");
  const validCustomKey = candidate && !isMetaGraphToken ? candidate : "";
  if (validCustomKey) return validCustomKey;
  return getDapiEnvConfig().apiKey;
}

export function extractDapiResponseId(res: unknown): string {
  if (!res || typeof res !== "object") return "";
  const r = res as Record<string, any>;
  const candidates = [
    r.messages?.[0]?.id,
    r.data?.messages?.[0]?.id,
    r.messageId,
    r.message_id,
    r.data?.messageId,
    r.data?.message_id,
    r.key?.id,
    r.data?.key?.id,
    r.data?.message?.key?.id,
    r.message?.key?.id,
    r.result?.key?.id,
    r.id,
    r.data?.id,
    r.result?.id,
  ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  const trimmed = candidates.map((v) => v.trim());
  return trimmed.find((v) => v.startsWith("wamid.")) ?? trimmed[0] ?? "";
}

function getBaseUrl(): string {
  const url = process.env.DAPI_BASE_URL || DEFAULT_BASE_URL;
  return url.replace(/\/+$/, "");
}

async function dapiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 15_000,
  customApiKey?: string | null,
): Promise<T> {
  const baseUrl = getBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
  const apiKey = getApiKey(customApiKey);

  const headers: Record<string, string> = {
    Authorization: apiKey,
    "x-api-key": apiKey,
    "Content-Type": "application/json",
    "User-Agent": "Capiconversa-CRM/1.2.26",
    ...(options.headers as Record<string, string>),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      if (res.status === 429 && attempt === 0) {
        const retryAfterRaw = res.headers.get("retry-after");
        let waitMs = 1_500;
        if (retryAfterRaw) {
          const secs = Number(retryAfterRaw);
          if (Number.isFinite(secs) && secs >= 0) {
            waitMs = secs * 1_000;
          } else {
            const parsed = Date.parse(retryAfterRaw);
            if (Number.isFinite(parsed)) {
              waitMs = parsed - Date.now();
            }
          }
        }
        waitMs = Math.min(4_000, Math.max(500, waitMs));
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }

      if (!res.ok) {
        const errMsg =
          data?.message ||
          data?.error ||
          data?.details ||
          `D-API Error (${res.status}): ${text.slice(0, 200)}`;
        throw new DapiHttpError(errMsg, res.status, data);
      }

      return data as T;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new DapiHttpError("D-API Error: unexpected retry exhaustion", 429, null);
}

async function postWithRouteFallback<T = any>(
  primaryEndpoint: string,
  fallbackEndpoint: string,
  bodyObj: Record<string, any>,
  timeoutMs = 15_000,
  apiKey?: string | null,
): Promise<T> {
  try {
    return await dapiFetch<T>(
      primaryEndpoint,
      { method: "POST", body: JSON.stringify(bodyObj) },
      timeoutMs,
      apiKey,
    );
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      return await dapiFetch<T>(
        fallbackEndpoint,
        { method: "POST", body: JSON.stringify(bodyObj) },
        timeoutMs,
        apiKey,
      );
    }
    throw err;
  }
}

export interface DapiCreateSessionParams {
  sessionId: string;
  type?: "unofficial" | "cloud_api";
  connectionMode?: "qr" | "pair" | "pairing";
  webhookUrl?: string;
  phoneNumber?: string;
  pairPhone?: string;
  historySync?: boolean;
}

export interface DapiSessionStatus {
  success: boolean;
  status: "connected" | "connecting" | "disconnected" | "logged_out" | string;
  qrcode?: string | null;
  numero?: string | null;
  raw?: any;
}

/**
 * Normaliza cualquier salida de QR de D-API a un Data URI base64 válido (data:image/png;base64,...)
 * para que el navegador SIEMPRE pueda renderizarlo dentro de <img src={qr} /> sin romperse.
 * Si recibe una URL o cadena raw de WhatsApp (e.g. https://wa.me/settings/linked_devices/... o 2@123...),
 * la convierte a un PNG Data URI usando la biblioteca oficial 'qrcode'.
 */
export async function normalizeQrToDataUrl(raw: string | null | undefined): Promise<string | null> {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // 1. Ya es un data URI de imagen válido
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }

  // 2. Es un base64 directo de PNG o JPEG (cabecera típica de PNG iVBORw0KGgo o JPEG /9j/)
  if (trimmed.startsWith("iVBORw0KGgo") || trimmed.startsWith("/9j/")) {
    return `data:image/png;base64,${trimmed}`;
  }

  // 3. Es una URL o string de emparejamiento de WhatsApp (e.g. https://wa.me/... o 2@...)
  try {
    const { default: QRCode } = await import("qrcode");
    const dataUrl = await QRCode.toDataURL(trimmed, {
      margin: 2,
      width: 320,
      color: { dark: "#000000", light: "#ffffff" },
    });
    return dataUrl;
  } catch (err: any) {
    console.warn("[dapi.server] Erro ao converter string QR via lib qrcode:", err?.message);
    return null;
  }
}

/**
 * Crea una nueva sesión en D-API para un tenant/instancia.
 * Soporta connectionMode "qr" o "pair" (con pairPhone).
 */
export async function dapiCreateSession(params: DapiCreateSessionParams): Promise<{
  success: boolean;
  sessionId: string;
  qrcode?: string | null;
  status?: string;
}> {
  const mode = params.connectionMode === "pairing" ? "pair" : (params.connectionMode || "qr");
  const cleanPhone = (params.pairPhone || params.phoneNumber || "").replace(/\D/g, "");

  const body: Record<string, any> = {
    sessionId: params.sessionId,
    type: params.type || "unofficial",
    connectionMode: mode,
    historySync: params.historySync ?? true,
  };
  if (params.webhookUrl) {
    body.webhookUrl = params.webhookUrl;
  }
  if (cleanPhone) {
    body.phoneNumber = cleanPhone;
    body.pairPhone = cleanPhone;
  }

  const res = await dapiFetch<any>("/sessions", {
    method: "POST",
    body: JSON.stringify(body),
  });

  const candidate =
    res?.qrCodeImage ||
    res?.qrcode ||
    res?.qrCode ||
    res?.session?.qrCodeImage ||
    res?.data?.qrCodeImage ||
    null;
  const qrcode = await normalizeQrToDataUrl(candidate);

  return {
    success: res?.success ?? true,
    sessionId: params.sessionId,
    qrcode,
    status: res?.status || "connecting",
  };
}

/**
 * Obtiene el QR Code actual de una sesión.
 * Consulta primero la ruta canónica GET /sessions/{sessionId}/qr y usa /qr-code como fallback.
 * Normaliza a formato data URI base64 para renderizar directo en <img src={qr} />.
 */
export async function dapiGetQr(sessionId: string): Promise<{
  success: boolean;
  qrcode: string | null;
  status: string;
}> {
  try {
    const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/qr`);
    const candidate =
      res?.qrCodeImage ||
      res?.qrcode ||
      res?.qrCode ||
      res?.data?.qrCodeImage ||
      res?.data?.qrcode ||
      null;
    const qrcode = await normalizeQrToDataUrl(candidate);
    return {
      success: !!qrcode,
      qrcode,
      status: res?.status || (qrcode ? "connecting" : "initialising"),
    };
  } catch {
    try {
      const alt = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/qr-code`);
      const candidate =
        alt?.qrCodeImage ||
        alt?.qrcode ||
        alt?.qrCode ||
        alt?.data?.qrCodeImage ||
        alt?.data?.qrcode ||
        null;
      const qrcode = await normalizeQrToDataUrl(candidate);
      return { success: !!qrcode, qrcode, status: alt?.status || "connecting" };
    } catch {
      return { success: false, qrcode: null, status: "error" };
    }
  }
}

/**
 * Genera u obtiene el código de emparejamiento de 8 dígitos para WhatsApp.
 * Soporta consulta directa GET /sessions/{sessionId}/pair-code y POST /sessions/{sessionId}/pairing-code.
 */
export async function dapiGetPairingCode(
  sessionId: string,
  phoneNumber?: string,
): Promise<{ success: boolean; code: string }> {
  const cleanPhone = (phoneNumber || "").replace(/\D/g, "");

  // 1. Intento GET /sessions/{sessionId}/pair-code (sesión creada en modo pair)
  try {
    const getRes = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/pair-code`);
    const code = getRes?.code || getRes?.pairCode || getRes?.pairingCode || getRes?.data?.code || "";
    if (code) {
      return { success: true, code };
    }
  } catch {
    // Continuar a fallback
  }

  // 2. Fallback POST /sessions/{sessionId}/pairing-code
  try {
    const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/pairing-code`, {
      method: "POST",
      body: JSON.stringify({ phoneNumber: cleanPhone, pairPhone: cleanPhone }),
    });

    const code = res?.code || res?.pairingCode || res?.pairCode || res?.data?.code || "";
    return {
      success: !!code,
      code,
    };
  } catch {
    return {
      success: false,
      code: "",
    };
  }
}

/**
 * Configura o actualiza la URL del webhook de una sesión en D-API.
 * Usa POST /sessions/{sessionId}/webhook con { webhookUrl } verificado en la API de D-API.
 */
export async function dapiSetWebhookConfig(
  sessionId: string,
  webhookUrl: string,
): Promise<{ success: boolean; raw?: any }> {
  try {
    const resBase = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/webhook`, {
      method: "POST",
      body: JSON.stringify({ webhookUrl, enabled: true }),
    }).catch(() => null);

    const allEvents = [
      "messages.received",
      "messages.upsert",
      "messages.sent",
      "message.status",
      "messages.status",
      "message.delivered",
      "message.read",
      "message.deleted",
      "message.edited",
      "message.reaction",
      "messages.reaction",
      "connection.status",
      "connection.qrcode",
      "connection.paircode",
      "session.created",
      "history_sync",
      "history.messages.sent",
      "chats.upsert",
      "chats.update",
      "contacts.upsert",
      "contacts.update",
      "history",
      "smb_app_state_sync",
      "smb_message_echoes",
    ];

    const eventsMap: Record<string, { enabled: boolean; webhookUrl: string }> = {};
    for (const ev of allEvents) {
      eventsMap[ev] = { enabled: true, webhookUrl };
    }

    const resConfig = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/webhook-config`, {
      method: "POST",
      body: JSON.stringify({
        enabled: true,
        type: "per_event",
        events: eventsMap,
      }),
    }).catch(() => null);

    const ok = Boolean(resConfig?.success ?? resBase?.success ?? true);
    return { success: ok, raw: { base: resBase, config: resConfig } };
  } catch (err: any) {
    console.warn(`[dapi.server] Advertencia al configurar webhook para sesión ${sessionId}:`, err?.message);
    return { success: false, raw: err?.message };
  }
}

/**
 * Conecta una cuenta oficial de Meta Cloud API (API Oficial para SaaS).
 * Soporta tanto sesiones creadas/vinculadas por Popup Hospedado (postMessage)
 * como creación directa en POST /sessions con type: "cloud_api".
 */
export async function dapiCreateOfficialConnection(params: {
  sessionId: string;
  wabaId?: string;
  phoneNumberId?: string;
  accessToken?: string;
  webhookUrl?: string;
  webhookMode?: "normalized" | "meta_passthrough";
}): Promise<{ success: boolean; sessionId: string; status: string }> {
  const targetMode = params.webhookMode || "meta_passthrough";
  // 1. Sincronizar webhook en D-API para la sesión o conexión oficial (Popup ou manual)
  // Usamos meta_passthrough para conservar context.id (respuestas citadas), ubicación completa y ediciones de Coexistencia.
  if (params.webhookUrl) {
    await dapiSetWebhookConfig(params.sessionId, params.webhookUrl).catch(() => null);
    await dapiFetch<any>(`/connections/cloud-api/${encodeURIComponent(params.sessionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ webhookUrl: params.webhookUrl, webhookMode: targetMode }),
    }).catch(() => null);
  }

  // 2. Si se suministraron credenciales manuales completas (WABA ID, Phone ID, Token)
  if (params.accessToken && (params.wabaId || params.phoneNumberId)) {
    const manualBody: Record<string, any> = {
      sessionId: params.sessionId,
      wabaId: params.wabaId,
      phoneNumberId: params.phoneNumberId,
      accessToken: params.accessToken,
      ...(params.webhookUrl ? { webhookUrl: params.webhookUrl, webhookMode: targetMode } : {}),
    };

    try {
      await dapiFetch<any>("/connections/cloud-api/manual", {
        method: "POST",
        body: JSON.stringify(manualBody),
      });
    } catch (err: any) {
      if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
        const fallbackBody: Record<string, any> = {
          sessionId: params.sessionId,
          type: "cloud_api",
          wabaId: params.wabaId,
          phoneNumberId: params.phoneNumberId,
          accessToken: params.accessToken,
          ...(params.webhookUrl ? { webhookUrl: params.webhookUrl } : {}),
        };
        await dapiFetch<any>("/sessions", {
          method: "POST",
          body: JSON.stringify(fallbackBody),
        }).catch(() => null);
      } else {
        throw err;
      }
    }
  }

  return {
    success: true,
    sessionId: params.sessionId,
    status: "connected",
  };
}

/**
 * Consulta el estado actual de la sesión.
 * Usa GET /sessions/{sessionId}/status con fallback a GET /sessions/{sessionId}.
 */
export async function dapiGetStatus(sessionId: string): Promise<DapiSessionStatus> {
  try {
    const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}`).catch(() => {
      return dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/status`);
    });
    const sessionObj = res?.session || res?.data?.session || null;
    const payload = res?.data || res;
    const candidateQr =
      payload?.qrCodeImage ||
      res?.qrCodeImage ||
      sessionObj?.qrCodeImage ||
      payload?.qrcode ||
      res?.qrcode ||
      sessionObj?.qrCode ||
      null;
    const qrcode = await normalizeQrToDataUrl(candidateQr);
    const rawStatus = sessionObj?.status || payload?.status || res?.status || (sessionObj?.connected || payload?.connected || res?.connected ? "connected" : "disconnected");
    const numero = sessionObj?.phone || sessionObj?.number || sessionObj?.phoneNumber || res?.profile?.phone || payload?.numero || payload?.phoneNumber || payload?.phone || res?.numero || null;
    return {
      success: true,
      status: rawStatus,
      qrcode,
      numero: numero ? String(numero).replace(/\D/g, "") : null,
      raw: res,
    };
  } catch (err: any) {
    return {
      success: false,
      status: "disconnected",
      raw: err?.message,
    };
  }
}

/**
 * Reinicia una sesión en D-API.
 */
export async function dapiRestartSession(sessionId: string): Promise<boolean> {
  const enc = encodeURIComponent(sessionId);
  try {
    const res = await dapiFetch<any>(`/sessions/${enc}/reconnect`, { method: "GET" });
    return res?.success ?? true;
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      const res = await dapiFetch<any>(`/sessions/${enc}/restart`, { method: "POST" });
      return res?.success ?? true;
    }
    throw err;
  }
}

/**
 * Desconecta una sesión en D-API sin destruir credenciales ni borrar la sesión.
 */
export async function dapiDisconnectSession(sessionId: string): Promise<boolean> {
  const enc = encodeURIComponent(sessionId);
  try {
    const res = await dapiFetch<any>(`/sessions/${enc}/disconnect`, { method: "POST" });
    return res?.success ?? true;
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      return dapiDeleteSession(sessionId);
    }
    throw err;
  }
}

/**
 * Elimina o desconecta una sesión de D-API.
 */
export async function dapiDeleteSession(sessionId: string): Promise<boolean> {
  const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
  return res?.success ?? true;
}

function buildDapiContextInfo(
  cleanTo: string,
  quotedMessageId?: string | null,
  contextInfo?: Record<string, any> | null,
): Record<string, any> | undefined {
  if (contextInfo && typeof contextInfo === "object") {
    return contextInfo;
  }
  if (!quotedMessageId) return undefined;
  return cleanTo.includes("@g.us")
    ? { stanzaId: quotedMessageId }
    : { stanzaId: quotedMessageId, participant: `${cleanTo}@s.whatsapp.net` };
}

/**
 * Envío directo vía Meta Cloud Graph API para conexiones `dapi_official` cuando
 * necesitamos citar un `wamid.` con garantía oficial (`context.message_id`).
 */
export async function metaCloudSendMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  quotedMessageId?: string | null;
  type: "text" | "location";
  text?: string;
  location?: { latitude: number; longitude: number; name?: string | null; address?: string | null };
}): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = params.to.replace(/\D/g, "");
  const body: Record<string, any> = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cleanTo,
  };
  if (params.quotedMessageId && params.quotedMessageId.startsWith("wamid.")) {
    body.context = { message_id: params.quotedMessageId };
  }
  if (params.type === "location" && params.location) {
    body.type = "location";
    body.location = {
      latitude: Number(params.location.latitude),
      longitude: Number(params.location.longitude),
      ...(params.location.name ? { name: String(params.location.name).trim() } : {}),
      ...(params.location.address ? { address: String(params.location.address).trim() } : {}),
    };
  } else {
    body.type = "text";
    body.text = {
      preview_url: true,
      body: String(params.text || ""),
    };
  }

  const url = `https://graph.facebook.com/v22.0/${encodeURIComponent(params.phoneNumberId)}/messages`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken.trim()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* noop */
  }
  if (!res.ok) {
    const errMsg = json?.error?.message || text || res.statusText || `HTTP ${res.status}`;
    throw new DapiHttpError(`Meta Cloud API [${res.status}]: ${errMsg}`, res.status, json);
  }
  const id = extractDapiResponseId(json);
  return { id, provider: "dapi_official", raw: json };
}

/**
 * Envío de texto con soporte a cita (quoted).
 */
export async function dapiSendText(
  sessionId: string,
  to: string,
  text: string,
  quotedMessageId?: string | null,
  contextInfo?: any,
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const resolvedContextInfo = buildDapiContextInfo(cleanTo, quotedMessageId, contextInfo);
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    text,
    ...(resolvedContextInfo ? { contextInfo: resolvedContextInfo } : {}),
  };

  const res = await postWithRouteFallback<any>(
    "/messages/send/text",
    "/messages/text",
    payload,
    15_000,
    apiKey,
  );

  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/**
 * Envío de multimedia (imagen, video, audio ptt o documento).
 * Soporta tanto la convención /messages/send/{type} como /messages/{type}
 * y envía propiedades compatibles (image + imageUrl, audio + audioUrl, etc.).
 */
export async function dapiSendMedia(
  sessionId: string,
  to: string,
  media: {
    url: string;
    type: "image" | "video" | "audio" | "document";
    caption?: string;
    fileName?: string;
    mime?: string;
    ptt?: boolean;
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");

  let formattedUrl = String(media.url || "").trim();
  const defaultMime =
    media.mime ||
    (media.type === "audio"
      ? "audio/ogg"
      : media.type === "image"
        ? "image/jpeg"
        : media.type === "video"
          ? "video/mp4"
          : "application/octet-stream");

  if (
    formattedUrl &&
    !formattedUrl.startsWith("http://") &&
    !formattedUrl.startsWith("https://") &&
    !formattedUrl.startsWith("data:")
  ) {
    formattedUrl = `data:${defaultMime};base64,${formattedUrl}`;
  }

  // Si la URL es una URL presignada de Cloudflare R2 (.r2.cloudflarestorage.com),
  // la descargamos en el servidor y la convertimos a Data URI Base64 para evitar rechazos de D-API
  let isTrustedR2Url = false;
  if (formattedUrl.startsWith("https://")) {
    try {
      const parsedR2 = new URL(formattedUrl);
      isTrustedR2Url =
        parsedR2.protocol === "https:" &&
        !parsedR2.username &&
        !parsedR2.password &&
        parsedR2.hostname.toLowerCase().replace(/\.+$/, "").endsWith(".r2.cloudflarestorage.com");
    } catch {
      isTrustedR2Url = false;
    }
  }
  if (isTrustedR2Url) {
    try {
      const MAX_DAPI_MEDIA_BYTES = 16 * 1024 * 1024;
      const r2Res = await fetch(formattedUrl, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      if (r2Res.ok) {
        const declaredLen = Number(r2Res.headers.get("content-length") || 0);
        if (!Number.isFinite(declaredLen) || declaredLen <= MAX_DAPI_MEDIA_BYTES) {
          const reader = r2Res.body?.getReader();
          let bytes: Uint8Array | null = null;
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
                  if (total > MAX_DAPI_MEDIA_BYTES) {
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
              bytes = new Uint8Array(total);
              let offset = 0;
              for (const c of chunks) {
                bytes.set(c, offset);
                offset += c.byteLength;
              }
            }
          } else {
            const arrBuf = await r2Res.arrayBuffer();
            if (arrBuf.byteLength > 0 && arrBuf.byteLength <= MAX_DAPI_MEDIA_BYTES) {
              bytes = new Uint8Array(arrBuf);
            }
          }
          if (bytes && bytes.byteLength > 0) {
            const b64 = Buffer.from(bytes).toString("base64");
            const detectedMime = (r2Res.headers.get("content-type") || defaultMime).split(";")[0].trim();
            formattedUrl = `data:${detectedMime};base64,${b64}`;
          }
        }
      }
    } catch (dlErr: any) {
      console.warn("[dapiSendMedia] No se pudo pre-convertir URL R2 a base64, usando URL directa:", dlErr?.message);
    }
  }

  const buildMediaBody = (targetUrl: string) => {
    const body: Record<string, any> = {
      sessionId,
      to: cleanTo,
    };
    if (media.type === "image") {
      body.image = targetUrl;
      body.imageUrl = targetUrl;
      body.url = targetUrl;
      if (media.caption) body.caption = media.caption;
      if (media.mime) body.mimetype = media.mime;
    } else if (media.type === "audio") {
      body.audio = targetUrl;
      body.audioUrl = targetUrl;
      body.url = targetUrl;
      body.ptt = media.ptt ?? true;
      body.mimetype = media.mime || "audio/ogg; codecs=opus";
    } else if (media.type === "video") {
      body.video = targetUrl;
      body.videoUrl = targetUrl;
      body.url = targetUrl;
      if (media.caption) body.caption = media.caption;
      if (media.mime) body.mimetype = media.mime;
    } else {
      body.document = targetUrl;
      body.documentUrl = targetUrl;
      body.url = targetUrl;
      if (media.fileName) {
        body.fileName = media.fileName;
        body.filename = media.fileName;
      }
      if (media.mime) body.mimetype = media.mime;
      if (media.caption) body.caption = media.caption;
    }
    return body;
  };

  const primaryEndpoint =
    media.type === "image"
      ? "/messages/send/image"
      : media.type === "audio"
        ? "/messages/send/audio"
        : media.type === "video"
          ? "/messages/send/video"
          : "/messages/send/document";

  const fallbackEndpoint =
    media.type === "image"
      ? "/messages/image"
      : media.type === "audio"
        ? "/messages/audio"
        : media.type === "video"
          ? "/messages/video"
          : "/messages/document";

  const body = buildMediaBody(formattedUrl);

  let res: any;
  try {
    res = await postWithRouteFallback<any>(
      primaryEndpoint,
      fallbackEndpoint,
      body,
      35_000,
      apiKey,
    );
  } catch (sendErr: any) {
    // Último fallback: si era una URL HTTP pública y D-API falló al descargarla, convertir a Base64 en servidor y reintentar
    if (formattedUrl.startsWith("http")) {
      const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
      await assertSafeWebhookUrlWithDns(formattedUrl);
      const MAX_DAPI_MEDIA_BYTES = 16 * 1024 * 1024;
      const dlRes = await fetch(formattedUrl, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (dlRes && dlRes.ok) {
        const declaredLen = Number(dlRes.headers.get("content-length") || 0);
        if (Number.isFinite(declaredLen) && declaredLen > MAX_DAPI_MEDIA_BYTES) {
          throw sendErr;
        }
        const reader = dlRes.body?.getReader();
        let bytes: Uint8Array | null = null;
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
                if (total > MAX_DAPI_MEDIA_BYTES) {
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
            bytes = new Uint8Array(total);
            let offset = 0;
            for (const c of chunks) {
              bytes.set(c, offset);
              offset += c.byteLength;
            }
          }
        } else {
          const ab = await dlRes.arrayBuffer();
          if (ab.byteLength > 0 && ab.byteLength <= MAX_DAPI_MEDIA_BYTES) {
            bytes = new Uint8Array(ab);
          }
        }
        if (!bytes) throw sendErr;
        const b64Url = `data:${defaultMime.split(";")[0]};base64,${Buffer.from(bytes).toString("base64")}`;
        const retryBody = buildMediaBody(b64Url);
        res = await postWithRouteFallback<any>(
          primaryEndpoint,
          fallbackEndpoint,
          retryBody,
          35_000,
          apiKey,
        );
      } else {
        throw sendErr;
      }
    } else {
      throw sendErr;
    }
  }

  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

export async function dapiSendAudio(
  sessionId: string,
  to: string,
  audioBase64OrUrl: string,
  ptt?: boolean,
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const isOgg =
    audioBase64OrUrl.includes("audio/ogg") ||
    audioBase64OrUrl.endsWith(".ogg") ||
    audioBase64OrUrl.includes(".ogg?");
  const usePtt = ptt !== undefined ? ptt : true;
  return dapiSendMedia(
    sessionId,
    to,
    {
      url: audioBase64OrUrl,
      type: "audio",
      ptt: usePtt,
      mime: isOgg ? "audio/ogg; codecs=opus" : "audio/ogg",
    },
    apiKey,
  );
}

/**
 * Envío de plantillas oficiales de Meta (HSM).
 */
export async function dapiSendTemplate(
  sessionId: string,
  to: string,
  template: {
    name: string;
    language: string;
    components?: any[];
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const payload = {
    sessionId,
    to: cleanTo,
    templateName: template.name,
    name: template.name,
    language: template.language,
    components: template.components || [],
  };

  const res = await postWithRouteFallback<any>(
    "/messages/send/template",
    "/messages/template",
    payload,
    20_000,
    apiKey,
  );

  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/**
 * Lista las plantillas HSM de una sesión oficial en D-API.
 */
/**
 * Crea y envía para aprobación una plantilla HSM en una sesión oficial de D-API / Meta Cloud API.
 */
export async function dapiCreateTemplate(
  sessionId: string,
  template: {
    name: string;
    category: string;
    language: string;
    components: any[];
  },
): Promise<{ success: boolean; id?: string | null; status?: string; error?: string; raw?: any }> {
  try {
    const payload = {
      sessionId,
      name: template.name,
      category: template.category,
      language: template.language,
      components: template.components,
    };
    const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/templates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }).catch(() => {
      return dapiFetch<any>(`/templates`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    });
    const id = res?.id || res?.templateId || res?.data?.id || null;
    const status = res?.status || res?.data?.status || "PENDING";
    return { success: true, id, status, raw: res };
  } catch (err: any) {
    return { success: false, error: err?.message || "Error al enviar plantilla a D-API" };
  }
}

export async function dapiListTemplates(sessionId: string): Promise<any[]> {
  try {
    const res = await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/templates`).catch(() => {
      return dapiFetch<any>(`/templates?sessionId=${encodeURIComponent(sessionId)}`);
    });
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.templates)) return res.templates;
    return [];
  } catch {
    return [];
  }
}

export interface DapiMediaDownloadMeta {
  direct_path?: string | null;
  media_key?: string | null;
  mimetype?: string | null;
  url?: string | null;
}

/**
 * Descarga el contenido multimedia de un mensaje recibido en base64.
 * Incluye direct_path, media_key y mimetype del evento cuando están presentes,
 * conforme al contrato POST /api/v1/media/download de D-API.
 */
export async function dapiDownloadMedia(
  sessionId: string,
  messageId: string,
  mediaMeta?: DapiMediaDownloadMeta,
  apiKey?: string | null,
): Promise<{ base64?: string; mimetype?: string; media_url?: string } | null> {
  try {
    const payload: Record<string, any> = {
      sessionId,
      messageId,
      media_id: messageId,
      mimetype: mediaMeta?.mimetype || "application/octet-stream",
      base64: true,
    };
    if (mediaMeta?.direct_path) payload.direct_path = mediaMeta.direct_path;
    if (mediaMeta?.media_key) payload.media_key = mediaMeta.media_key;
    if (mediaMeta?.url) payload.url = mediaMeta.url;

    const res = await dapiFetch<any>("/media/download", {
      method: "POST",
      body: JSON.stringify(payload),
    }, 20_000, apiKey);
    return {
      base64: res?.base64 || res?.data || null,
      mimetype: res?.mimetype || res?.mime || mediaMeta?.mimetype || null,
      media_url: res?.media_url || res?.url || null,
    };
  } catch (err: any) {
    console.warn("[dapi.server] Error descargando multimedia:", err?.message);
    return null;
  }
}


/** [Ambas] Envía una reacción (emoji) a un mensaje en WhatsApp */
export async function dapiSendReaction(
  sessionId: string,
  to: string,
  messageId: string,
  emoji: string,
  apiKey?: string | null,
  fromMe = false,
  participant?: string | null,
): Promise<{ success: boolean; raw?: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const remoteJid = cleanTo.includes("@") ? cleanTo : `${cleanTo}@s.whatsapp.net`;
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    messageId,
    id: messageId,
    emoji: emoji || "",
    reaction: emoji || "",
    fromMe,
    ...(participant ? { participant } : {}),
    key: {
      remoteJid,
      id: messageId,
      fromMe,
      ...(participant ? { participant } : {}),
    },
  };
  const res = await dapiFetch<any>("/messages/send/reaction", {
    method: "POST",
    body: JSON.stringify(payload),
  }, 15_000, apiKey).catch(() =>
    dapiFetch<any>("/messages/reaction", {
      method: "POST",
      body: JSON.stringify(payload),
    }, 15_000, apiKey),
  );
  return { success: true, raw: res };
}

/** [Solo API No Oficial - dapi] Edita el texto de un mensaje ya enviado */
export async function dapiEditMessage(
  sessionId: string,
  to: string,
  messageId: string,
  newText: string,
  apiKey?: string | null,
): Promise<{ success: boolean; raw?: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const payload = {
    sessionId,
    to: cleanTo,
    text: newText,
  };
  const res = await dapiFetch<any>(`/messages/${encodeURIComponent(messageId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  }, 15_000, apiKey);
  return { success: res?.success ?? true, raw: res };
}

/** [Solo API No Oficial - dapi] Elimina un mensaje para todos en WhatsApp */
export async function dapiDeleteMessage(
  sessionId: string,
  to: string,
  messageId: string,
  apiKey?: string | null,
  options?: { sender?: string | null; async?: boolean },
): Promise<{ success: boolean; raw?: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    forEveryone: true,
    ...(options?.sender ? { sender: options.sender } : {}),
    ...(options?.async !== undefined ? { async: options.async } : {}),
  };
  const res = await dapiFetch<any>(`/chats/messages/${encodeURIComponent(messageId)}`, {
    method: "DELETE",
    body: JSON.stringify(payload),
  }, 15_000, apiKey);
  return { success: res?.success ?? true, raw: res };
}

/** [Ambas] Envía una tarjeta de contacto vCard nativa */
export async function dapiSendContact(
  sessionId: string,
  to: string,
  contact: { fullName?: string; phoneNumber?: string; name?: string; phone?: string; organization?: string },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const contactFullName = contact.fullName || contact.name || "Contato";
  const rawPhone = contact.phoneNumber || contact.phone || "";
  const cleanContactPhone = rawPhone.replace(/\D/g, "");
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    contactName: contactFullName,
    contactPhone: cleanContactPhone,
    phoneNumber: cleanContactPhone,
    phone: cleanContactPhone,
    ...(contact.organization ? { organization: contact.organization } : {}),
    contact: {
      fullName: contactFullName,
      phoneNumber: cleanContactPhone,
      ...(contact.organization ? { organization: contact.organization } : {}),
    },
  };

  const res = await postWithRouteFallback<any>(
    "/messages/send/contact",
    "/messages/contact",
    payload,
    15_000,
    apiKey,
  );
  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/** [Ambas] Envía una tarjeta de ubicación geográfica nativa */
export async function dapiSendLocation(
  sessionId: string,
  to: string,
  location: {
    latitude: number;
    longitude: number;
    name?: string | null;
    address?: string | null;
    quotedMessageId?: string | null;
    contextInfo?: Record<string, any> | null;
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const resolvedContextInfo = buildDapiContextInfo(cleanTo, location.quotedMessageId, location.contextInfo);
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
  };
  if (location.name) payload.name = String(location.name).trim();
  if (location.address) payload.address = String(location.address).trim();
  if (resolvedContextInfo) payload.contextInfo = resolvedContextInfo;

  const res = await postWithRouteFallback<any>(
    "/messages/send/location",
    "/messages/location",
    payload,
    15_000,
    apiKey,
  );
  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/** [Solo API No Oficial - dapi] Envía indicador "Escribiendo..." o "Grabando audio..." */
export async function dapiSendPresence(
  sessionId: string,
  to: string,
  presence: "composing" | "typing" | "recording" | "paused" = "typing",
  durationMs: number = 4000,
  apiKey?: string | null,
): Promise<void> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const normalizedPresence = presence === "composing" ? "typing" : presence;
  await dapiFetch<any>("/chats/presence", {
    method: "POST",
    body: JSON.stringify({ sessionId, to: cleanTo, presence: normalizedPresence, durationMs }),
  }, 10_000, apiKey).catch(() => null);
}

/** [Solo API Oficial - dapi_official] Elimina una plantilla HSM en D-API / Meta */
export async function dapiDeleteTemplate(
  sessionId: string,
  templateNameOrId: string,
): Promise<{ success: boolean }> {
  try {
    await dapiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/templates/${encodeURIComponent(templateNameOrId)}`, {
      method: "DELETE",
    }).catch(() =>
      dapiFetch<any>(`/official/templates/${encodeURIComponent(templateNameOrId)}?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      }),
    );
    return { success: true };
  } catch {
    return { success: false };
  }
}


/**
 * Envío de mensaje interactivo tipo Lista (WhatsApp List Message).
 * Endpoint D-API: POST /api/v1/interactive/send/list
 */
export async function dapiSendList(
  sessionId: string,
  to: string,
  list: {
    description: string;
    buttonText: string;
    sections: Array<{
      title?: string;
      rows: Array<{
        rowId: string;
        title: string;
        description?: string;
      }>;
    }>;
    title?: string;
    footerText?: string;
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    description: list.description,
    buttonText: list.buttonText,
    sections: list.sections,
  };
  if (list.title) payload.title = list.title;
  if (list.footerText) payload.footerText = list.footerText;

  const res = await dapiFetch<any>(
    "/interactive/send/list",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    15_000,
    apiKey,
  );

  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/**
 * Envío de mensaje interactivo con botones Native Flow (Quick Reply, URL, Llamada, Copiar).
 * Endpoint D-API: POST /api/v1/interactive/send/nativeflow
 */
export async function dapiSendButtons(
  sessionId: string,
  to: string,
  nativeFlow: {
    body: string;
    buttons: Array<{
      type: "quick_reply" | "url" | "call" | "copy";
      title: string;
      id?: string;
      url?: string;
      phone?: string;
      copy_code?: string;
    }>;
    title?: string;
    footer?: string;
    imageUrl?: string;
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const payload: Record<string, any> = {
    sessionId,
    to: cleanTo,
    body: nativeFlow.body,
    buttons: nativeFlow.buttons,
  };
  if (nativeFlow.title) payload.title = nativeFlow.title;
  if (nativeFlow.footer) payload.footer = nativeFlow.footer;
  if (nativeFlow.imageUrl) payload.imageUrl = nativeFlow.imageUrl;

  const res = await dapiFetch<any>(
    "/interactive/send/nativeflow",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    15_000,
    apiKey,
  );

  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

export interface DapiCloudConnectionDetails {
  connectionId?: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
  displayPhoneNumber?: string;
  verifiedName?: string;
  coexistenceEnabled?: boolean;
  webhookUrl?: string | null;
  webhookMode?: string | null;
  status?: string;
}

export interface DapiCloudAccessTokenInfo {
  accessToken: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
  kind?: string;
  label?: string;
  isValid?: boolean;
  type?: string;
  scopes?: string[];
  expiresAt?: string | null;
}

/**
 * Consulta detalles de la conexión Cloud API Oficial en D-API (incluye wabaId, phoneNumberId y coexistenceEnabled).
 * Acepta tanto el UUID connectionId como el sessionId ("cloud-...").
 */
export async function dapiGetCloudConnection(
  connectionOrSessionId: string,
): Promise<DapiCloudConnectionDetails | null> {
  try {
    const res = await dapiFetch<any>(`/connections/cloud-api/${encodeURIComponent(connectionOrSessionId)}`);
    const d = res?.data || res;
    if (!d || typeof d !== "object") return null;
    return {
      connectionId: d.connectionId || d.id || undefined,
      wabaId: d.wabaId ? String(d.wabaId) : undefined,
      phoneNumberId: d.phoneNumberId ? String(d.phoneNumberId) : undefined,
      businessId: d.businessId ? String(d.businessId) : undefined,
      displayPhoneNumber: d.displayPhoneNumber ? String(d.displayPhoneNumber) : undefined,
      verifiedName: d.verifiedName ? String(d.verifiedName) : undefined,
      coexistenceEnabled: Boolean(d.coexistenceEnabled),
      webhookUrl: d.webhookUrl ?? null,
      webhookMode: d.webhookMode ?? null,
      status: d.status || undefined,
    };
  } catch (err: any) {
    console.warn(`[dapiGetCloudConnection] Error consultando ${connectionOrSessionId}:`, err?.message);
    return null;
  }
}

/**
 * Recupera el Access Token de Meta descriptografado almacenado en D-API junto con wabaId y phoneNumberId.
 * Documentación oficial: GET /api/v1/connections/cloud-api/{id}/access-token
 */
export async function dapiGetCloudAccessToken(
  connectionOrSessionId: string,
): Promise<DapiCloudAccessTokenInfo | null> {
  try {
    const res = await dapiFetch<any>(`/connections/cloud-api/${encodeURIComponent(connectionOrSessionId)}/access-token`);
    const d = res?.data || res;
    if (!d?.accessToken) return null;
    return {
      accessToken: String(d.accessToken),
      wabaId: d.wabaId ? String(d.wabaId) : undefined,
      phoneNumberId: d.phoneNumberId ? String(d.phoneNumberId) : undefined,
      businessId: d.businessId ? String(d.businessId) : undefined,
      kind: d.kind,
      label: d.label,
      isValid: d.isValid,
      type: d.type,
      scopes: Array.isArray(d.scopes) ? d.scopes : undefined,
      expiresAt: d.expiresAt ?? null,
    };
  } catch (err: any) {
    console.warn(`[dapiGetCloudAccessToken] Error consultando ${connectionOrSessionId}:`, err?.message);
    return null;
  }
}

export type MetaCoexSyncType = "history" | "smb_app_state_sync";

export interface MetaCoexSyncResultItem {
  syncType: MetaCoexSyncType;
  ok: boolean;
  status: number;
  requestId?: string | null;
  error?: string | null;
  errorCode?: number | null;
  errorSubcode?: number | null;
  raw?: any;
}

/**
 * Dispara en Meta Graph API la sincronización retroactiva de Coexistencia:
 * - POST https://graph.facebook.com/{apiVersion}/{phoneNumberId}/smb_app_data
 *   - sync_type: "history" -> Jala hasta 6 meses (180 días) de historial de chats 1:1
 *   - sync_type: "smb_app_state_sync" -> Jala contactos del WhatsApp Business App
 * Nota: Cada tipo se puede pedir 1 vez dentro de las primeras 24h posteriores al onboarding;
 * los datos llegan de forma asíncrona vía webhooks.
 */
export async function triggerMetaCoexistenceSync(params: {
  phoneNumberId: string;
  accessToken: string;
  syncTypes?: MetaCoexSyncType[];
  apiVersion?: string;
}): Promise<{ ok: boolean; results: MetaCoexSyncResultItem[] }> {
  const version = (params.apiVersion || "v22.0").replace(/^\/+|\/+$/g, "");
  const phoneNumberId = String(params.phoneNumberId || "").trim();
  const accessToken = String(params.accessToken || "").trim();
  if (!phoneNumberId || !accessToken) {
    throw new Error("Falta phoneNumberId o accessToken de Meta para sincronizar Coexistencia.");
  }

  const types: MetaCoexSyncType[] =
    params.syncTypes && params.syncTypes.length > 0
      ? params.syncTypes
      : ["history", "smb_app_state_sync"];

  const results: MetaCoexSyncResultItem[] = [];
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/smb_app_data`;

  for (const syncType of types) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          sync_type: syncType,
        }),
        signal: AbortSignal.timeout(20_000),
      });

      const text = await res.text();
      let body: any = {};
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        body = { raw: text };
      }

      if (res.ok) {
        results.push({
          syncType,
          ok: true,
          status: res.status,
          requestId: body?.request_id || body?.id || null,
          raw: body,
        });
      } else {
        const gErr = body?.error || {};
        results.push({
          syncType,
          ok: false,
          status: res.status,
          error: gErr?.error_user_msg || gErr?.message || body?.message || `Meta HTTP ${res.status}`,
          errorCode: gErr?.code ?? null,
          errorSubcode: gErr?.error_subcode ?? null,
          raw: body,
        });
      }
    } catch (err: any) {
      results.push({
        syncType,
        ok: false,
        status: 0,
        error: err?.message || "Error de red llamando a Meta Graph API /smb_app_data",
      });
    }
  }

  return {
    ok: results.some((r) => r.ok),
    results,
  };
}

/**
 * Busca mensajes almacenados en D-API mediante POST /api/v1/chats/messages/search.
 */
export async function dapiSearchMessages(params: {
  sessionIds: string[];
  phone?: string;
  chatId?: string;
  limit?: number;
  page?: number;
  sort_field?: "timestamp" | "id";
  sort_order?: "asc" | "desc";
  dateFrom?: string;
  dateTo?: string;
}): Promise<{ messages: any[]; total: number; page: number; totalPages: number }> {
  const payload: Record<string, any> = {
    sessionIds: params.sessionIds.filter(Boolean),
    limit: Math.min(100, Math.max(1, params.limit ?? 100)),
    page: Math.max(1, params.page ?? 1),
    sort_field: params.sort_field || "timestamp",
    sort_order: params.sort_order || "desc",
  };
  if (params.phone) payload.phone = params.phone;
  if (params.chatId) payload.chatId = params.chatId;
  if (params.dateFrom) payload.dateFrom = params.dateFrom;
  if (params.dateTo) payload.dateTo = params.dateTo;

  const res = await dapiFetch<any>("/chats/messages/search", {
    method: "POST",
    body: JSON.stringify(payload),
  }, 25_000);

  const messages = Array.isArray(res?.messages)
    ? res.messages
    : Array.isArray(res?.data)
      ? res.data
      : Array.isArray(res)
        ? res
        : [];
  const total = Number(res?.total ?? res?.pagination?.total ?? messages.length) || messages.length;
  const page = Number(res?.page ?? res?.pagination?.page ?? payload.page) || payload.page;
  const totalPages = Number(res?.totalPages ?? res?.pagination?.totalPages ?? Math.ceil(total / payload.limit)) || 1;
  return { messages, total, page, totalPages };
}

/**
 * Lista chats almacenados en D-API para una sesión mediante GET /api/v1/chats/.
 */
export async function dapiListChats(params: {
  sessionId: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ chats: any[]; total: number }> {
  const qs = new URLSearchParams({
    sessionId: params.sessionId,
    limit: String(Math.min(100, Math.max(1, params.limit ?? 50))),
    page: String(Math.max(1, params.page ?? 1)),
    sort_field: "last_message_timestamp",
    sort_order: "desc",
  });
  if (params.search) qs.set("search", params.search);

  const res = await dapiFetch<any>(`/chats/?${qs.toString()}`, { method: "GET" }, 20_000);
  const chats = Array.isArray(res?.chats)
    ? res.chats
    : Array.isArray(res?.data)
      ? res.data
      : Array.isArray(res)
        ? res
        : [];
  const total = Number(res?.total ?? res?.pagination?.total ?? chats.length) || chats.length;
  return { chats, total };
}

/** Configura filtros de eventos en origen (grupos / status@broadcast) para una sesión D-API. */
export async function dapiSetIgnoreSettings(
  sessionId: string,
  opts: { ignoreGroups?: boolean; ignoreStatus?: boolean },
  apiKey?: string | null,
): Promise<boolean> {
  const enc = encodeURIComponent(sessionId);
  const res = await dapiFetch<any>(`/sessions/${enc}/ignore-settings`, {
    method: "POST",
    body: JSON.stringify({
      ignoreGroups: Boolean(opts.ignoreGroups),
      ignoreStatus: opts.ignoreStatus ?? true,
    }),
  }, 15_000, apiKey);
  return res?.success ?? true;
}

/** Verifica si una lista de teléfonos (máx. 100 por llamada) tienen cuenta activa de WhatsApp. */
export async function dapiCheckContacts(
  sessionId: string,
  phones: string[],
  apiKey?: string | null,
): Promise<any[]> {
  const cleanDigitsList = Array.from(
    new Set(phones.map((p) => String(p || "").replace(/\D/g, "")).filter(Boolean)),
  ).slice(0, 100);
  if (!cleanDigitsList.length) return [];
  const res = await dapiFetch<any>("/contacts/check", {
    method: "POST",
    body: JSON.stringify({ sessionId, phones: cleanDigitsList }),
  }, 15_000, apiKey);
  return Array.isArray(res?.results) ? res.results : Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
}

/** Obtiene información de perfil/avatar/business de un contacto en WhatsApp. */
export async function dapiGetUserInfo(
  sessionId: string,
  phone: string,
  opts?: { avatar?: boolean; businessProfile?: boolean },
  apiKey?: string | null,
): Promise<any> {
  const cleanDigits = String(phone || "").replace(/\D/g, "");
  return dapiFetch<any>("/contacts/getuser", {
    method: "POST",
    body: JSON.stringify({
      sessionId,
      phone: cleanDigits,
      avatar: opts?.avatar ?? true,
      businessProfile: opts?.businessProfile ?? true,
    }),
  }, 15_000, apiKey);
}

/** Marca un chat o lista de mensajes como leídos en WhatsApp. */
export async function dapiMarkChatRead(
  sessionId: string,
  to: string,
  messageIds?: string[],
  apiKey?: string | null,
): Promise<boolean> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const res = await dapiFetch<any>("/chats/read", {
    method: "POST",
    body: JSON.stringify({
      sessionId,
      to: cleanTo,
      ...(messageIds?.length ? { messageIds } : {}),
    }),
  }, 15_000, apiKey);
  return res?.success ?? true;
}

/** Envía botón nativo de pago PIX mediante D-API. */
export async function dapiSendPixButton(
  sessionId: string,
  to: string,
  pix: {
    pixKey: string;
    pixType: "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP";
    merchantName: string;
    amount?: number;
    referenceId?: string;
    text?: string;
  },
  apiKey?: string | null,
): Promise<{ id: string; provider: string; raw: any }> {
  const cleanTo = to.includes("@g.us") ? to.trim() : to.replace(/\D/g, "");
  const res = await dapiFetch<any>("/interactive/send/pix", {
    method: "POST",
    body: JSON.stringify({
      sessionId,
      to: cleanTo,
      ...pix,
    }),
  }, 15_000, apiKey);
  const id = extractDapiResponseId(res);
  return { id, provider: "dapi", raw: res };
}

/** Dispara sincronización de historial en D-API. */
export async function dapiTriggerHistorySync(
  sessionId: string,
  opts?: { maxRps?: number; daysBack?: number },
  apiKey?: string | null,
): Promise<any> {
  return dapiFetch<any>("/history/sync", {
    method: "POST",
    body: JSON.stringify({
      sessionId,
      ...(opts?.maxRps !== undefined ? { maxRps: opts.maxRps } : {}),
      ...(opts?.daysBack !== undefined ? { daysBack: opts.daysBack } : {}),
    }),
  }, 20_000, apiKey);
}

/** Consulta el estado de sincronización de historial en D-API. */
export async function dapiGetHistorySyncStatus(
  sessionId: string,
  apiKey?: string | null,
): Promise<any> {
  return dapiFetch<any>(`/history/sync/${encodeURIComponent(sessionId)}/status`, {
    method: "GET",
  }, 15_000, apiKey);
}

/** Lista todos los grupos de WhatsApp vinculados a la sesión D-API. */
export async function dapiListGroups(
  sessionId: string,
  opts?: { participants?: boolean; pictures?: boolean },
  apiKey?: string | null,
): Promise<any[]> {
  const qs = new URLSearchParams({ sessionId });
  if (opts?.participants !== false) qs.set("participants", "true");
  if (opts?.pictures !== false) qs.set("pictures", "true");

  let res: any;
  try {
    res = await dapiFetch<any>(`/groups/list?${qs.toString()}`, { method: "GET" }, 25_000, apiKey);
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      res = await dapiFetch<any>(`/groups?${qs.toString()}`, { method: "GET" }, 25_000, apiKey);
    } else {
      throw err;
    }
  }
  const list = Array.isArray(res?.groups)
    ? res.groups
    : Array.isArray(res?.data)
      ? res.data
      : Array.isArray(res?.chats)
        ? res.chats
        : Array.isArray(res)
          ? res
          : [];
  return list;
}

/** Obtiene metadatos y participantes de un grupo específico en D-API. */
export async function dapiGetGroupInfo(
  sessionId: string,
  groupId: string,
  apiKey?: string | null,
): Promise<any> {
  const cleanGroup = groupId.trim();
  const encGroup = encodeURIComponent(cleanGroup);
  const encSess = encodeURIComponent(sessionId);
  try {
    const res = await dapiFetch<any>(
      `/groups/${encGroup}/info?sessionId=${encSess}`,
      { method: "GET" },
      15_000,
      apiKey,
    );
    return res?.groupInfo || res?.group || res?.data || res;
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      const res = await dapiFetch<any>(
        `/groups/info?sessionId=${encSess}&groupId=${encGroup}`,
        { method: "GET" },
        15_000,
        apiKey,
      );
      return res?.groupInfo || res?.group || res?.data || res;
    }
    throw err;
  }
}

/** Crea un nuevo grupo de WhatsApp en D-API. */
export async function dapiCreateGroup(
  sessionId: string,
  params: { name: string; participants: string[]; description?: string },
  apiKey?: string | null,
): Promise<any> {
  const cleanParticipants = Array.from(
    new Set(params.participants.map((p) => String(p || "").replace(/\D/g, "")).filter(Boolean)),
  );
  const res = await dapiFetch<any>(
    "/groups/create",
    {
      method: "POST",
      body: JSON.stringify({
        sessionId,
        name: params.name.trim(),
        participants: cleanParticipants,
        ...(params.description?.trim() ? { description: params.description.trim() } : {}),
      }),
    },
    20_000,
    apiKey,
  );
  return res?.group || res?.data || res;
}

/** Agrega, remueve, promueve o degrada participantes en un grupo. */
export async function dapiManageGroupParticipants(
  sessionId: string,
  groupId: string,
  params: { action: "add" | "remove" | "promote" | "demote"; participants: string[] },
  apiKey?: string | null,
): Promise<any> {
  const encGroup = encodeURIComponent(groupId.trim());
  const cleanParticipants = Array.from(
    new Set(
      params.participants
        .map((p) => (String(p).includes("@") ? String(p).trim() : String(p).replace(/\D/g, "")))
        .filter(Boolean),
    ),
  );
  return dapiFetch<any>(
    `/groups/${encGroup}/participants`,
    {
      method: "POST",
      body: JSON.stringify({
        sessionId,
        action: params.action,
        participants: cleanParticipants,
      }),
    },
    15_000,
    apiKey,
  );
}

/** Obtiene el enlace de invitación de un grupo. */
export async function dapiGetGroupInvite(
  sessionId: string,
  groupId: string,
  apiKey?: string | null,
): Promise<string | null> {
  const encGroup = encodeURIComponent(groupId.trim());
  const encSess = encodeURIComponent(sessionId);
  const res = await dapiFetch<any>(
    `/groups/${encGroup}/invite?sessionId=${encSess}`,
    { method: "GET" },
    15_000,
    apiKey,
  );
  const link =
    res?.inviteLink ||
    res?.inviteUrl ||
    res?.link ||
    res?.url ||
    res?.data?.inviteLink ||
    res?.data?.inviteUrl ||
    res?.data?.link;
  if (link) return String(link);
  const code = res?.inviteCode || res?.code || res?.data?.inviteCode || res?.data?.code;
  return code ? `https://chat.whatsapp.com/${code}` : null;
}

/** Revoca y regenera el enlace de invitación de un grupo. */
export async function dapiRevokeGroupInvite(
  sessionId: string,
  groupId: string,
  apiKey?: string | null,
): Promise<string | null> {
  const encGroup = encodeURIComponent(groupId.trim());
  const res = await dapiFetch<any>(
    `/groups/${encGroup}/invite/revoke`,
    {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    },
    15_000,
    apiKey,
  );
  const link =
    res?.inviteLink ||
    res?.inviteUrl ||
    res?.link ||
    res?.url ||
    res?.data?.inviteLink ||
    res?.data?.inviteUrl ||
    res?.data?.link;
  if (link) return String(link);
  const code = res?.inviteCode || res?.code || res?.data?.inviteCode || res?.data?.code;
  return code ? `https://chat.whatsapp.com/${code}` : null;
}

/** Actualiza configuraciones del grupo confirmadas por D-API (announce / locked). */
export async function dapiUpdateGroupSettings(
  sessionId: string,
  groupId: string,
  settings: { announce?: boolean; locked?: boolean; restrict?: boolean },
  apiKey?: string | null,
): Promise<any> {
  const encGroup = encodeURIComponent(groupId.trim());
  return dapiFetch<any>(
    `/groups/${encGroup}/settings`,
    {
      method: "PUT",
      body: JSON.stringify({ sessionId, ...settings }),
    },
    15_000,
    apiKey,
  );
}

/** Sai de um grupo de WhatsApp via D-API. */
export async function dapiLeaveGroup(
  sessionId: string,
  groupId: string,
  apiKey?: string | null,
): Promise<any> {
  const cleanGroup = groupId.trim();
  const encGroup = encodeURIComponent(cleanGroup);
  try {
    return await dapiFetch<any>(
      `/groups/${encGroup}/leave`,
      {
        method: "POST",
        body: JSON.stringify({ sessionId }),
      },
      15_000,
      apiKey,
    );
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      return dapiFetch<any>(
        `/groups/leave`,
        {
          method: "POST",
          body: JSON.stringify({ sessionId, groupId: cleanGroup }),
        },
        15_000,
        apiKey,
      );
    }
    throw err;
  }
}

/** Silencia ou reativa notificações de um chat/grupo no WhatsApp conectado (D-API). */
export async function dapiMuteChat(
  sessionId: string,
  chatId: string,
  opts: { mute: boolean; durationSeconds?: number },
  apiKey?: string | null,
): Promise<any> {
  const cleanChat = chatId.trim();
  const encChat = encodeURIComponent(cleanChat);
  const payload = {
    sessionId,
    to: cleanChat,
    chatId: cleanChat,
    mute: opts.mute,
    ...(opts.mute ? { durationSeconds: opts.durationSeconds ?? 0 } : {}),
  };
  try {
    return await dapiFetch<any>(
      "/chats/mute",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      15_000,
      apiKey,
    );
  } catch (err: any) {
    if (err instanceof DapiHttpError && (err.status === 404 || err.status === 405)) {
      return dapiFetch<any>(
        `/chats/${encChat}/mute`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
        15_000,
        apiKey,
      );
    }
    throw err;
  }
}

/** Actualiza el nombre o descripción de un grupo. */
export async function dapiUpdateGroupMeta(
  sessionId: string,
  groupId: string,
  meta: { name?: string; description?: string },
  apiKey?: string | null,
): Promise<void> {
  const encGroup = encodeURIComponent(groupId.trim());
  if (meta.name !== undefined) {
    await dapiFetch<any>(
      `/groups/${encGroup}/name`,
      { method: "PUT", body: JSON.stringify({ sessionId, name: meta.name.trim() }) },
      15_000,
      apiKey,
    );
  }
  if (meta.description !== undefined) {
    await dapiFetch<any>(
      `/groups/${encGroup}/description`,
      { method: "PUT", body: JSON.stringify({ sessionId, description: meta.description.trim() }) },
      15_000,
      apiKey,
    );
  }
}

/** Actualiza la foto de perfil de un grupo (URL HTTPS o Data URI base64). */
export async function dapiUpdateGroupPicture(
  sessionId: string,
  groupId: string,
  picture: string,
  apiKey?: string | null,
): Promise<any> {
  const encGroup = encodeURIComponent(groupId.trim());
  const cleanPicture = picture.trim();
  const payload = JSON.stringify({
    sessionId,
    picture: cleanPicture,
    image: cleanPicture,
  });
  try {
    return await dapiFetch<any>(
      `/groups/${encGroup}/picture`,
      { method: "PUT", body: payload },
      25_000,
      apiKey,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("404") || msg.includes("405") || msg.includes("NOT_FOUND")) {
      return await dapiFetch<any>(
        `/groups/${encGroup}/profile-picture`,
        { method: "PUT", body: payload },
        25_000,
        apiKey,
      );
    }
    throw err;
  }
}

/** Lista solicitudes pendientes de entrada si la instancia D-API lo soporta. */
export async function dapiListGroupJoinRequests(
  sessionId: string,
  groupId: string,
  apiKey?: string | null,
): Promise<Array<{ jid: string; numero: string | null; nome: string | null; requestedAt: string | null }>> {
  const encGroup = encodeURIComponent(groupId.trim());
  const encSess = encodeURIComponent(sessionId);
  try {
    const res = await dapiFetch<any>(
      `/groups/${encGroup}/join-requests?sessionId=${encSess}`,
      { method: "GET" },
      10_000,
      apiKey,
    );
    const raw =
      (Array.isArray(res?.joinRequests) && res.joinRequests) ||
      (Array.isArray(res?.requests) && res.requests) ||
      (Array.isArray(res?.data?.joinRequests) && res.data.joinRequests) ||
      (Array.isArray(res?.data?.requests) && res.data.requests) ||
      (Array.isArray(res?.data) && res.data) ||
      (Array.isArray(res) && res) ||
      [];
    return raw
      .map((item: any) => {
        const jid = String(item?.jid || item?.participant || item?.id || "").trim();
        const phoneDigits = String(item?.phone || item?.numero || jid.split("@")[0] || "").replace(/\D/g, "");
        return {
          jid: jid || (phoneDigits ? `${phoneDigits}@s.whatsapp.net` : ""),
          numero: phoneDigits ? `+${phoneDigits}` : null,
          nome: item?.name || item?.nome || item?.pushName || null,
          requestedAt: item?.requestedAt || item?.timestamp || null,
        };
      })
      .filter((r: any) => Boolean(r.jid));
  } catch {
    return [];
  }
}

/** Aprueba o rechaza solicitudes de ingreso a un grupo con aprobación activada. */
export async function dapiHandleGroupJoinRequests(
  sessionId: string,
  groupId: string,
  action: "approve" | "reject",
  participants: string[],
  apiKey?: string | null,
): Promise<any> {
  const encGroup = encodeURIComponent(groupId.trim());
  const clean = participants.map((p) => p.trim()).filter(Boolean);
  return dapiFetch<any>(
    `/groups/${encGroup}/join-requests/${action}`,
    {
      method: "POST",
      body: JSON.stringify({ sessionId, participants: clean }),
    },
    20_000,
    apiKey,
  );
}
