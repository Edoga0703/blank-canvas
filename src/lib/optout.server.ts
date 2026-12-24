const OPTOUT_KEYWORDS = new Set([
  "stop",
  "sair",
  "baja",
  "cancelar",
  "descadastrar",
  "unsubscribe",
  "parar",
  "no quiero recibir mas mensajes",
  "nao quero receber mais mensagens",
]);

function normalizeOptOutText(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^[¡¿"'.,!?;:\s-]+|[.,!?;:"'\s-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isOptOutMessage(text?: string | null): boolean {
  if (!text) return false;
  const normalized = normalizeOptOutText(text);
  if (!normalized || normalized.length > 60) return false;
  return OPTOUT_KEYWORDS.has(normalized);
}

/**
 * Registra opt-out en public.campaign_optout (idempotente) y cancela targets pendientes
 * de campañas para el número dado. Best-effort: nunca lanza excepción al webhook.
 */
export async function recordInboundOptOut(
  admin: any,
  input: {
    companyId: string;
    numero: string;
    text: string;
    origem?: string;
  },
): Promise<boolean> {
  if (!input.companyId || !input.numero || !isOptOutMessage(input.text)) {
    return false;
  }
  const cleanNumero = String(input.numero).trim();
  const motivo = `Opt-out automático: "${String(input.text).trim().slice(0, 80)}"`;
  const origem = input.origem || "webhook_inbound";

  try {
    const { normalizeBrPhone, phoneVariants } = await import("@/lib/br-phone");
    const digitsOnly = cleanNumero.replace(/\D/g, "");
    const normalizedNum = normalizeBrPhone(cleanNumero) || digitsOnly || cleanNumero;
    const numeroVariants = Array.from(
      new Set([cleanNumero, digitsOnly, normalizedNum, ...phoneVariants(cleanNumero), ...phoneVariants(normalizedNum)].filter(Boolean)),
    );

    const { data: existing } = await admin
      .from("campaign_optout")
      .select("id")
      .eq("company_id", input.companyId)
      .in("numero", numeroVariants)
      .limit(1)
      .maybeSingle();

    if (!existing?.id) {
      await admin.from("campaign_optout").insert({
        company_id: input.companyId,
        numero: normalizedNum,
        motivo,
        origem,
      } as any);
    }

    // Cancelar envíos pendientes en campaign_target para este número (incluyendo variantes BR 12/13 dígitos)
    await admin
      .from("campaign_target")
      .update({
        status: "pulado",
        erro: "Opt-out solicitado por el contacto",
      } as any)
      .eq("company_id", input.companyId)
      .in("contato_numero", numeroVariants)
      .eq("status", "pendente");

    console.info(`[optout] Registrado opt-out para ${cleanNumero.slice(-4)} (company=${input.companyId})`);
    return true;
  } catch (err: any) {
    console.warn("[optout] Fallo best-effort al registrar opt-out:", err?.message || err);
    return false;
  }
}
