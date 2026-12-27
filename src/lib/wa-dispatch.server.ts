// Despachador central de mensajería omnicanal:
// - WhatsApp: exclusivamente D-API (dapi y dapi_official)
// - Instagram Direct y Facebook Messenger: Meta Graph API (meta_instagram, meta_messenger)
// - Telegram: Telegram Bot API (telegram)
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeBrPhone } from "@/lib/br-phone";

export type WaProvider =
  | "dapi"
  | "dapi_official"
  | "oficial_meta"
  | "meta_instagram"
  | "meta_messenger"
  | "telegram";

export function isMetaProvider(provider?: string | null): boolean {
  return provider === "meta_instagram" || provider === "meta_messenger";
}

export type WaInstance = {
  id?: string;
  company_id?: string | null;
  instance_name: string;
  instance_token: string | null;
  provider: WaProvider;
  status: string;
  paused: boolean;
  phone_number_id?: string | null;
  waba_id?: string | null;
  external_connection_id?: string | null;
};

const DEFAULT_WA_PROVIDERS: WaProvider[] = ["dapi", "dapi_official", "oficial_meta"];

function normalizeProvider(rawProvider?: string | null, rawType?: string | null): WaProvider {
  const p = String(rawProvider || rawType || "dapi").toLowerCase();
  if (p === "oficial_meta") return "oficial_meta";
  if (p === "dapi_official" || p === "official") return "dapi_official";
  if (p === "meta_instagram") return "meta_instagram";
  if (p === "meta_messenger") return "meta_messenger";
  if (p === "telegram") return "telegram";
  return "dapi";
}

export async function getActiveInstance(
  companyId: string,
  allowedProviders: WaProvider[] = DEFAULT_WA_PROVIDERS,
): Promise<WaInstance | null> {
  const providersFilter = allowedProviders.length > 0 ? allowedProviders : DEFAULT_WA_PROVIDERS;
  const { data: inst } = await supabaseAdmin
    .from("whatsapp_instances")
    .select("id, instance_name, instance_token, status, paused, provider, provider_type, phone_number_id, waba_id, external_connection_id")
    .eq("company_id", companyId)
    .in("provider", providersFilter)
    .in("status", ["connected", "open"])
    .or("paused.is.null,paused.eq.false")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!inst) return null;

  const provider = normalizeProvider((inst as any).provider, (inst as any).provider_type);

  return {
    id: (inst as any).id,
    company_id: companyId,
    instance_name: (inst as any).instance_name,
    instance_token: (inst as any).instance_token ?? null,
    provider,
    status: (inst as any).status,
    paused: !!(inst as any).paused,
    phone_number_id: (inst as any).phone_number_id ?? null,
    waba_id: (inst as any).waba_id ?? null,
    external_connection_id: (inst as any).external_connection_id ?? null,
  };
}

export async function getActiveInstanceForContact(
  companyId: string,
  numero: string,
  userId?: string,
  instanceIdOverride?: string | null,
): Promise<WaInstance | null> {
  const { getInstanceForContact } = await import("@/lib/whatsapp-helpers");
  const inst = await getInstanceForContact(
    supabaseAdmin,
    companyId,
    numero,
    "id,instance_name,display_name,instance_token,status,provider,provider_type,phone_number_id,waba_id,external_connection_id,paused",
    userId,
    instanceIdOverride,
  );
  if (!inst?.instance_name) return null;

  if (instanceIdOverride) {
    const isUp = (inst.status === "connected" || inst.status === "open") && !inst.paused;
    if ((inst as any).id !== instanceIdOverride || !isUp) {
      throw new Error("A conexão exigida para esta conversa não coincide ou está desconectada/pausada.");
    }
  }

  const provider = normalizeProvider((inst as any).provider, (inst as any).provider_type);

  return {
    id: (inst as any).id,
    company_id: companyId,
    instance_name: (inst as any).instance_name,
    instance_token: (inst as any).instance_token ?? null,
    provider,
    status: (inst as any).status,
    paused: !!(inst as any).paused,
    phone_number_id: (inst as any).phone_number_id ?? null,
    waba_id: (inst as any).waba_id ?? null,
    external_connection_id: (inst as any).external_connection_id ?? null,
  };
}

async function persistCloudCredentialsIfChanged(
  inst: WaInstance,
  phoneNumberId?: string | null,
  accessToken?: string | null,
) {
  if (!inst.id) return;
  const patch: Record<string, any> = {};
  if (phoneNumberId && phoneNumberId !== inst.phone_number_id) patch.phone_number_id = phoneNumberId;
  if (accessToken && accessToken !== inst.instance_token) patch.instance_token = accessToken;
  if (Object.keys(patch).length > 0) {
    void (supabaseAdmin as any)
      .from("whatsapp_instances")
      .update(patch)
      .eq("id", inst.id);
  }
}

/**
 * Para `dapi_official` cuando se responde citando un `wamid.` válido, envía directo a Meta Graph API
 * con `context: { message_id }` (garantizando la cita nativa aunque D-API ignore `contextInfo` en `cloud_api`).
 * Si el token cacheado en `whatsapp_instances` falla o falta, refresca el `SYSTEM_USER` token desde D-API y reintenta.
 */
async function tryOfficialMetaQuotedReply(
  inst: WaInstance,
  numero: string,
  replyToExternalMessageId: string | null | undefined,
  payload:
    | { type: "text"; text: string }
    | { type: "location"; location: { latitude: number; longitude: number; name?: string | null; address?: string | null } },
): Promise<{ id: string; provider: string; raw: any } | null> {
  if (inst.provider !== "dapi_official") return null;
  if (!replyToExternalMessageId || !replyToExternalMessageId.startsWith("wamid.")) return null;

  const { metaCloudSendMessage, dapiGetCloudAccessToken } = await import("./dapi.server");
  const cloudLookupId = inst.external_connection_id || inst.instance_name;

  let phoneNumberId = inst.phone_number_id ?? null;
  let accessToken =
    inst.instance_token && inst.instance_token.startsWith("EAA") ? inst.instance_token : null;

  const sendDirect = async (pnId: string, token: string) =>
    metaCloudSendMessage({
      phoneNumberId: pnId,
      accessToken: token,
      to: numero,
      quotedMessageId: replyToExternalMessageId,
      type: payload.type,
      text: payload.type === "text" ? payload.text : undefined,
      location: payload.type === "location" ? payload.location : undefined,
    });

  if (phoneNumberId && accessToken) {
    try {
      return await sendDirect(phoneNumberId, accessToken);
    } catch (firstErr: any) {
      console.warn("[wa-dispatch] Meta Cloud quoted retry con token fresco de D-API:", firstErr?.message || firstErr);
    }
  }

  try {
    const tokInfo = await dapiGetCloudAccessToken(cloudLookupId);
    const freshPnId = tokInfo?.phoneNumberId || phoneNumberId;
    const freshToken = tokInfo?.accessToken || accessToken;
    if (!freshPnId || !freshToken) return null;
    await persistCloudCredentialsIfChanged(inst, freshPnId, freshToken);
    return await sendDirect(freshPnId, freshToken);
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    console.warn("[wa-dispatch] Meta Cloud quoted send fallback a D-API:", errMsg);
    try {
      await (supabaseAdmin as any).from("webhook_errors").insert({
        company_id: inst.company_id ?? null,
        origem: "meta_quoted_reply_fallback",
        erro: String(errMsg).slice(0, 500),
        payload: {
          instance: inst.instance_name,
          phoneNumberId: phoneNumberId ?? null,
          to: numero,
          replyToExternalMessageId,
        },
      });
    } catch { /* best-effort diagnostic */ }
    return null;
  }
}

async function assertMetaWindowForInstance(
  inst: WaInstance,
  numero: string,
  options?: { allowHumanAgentTag?: boolean },
) {
  if (!isMetaProvider(inst.provider) && inst.provider !== "dapi_official" && inst.provider !== "oficial_meta") return;
  let companyId = inst.company_id ?? null;
  if (!companyId) {
    const { data, error } = await (supabaseAdmin as any).from("whatsapp_instances")
      .select("company_id")
      .eq("instance_name", inst.instance_name)
      .eq("provider", inst.provider)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    companyId = data?.company_id ?? null;
  }
  if (!companyId) throw new Error(`Empresa de la conexión Meta ${inst.instance_name} no encontrada.`);
  const { assertMetaResponseWindow } = await import("./meta-response-window.server");
  await assertMetaResponseWindow(supabaseAdmin, {
    companyId,
    provider: inst.provider as any,
    contactId: numero,
    instanceId: inst.id ?? null,
    allowHumanAgentTag: Boolean(options?.allowHumanAgentTag),
  });
}

async function getTelegramBusinessConnection(inst: WaInstance): Promise<string | null> {
  if (!inst.company_id || !inst.instance_token) return null;
  try {
    const { data: tc } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id")
      .eq("company_id", inst.company_id)
      .eq("secret_ref", inst.instance_token)
      .eq("status", "active")
      .maybeSingle();

    if (!tc?.id) {
      console.warn(`[wa-dispatch] Conexão Telegram ativa não encontrada para token da instância ${inst.instance_name || (inst as any).id || "desconhecida"}`);
      return null;
    }

    const { data } = await (supabaseAdmin as any)
      .from("telegram_business_bindings")
      .select("business_connection_id, can_reply, is_active")
      .eq("company_id", inst.company_id)
      .eq("connection_id", tc.id)
      .eq("is_active", true)
      .eq("can_reply", true)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return data?.business_connection_id ?? null;
  } catch (err: any) {
    console.error("[wa-dispatch] Erro ao buscar Telegram Business Connection:", err?.message || err);
    return null;
  }
}

export async function waPresenceTyping(
  inst: WaInstance,
  numero: string,
  ms: number,
  mode: "composing" | "recording" = "composing",
) {
  try {
    const durationMs = Math.min(10_000, Math.max(1_000, Math.round(Number(ms) || 4_000)));
    if (isMetaProvider(inst.provider) && inst.instance_token) {
      const { metaSendPresence } = await import("./meta.server");
      await metaSendPresence(inst.instance_token, numero, "composing");
    } else if (inst.provider === "telegram" && inst.instance_token) {
      const businessConnectionId = await getTelegramBusinessConnection(inst);
      const { tgSendPresence } = await import("./telegram.server");
      await tgSendPresence(inst.instance_token, numero, "composing", businessConnectionId);
    } else if (inst.provider === "dapi") {
      const { dapiSendPresence } = await import("./dapi.server");
      await dapiSendPresence(
        inst.instance_name,
        numero,
        mode === "recording" ? "recording" : "typing",
        durationMs,
        inst.instance_token,
      );
    }
  } catch { /* presence best-effort */ }
}

export function assertSendableNumber(numero: string, provider?: WaProvider): string {
  const raw = String(numero || "").trim();
  if (!raw) throw new Error("Destinatário vazio: envio ignorado.");
  if (provider && (isMetaProvider(provider) || provider === "telegram")) {
    const clean = raw.replace(/^@/, "").trim();
    if (!clean) throw new Error("Destinatário Meta/Telegram inválido.");
    return clean;
  }
  const isOfficialWa = provider === "oficial_meta" || provider === "dapi_official";
  // Permitir grupos WhatsApp (@g.us) apenas em provedores não oficiais (Coexistência/Cloud API não suporta grupos)
  if (raw.includes("@g.us")) {
    if (isOfficialWa) {
      throw new Error("Grupos de WhatsApp no están soportados en WhatsApp Oficial (Meta Cloud API / Coexistencia).");
    }
    return raw;
  }
  const base = raw.includes("@") ? raw.split("@")[0] : raw;
  // Permite BSUID alfanumérico em WhatsApp Oficial (Meta Cloud API)
  if (isOfficialWa && /[a-zA-Z]/.test(base) && !raw.includes("@")) {
    return base;
  }
  if (/[a-zA-Z]/.test(base)) {
    throw new Error(`Destinatário inválido (não é um número): ${raw}`);
  }
  const normalized = normalizeBrPhone(base);
  const digits = (normalized || base).replace(/\D/g, "");
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    const providerLabel = isOfficialWa ? "WhatsApp Oficial (Meta)" : "WhatsApp (D-API)";
    throw new Error(`Número inválido para ${providerLabel}: ${raw}. Use DDI + número, somente dígitos.`);
  }
  return digits;
}

export async function waSendText(
  inst: WaInstance,
  numero: string,
  texto: string,
  options?: {
    replyToExternalMessageId?: string | null;
    quoted?: any;
    quotedText?: string | null;
    allowHumanAgentTag?: boolean;
  },
) {
  numero = assertSendableNumber(numero, inst.provider);
  if (isMetaProvider(inst.provider)) {
    if (!inst.instance_token) throw new Error(`Token de Meta ausente para la conexión ${inst.instance_name}`);
    await assertMetaWindowForInstance(inst, numero, options);
    const { metaSendText } = await import("./meta.server");
    return metaSendText(inst.instance_token, numero, texto, { allowHumanAgentTag: options?.allowHumanAgentTag });
  }
  if (inst.provider === "telegram") {
    const businessConnectionId = await getTelegramBusinessConnection(inst);
    if (!businessConnectionId) {
      throw new Error(
        "Conexão Telegram Business não vinculada ou sem permissão de resposta ativa (can_reply=false). Conecte o bot à sua conta comercial nas configurações do Telegram para responder clientes.",
      );
    }
    const { tgSendBusinessText } = await import("./telegram.server");
    return tgSendBusinessText(
      inst.instance_token || "",
      businessConnectionId,
      numero,
      texto,
      options?.replyToExternalMessageId,
    );
  }
  if (inst.provider === "oficial_meta") {
    if (!inst.phone_number_id || !inst.instance_token) {
      throw new Error(`Credenciais Meta Cloud API ausentes para ${inst.instance_name}`);
    }
    await assertMetaWindowForInstance(inst, numero);
    const { metaWaSendText } = await import("./meta-whatsapp.server");
    return metaWaSendText({
      phoneNumberId: inst.phone_number_id,
      token: inst.instance_token,
      to: numero,
      text: texto,
      replyToExternalMessageId: options?.replyToExternalMessageId,
    });
  }
  if (inst.provider === "dapi_official") {
    await assertMetaWindowForInstance(inst, numero);
    const officialDirect = await tryOfficialMetaQuotedReply(inst, numero, options?.replyToExternalMessageId, {
      type: "text",
      text: texto,
    });
    if (officialDirect) return officialDirect;
  }
  const { dapiSendText } = await import("./dapi.server");
  const isOfficial = inst.provider === "dapi_official";
  const safeExternalReplyId =
    options?.replyToExternalMessageId &&
    (!isOfficial || options.replyToExternalMessageId.startsWith("wamid."))
      ? options.replyToExternalMessageId
      : null;

  let contextInfo: any = undefined;
  if (safeExternalReplyId) {
    contextInfo = isOfficial
      ? { stanzaId: safeExternalReplyId }
      : {
          stanzaId: safeExternalReplyId,
          ...(numero.includes("@g.us") ? {} : { participant: `${numero}@s.whatsapp.net` }),
          quotedMessage: options?.quotedText ? { conversation: options.quotedText } : undefined,
        };
  }
  return dapiSendText(inst.instance_name, numero, texto, safeExternalReplyId, contextInfo, inst.instance_token);
}

/** Converte URL relativa de catálogo (/api/public/catalog-media) em URL direta do R2 para entrega externa. */
async function resolveDeliveryMediaUrl(url: string): Promise<string> {
  if (!url || !url.includes("/api/public/catalog-media")) return url;
  try {
    const { parseCatalogMediaUrl, resolveR2DownloadUrlAsync } = await import("./storage/r2.server");
    const parsed = parseCatalogMediaUrl(url);
    if (parsed) {
      return await resolveR2DownloadUrlAsync(parsed.storageKey, 3600, parsed.storageAccountId);
    }
  } catch (err: any) {
    console.warn("[wa-dispatch] Falha ao resolver URL R2 de catálogo:", err?.message || err);
  }
  return url;
}

export async function waSendMedia(
  inst: WaInstance,
  numero: string,
  media: { url: string; type: "image" | "video" | "document" | "audio"; caption?: string; fileName?: string; mime?: string },
  options?: { allowHumanAgentTag?: boolean; replyToExternalMessageId?: string | null },
) {
  numero = assertSendableNumber(numero, inst.provider);
  const deliveryUrl = await resolveDeliveryMediaUrl(media.url);
  if (isMetaProvider(inst.provider)) {
    if (!inst.instance_token) throw new Error(`Token de Meta ausente para la conexión ${inst.instance_name}`);
    await assertMetaWindowForInstance(inst, numero, options);
    const { metaSendMedia } = await import("./meta.server");
    return metaSendMedia(inst.instance_token, numero, {
      mediatype: media.type,
      media: deliveryUrl,
      caption: media.caption,
    }, { allowHumanAgentTag: options?.allowHumanAgentTag });
  }
  if (inst.provider === "telegram") {
    if (!inst.instance_token) throw new Error(`Token do Telegram ausente para conexão ${inst.instance_name}`);
    const businessConnectionId = await getTelegramBusinessConnection(inst);
    if (!businessConnectionId) {
      throw new Error(
        "Conexão Telegram Business não vinculada ou sem permissão de resposta ativa (can_reply=false). Conecte o bot à sua conta comercial nas configurações do Telegram para enviar mídias.",
      );
    }
    const { tgSendBusinessMedia } = await import("./telegram.server");
    return tgSendBusinessMedia(
      inst.instance_token,
      businessConnectionId,
      numero,
      {
        mediatype: media.type,
        media: deliveryUrl,
        caption: media.caption,
        fileName: media.fileName,
        mimetype: media.mime,
      },
    );
  }
  if (inst.provider === "oficial_meta") {
    if (!inst.phone_number_id || !inst.instance_token) {
      throw new Error(`Credenciais Meta Cloud API ausentes para ${inst.instance_name}`);
    }
    await assertMetaWindowForInstance(inst, numero);
    const { metaWaSendMedia } = await import("./meta-whatsapp.server");
    return metaWaSendMedia({
      phoneNumberId: inst.phone_number_id,
      token: inst.instance_token,
      to: numero,
      type: media.type,
      url: deliveryUrl,
      caption: media.caption,
      fileName: media.fileName,
      mimeType: media.mime,
      replyToExternalMessageId: options?.replyToExternalMessageId,
    });
  }
  if (inst.provider === "dapi_official") {
    await assertMetaWindowForInstance(inst, numero);
  }
  const { dapiSendMedia } = await import("./dapi.server");
  return dapiSendMedia(inst.instance_name, numero, { ...media, url: deliveryUrl }, inst.instance_token);
}

export async function waSendAudio(
  inst: WaInstance,
  numero: string,
  audioBase64OrUrl: string,
  options?: { allowHumanAgentTag?: boolean; replyToExternalMessageId?: string | null },
) {
  numero = assertSendableNumber(numero, inst.provider);
  const deliveryUrl = await resolveDeliveryMediaUrl(audioBase64OrUrl);
  if (isMetaProvider(inst.provider)) {
    if (!inst.instance_token) throw new Error(`Token de Meta ausente para la conexión ${inst.instance_name}`);
    await assertMetaWindowForInstance(inst, numero, options);
    const { metaSendMedia } = await import("./meta.server");
    return metaSendMedia(inst.instance_token, numero, {
      mediatype: "audio",
      media: deliveryUrl,
    }, { allowHumanAgentTag: options?.allowHumanAgentTag });
  }
  if (inst.provider === "telegram") {
    if (!inst.instance_token) throw new Error(`Token do Telegram ausente para conexão ${inst.instance_name}`);
    const businessConnectionId = await getTelegramBusinessConnection(inst);
    const { tgSendAudio } = await import("./telegram.server");
    return tgSendAudio(inst.instance_token, numero, deliveryUrl, {
      businessConnectionId,
    });
  }
  if (inst.provider === "oficial_meta") {
    if (!inst.phone_number_id || !inst.instance_token) {
      throw new Error(`Credenciais Meta Cloud API ausentes para ${inst.instance_name}`);
    }
    await assertMetaWindowForInstance(inst, numero);
    const { metaWaSendMedia } = await import("./meta-whatsapp.server");
    return metaWaSendMedia({
      phoneNumberId: inst.phone_number_id,
      token: inst.instance_token,
      to: numero,
      type: "audio",
      url: deliveryUrl,
      replyToExternalMessageId: options?.replyToExternalMessageId,
    });
  }
  if (inst.provider === "dapi_official") {
    await assertMetaWindowForInstance(inst, numero);
  }
  const { dapiSendAudio } = await import("./dapi.server");
  return dapiSendAudio(inst.instance_name, numero, deliveryUrl, true, inst.instance_token);
}

export async function waSendLocation(
  inst: WaInstance,
  numero: string,
  location: {
    latitude: number;
    longitude: number;
    name?: string | null;
    address?: string | null;
    replyToExternalMessageId?: string | null;
    allowHumanAgentTag?: boolean;
  },
) {
  numero = assertSendableNumber(numero, inst.provider);
  const { formatLocationMessageText } = await import("./location-format");
  const fallbackText = formatLocationMessageText(location);

  if (isMetaProvider(inst.provider) || inst.provider === "telegram") {
    return waSendText(inst, numero, fallbackText, {
      replyToExternalMessageId: location.replyToExternalMessageId,
      allowHumanAgentTag: location.allowHumanAgentTag,
    });
  }
  if (inst.provider === "oficial_meta") {
    if (!inst.phone_number_id || !inst.instance_token) {
      throw new Error(`Credenciais Meta Cloud API ausentes para ${inst.instance_name}`);
    }
    await assertMetaWindowForInstance(inst, numero);
    const { metaWaSendLocation } = await import("./meta-whatsapp.server");
    return metaWaSendLocation({
      phoneNumberId: inst.phone_number_id,
      token: inst.instance_token,
      to: numero,
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name,
      address: location.address,
      replyToExternalMessageId: location.replyToExternalMessageId,
    });
  }
  if (inst.provider === "dapi_official") {
    await assertMetaWindowForInstance(inst, numero);
    const officialDirect = await tryOfficialMetaQuotedReply(inst, numero, location.replyToExternalMessageId, {
      type: "location",
      location: {
        latitude: location.latitude,
        longitude: location.longitude,
        name: location.name ?? null,
        address: location.address ?? null,
      },
    });
    if (officialDirect) return officialDirect;
  }
  const { dapiSendLocation } = await import("./dapi.server");
  const isOfficial = inst.provider === "dapi_official";
  const safeExternalReplyId =
    location.replyToExternalMessageId &&
    (!isOfficial || location.replyToExternalMessageId.startsWith("wamid."))
      ? location.replyToExternalMessageId
      : null;

  let contextInfo: any = undefined;
  if (safeExternalReplyId && (!numero.includes("@g.us") || isOfficial)) {
    contextInfo = isOfficial
      ? { stanzaId: safeExternalReplyId }
      : {
          stanzaId: safeExternalReplyId,
          participant: `${numero}@s.whatsapp.net`,
        };
  }
  return dapiSendLocation(
    inst.instance_name,
    numero,
    {
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name ?? null,
      address: location.address ?? null,
      quotedMessageId: safeExternalReplyId,
      contextInfo,
    },
    inst.instance_token,
  );
}

export async function waSendTemplate(
  inst: WaInstance,
  numero: string,
  template: { name: string; language: string; components?: any[] },
) {
  numero = assertSendableNumber(numero, inst.provider);
  const { isDirectMetaWaToken, metaWaSendTemplate } = await import("./meta-whatsapp.server");
  const useDirectMeta =
    inst.provider === "oficial_meta" ||
    (inst.provider === "dapi_official" && Boolean(inst.phone_number_id) && isDirectMetaWaToken(inst.instance_token));

  if (useDirectMeta) {
    if (!inst.phone_number_id || !inst.instance_token) {
      throw new Error(`Credenciales Meta Cloud API ausentes para ${inst.instance_name}`);
    }
    return metaWaSendTemplate({
      phoneNumberId: inst.phone_number_id,
      token: inst.instance_token,
      to: numero,
      name: template.name,
      language: template.language,
      components: template.components,
    });
  }
  const { dapiSendTemplate } = await import("./dapi.server");
  return dapiSendTemplate(inst.instance_name, numero, template, inst.instance_token);
}

// -------- helpers usados pelo motor de campanha --------

export function spin(text: string): string {
  return text.replace(/\{([^{}]*\|[^{}]*)\}/g, (_m, group: string) => {
    const opts = group.split("|");
    return opts[Math.floor(Math.random() * opts.length)] ?? "";
  });
}

export function normalizeBrNumber(raw: string): string {
  return normalizeBrPhone(raw);
}

export function localDateYmd(tz: string, date: Date = new Date()): string {
  const safeTz = tz || "America/Sao_Paulo";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }
}

export function localParts(tz: string) {
  const buildParts = (zone: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date());

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = buildParts(tz || "America/Sao_Paulo");
  } catch {
    parts = buildParts("America/Sao_Paulo");
  }

  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const wd = wdMap[parts.find((p) => p.type === "weekday")?.value ?? "Mon"] ?? new Date().getDay();
  const rawH = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const h = rawH === 24 ? 0 : rawH;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return { weekday: wd, minutes: h * 60 + m };
}

export function inWindow(
  tzOrObj: string | any,
  diasArg?: number[],
  horaIniArg?: string | null,
  horaFimArg?: string | null,
): boolean {
  const isObj = typeof tzOrObj === "object" && tzOrObj !== null;
  const tz = isObj
    ? (tzOrObj.timezone || tzOrObj.fuso_horario || "America/Sao_Paulo")
    : (tzOrObj || "America/Sao_Paulo");
  const dias: number[] = isObj
    ? (Array.isArray(tzOrObj.janela_dias) ? tzOrObj.janela_dias : Array.isArray(tzOrObj.dias_semana) ? tzOrObj.dias_semana : [1, 2, 3, 4, 5])
    : (Array.isArray(diasArg) ? diasArg : [1, 2, 3, 4, 5]);
  const rawIni = isObj ? (tzOrObj.janela_hora_ini ?? tzOrObj.janela_inicio) : horaIniArg;
  const rawFim = isObj ? (tzOrObj.janela_hora_fim ?? tzOrObj.janela_fim) : horaFimArg;

  const { weekday, minutes } = localParts(tz);
  if (!dias.includes(weekday)) return false;
  const parseHM = (s: string | null | undefined, def: number) => {
    if (!s) return def;
    const [hh, mm] = String(s).split(":").map(Number);
    return (hh || 0) * 60 + (mm || 0);
  };
  const ini = parseHM(rawIni, 8 * 60);
  const fim = parseHM(rawFim, 20 * 60);
  return minutes >= ini && minutes <= fim;
}

export function warmupLimit(
  baseLimit: number,
  secondArg?: string | boolean | null,
  thirdArg?: string | boolean | null,
): number {
  const enabled = typeof secondArg === "boolean" ? secondArg : Boolean(thirdArg);
  const startedAt = typeof secondArg === "string" ? secondArg : (typeof thirdArg === "string" ? thirdArg : null);
  if (!enabled || !startedAt) return baseLimit;
  const days = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 86_400_000));
  const factor = Math.min(1, 0.25 + days * 0.15);
  return Math.max(5, Math.round(baseLimit * factor));
}
