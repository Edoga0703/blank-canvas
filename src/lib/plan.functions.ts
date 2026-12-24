import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}
export const getPlanUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("company_user")
      .select("company_id")
      .eq("user_id", context.userId)
      .eq("ativo", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const { getCompanyPlanUsage } = await import("./plan-limits.server");
    return getCompanyPlanUsage(data.company_id as string, context.userId);
  });

export const createContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; nome?: string | null }) => {
    const numero = String(d.numero || "").replace(/\D/g, "");
    if (
      numero.length < 10 ||
      numero.length > 15 ||
      /^(\d)\1+$/.test(numero) ||
      /^0+$/.test(numero)
    ) {
      throw new Error(
        "Número de teléfono inválido. Ingresa código de país/área y número real (10–15 dígitos, sin ceros repetidos)."
      );
    }
    return { numero, nome: (d.nome ?? "").toString().trim().slice(0, 200) || null };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "crm.view");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: firstStage } = await supabaseAdmin
      .from("crm_stage")
      .select("id, nome")
      .eq("company_id", companyId)
      .order("ordem", { ascending: true })
      .limit(1)
      .maybeSingle();

    const { error } = await supabaseAdmin.from("crm_cards").upsert(
      {
        company_id: companyId,
        user_id: context.userId,
        numero: data.numero,
        nome: data.nome,
        status: firstStage?.nome ?? "Conversas",
        stage_id: firstStage?.id ?? null,
        ultima_em: new Date().toISOString(),
      },
      { onConflict: "company_id,numero" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const importContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { contatos: Array<{ numero: string; nome?: string | null }> }) => {
    const list = Array.isArray(d.contatos) ? d.contatos.slice(0, 20000) : [];
    const seen = new Set<string>();
    const clean = list
      .map((c) => ({ numero: String(c?.numero || "").replace(/\D/g, ""), nome: (c?.nome ?? "")?.toString().trim().slice(0, 200) || null }))
      .filter((c) => c.numero.length >= 8 && c.numero.length <= 15 && !seen.has(c.numero) && (seen.add(c.numero), true));
    return { contatos: clean };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "crm.import_export");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const numeros = data.contatos.map((c) => c.numero);
    const existingNumeros = new Set<string>();
    for (let i = 0; i < numeros.length; i += 500) {
      const slice = numeros.slice(i, i + 500);
      const { data: ex } = await supabaseAdmin
        .from("crm_cards")
        .select("numero")
        .eq("company_id", companyId)
        .in("numero", slice);
      for (const r of (ex ?? []) as any[]) existingNumeros.add(r.numero);
    }
    const novos = data.contatos.filter((c) => !existingNumeros.has(c.numero));

    const { data: firstStage } = await supabaseAdmin
      .from("crm_stage")
      .select("id, nome")
      .eq("company_id", companyId)
      .order("ordem", { ascending: true })
      .limit(1)
      .maybeSingle();

    const payload = data.contatos.map((c) => ({
      company_id: companyId,
      user_id: context.userId,
      numero: c.numero,
      nome: c.nome,
      status: firstStage?.nome ?? "Conversas",
      stage_id: firstStage?.id ?? null,
      ultima_em: new Date().toISOString(),
    }));
    if (payload.length === 0) return { ok: true, inseridos: 0 };

    const { error } = await supabaseAdmin
      .from("crm_cards")
      .upsert(payload, { onConflict: "company_id,numero" });
    if (error) throw new Error(error.message);
    return { ok: true, inseridos: novos.length };
  });
