import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { slugify } from "@/lib/tenant";

export const createCheckoutCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { nome: string; plano_slug?: string; moeda?: string; pais?: string; telefone?: string; referral_code?: string }) => {
      const nome = String(d.nome || "").trim();
      if (nome.length < 2) throw new Error("Informe o nome da sua empresa.");
      const plano_slug = d.plano_slug ? String(d.plano_slug).toLowerCase().trim() : null;
      return {
        nome,
        plano_slug,
        moeda: d.moeda ? String(d.moeda).toUpperCase().trim() : undefined,
        pais: d.pais ? String(d.pais).toUpperCase().trim() : undefined,
        telefone: d.telefone ? String(d.telefone).trim() : undefined,
        referral_code: d.referral_code ? String(d.referral_code).trim() : undefined,
      };
    },
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Trial days do plano escolhido (ou starter como fallback).
    // Os créditos iniciais de trial são atribuídos exclusivamente pelo trigger SQL `company_trial_credits` no INSERT.
    let trialDays = 7;
    let planSlug = data.plano_slug;
    if (planSlug) {
      const { data: plan } = await supabaseAdmin
        .from("plan")
        .select("trial_days, slug")
        .eq("slug", planSlug)
        .maybeSingle();
      if (plan?.trial_days != null) trialDays = Number(plan.trial_days) || trialDays;
    } else {
      const { data: starter } = await supabaseAdmin
        .from("plan")
        .select("trial_days, slug")
        .eq("slug", "starter")
        .maybeSingle();
      if (starter?.trial_days != null) trialDays = Number(starter.trial_days) || trialDays;
      planSlug = starter?.slug ?? null;
    }

    const slug = `${slugify(data.nome)}-${Math.random().toString(36).slice(2, 6)}`;
    const trialAte = new Date(Date.now() + trialDays * 86400000).toISOString();

    // Garante que o registro em public.profiles exista antes da FK em company_user
    const { ensureUserProfile } = await import("@/lib/profiles.server");
    await ensureUserProfile(supabaseAdmin, context.userId);

    // A trava por usuário no banco torna a verificação + criação atômicas.
    // Chamadas simultâneas recebem o mesmo companyId, sem criar duplicatas.
    const { data: companyId, error: provisionError } = await supabaseAdmin.rpc("provision_company_atomic", {
      _user_id: context.userId,
      _nome: data.nome,
      _slug: slug,
      _trial_ate: trialAte,
      _plan_slug: planSlug ?? undefined,
    });
    if (provisionError || !companyId) {
      throw new Error(provisionError?.message || "Falha ao criar empresa");
    }

    // Preencher apenas metadados iniciais em branco (nunca recarregar creditos_saldo em empresa já existente)
    try {
      const { data: compRow } = await (supabaseAdmin as any)
        .from("company")
        .select("moeda, pais, telefone")
        .eq("id", companyId)
        .maybeSingle();
      const patch: Record<string, any> = {};
      if (!compRow?.moeda && data.moeda) patch.moeda = data.moeda;
      if (!compRow?.pais && data.pais) patch.pais = data.pais;
      if (!compRow?.telefone && data.telefone) patch.telefone = data.telefone;
      if (Object.keys(patch).length > 0) {
        await (supabaseAdmin as any).from("company").update(patch).eq("id", companyId);
      }
    } catch {}

    return { companyId: companyId as string };
  });
