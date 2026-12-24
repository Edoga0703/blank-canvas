import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Saldo + últimos 20 lançamentos para a empresa atual
export const getMyCredits = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: cu } = await context.supabase
      .from("company_user")
      .select("company_id")
      .eq("user_id", context.userId)
      .eq("ativo", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!cu) return { saldo: 0, origem: "trial", resetam_em: null, ledger: [] as any[] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [comp, led] = await Promise.all([
      supabaseAdmin.from("company").select("creditos_saldo, creditos_origem, creditos_resetam_em").eq("id", cu.company_id).maybeSingle(),
      supabaseAdmin.from("credit_ledger").select("delta, saldo_apos, motivo, ref, created_at").eq("company_id", cu.company_id).order("created_at", { ascending: false }).limit(20),
    ]);
    return {
      saldo: comp.data?.creditos_saldo ?? 0,
      origem: comp.data?.creditos_origem ?? "trial",
      resetam_em: comp.data?.creditos_resetam_em ?? null,
      ledger: led.data ?? [],
    };
  });

// Admin: adiciona/remove créditos numa empresa
export const adminGrantCredits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; qtd: number; motivo?: string }) => ({
    companyId: typeof d?.companyId === "string" ? d.companyId.trim().slice(0, 64) : "",
    qtd: Number.isFinite(Number(d?.qtd)) ? Math.max(-1e7, Math.min(1e7, Math.trunc(Number(d.qtd)))) : 0,
    motivo: typeof d?.motivo === "string" ? d.motivo.trim().slice(0, 200) : undefined,
  }))
  .handler(async ({ data, context }) => {
    const { data: isSuper } = await context.supabase.rpc("is_super_admin");
    if (!isSuper) throw new Error("Apenas super admin");
    if (!data.companyId || !data.qtd) throw new Error("Quantidade inválida");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: novo, error } = await (supabaseAdmin as any).rpc("admin_grant_credits_atomic", {
      _company_id: data.companyId,
      _delta: data.qtd,
      _motivo: data.motivo || "bonus_admin",
      _created_by: context.userId,
    });
    if (error) throw new Error(error.message);
    return { saldo: Number(novo ?? 0) };
  });
