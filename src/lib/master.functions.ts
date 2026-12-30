import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { slugify } from "@/lib/tenant";
import { z } from "zod";

// Senha temporaria com RNG criptografico (Math.random e previsivel).
// 16 chars de alfabeto sem ambiguos (0/O/1/l/I) + sufixo de complexidade.
function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < 16) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b >= limit) continue;
      out += alphabet[b % alphabet.length];
      if (out.length === 16) break;
    }
  }
  return out + "A1!";
}

async function assertSuper(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Acesso negado");
}

export const masterKpis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [{ data: kpiSummary }, { count: msgCount }, { count: cardsCount }, companies, subscriptions] = await Promise.all([
      (supabaseAdmin as any).rpc("master_kpis_summary").maybeSingle(),
      supabaseAdmin.from("mensagens").select("id", { count: "estimated", head: true }),
      supabaseAdmin.from("crm_cards").select("id", { count: "estimated", head: true }),
      fetchPagedRows(
        () => supabaseAdmin.from("company").select("id, status_cobranca, trial_ate, created_at").order("id", { ascending: true }),
        { maxRows: 5000, pageSize: 1000 },
      ),
      fetchPagedRows(
        () =>
          supabaseAdmin
            .from("subscription")
            .select("status, company_id, created_at, plan:plan(id, nome, preco_cents)")
            .order("company_id", { ascending: true }),
        { maxRows: 5000, pageSize: 1000 },
      ),
    ]);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const all = companies ?? [];
    const subs = subscriptions ?? [];
    const activeSubs = subs.filter((s: any) => s.status === "active");
    const summary = (kpiSummary as any) || null;
    const mrr = summary?.mrrCents != null
      ? Number(summary.mrrCents)
      : activeSubs.reduce((sum: number, s: any) => sum + (s.plan?.preco_cents ?? 0), 0);
    const emAtraso = summary?.emAtraso != null ? Number(summary.emAtraso) : subs.filter((s: any) => s.status === "past_due").length;
    const churn = summary?.churn != null ? Number(summary.churn) : subs.filter((s: any) => s.status === "canceled").length;
    const assinaturasAtivas = summary?.assinaturasAtivas != null ? Number(summary.assinaturasAtivas) : activeSubs.length;

    const stats = {
      total: summary?.total != null ? Number(summary.total) : all.length,
      ativas: summary?.ativas != null ? Number(summary.ativas) : all.filter((c: any) => c.status_cobranca === "ativo").length,
      trial: summary?.trial != null ? Number(summary.trial) : all.filter((c: any) => c.status_cobranca === "trial").length,
      suspensas: all.filter((c: any) => c.status_cobranca === "suspenso").length,
      novasMes: summary?.novasMes != null ? Number(summary.novasMes) : all.filter((c: any) => new Date(c.created_at).getTime() >= monthStart).length,
      mensagens: msgCount ?? 0,
      cards: cardsCount ?? 0,
      assinaturasAtivas,
      assinaturasTrial: subs.filter((s: any) => s.status === "trialing").length,
      mrr,
      arpu: assinaturasAtivas ? Math.round(mrr / assinaturasAtivas) : 0,
      emAtraso,
      churn,
    };

    // Receita por plano (MRR)
    const byPlanMap = new Map<string, { nome: string; mrr: number; workspaces: number }>();
    for (const s of activeSubs) {
      const p = (s as any).plan;
      if (!p) continue;
      const key = p.id ?? p.nome ?? "sem-plano";
      const prev = byPlanMap.get(key) ?? { nome: p.nome ?? "Sem plano", mrr: 0, workspaces: 0 };
      prev.mrr += p.preco_cents ?? 0;
      prev.workspaces += 1;
      byPlanMap.set(key, prev);
    }
    const receitaPorPlano = Array.from(byPlanMap.values()).sort((a, b) => b.mrr - a.mrr);

    // Crescimento (últimos 6 meses): novos cadastros por mês + ativos pagantes até o fim de cada mês
    const series: { mes: string; novos: number; ativos: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const novos = all.filter((c: any) => {
        const t = new Date(c.created_at).getTime();
        return t >= d.getTime() && t < next.getTime();
      }).length;
      const ativos = activeSubs.filter((s: any) => {
        const t = new Date((s as any).created_at).getTime();
        return t < next.getTime();
      }).length;
      series.push({ mes: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""), novos, ativos });
    }
    return { stats, series, receitaPorPlano };
  });

// Agregador único da Visão geral (KPIs + alertas + gráficos) em 1 request.
export const masterOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { computeMasterOverview } = await import("./master-overview.server");
    return computeMasterOverview();
  });


export const listMasterSubscriptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("subscription")
      .select("*, plan:plan(id,nome,slug,preco_cents,moeda,intervalo), company:company(id,nome,status_cobranca,email_corporativo,trial_ate,creditos_saldo,created_at)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = data ?? [];
    const companyIds = rows.map((r: any) => r.company_id);
    let ownersByCompany: Record<string, { user_id: string; email: string | null; nome: string | null }> = {};
    if (companyIds.length) {
      const { data: cu } = await supabaseAdmin
        .from("company_user")
        .select("company_id, user_id, role, created_at, ativo")
        .in("company_id", companyIds)
        .eq("ativo", true)
        .order("created_at", { ascending: true });
      const firstByCompany: Record<string, any> = {};
      for (const r of cu ?? []) {
        const cid = (r as any).company_id;
        if ((r as any).role === "owner" && !firstByCompany[cid]) firstByCompany[cid] = r;
        else if (!firstByCompany[cid]) firstByCompany[cid] = r;
      }
      const userIds = Object.values(firstByCompany).map((r: any) => r.user_id);
      let profByUser: Record<string, any> = {};
      if (userIds.length) {
        const { data: profs } = await supabaseAdmin
          .from("profiles")
          .select("user_id, email, nome")
          .in("user_id", userIds);
        for (const p of profs ?? []) profByUser[(p as any).user_id] = p;
      }
      for (const cid of Object.keys(firstByCompany)) {
        const uid = firstByCompany[cid].user_id;
        const p = profByUser[uid];
        ownersByCompany[cid] = { user_id: uid, email: p?.email ?? null, nome: p?.nome ?? null };
      }
    }
    // Conexões WhatsApp por empresa (monitoramento no painel master)
    const conexoesByCompany: Record<string, any[]> = {};
    if (companyIds.length) {
      const { data: insts } = await supabaseAdmin
        .from("whatsapp_instances")
        .select("company_id, instance_name, display_name, numero, status, paused, provider, provider_type, updated_at")
        .in("company_id", companyIds);
      for (const i of (insts ?? []) as any[]) {
        (conexoesByCompany[i.company_id] ||= []).push({
          instance_name: i.instance_name,
          display_name: i.display_name,
          numero: i.numero,
          status: i.status,
          paused: !!i.paused,
          provider: (i.provider ?? i.provider_type ?? "dapi") as string,
          updated_at: i.updated_at,
        });
      }
    }

    const enriched = rows.map((r: any) => {
      const conexoes = conexoesByCompany[r.company_id] ?? [];
      return {
        ...r,
        owner: ownersByCompany[r.company_id] ?? null,
        conexoes,
        conexoes_total: conexoes.length,
        conexoes_online: conexoes.filter((c) => c.status === "connected" && !c.paused).length,
      };
    });
    return { rows: enriched };
  });

export const getSubscriberProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string }) => ({ companyId: String(d.companyId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: company } = await supabaseAdmin
      .from("company")
      .select("id, nome, email_corporativo, telefone, cnpj_cpf, status_cobranca, trial_ate, creditos_saldo, creditos_origem, creditos_resetam_em, created_at")
      .eq("id", data.companyId)
      .maybeSingle();
    if (!company) throw new Error("Empresa não encontrada");
    const { data: sub } = await supabaseAdmin
      .from("subscription")
      .select("*, plan:plan(id,nome,slug,preco_cents,moeda,intervalo)")
      .eq("company_id", data.companyId)
      .maybeSingle();
    const { data: cu } = await supabaseAdmin
      .from("company_user")
      .select("user_id, role, created_at, ativo")
      .eq("company_id", data.companyId)
      .eq("ativo", true)
      .order("created_at", { ascending: true });
    const owner = (cu ?? []).find((r: any) => r.role === "owner") ?? (cu ?? [])[0];
    let ownerProfile: any = null;
    if (owner) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("user_id, email, nome")
        .eq("user_id", (owner as any).user_id)
        .maybeSingle();
      ownerProfile = prof;
    }
    return { company, subscription: sub ?? null, owner: ownerProfile };
  });

export const updateSubscriberSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    companyId: string;
    planId?: string | null;
    ciclo?: string | null;
    status?: string | null;
    valor_customizado_cents?: number | null;
    extend_trial_days?: number;
    extend_access_days?: number;
    cortesia?: boolean;
    notas_internas?: string | null;
    extra_usuarios?: number;
    extra_conexoes?: number;
    creditos_saldo?: number | null;
  }) => {
    const ciclos = ["mensal", "trimestral", "semestral", "anual"];
    const statuses = ["trialing", "active", "past_due", "canceled", "incomplete", "paused", "expired"];
    return {
      companyId: String(d.companyId),
      planId: d.planId ?? null,
      ciclo: d.ciclo && ciclos.includes(d.ciclo) ? d.ciclo : null,
      status: d.status && statuses.includes(d.status) ? d.status : null,
      valor_customizado_cents:
        d.valor_customizado_cents === null || d.valor_customizado_cents === undefined
          ? null
          : Number.isFinite(Number(d.valor_customizado_cents)) ? Math.max(0, Math.round(Number(d.valor_customizado_cents))) : null,
      extend_trial_days: Math.max(0, Math.min(3650, Number.isFinite(d.extend_trial_days) ? Math.floor(d.extend_trial_days as number) : 0)),
      extend_access_days: Math.max(0, Math.min(3650, Number.isFinite(d.extend_access_days) ? Math.floor(d.extend_access_days as number) : 0)),
      cortesia: !!d.cortesia,
      notas_internas: d.notas_internas ?? null,
      extra_usuarios: Math.max(0, Number.isFinite(d.extra_usuarios) ? Math.floor(d.extra_usuarios as number) : 0),
      extra_conexoes: Math.max(0, Number.isFinite(d.extra_conexoes) ? Math.floor(d.extra_conexoes as number) : 0),
      creditos_saldo:
        d.creditos_saldo === null || d.creditos_saldo === undefined
          ? null
          : Number.isFinite(Number(d.creditos_saldo)) ? Math.max(0, Math.floor(Number(d.creditos_saldo))) : null,
    };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1) Update company (trial + créditos + status_cobranca)
    const compUpdate: any = {};
    if (data.extend_trial_days > 0) {
      const { data: c } = await supabaseAdmin.from("company").select("trial_ate").eq("id", data.companyId).maybeSingle();
      const base = c?.trial_ate ? new Date(c.trial_ate as string) : new Date();
      const next = new Date(Math.max(base.getTime(), Date.now()) + data.extend_trial_days * 86400000);
      compUpdate.trial_ate = next.toISOString();
    }
    if (data.creditos_saldo !== null) {
      compUpdate.creditos_saldo = data.creditos_saldo;
    }
    if (data.status) {
      const mapStatus: Record<string, string> = {
        active: "ativo",
        trialing: "trial",
        past_due: "inadimplente",
        canceled: "cancelado",
        expired: "expirado",
        paused: "suspenso",
        incomplete: "trial",
      };
      compUpdate.status_cobranca = mapStatus[data.status] ?? "ativo";
    }
    if (Object.keys(compUpdate).length) {
      const { error } = await supabaseAdmin.from("company").update(compUpdate).eq("id", data.companyId);
      if (error) throw error;
    }

    // 2) Upsert subscription
    const { data: existing } = await supabaseAdmin
      .from("subscription")
      .select("id, current_period_end, trial_ends_at")
      .eq("company_id", data.companyId)
      .maybeSingle();

    const subUpdate: any = {
      ciclo: data.ciclo ?? undefined,
      status: data.status ?? undefined,
      valor_customizado_cents: data.valor_customizado_cents,
      cortesia: data.cortesia,
      notas_internas: data.notas_internas,
      extra_usuarios: data.extra_usuarios,
      extra_conexoes: data.extra_conexoes,
    };
    if (data.planId) subUpdate.plan_id = data.planId;

    if (data.extend_trial_days > 0) {
      const base = existing?.trial_ends_at ? new Date(existing.trial_ends_at as string) : new Date();
      subUpdate.trial_ends_at = new Date(Math.max(base.getTime(), Date.now()) + data.extend_trial_days * 86400000).toISOString();
    }
    if (data.extend_access_days > 0) {
      const base = existing?.current_period_end ? new Date(existing.current_period_end as string) : new Date();
      subUpdate.current_period_end = new Date(Math.max(base.getTime(), Date.now()) + data.extend_access_days * 86400000).toISOString();
    }

    // Remove undefined
    for (const k of Object.keys(subUpdate)) if (subUpdate[k] === undefined) delete subUpdate[k];

    if (existing) {
      const { error } = await supabaseAdmin.from("subscription").update(subUpdate).eq("id", existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("subscription").insert({
        company_id: data.companyId,
        status: data.status ?? "active",
        provider: "manual",
        ...subUpdate,
      });
      if (error) throw error;
    }

    // Audit
    try {
      const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId, actor_email: (prof as any)?.email ?? null,
        acao: "subscription_update", recurso: "subscription",
        detalhes: { planId: data.planId, ciclo: data.ciclo, status: data.status, valor_customizado_cents: data.valor_customizado_cents, extend_trial_days: data.extend_trial_days, extend_access_days: data.extend_access_days, extra_usuarios: data.extra_usuarios, extra_conexoes: data.extra_conexoes, creditos_saldo: data.creditos_saldo, cortesia: data.cortesia },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true };
  });

export const sendSubscriberResetLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string }) => ({ companyId: String(d.companyId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cu } = await supabaseAdmin
      .from("company_user")
      .select("user_id, role")
      .eq("company_id", data.companyId)
      .eq("ativo", true)
      .order("created_at", { ascending: true });
    const owner = (cu ?? []).find((r: any) => r.role === "owner") ?? (cu ?? [])[0];
    if (!owner) throw new Error("Empresa sem responsável");
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("user_id", (owner as any).user_id)
      .maybeSingle();
    const email = (prof as any)?.email;
    if (!email) throw new Error("Responsável sem e-mail");
    const { error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email,
    });
    if (error) throw error;
    try {
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId, actor_email: (prof as any)?.email ?? null,
        acao: "password_reset_sent", recurso: "auth", detalhes: { target_email: email },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true, email };
  });

export const cancelSubscriber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string }) => ({ companyId: String(d.companyId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("subscription").update({ status: "canceled", canceled_at: new Date().toISOString() }).eq("company_id", data.companyId);
    await supabaseAdmin.from("company").update({ status_cobranca: "cancelado" }).eq("id", data.companyId);
    try {
      const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId, actor_email: (prof as any)?.email ?? null,
        acao: "subscription_cancel", recurso: "subscription", detalhes: {},
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true };
  });

export const deleteSubscriber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string }) => ({ companyId: String(d.companyId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1. Descobrir usuários vinculados exclusivamente a esta empresa (para não apagar super admins ou usuários em múltiplas empresas)
    const { data: members } = await supabaseAdmin
      .from("company_user")
      .select("user_id")
      .eq("company_id", data.companyId);

    const userIds = (members ?? []).map((m: any) => m.user_id);

    // 2. Apagar a empresa (o cascade deve cuidar de quase tudo, mas fazemos seguro)
    // Relações em cascata no banco geralmente cuidam de mensagens, cards, etc.
    const { error: delError } = await supabaseAdmin.from("company").delete().eq("id", data.companyId);
    if (delError) throw new Error(`Falha ao excluir empresa: ${delError.message}`);

    // 3. Apagar usuários que ficaram "órfãos" e não são super admins
    if (userIds.length > 0) {
      for (const uid of userIds) {
        // Verifica se o usuário tem outras empresas ativas
        const { count } = await supabaseAdmin
          .from("company_user")
          .select("id", { count: "exact", head: true })
          .eq("user_id", uid);

        // Se count for 0 (ou seja, não sobrou nenhum vínculo após o delete acima), podemos tentar apagar da Auth
        if (count === 0) {
          // Verifica se é super admin antes de apagar a conta
          const { data: isSuper } = await supabaseAdmin
            .from("user_roles")
            .select("id")
            .eq("user_id", uid)
            .eq("role", "super_admin")
            .maybeSingle();

          if (!isSuper) {
            await supabaseAdmin.auth.admin.deleteUser(uid).catch(e => console.warn(`Auth delete failed for ${uid}:`, e));
          }
        }
      }
    }

    return { ok: true };
  });



export const listCompanies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { search?: string; page?: number }) => ({
    search: (typeof d.search === "string" ? d.search : "").trim().toLowerCase(),
    page: Number.isFinite(d.page) ? Math.max(0, Math.floor(d.page as number)) : 0,
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const pageSize = 20;
    let q = supabaseAdmin
      .from("company")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(data.page * pageSize, data.page * pageSize + pageSize - 1);
    if (data.search) q = q.ilike("nome", `%${data.search.replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
    const { data: rows, count, error } = await q;
    if (error) throw error;
    const ids = (rows ?? []).map((c: any) => c.id);
    let ultByCompany: Record<string, string> = {};
    if (ids.length) {
      const lasts = await Promise.all(
        ids.map(async (id: string) => {
          const { data: m } = await supabaseAdmin
            .from("mensagens")
            .select("company_id, created_at")
            .eq("company_id", id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          return m;
        }),
      );
      for (const m of lasts) {
        if (m) ultByCompany[(m as any).company_id] = (m as any).created_at;
      }
    }
    const list = (rows ?? []).map((c: any) => ({ ...c, ultima_atividade: ultByCompany[c.id] ?? null }));
    return { rows: list, total: count ?? 0, pageSize };
  });

export const suspendCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; suspend: boolean }) => d)
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("company")
      .update({ status_cobranca: data.suspend ? "suspenso" : "ativo" })
      .eq("id", data.companyId);
    if (error) throw error;
    try {
      const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId, actor_email: (prof as any)?.email ?? null,
        acao: data.suspend ? "company_suspend" : "company_unsuspend", recurso: "company", detalhes: {},
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true };
  });

export const extendTrial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; days: number }) => ({
    companyId: d.companyId,
    days: Math.max(1, Math.min(365, Number.isFinite(d.days) ? Math.floor(d.days) : 1)),
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: c } = await supabaseAdmin.from("company").select("trial_ate").eq("id", data.companyId).maybeSingle();
    const base = c?.trial_ate ? new Date(c.trial_ate as string) : new Date();
    const next = new Date(Math.max(base.getTime(), Date.now()) + data.days * 86400000);
    const { error } = await supabaseAdmin
      .from("company")
      .update({ trial_ate: next.toISOString(), status_cobranca: "trial" })
      .eq("id", data.companyId);
    if (error) throw error;

    // Mantém a assinatura em sincronia (a lista exibe subscription.trial_ends_at)
    const { data: sub } = await supabaseAdmin
      .from("subscription")
      .select("id")
      .eq("company_id", data.companyId)
      .maybeSingle();
    if (sub?.id) {
      await supabaseAdmin
        .from("subscription")
        .update({ trial_ends_at: next.toISOString(), status: "trialing" })
        .eq("id", sub.id);
    } else {
      await supabaseAdmin.from("subscription").insert({
        company_id: data.companyId,
        status: "trialing",
        provider: "manual",
        trial_ends_at: next.toISOString(),
      });
    }

    try {
      const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId, actor_email: (prof as any)?.email ?? null,
        acao: "trial_extend", recurso: "company", detalhes: { days: data.days, trial_ate: next.toISOString() },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { trial_ate: next.toISOString() };
  });

export const createCompanyWithOwner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    nome: string; ownerEmail: string;
    planId?: string | null; trialDays?: number; password?: string | null;
  }) => {
    const nome = String(d.nome || "").trim();
    const ownerEmail = String(d.ownerEmail || "").trim().toLowerCase();
    if (nome.length < 2) throw new Error("Nome inválido");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error("Email inválido");
    const password = d.password ? String(d.password) : null;
    if (password && password.length < 8) throw new Error("Senha mínima de 8 caracteres");
    return {
      nome, ownerEmail,
      planId: d.planId || null,
      trialDays: Math.max(0, Math.min(90, Number.isFinite(d.trialDays) ? Math.floor(d.trialDays as number) : 3)),
      password,
    };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // owner
    let ownerId: string | null = null;
    const { data: prof } = await supabaseAdmin.from("profiles").select("user_id").eq("email", data.ownerEmail).maybeSingle();
    if (prof) ownerId = prof.user_id;
    let tempPassword: string | null = null;
    if (!ownerId) {
      tempPassword = data.password ?? generateTempPassword();
      const { data: c, error } = await supabaseAdmin.auth.admin.createUser({
        email: data.ownerEmail, password: tempPassword, email_confirm: true,
      });
      if (error || !c.user) throw new Error(error?.message || "Falha ao criar usuário");
      ownerId = c.user.id;
      await supabaseAdmin.from("profiles").upsert({ user_id: ownerId, email: data.ownerEmail });
    } else if (data.password) {
      // Reset de senha do owner já existente
      const { error: upErr } = await supabaseAdmin.auth.admin.updateUserById(ownerId, {
        password: data.password, email_confirm: true,
      });
      if (upErr) throw upErr;
      tempPassword = data.password;
    }

    // company com slug único
    let baseSlug = slugify(data.nome);
    let slug = baseSlug;
    for (let i = 1; i < 20; i++) {
      const { data: ex } = await supabaseAdmin.from("company").select("id").eq("slug", slug).maybeSingle();
      if (!ex) break;
      slug = `${baseSlug}-${i}`;
    }
    let initialCredits: number | undefined = undefined;
    if (data.planId) {
      const { data: planRow } = await (supabaseAdmin as any)
        .from("plan")
        .select("creditos_trial, creditos_mensais")
        .eq("id", data.planId)
        .maybeSingle();
      initialCredits =
        data.trialDays > 0
          ? Number(planRow?.creditos_trial ?? 300)
          : Number(planRow?.creditos_mensais ?? 1500);
    }

    const trialMs = data.trialDays * 86400000;
    const trialEnd = new Date(Date.now() + trialMs).toISOString();
    const { data: comp, error: cErr } = await supabaseAdmin
      .from("company")
      .insert({
        nome: data.nome,
        slug,
        created_by: ownerId,
        status_cobranca: data.trialDays > 0 ? "trial" : "ativo",
        trial_ate: trialEnd,
        ...(initialCredits !== undefined ? { creditos_saldo: initialCredits } : {}),
      } as any)
      .select("id")
      .single();
    if (cErr || !comp) throw new Error(cErr?.message || "Falha ao criar empresa");

    const { ensureUserProfile } = await import("@/lib/profiles.server");
    await ensureUserProfile(supabaseAdmin, ownerId);

    await supabaseAdmin.from("company_user").insert({
      company_id: comp.id, user_id: ownerId, role: "owner", ativo: true, forcar_troca_senha: !data.password && !!tempPassword,
    });

    // Cria subscription em trialing já com o plano selecionado
    if (data.planId) {
      await supabaseAdmin.from("subscription").insert({
        company_id: comp.id,
        plan_id: data.planId,
        status: data.trialDays > 0 ? "trialing" : "active",
        trial_ends_at: trialEnd,
        current_period_end: trialEnd,
      });
    }

    return { ok: true, companyId: comp.id, tempPassword };
  });

export const listPlansBasic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("plan")
      .select("id, nome, preco_cents, moeda, intervalo, trial_days")
      .eq("ativo", true)
      .order("preco_cents", { ascending: true });
    return { plans: data ?? [] };
  });

export const getSuperAdminEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.from("app_config").select("super_admin_emails").eq("id", true).maybeSingle();
    return { emails: (data?.super_admin_emails ?? []) as string[] };
  });

export const setSuperAdminEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { emails: string[] }) => {
    const clean = Array.from(new Set((Array.isArray(d.emails) ? d.emails : []).map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
    for (const e of clean) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error(`Email inválido: ${e}`);
    }
    return { emails: clean };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("app_config")
      .upsert({ id: true, super_admin_emails: data.emails });
    if (error) throw error;
    // promove novos super_admin existentes
    if (data.emails.length) {
      const { data: profs } = await supabaseAdmin.from("profiles").select("user_id, email").in("email", data.emails);
      for (const p of profs ?? []) {
        await supabaseAdmin.from("user_roles").upsert(
          { user_id: p.user_id, role: "super_admin" as any },
          { onConflict: "user_id,role" } as any,
        );
      }
    }
    return { ok: true };
  });

export const resetCompanyOwnerPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; newPassword?: string }) => ({
    companyId: String(d.companyId),
    newPassword: d.newPassword ? String(d.newPassword) : undefined,
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Descobre o owner ativo
    const { data: cu } = await supabaseAdmin
      .from("company_user")
      .select("user_id, role")
      .eq("company_id", data.companyId)
      .eq("ativo", true)
      .order("created_at", { ascending: true });
    const owner = (cu ?? []).find((r: any) => r.role === "owner") ?? (cu ?? [])[0];
    if (!owner) throw new Error("Empresa sem usuário responsável");

    const password =
      data.newPassword && data.newPassword.length >= 8
        ? data.newPassword
        : generateTempPassword();

    const { error: uErr } = await supabaseAdmin.auth.admin.updateUserById(owner.user_id, {
      password,
      email_confirm: true,
    });
    if (uErr) throw uErr;

    // Força troca no próximo login (se foi senha auto-gerada)
    if (!data.newPassword) {
      await supabaseAdmin
        .from("company_user")
        .update({ forcar_troca_senha: true })
        .eq("company_id", data.companyId)
        .eq("user_id", owner.user_id);
    }

    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("user_id", owner.user_id)
      .maybeSingle();

    return { ok: true, tempPassword: data.newPassword ? null : password, ownerEmail: prof?.email ?? null };
  });

export const getCompanyDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string }) => ({ companyId: String(d.companyId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company, error } = await supabaseAdmin
      .from("company")
      .select("*")
      .eq("id", data.companyId)
      .maybeSingle();
    if (error) throw error;
    if (!company) throw new Error("Empresa não encontrada");

    const { data: members } = await supabaseAdmin
      .from("company_user")
      .select("id, user_id, role, ativo, created_at")
      .eq("company_id", data.companyId)
      .order("created_at", { ascending: true });

    const userIds = (members ?? []).map((m: any) => m.user_id);
    let profilesById: Record<string, any> = {};
    if (userIds.length) {
      const { data: profs } = await supabaseAdmin
        .from("profiles")
        .select("user_id, email, nome, telefone")
        .in("user_id", userIds);
      for (const p of profs ?? []) profilesById[(p as any).user_id] = p;
    }
    const membersFull = (members ?? []).map((m: any) => ({
      ...m,
      profile: profilesById[m.user_id] ?? null,
    }));

    const { data: subscription } = await supabaseAdmin
      .from("subscription")
      .select("*, plan:plan(nome, preco_cents, moeda, intervalo, limite_usuarios)")
      .eq("company_id", data.companyId)
      .maybeSingle();

    const { getCompanyPlan } = await import("./plan-limits.server");
    const limits = await getCompanyPlan(data.companyId).catch(() => null);
    const maxSeats = Number(limits?.limites?.usuarios ?? (subscription as any)?.plan?.limite_usuarios ?? 1);
    const usedSeats = membersFull.filter((m: any) => m.ativo !== false).length;

    const [{ count: msgCount }, { count: contactsCount }, { count: cardsCount }] = await Promise.all([
      supabaseAdmin.from("mensagens").select("id", { count: "exact", head: true }).eq("company_id", data.companyId),
      supabaseAdmin.from("crm_cards").select("id", { count: "exact", head: true }).eq("company_id", data.companyId),
      supabaseAdmin.from("crm_cards").select("id", { count: "exact", head: true }).eq("company_id", data.companyId),
    ]);

    return {
      company,
      members: membersFull,
      subscription,
      seats: { used: usedSeats, max: maxSeats },
      stats: {
        mensagens: msgCount ?? 0,
        contatos: contactsCount ?? 0,
        cards: cardsCount ?? 0,
      },
    };
  });

export const listSignups = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { search?: string; filter?: "todos" | "pendentes" | "confirmados" | "sem_empresa"; page?: number }) => ({
    search: (typeof d.search === "string" ? d.search : "").trim().toLowerCase(),
    filter: d.filter ?? "todos",
    page: Number.isFinite(d.page) ? Math.max(0, Math.floor(d.page as number)) : 0,
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Pagina pela auth.admin API (até 1000 por página, seguro para dashboards)
    const perPage = 200;
    const { data: page, error } = await supabaseAdmin.auth.admin.listUsers({
      page: data.page + 1,
      perPage,
    });
    if (error) throw error;
    const users = page?.users ?? [];
    const userIds = users.map((u) => u.id);

    // Enriquece com profile + primeira company_user (ativa)
    let profilesById: Record<string, any> = {};
    let companyByUser: Record<string, any> = {};
    if (userIds.length) {
      const { data: profs } = await supabaseAdmin
        .from("profiles").select("user_id, email, nome, telefone").in("user_id", userIds);
      for (const p of profs ?? []) profilesById[(p as any).user_id] = p;

      const { data: cus } = await supabaseAdmin
        .from("company_user")
        .select("user_id, company_id, role, ativo, created_at, company:company(id, nome, status_cobranca, trial_ate)")
        .in("user_id", userIds)
        .eq("ativo", true)
        .order("created_at", { ascending: true });
      for (const cu of cus ?? []) {
        const uid = (cu as any).user_id;
        if (!companyByUser[uid]) companyByUser[uid] = cu;
      }
    }

    let rows = users.map((u: any) => {
      const p = profilesById[u.id];
      const cu = companyByUser[u.id];
      return {
        user_id: u.id,
        email: u.email ?? p?.email ?? null,
        nome: p?.nome ?? (u.user_metadata?.full_name ?? null),
        telefone: p?.telefone ?? (u.phone ?? null),
        created_at: u.created_at,
        confirmed_at: u.confirmed_at ?? u.email_confirmed_at ?? null,
        last_sign_in_at: u.last_sign_in_at ?? null,
        provider: u.app_metadata?.provider ?? "email",
        company: cu?.company ?? null,
        role: cu?.role ?? null,
      };
    });

    // Cadastros = acompanhamento prévio: exclui quem já entrou no sistema
    // (tem empresa provisionada). Esses aparecem em Assinaturas.
    rows = rows.filter((r) => !r.company);

    if (data.search) {
      const q = data.search;
      rows = rows.filter((r) =>
        (r.email ?? "").toLowerCase().includes(q) ||
        (r.nome ?? "").toLowerCase().includes(q) ||
        (r.telefone ?? "").toLowerCase().includes(q)
      );
    }
    if (data.filter === "pendentes") rows = rows.filter((r) => !r.confirmed_at);
    else if (data.filter === "confirmados") rows = rows.filter((r) => !!r.confirmed_at);

    rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return {
      rows,
      total: rows.length,
      perPage,
      hasMore: users.length >= perPage,
      counts: {
        pendentes: rows.filter((r) => !r.confirmed_at).length,
        confirmados: rows.filter((r) => !!r.confirmed_at).length,
      },
    };
  });

export const resendSignupConfirmation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { email: string }) => ({ email: String(d.email || "").trim().toLowerCase() }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new Error("Email inválido");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin.auth as any).resend({ type: "signup", email: data.email });
    if (error) throw error;
    try {
      await (supabaseAdmin.from("audit_log") as any).insert({
        user_id: context.userId, acao: "signup_resend", recurso: "auth", detalhes: { target_email: data.email },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true };
  });

export const confirmSignupManually = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string }) => ({ userId: String(d.userId) }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { email_confirm: true });
    if (error) throw error;
    try {
      await (supabaseAdmin.from("audit_log") as any).insert({
        user_id: context.userId, acao: "signup_confirm_manual", recurso: "auth", detalhes: { target_user_id: data.userId },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true };
  });

export const setUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string; password: string }) => ({
    userId: String(d.userId),
    password: String(d.password || ""),
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    if (data.password.length < 8) throw new Error("A senha precisa ter ao menos 8 caracteres");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { password: data.password });
    if (error) throw error;
    try {
      await (supabaseAdmin.from("audit_log") as any).insert({
        user_id: context.userId, acao: "password_set_by_admin", recurso: "auth", detalhes: { target_user_id: data.userId },
      });
    } catch (err) { console.warn("[master] suppressed error:", err); }
    return { ok: true };
  });

function maskAiKeyPreview(raw?: string | null): { configured: boolean; preview: string } {
  const val = String(raw || "").trim();
  if (!val) return { configured: false, preview: "" };
  if (val.length <= 8) return { configured: true, preview: `••••${val.slice(-2)}` };
  const prefixLen = Math.min(7, Math.max(3, val.length - 4));
  return { configured: true, preview: `${val.slice(0, prefixLen)}••••${val.slice(-4)}` };
}

function buildKeysStatus(val: Record<string, any>) {
  const rawOpen = String(val.openai_api_key || process.env.OPENAI_API_KEY || "").trim();
  const openKey = rawOpen.startsWith("dk-") ? "" : rawOpen;
  const draelKey = String(
    val.drael_api_key || (rawOpen.startsWith("dk-") ? rawOpen : "") || process.env.DRAEL_API_KEY || "",
  ).trim();
  const geminiKey = String(val.gemini_api_key || process.env.GEMINI_API_KEY || "").trim();
  const anthropicKey = String(val.anthropic_api_key || process.env.ANTHROPIC_API_KEY || "").trim();
  const gpuKey = String(val.gpu_gateway_api_key || process.env.CRM_GPU_GATEWAY_API_KEY || "").trim();

  return {
    drael: maskAiKeyPreview(draelKey),
    openai: maskAiKeyPreview(openKey),
    gemini: maskAiKeyPreview(geminiKey),
    anthropic: maskAiKeyPreview(anthropicKey),
    capigpu: maskAiKeyPreview(gpuKey),
  };
}

const GlobalAiConfigSchema = z.object({
  ai_provider: z.enum(["capigpu", "drael", "gemini", "openai", "anthropic"]).default("drael"),
  ai_model: z.string().trim().max(120).optional().default("drael-v1"),
  copilot_provider: z.enum(["", "capigpu", "drael", "gemini", "openai", "anthropic"]).optional().default(""),
  copilot_model: z.string().trim().max(120).optional().default(""),
  drael_api_key: z.string().trim().max(512).optional(),
  openai_api_key: z.string().trim().max(512).optional(),
  gemini_api_key: z.string().trim().max(512).optional(),
  anthropic_api_key: z.string().trim().max(512).optional(),
  drael_base_url: z.string().trim().max(300).optional(),
  base_url: z.string().trim().max(300).optional(),
  gpu_gateway_url: z.string().trim().max(300).optional(),
  gpu_gateway_api_key: z.string().trim().max(512).optional(),
  gpu_gateway_model: z.string().trim().max(140).optional(),
  gpu_max_concurrency: z.number().int().min(1).max(15).optional(),
  gpu_timeout_ms: z.number().int().min(15_000).max(300_000).optional(),
  gpu_media_enabled: z.boolean().optional(),
  gpu_override_agents: z.boolean().optional(),
});

export const getGlobalAiConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("master_settings")
      .select("value")
      .eq("key", "global_ai_config")
      .maybeSingle();

    const val = (data?.value as any) || {};
    return {
      ai_provider: val.ai_provider || process.env.GLOBAL_AI_PROVIDER || "drael",
      ai_model: val.ai_model || process.env.GLOBAL_AI_MODEL || "drael-v1",
      copilot_provider: val.copilot_provider || "",
      copilot_model: val.copilot_model || "",
      gpu_gateway_url: val.gpu_gateway_url || process.env.CRM_GPU_GATEWAY_URL || "",
      gpu_gateway_model: val.gpu_gateway_model || process.env.CRM_GPU_GATEWAY_MODEL || "Qwen/Qwen3-VL-4B-Thinking-FP8",
      gpu_max_concurrency: Number(val.gpu_max_concurrency ?? process.env.CRM_GPU_MAX_CONCURRENCY ?? 10),
      gpu_timeout_ms: Number(val.gpu_timeout_ms ?? process.env.CRM_GPU_TIMEOUT_MS ?? 120_000),
      gpu_media_enabled: val.gpu_media_enabled !== false,
      gpu_override_agents: val.gpu_override_agents !== false,
      keys_status: buildKeysStatus(val),
    };
  });

export const saveGlobalAiConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => GlobalAiConfigSchema.parse(data))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingRow } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "global_ai_config")
      .maybeSingle();

    const currentVal = (existingRow?.value as Record<string, any>) || {};
    const resolveKey = (incoming: string | undefined, currentKey: string) => {
      const trimmed = String(incoming ?? "").trim();
      if (!trimmed || trimmed.includes("••••")) {
        return currentVal[currentKey] ?? "";
      }
      return trimmed;
    };

    const nextValue = {
      ...currentVal,
      ai_provider: data.ai_provider,
      ai_model: data.ai_model || (data.ai_provider === "capigpu" ? "Qwen/Qwen3-VL-4B-Thinking-FP8" : "drael-v1"),
      copilot_provider: data.copilot_provider || "",
      copilot_model: data.copilot_model || "",
      drael_api_key: resolveKey(data.drael_api_key, "drael_api_key"),
      openai_api_key: resolveKey(data.openai_api_key, "openai_api_key"),
      gemini_api_key: resolveKey(data.gemini_api_key, "gemini_api_key"),
      anthropic_api_key: resolveKey(data.anthropic_api_key, "anthropic_api_key"),
      gpu_gateway_api_key: resolveKey(data.gpu_gateway_api_key, "gpu_gateway_api_key"),
      ...(data.gpu_gateway_url !== undefined ? { gpu_gateway_url: data.gpu_gateway_url.trim().replace(/\/+$/, "") } : {}),
      ...(data.gpu_gateway_model !== undefined ? { gpu_gateway_model: data.gpu_gateway_model.trim() || "Qwen/Qwen3-VL-4B-Thinking-FP8" } : {}),
      ...(data.gpu_max_concurrency !== undefined ? { gpu_max_concurrency: data.gpu_max_concurrency } : {}),
      ...(data.gpu_timeout_ms !== undefined ? { gpu_timeout_ms: data.gpu_timeout_ms } : {}),
      ...(data.gpu_media_enabled !== undefined ? { gpu_media_enabled: data.gpu_media_enabled } : {}),
      ...(data.gpu_override_agents !== undefined ? { gpu_override_agents: data.gpu_override_agents } : {}),
      ...(data.drael_base_url ? { drael_base_url: data.drael_base_url } : {}),
      ...(data.base_url ? { base_url: data.base_url } : {}),
    };

    const { error } = await (supabaseAdmin as any)
      .from("master_settings")
      .upsert({
        key: "global_ai_config",
        value: nextValue,
        updated_at: new Date().toISOString(),
      });

    if (error) throw error;
    const { invalidateGlobalAiConfigCache } = await import("@/lib/ai-pool.server");
    invalidateGlobalAiConfigCache();
    const { gpuAiLimiter } = await import("@/lib/ai-limiter.server");
    if (typeof nextValue.gpu_max_concurrency === "number") {
      gpuAiLimiter.setMaxConcurrency(nextValue.gpu_max_concurrency);
    }
    return {
      ok: true,
      ai_provider: nextValue.ai_provider,
      ai_model: nextValue.ai_model,
      copilot_provider: nextValue.copilot_provider,
      copilot_model: nextValue.copilot_model,
      gpu_gateway_url: nextValue.gpu_gateway_url || "",
      gpu_gateway_model: nextValue.gpu_gateway_model || "Qwen/Qwen3-VL-4B-Thinking-FP8",
      gpu_max_concurrency: Number(nextValue.gpu_max_concurrency ?? 10),
      gpu_timeout_ms: Number(nextValue.gpu_timeout_ms ?? 120_000),
      gpu_media_enabled: nextValue.gpu_media_enabled !== false,
      gpu_override_agents: nextValue.gpu_override_agents !== false,
      keys_status: buildKeysStatus(nextValue),
    };
  });

/** Verifica o endpoint /health do Gateway GPU próprio e retorna telemetria do vLLM, Whisper, PDF e Circuit Breaker. */
export const checkGpuGatewayHealthFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        url: z.string().trim().max(300).optional(),
        apiKey: z.string().trim().max(512).optional(),
      })
      .optional()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { getGlobalAiConfigCached } = await import("@/lib/ai-pool.server");
    const { checkGpuGatewayHealth, resolveGpuGatewayConfig } = await import("@/lib/gpu-gateway.server");
    const gVal = await getGlobalAiConfigCached();
    const cfg = resolveGpuGatewayConfig(gVal);
    const url = data?.url?.trim() || cfg.rootUrl;
    const rawKey = data?.apiKey?.trim() || "";
    const apiKey = rawKey && !rawKey.includes("••••") ? rawKey : cfg.apiKey;
    return checkGpuGatewayHealth(url, apiKey);
  });

/** Reseta manualmente o Circuit Breaker do CapiGPU após recuperação do servidor. */
export const resetGpuCircuitBreakerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { gpuCircuitBreaker } = await import("@/lib/gpu-gateway.server");
    gpuCircuitBreaker.reset();
    return { ok: true, circuit: gpuCircuitBreaker.getSnapshot() };
  });

/** Testa a configuração global de IA fazendo uma chamada real ao provedor ativo. */
export const testGlobalAiConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { lovableAiChat } = await import("@/lib/lovable-ai.server");
    const t0 = Date.now();
    try {
      const txt = await lovableAiChat(
        [
          { role: "system", content: "Responda apenas: OK" },
          { role: "user", content: "teste de conexão" },
        ],
        {
          provider: "default",
          maxTokens: 64,
          telemetry: { userId: context.userId, feature: "master_ai_tool", priority: 2 },
        },
      );
      return { ok: true, ms: Date.now() - t0, sample: txt.slice(0, 120) };
    } catch (e: any) {
      return { ok: false, ms: Date.now() - t0, error: String(e?.message ?? e).slice(0, 300) };
    }
  });





/**
 * Contingência: cadastro que nunca virou empresa (onboarding incompleto).
 * Cria a empresa + vínculo owner + assinatura em trial para o usuário já cadastrado,
 * de forma que ele consiga entrar e concluir o onboarding.
 */
export const provisionSignupCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string; nome?: string | null; trialDays?: number; planId?: string | null }) => ({
    userId: String(d.userId),
    nome: (d.nome ?? "").toString().trim(),
    trialDays: Math.max(1, Math.min(365, Math.floor(d.trialDays ?? 7))),
    planId: d.planId || null,
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: existing } = await supabaseAdmin
      .from("company_user")
      .select("company_id")
      .eq("user_id", data.userId)
      .eq("ativo", true)
      .maybeSingle();
    if (existing?.company_id) {
      return { ok: true, companyId: existing.company_id as string, alreadyExisted: true };
    }

    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(data.userId);
    const email = authUser?.user?.email ?? null;
    const { data: prof } = await supabaseAdmin
      .from("profiles").select("nome, email, telefone").eq("user_id", data.userId).maybeSingle();

    const nome =
      data.nome ||
      (prof as any)?.nome ||
      (authUser?.user?.user_metadata as any)?.full_name ||
      (email ? email.split("@")[0] : "") ||
      "Nova empresa";

    let baseSlug = slugify(nome) || "empresa";
    let slug = baseSlug;
    for (let i = 1; i < 30; i++) {
      const { data: ex } = await supabaseAdmin.from("company").select("id").eq("slug", slug).maybeSingle();
      if (!ex) break;
      slug = `${baseSlug}-${i}`;
    }

    const trialEnd = new Date(Date.now() + data.trialDays * 86400000).toISOString();
    const { data: comp, error: cErr } = await supabaseAdmin
      .from("company")
      .insert({
        nome,
        slug,
        created_by: data.userId,
        status_cobranca: "trial",
        trial_ate: trialEnd,
        email_corporativo: email,
        telefone: (prof as any)?.telefone ?? null,
        onboarding_completed: false,
        onboarding_step: 0,
      })
      .select("id")
      .single();
    if (cErr || !comp) throw new Error(cErr?.message || "Falha ao criar empresa");

    const { data: link } = await supabaseAdmin
      .from("company_user").select("id").eq("company_id", comp.id).eq("user_id", data.userId).maybeSingle();
    if (!link) {
      const { ensureUserProfile } = await import("@/lib/profiles.server");
      await ensureUserProfile(supabaseAdmin, data.userId);
      await supabaseAdmin.from("company_user").insert({
        company_id: comp.id, user_id: data.userId, role: "owner", ativo: true,
      });
    }

    const { data: sub } = await supabaseAdmin
      .from("subscription").select("id").eq("company_id", comp.id).maybeSingle();
    if (sub?.id) {
      await supabaseAdmin.from("subscription").update({
        status: "trialing", trial_ends_at: trialEnd, current_period_end: trialEnd,
        ...(data.planId ? { plan_id: data.planId } : {}),
      }).eq("id", sub.id);
    } else {
      await supabaseAdmin.from("subscription").insert({
        company_id: comp.id,
        plan_id: data.planId,
        status: "trialing",
        provider: "manual",
        trial_ends_at: trialEnd,
        current_period_end: trialEnd,
      } as any);
    }

    try {
      await supabaseAdmin.from("audit_log").insert({
        company_id: comp.id, user_id: context.userId,
        acao: "signup_provision_company", recurso: "company",
        detalhes: { target_user_id: data.userId, trialDays: data.trialDays },
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true, companyId: comp.id as string, alreadyExisted: false };
  });

/**
 * Contingência: reabre o onboarding de uma empresa e (opcionalmente) renova o trial,
 * para clientes que ficaram travados sem concluir o cadastro inicial.
 */
export const reopenOnboarding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; trialDays?: number }) => ({
    companyId: String(d.companyId),
    trialDays: Math.max(0, Math.min(365, Math.floor(d.trialDays ?? 7))),
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const patch: any = { onboarding_completed: false, onboarding_step: 0 };
    let trialEnd: string | null = null;
    if (data.trialDays > 0) {
      trialEnd = new Date(Date.now() + data.trialDays * 86400000).toISOString();
      patch.trial_ate = trialEnd;
      patch.status_cobranca = "trial";
    }
    const { error } = await supabaseAdmin.from("company").update(patch).eq("id", data.companyId);
    if (error) throw error;

    if (trialEnd) {
      const { data: sub } = await supabaseAdmin
        .from("subscription").select("id").eq("company_id", data.companyId).maybeSingle();
      if (sub?.id) {
        await supabaseAdmin.from("subscription")
          .update({ status: "trialing", trial_ends_at: trialEnd, current_period_end: trialEnd })
          .eq("id", sub.id);
      }
    }

    try {
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId, user_id: context.userId,
        acao: "onboarding_reopen", recurso: "company", detalhes: { trialDays: data.trialDays },
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true, trial_ate: trialEnd };
  });

/** Confirma manualmente um pagamento (PIX na conta da empresa, etc.) e reativa o plano. */
export const markCompanyPaidManual = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; dias?: number; valorCents?: number | null; observacao?: string | null }) => ({
    companyId: String(d.companyId),
    dias: Math.max(1, Math.min(365, Math.floor(Number(d.dias ?? 30)))),
    valorCents: d.valorCents == null ? null : Math.max(0, Math.floor(Number(d.valorCents))),
    observacao: (d.observacao ?? "").toString().slice(0, 300) || null,
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: sub }, { data: comp }] = await Promise.all([
      supabaseAdmin
        .from("subscription")
        .select("id, plan_id, status, current_period_end, valor_customizado_cents, cortesia")
        .eq("company_id", data.companyId)
        .maybeSingle(),
      supabaseAdmin
        .from("company")
        .select("id, nome, email_corporativo, selected_plan_slug")
        .eq("id", data.companyId)
        .maybeSingle(),
    ]);
    if (!comp) throw new Error("Empresa não encontrada");

    let plano: any = null;
    if ((sub as any)?.plan_id) {
      const { data: p } = await supabaseAdmin.from("plan").select("id, slug, preco_cents").eq("id", (sub as any).plan_id).maybeSingle();
      plano = p;
    } else if ((comp as any).selected_plan_slug) {
      const { data: p } = await supabaseAdmin.from("plan").select("id, slug, preco_cents").eq("slug", (comp as any).selected_plan_slug).maybeSingle();
      plano = p;
    }

    const base = (sub as any)?.current_period_end ? new Date((sub as any).current_period_end) : new Date();
    const fim = new Date(Math.max(base.getTime(), Date.now()) + data.dias * 86400000);
    const valor = data.valorCents ?? Number((sub as any)?.valor_customizado_cents || plano?.preco_cents || 0);

    if ((sub as any)?.id) {
      await supabaseAdmin
        .from("subscription")
        .update({
          status: "active",
          current_period_end: fim.toISOString(),
          proxima_cobranca: fim.toISOString(),
          cancel_at_period_end: false,
          trial_ends_at: null,
          metodo_pagamento: "pix_manual",
        } as any)
        .eq("id", (sub as any).id);
    } else {
      await supabaseAdmin.from("subscription").insert({
        company_id: data.companyId,
        plan_id: plano?.id ?? null,
        status: "active",
        provider: "manual",
        current_period_end: fim.toISOString(),
        proxima_cobranca: fim.toISOString(),
        metodo_pagamento: "pix_manual",
      } as any);
    }

    // trial_ate é NOT NULL: alinhamos com o fim do período pago em vez de limpar.
    const { error: compErr } = await supabaseAdmin
      .from("company")
      .update({ status_cobranca: "ativo", trial_ate: fim.toISOString() } as any)
      .eq("id", data.companyId);
    if (compErr) throw new Error(`Falha ao liberar acesso: ${compErr.message}`);

    // Recarrega os créditos de IA do plano e impede saldo antigo após a confirmação.
    if (plano?.slug) {
      const { data: novoSaldo, error: creditError } = await supabaseAdmin.rpc("topup_plan_credits", {
        _company_id: data.companyId,
        _plan_slug: plano.slug,
      });
      // Não bloqueia a confirmação: o pagamento precisa ser registrado mesmo
      // quando o plano está inativo no catálogo e não tem créditos definidos.
      if (creditError || novoSaldo == null) {
        console.warn("[billing] créditos não renovados", {
          companyId: data.companyId,
          slug: plano.slug,
          motivo: creditError?.message ?? "plano sem créditos configurados",
        });
      }
    }

    // Entra no financeiro como pagamento recebido.
    try {
      await supabaseAdmin.from("billing_event_log").insert({
        provider: "manual",
        event_type: "purchase_approved",
        matched_company_id: data.companyId,
        processed: true,
        buyer_email: (comp as any).email_corporativo ?? null,
        payload: {
          eventType: "purchase_approved",
          amountCents: valor,
          manual: true,
          observacao: data.observacao,
          confirmado_em: new Date().toISOString(),
        } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    try {
      const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId,
        user_id: context.userId,
        actor_email: (prof as any)?.email ?? null,
        acao: "pagamento_manual_confirmado",
        recurso: "subscription",
        detalhes: { dias: data.dias, valor_cents: valor, observacao: data.observacao } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true, ate: fim.toISOString(), valor_cents: valor };
  });

// ============================================================
// Gestão completa de usuários por empresa no painel Master
// ============================================================

export const masterAddCompanyUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    companyId: string;
    email: string;
    nome?: string;
    role: "owner" | "admin" | "atendente";
    password?: string;
  }) => {
    const email = String(d.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("E-mail inválido.");
    if (!["owner", "admin", "atendente"].includes(d.role)) throw new Error("Papel inválido.");
    const password = typeof d.password === "string" && d.password.trim() ? d.password.trim() : undefined;
    if (password && password.length < 8) throw new Error("Senha deve ter no mínimo 8 caracteres.");
    return {
      companyId: String(d.companyId),
      email,
      nome: (typeof d.nome === "string" ? d.nome.trim() : "") || email.split("@")[0],
      role: d.role,
      password,
    };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let targetUserId: string | null = null;
    let tempPassword: string | null = null;

    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("user_id")
      .eq("email", data.email)
      .maybeSingle();

    if (prof?.user_id) {
      targetUserId = prof.user_id;
    } else {
      // Fallback: buscar no Auth por e-mail
      const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      const found = listData?.users?.find((u) => (u.email || "").toLowerCase() === data.email);
      if (found) targetUserId = found.id;
    }

    if (!targetUserId) {
      const generated = data.password || generateTempPassword();
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: data.email,
        password: generated,
        email_confirm: true,
        user_metadata: { nome: data.nome },
      });
      if (createErr || !created.user) throw new Error(createErr?.message || "Falha ao criar usuário.");
      targetUserId = created.user.id;
      tempPassword = data.password ? null : generated;
    } else if (data.password) {
      await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        password: data.password,
        email_confirm: true,
      });
    }

    await supabaseAdmin.from("profiles").upsert(
      { user_id: targetUserId, email: data.email, nome: data.nome } as any,
      { onConflict: "user_id" },
    );

    const { error: linkErr } = await (supabaseAdmin as any)
      .from("company_user")
      .upsert(
        {
          company_id: data.companyId,
          user_id: targetUserId,
          role: data.role,
          ativo: true,
          forcar_troca_senha: Boolean(tempPassword),
        },
        { onConflict: "user_id,company_id" },
      );
    if (linkErr) throw new Error(linkErr.message);

    try {
      const { data: actor } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId,
        user_id: context.userId,
        actor_email: (actor as any)?.email ?? null,
        acao: "master_add_company_user",
        recurso: "company_user",
        detalhes: { target_user_id: targetUserId, email: data.email, role: data.role } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true, userId: targetUserId, tempPassword };
  });

export const masterUpdateCompanyUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    companyId: string;
    userId: string;
    role?: "owner" | "admin" | "atendente";
    ativo?: boolean;
  }) => {
    if (d.role && !["owner", "admin", "atendente"].includes(d.role)) throw new Error("Papel inválido.");
    return {
      companyId: String(d.companyId),
      userId: String(d.userId),
      role: d.role,
      ativo: typeof d.ativo === "boolean" ? d.ativo : undefined,
    };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: current } = await supabaseAdmin
      .from("company_user")
      .select("role, ativo")
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!current) throw new Error("Vínculo de usuário não encontrado.");

    const leavingOwner =
      current.role === "owner" &&
      ((data.role && data.role !== "owner") || data.ativo === false);
    if (leavingOwner) {
      const { data: otherOwners } = await supabaseAdmin
        .from("company_user")
        .select("user_id")
        .eq("company_id", data.companyId)
        .eq("role", "owner")
        .eq("ativo", true)
        .neq("user_id", data.userId);
      if (!otherOwners?.length) {
        throw new Error("A empresa precisa manter ao menos 1 proprietário (owner) ativo.");
      }
    }

    const patch: Record<string, any> = {};
    if (data.role) patch.role = data.role;
    if (typeof data.ativo === "boolean") patch.ativo = data.ativo;

    if (Object.keys(patch).length > 0) {
      const { error } = await supabaseAdmin
        .from("company_user")
        .update(patch as any)
        .eq("company_id", data.companyId)
        .eq("user_id", data.userId);
      if (error) throw new Error(error.message);
    }

    try {
      const { data: actor } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId,
        user_id: context.userId,
        actor_email: (actor as any)?.email ?? null,
        acao: "master_update_company_user",
        recurso: "company_user",
        detalhes: { target_user_id: data.userId, ...patch } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true };
  });

export const masterRemoveCompanyUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; userId: string }) => ({
    companyId: String(d.companyId),
    userId: String(d.userId),
  }))
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: target } = await supabaseAdmin
      .from("company_user")
      .select("role")
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!target) throw new Error("Usuário não encontrado na empresa.");

    if (target.role === "owner") {
      const { data: otherOwners } = await supabaseAdmin
        .from("company_user")
        .select("user_id")
        .eq("company_id", data.companyId)
        .eq("role", "owner")
        .eq("ativo", true)
        .neq("user_id", data.userId);
      if (!otherOwners?.length) {
        throw new Error("Não é possível remover o único proprietário ativo da empresa.");
      }
    }

    await supabaseAdmin
      .from("whatsapp_instances")
      .update({ user_id: null as any })
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId);
    await supabaseAdmin
      .from("company_user_instance")
      .delete()
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId);

    const { error } = await supabaseAdmin
      .from("company_user")
      .delete()
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId);
    if (error) throw new Error(error.message);

    try {
      const { data: actor } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId,
        user_id: context.userId,
        actor_email: (actor as any)?.email ?? null,
        acao: "master_remove_company_user",
        recurso: "company_user",
        detalhes: { target_user_id: data.userId } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true };
  });

export const masterResetAnyUserPasswordFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { companyId: string; userId: string; newPassword?: string }) => {
    const newPassword = typeof d.newPassword === "string" && d.newPassword.trim() ? d.newPassword.trim() : undefined;
    if (newPassword && newPassword.length < 8) {
      throw new Error("Senha deve ter no mínimo 8 caracteres.");
    }
    return {
      companyId: String(d.companyId),
      userId: String(d.userId),
      newPassword,
    };
  })
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: member } = await supabaseAdmin
      .from("company_user")
      .select("user_id")
      .eq("company_id", data.companyId)
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!member) throw new Error("Usuário não pertence a esta empresa.");

    const password = data.newPassword || generateTempPassword();
    const { error: uErr } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      password,
      email_confirm: true,
    });
    if (uErr) throw new Error(uErr.message);

    if (!data.newPassword) {
      await supabaseAdmin
        .from("company_user")
        .update({ forcar_troca_senha: true })
        .eq("company_id", data.companyId)
        .eq("user_id", data.userId);
    }

    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("user_id", data.userId)
      .maybeSingle();

    try {
      const { data: actor } = await supabaseAdmin.from("profiles").select("email").eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.from("audit_log").insert({
        company_id: data.companyId,
        user_id: context.userId,
        actor_email: (actor as any)?.email ?? null,
        acao: "master_reset_user_password",
        recurso: "company_user",
        detalhes: { target_user_id: data.userId, email: (prof as any)?.email ?? null } as any,
      } as any);
    } catch (err) { console.warn("[master] suppressed error:", err); }

    return { ok: true, tempPassword: password, userEmail: (prof as any)?.email ?? null };
  });
