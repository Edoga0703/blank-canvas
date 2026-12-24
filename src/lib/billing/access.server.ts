// SERVER ONLY. Bloqueia ações de escrita quando o teste grátis terminou
// (carência somente-leitura) ou a conta está suspensa/pendente.
import { TRIAL_GRACE_HOURS } from "@/lib/tenant";

export const READ_ONLY_MSG =
  "Seu período de teste terminou. A conta está em modo somente leitura — ative seu plano em Configurações → Plano para voltar a usar o sistema.";

export const NO_AI_CREDITS_MSG =
  "Saldo de créditos de IA esgotado. Recarregue ou atualize seu plano em Configurações → Plano para continuar usando recursos de IA.";

function isCompanyStatusWritable(data: { status_cobranca?: unknown; trial_ate?: unknown } | null): boolean {
  if (!data) return false;
  const status = String(data.status_cobranca ?? "");
  if (status === "ativo" || status === "cortesia") return true;
  if (status !== "trial") return false;
  const fim = data.trial_ate ? new Date(String(data.trial_ate)).getTime() : 0;
  return Number.isFinite(fim) && fim > Date.now();
}

export async function companyCanWrite(companyId: string): Promise<boolean> {
  if (!companyId) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("company")
    .select("status_cobranca, trial_ate")
    .eq("id", companyId)
    .maybeSingle();
  if (error || !data) return false;
  return isCompanyStatusWritable(data as any);
}

export async function assertCompanyCanWrite(companyId: string): Promise<void> {
  if (await companyCanWrite(companyId)) return;
  throw new Error(READ_ONLY_MSG);
}

export async function assertCompanyCanUseAi(companyId: string): Promise<void> {
  if (!companyId) throw new Error(READ_ONLY_MSG);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any)
    .from("company")
    .select("status_cobranca, trial_ate, creditos_saldo")
    .eq("id", companyId)
    .maybeSingle();
  if (error || !data || !isCompanyStatusWritable(data)) {
    throw new Error(READ_ONLY_MSG);
  }
  if (Number(data.creditos_saldo ?? 0) <= 0) {
    throw new Error(NO_AI_CREDITS_MSG);
  }
}

export { TRIAL_GRACE_HOURS };
