/**
 * Motor de cobranças próprias (plano + adicionais em uma única cobrança).
 * Server-only.
 */

export type CartItemInput = { tipo: "plan" | "addon" | "plugin"; id?: string | null; slug?: string | null; quantidade?: number };

export type ResolvedItem = {
  tipo: "plan" | "addon" | "plugin";
  ref_id: string | null;
  ref_slug: string | null;
  nome: string;
  quantidade: number;
  preco_unit_cents: number;
  total_cents: number;
};

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export function cicloAtualRef(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monta os itens da cobrança a partir do plano atual da empresa + adicionais escolhidos. */
export async function resolveCart(companyId: string, items: CartItemInput[], incluirPlano: boolean) {
  const supabase = await admin();
  const resolved: ResolvedItem[] = [];

  if (incluirPlano) {
    const { data: sub } = await supabase
      .from("subscription")
      .select("plan_id, valor_customizado_cents, cortesia")
      .eq("company_id", companyId)
      .maybeSingle();
    let planSlug: string | null = null;
    let planNome = "Plano";
    let preco = 0;
    let planId: string | null = null;
    if (sub?.plan_id) {
      const { data: plan } = await supabase
        .from("plan").select("id, slug, nome, preco_cents").eq("id", sub.plan_id).maybeSingle();
      if (plan) { planId = plan.id; planSlug = plan.slug; planNome = plan.nome; preco = Number(plan.preco_cents ?? 0); }
    } else {
      const { data: company } = await supabase
        .from("company").select("selected_plan_slug").eq("id", companyId).maybeSingle();
      const slug = (company as any)?.selected_plan_slug || "starter";
      const { data: plan } = await supabase
        .from("plan").select("id, slug, nome, preco_cents").eq("slug", slug).maybeSingle();
      if (plan) { planId = plan.id; planSlug = plan.slug; planNome = plan.nome; preco = Number(plan.preco_cents ?? 0); }
    }
    if (sub?.valor_customizado_cents) preco = Number(sub.valor_customizado_cents);
    if (!sub?.cortesia && preco > 0) {
      resolved.push({
        tipo: "plan", ref_id: planId, ref_slug: planSlug, nome: planNome,
        quantidade: 1, preco_unit_cents: preco, total_cents: preco,
      });
    }
  }

  for (const item of items) {
    const qtd = Math.max(1, Number(item.quantidade ?? 1));
    if (item.tipo === "addon") {
      const q = supabase.from("addon_product").select("id, slug, nome, preco_cents, ativo");
      const { data: row } = item.id ? await q.eq("id", item.id).maybeSingle() : await q.eq("slug", item.slug!).maybeSingle();
      if (!row || !row.ativo) throw new Error("Adicional indisponível");
      const preco = Number(row.preco_cents ?? 0);
      resolved.push({
        tipo: "addon", ref_id: row.id, ref_slug: row.slug, nome: row.nome,
        quantidade: qtd, preco_unit_cents: preco, total_cents: preco * qtd,
      });
    } else if (item.tipo === "plugin") {
      const q = supabase.from("plugin").select("id, slug, nome, preco_mensal, gratuito");
      const { data: row } = item.id ? await q.eq("id", item.id).maybeSingle() : await q.eq("slug", item.slug!).maybeSingle();
      if (!row || row.gratuito) throw new Error("Plugin indisponível para cobrança");
      const preco = Math.round(Number(row.preco_mensal ?? 0) * 100);
      resolved.push({
        tipo: "plugin", ref_id: row.id, ref_slug: row.slug, nome: row.nome,
        quantidade: qtd, preco_unit_cents: preco, total_cents: preco * qtd,
      });
    }
  }

  const total = resolved.reduce((s, i) => s + i.total_cents, 0);
  return { items: resolved, total_cents: total };
}

async function customerFor(companyId: string) {
  const supabase = await admin();
  const { data: company } = await supabase
    .from("company").select("nome, telefone, email_corporativo, cnpj_cpf").eq("id", companyId).maybeSingle();
  const { data: billing } = await supabase
    .from("company_billing")
    .select("nome_responsavel, email_cobranca, telefone, cnpj_cpf")
    .eq("company_id", companyId).maybeSingle();
  let email = billing?.email_cobranca || (company as any)?.email_corporativo || null;
  if (!email) {
    const { data: owner } = await supabase
      .from("company_user").select("user_id").eq("company_id", companyId).eq("role", "owner")
      .eq("ativo", true).limit(1).maybeSingle();
    if (owner?.user_id) {
      const { data: prof } = await supabase.from("profiles").select("email").eq("user_id", owner.user_id).maybeSingle();
      email = prof?.email ?? null;
    }
  }
  return {
    name: billing?.nome_responsavel || (company as any)?.nome || "Cliente",
    email,
    cellphone: (billing?.telefone || (company as any)?.telefone || "").replace(/\D/g, "") || null,
    taxId: (billing?.cnpj_cpf || (company as any)?.cnpj_cpf || "").replace(/\D/g, "") || null,
  };
}


/** Marca a cobrança como paga (claim atômico CAS) e libera plano/adicionais/plugins dela. */
export async function settleCharge(chargeId: string, opts?: { manual?: boolean }) {
  const supabase = await admin();
  const { data: charge } = await supabase.from("billing_charge").select("*").eq("id", chargeId).maybeSingle();
  if (!charge) throw new Error("Cobrança não encontrada");
  if (charge.status === "paid") return { ok: true, already: true };

  const agora = new Date();
  const prevStatus = String(charge.status || "pending");
  const { data: claimed, error: claimErr } = await supabase
    .from("billing_charge")
    .update({
      status: "paid",
      paid_at: agora.toISOString(),
      erro: opts?.manual ? "baixa manual" : null,
    })
    .eq("id", chargeId)
    .neq("status", "paid")
    .select("id")
    .maybeSingle();

  if (claimErr) throw new Error(`Falha ao reclamar cobrança ${chargeId}: ${claimErr.message}`);
  if (!claimed) return { ok: true, already: true };

  try {
    const { data: items, error: itemsErr } = await supabase
      .from("billing_charge_item").select("*").eq("charge_id", chargeId);
    if (itemsErr) throw new Error(`Falha ao carregar itens da cobrança: ${itemsErr.message}`);

    const isAnnual = String(charge.ciclo_ref || "").startsWith("annual:");
    const periodDays = isAnnual ? 365 : 30;
    const periodEnd = new Date(agora.getTime() + periodDays * 86400000).toISOString();

    for (const item of items ?? []) {
      if (item.tipo === "plan" || item.tipo === "plano") {
        const { error: subErr } = await (supabase as any).from("subscription").upsert({
          company_id: charge.company_id,
          plan_id: item.ref_id,
          provider: charge.provider || "manual",
          moeda: charge.provider === "manual_usd" ? "USD" : "BRL",
          ciclo: isAnnual ? "anual" : "mensal",
          status: "active",
          current_period_start: agora.toISOString(),
          current_period_end: periodEnd,
          proxima_cobranca: periodEnd,
          metodo_pagamento: charge.metodo,
          updated_at: agora.toISOString(),
        }, { onConflict: "company_id" });
        if (subErr) throw new Error(`Falha ao ativar assinatura: ${subErr.message}`);
        await supabase.from("company").update({ status_cobranca: "ativo" }).eq("id", charge.company_id);
        let creditsTopped = false;
        if (item.ref_slug) {
          const { data: novoSaldo, error: creditError } = await supabase.rpc("topup_plan_credits", {
            _company_id: charge.company_id,
            _plan_slug: item.ref_slug,
          });
          if (!creditError && novoSaldo != null) {
            creditsTopped = true;
          } else {
            console.warn("[billing] créditos não renovados via RPC, aplicando fallback do plano", {
              companyId: charge.company_id,
              slug: item.ref_slug,
              motivo: creditError?.message ?? "plano sem créditos configurados",
            });
          }
        }
        if (!creditsTopped && item.ref_id) {
          try {
            const { data: pl } = await (supabase as any)
              .from("plan")
              .select("creditos_mensais")
              .eq("id", item.ref_id)
              .maybeSingle();
            const creditosMensais = Number(pl?.creditos_mensais ?? 0);
            if (creditosMensais > 0) {
              const { data: comp } = await (supabase as any)
                .from("company")
                .select("creditos_saldo")
                .eq("id", charge.company_id)
                .maybeSingle();
              if (Number(comp?.creditos_saldo ?? 0) < creditosMensais) {
                await (supabase as any)
                  .from("company")
                  .update({ creditos_saldo: creditosMensais })
                  .eq("id", charge.company_id);
              }
            }
          } catch (fallbackErr: any) {
            console.warn("[billing] falha no fallback de créditos do plano", {
              chargeId,
              companyId: charge.company_id,
              planId: item.ref_id,
              error: fallbackErr?.message ?? String(fallbackErr),
            });
          }
        }
      } else if (item.tipo === "addon" && item.ref_id) {
        const { data: existing } = await supabase
          .from("company_addon").select("id")
          .eq("company_id", charge.company_id).eq("addon_product_id", item.ref_id).maybeSingle();
        const payload: any = {
          company_id: charge.company_id,
          addon_product_id: item.ref_id,
          quantidade: item.quantidade,
          provider: charge.provider || "manual",
          status: "active",
          current_period_end: periodEnd,
          canceled_at: null,
          updated_at: agora.toISOString(),
        };
        if (existing?.id) await supabase.from("company_addon").update(payload).eq("id", existing.id);
        else await supabase.from("company_addon").insert(payload);
      } else if (item.tipo === "plugin" && item.ref_id) {
        const { data: existing } = await supabase
          .from("company_plugin").select("id")
          .eq("company_id", charge.company_id).eq("plugin_id", item.ref_id).maybeSingle();
        const payload: any = {
          company_id: charge.company_id,
          plugin_id: item.ref_id,
          assinatura_status: "ativa",
          current_period_end: periodEnd,
          updated_at: agora.toISOString(),
        };
        if (existing?.id) await supabase.from("company_plugin").update(payload).eq("id", existing.id);
        else await supabase.from("company_plugin").insert(payload);
      }
    }
  } catch (err: any) {
    console.error("[billing] erro ao acreditar cobrança após claim CAS, revertendo status:", {
      chargeId,
      prevStatus,
      error: err?.message ?? String(err),
    });
    await supabase
      .from("billing_charge")
      .update({
        status: prevStatus,
        paid_at: null,
        erro: `Falha ao acreditar: ${String(err?.message ?? err).slice(0, 300)}`,
      })
      .eq("id", chargeId)
      .eq("status", "paid");
    throw err;
  }

  return { ok: true };
}

/** Consulta status local da cobrança (modo manual). */
export async function syncChargeStatus(chargeId: string) {
  const supabase = await admin();
  const { data: charge } = await supabase
    .from("billing_charge").select("id, status, metodo, external_id").eq("id", chargeId).maybeSingle();
  if (!charge) throw new Error("Cobrança não encontrada");
  return { status: charge.status as string };
}

/** Rotina diária de renovação (desativada em modo manual/USD). */
export async function runBillingRenewals(_opts?: { diasAntes?: number; baseUrl?: string }) {
  return { checked: 0, created: 0, skipped: true, reason: "manual_billing_only" };
}


/** Cria solicitação de pagamento manual em USD (Binance Pay USDT, Zelle ou Pago Móvil) para conciliação no Master. */
export async function createManualUsdCharge(params: {
  companyId: string;
  planSlug: string;
  cycle: "month" | "annual";
  metodo: "binance_usdt" | "zelle" | "pago_movil";
  reference: string;
  notes?: string;
}) {
  const supabase = await admin();
  const { data: plan, error: planErr } = await (supabase as any)
    .from("plan")
    .select("id, slug, nome, preco_usd_cents, preco_anual_usd_cents, desconto_anual_pct, ativo")
    .eq("slug", params.planSlug)
    .maybeSingle();
  if (planErr || !plan || plan.ativo === false) {
    throw new Error("Plano não encontrado ou inativo.");
  }

  const isAnnual = params.cycle === "annual";
  const pct = Number(plan.desconto_anual_pct ?? 20);
  const monthlyAnnualUsd =
    Number(plan.preco_anual_usd_cents || 0) > 0
      ? Number(plan.preco_anual_usd_cents)
      : Math.round(Number(plan.preco_usd_cents || 0) * (1 - pct / 100));
  const total_cents = isAnnual ? monthlyAnnualUsd * 12 : Number(plan.preco_usd_cents || 0);
  if (total_cents <= 0) throw new Error("Valor em USD não configurado para este plano.");

  const methodNames: Record<string, string> = {
    binance_usdt: "Binance Pay (USDT)",
    zelle: "Zelle (USD)",
    pago_movil: "Pago Móvil (VE)",
  };
  const cicloLabel = isAnnual ? "Anual (12 meses)" : "Mensal";
  const refClean = params.reference.trim().slice(0, 120);
  const noteClean = params.notes?.trim().slice(0, 200);
  const descricao = `${plan.nome} · ${cicloLabel} · USD · ${methodNames[params.metodo] || params.metodo} · Ref: ${refClean}${noteClean ? ` (${noteClean})` : ""}`;

  const { data: charge, error } = await (supabase as any)
    .from("billing_charge")
    .insert({
      company_id: params.companyId,
      provider: "manual_usd",
      metodo: params.metodo,
      status: "pending",
      total_cents,
      ciclo_ref: isAnnual ? `annual:${cicloAtualRef()}` : cicloAtualRef(),
      external_id: refClean,
      descricao,
      vencimento: new Date(Date.now() + 7 * 86400000).toISOString(),
      origem: "checkout",
    })
    .select("*")
    .single();
  if (error || !charge) throw new Error(error?.message || "Falha ao registrar comprovante USD.");

  const { error: itemErr } = await (supabase as any).from("billing_charge_item").insert([
    {
      charge_id: charge.id,
      tipo: "plan",
      ref_id: plan.id,
      ref_slug: plan.slug,
      nome: `${plan.nome} · ${cicloLabel} (USD)`,
      quantidade: 1,
      preco_unit_cents: total_cents,
      total_cents,
    },
  ]);
  if (itemErr) {
    throw new Error(itemErr.message || "Falha ao registrar item da cobrança USD.");
  }

  return charge;
}
