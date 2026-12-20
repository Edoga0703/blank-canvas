import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type MetaWhatsAppConfig = {
  appId: string;
  appSecret: string;
  configId: string;
  webhookVerifyToken: string;
  graphVersion: string;
  embeddedSignupVersion: "v4" | "v5";
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let cached: { value: MetaWhatsAppConfig; expiresAt: number } | null = null;

function cleanStr(v: unknown): string {
  return String(v ?? "").trim();
}

export function clearMetaWhatsAppConfigCache() {
  cached = null;
}

export async function getMetaWhatsAppConfig(forceRefresh = false): Promise<MetaWhatsAppConfig> {
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  let dbVal: Record<string, any> = {};
  let dbFailed = false;
  try {
    const { data, error } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "meta_whatsapp_config")
      .maybeSingle();
    if (error) {
      dbFailed = true;
      console.warn("[meta-whatsapp-config] Erro ao ler master_settings:", error.message || error);
    } else if (data?.value && typeof data.value === "object") {
      dbVal = data.value;
    }
  } catch (err: any) {
    dbFailed = true;
    console.warn("[meta-whatsapp-config] Falha ao ler master_settings:", err?.message || err);
  }

  if (dbFailed && cached?.value) {
    return cached.value;
  }

  const rawEsVer = cleanStr(
    dbVal.embedded_signup_version ||
      dbVal.embeddedSignupVersion ||
      process.env.META_WA_EMBEDDED_SIGNUP_VERSION ||
      "v4",
  ).toLowerCase();

  const value: MetaWhatsAppConfig = {
    appId: cleanStr(dbVal.app_id || dbVal.appId || process.env.META_WA_APP_ID),
    appSecret: cleanStr(dbVal.app_secret || dbVal.appSecret || process.env.META_WA_APP_SECRET),
    configId: cleanStr(dbVal.config_id || dbVal.configId || process.env.META_WA_CONFIG_ID),
    webhookVerifyToken: cleanStr(
      dbVal.webhook_verify_token || dbVal.webhookVerifyToken || process.env.META_WA_WEBHOOK_VERIFY_TOKEN,
    ),
    graphVersion: cleanStr(
      dbVal.graph_version || dbVal.graphVersion || process.env.META_WA_GRAPH_VERSION || "v25.0",
    ),
    embeddedSignupVersion: rawEsVer === "v5" ? "v5" : "v4",
  };

  if (!dbFailed) {
    cached = { value, expiresAt: Date.now() + CACHE_TTL_MS };
  }
  return value;
}

export async function getPublicMetaWhatsAppConfig() {
  const cfg = await getMetaWhatsAppConfig();
  return {
    configured: Boolean(cfg.appId && cfg.configId),
    appId: cfg.appId,
    configId: cfg.configId,
    graphVersion: cfg.graphVersion,
    embeddedSignupVersion: cfg.embeddedSignupVersion,
  };
}
