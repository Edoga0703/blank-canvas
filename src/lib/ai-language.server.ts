export type AiLangCode = "es" | "pt" | "en";

/** Normaliza códigos y nombres de idioma ("es", "pt-BR", "en-US", "Español", etc.). */
export function normalizeAiLang(raw?: string | null): AiLangCode | null {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return null;
  if (clean.startsWith("es") || /español|espanhol|spanish/.test(clean)) return "es";
  if (clean.startsWith("pt") || /portugu[eê]s|portuguese/.test(clean)) return "pt";
  if (clean.startsWith("en") || /ingl[eêé]s|english/.test(clean)) return "en";
  return null;
}

export function pickByAiLang<T>(lang: AiLangCode, map: { es: T; pt: T; en: T }): T {
  return map[lang];
}

export function aiLangDirective(lang: AiLangCode): string {
  if (lang === "pt") return "Responda obrigatoriamente em Português (pt-BR).";
  if (lang === "en") return "Reply strictly in English.";
  return "Responde obligatoriamente en Español natural.";
}

/**
 * Resuelve el idioma activo de la empresa para generación de IA:
 * 1) idioma explícito de la UI (`preferredLang`), si se envió
 * 2) `agent_config.idioma` (agente por defecto primero)
 * 3) `"es"` como idioma predeterminado
 */
export async function resolveCompanyAiLanguage(
  supabaseClient: any,
  companyId: string,
  preferredLang?: string | null,
): Promise<AiLangCode> {
  const fromPreferred = normalizeAiLang(preferredLang);
  if (fromPreferred) return fromPreferred;

  try {
    const { data } = await (supabaseClient as any)
      .from("agent_config")
      .select("idioma")
      .eq("company_id", companyId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle();
    const fromAgent = normalizeAiLang(data?.idioma);
    if (fromAgent) return fromAgent;
  } catch {
    // fallback seguro
  }

  return "es";
}
