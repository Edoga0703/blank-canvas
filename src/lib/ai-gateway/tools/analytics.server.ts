import type { ToolDefinition } from "../registry.server";

function resolveSinceIso(daysRaw: unknown, defaultDays = 30, maxDays = 90): { days: number; sinceIso: string } {
  const days = Math.max(1, Math.min(maxDays, Math.floor(Number(daysRaw ?? defaultDays) || defaultDays)));
  return { days, sinceIso: new Date(Date.now() - days * 86_400_000).toISOString() };
}

export const analyticsTools: ToolDefinition[] = [
  {
    name: "get_company_overview",
    title: "Resumen ejecutivo 360° de la empresa",
    description:
      "Devuelve una fotografía completa del negocio en 1 llamada: leads recientes, ventas cerradas, salud de canales (WhatsApp/Meta sin credenciales), créditos IA, citas próximas y alertas sin leer.",
    category: "analytics",
    scope: "analytics:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días para KPIs (default 7, máx 90)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { days, sinceIso } = resolveSinceIso(args.days, 7, 90);
      const nowIso = new Date().toISOString();
      const next7dIso = new Date(Date.now() + 7 * 86_400_000).toISOString();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [
        { data: comp },
        { count: newLeadsCount },
        { data: sales },
        { data: instances },
        { data: socialAccounts },
        { count: unreadAlertsCount },
        { count: upcomingAppointmentsCount },
        { data: agentRows },
      ] = await Promise.all([
        (supabaseAdmin as any)
          .from("company")
          .select("id, nome, moeda, selected_plan_slug, creditos_saldo, financeiro_ativo, csat_ativo")
          .eq("id", ctx.companyId)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("crm_cards")
          .select("id", { count: "exact", head: true })
          .eq("company_id", ctx.companyId)
          .gte("created_at", sinceIso),
        (supabaseAdmin as any)
          .from("crm_venda")
          .select("valor_cents, canal")
          .eq("company_id", ctx.companyId)
          .gte("vendido_em", sinceIso)
          .order("vendido_em", { ascending: false })
          .limit(500),
        (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id, display_name, instance_name, provider, status, paused, last_state_at")
          .eq("company_id", ctx.companyId)
          .limit(30),
        (supabaseAdmin as any)
          .from("meta_social_accounts")
          .select("id, network, username, display_name, status, last_synced_at")
          .eq("company_id", ctx.companyId)
          .limit(30),
        (supabaseAdmin as any)
          .from("notificacao")
          .select("id", { count: "exact", head: true })
          .eq("company_id", ctx.companyId)
          .is("lida_em", null),
        (supabaseAdmin as any)
          .from("agendamento")
          .select("id", { count: "exact", head: true })
          .eq("company_id", ctx.companyId)
          .gte("inicio", nowIso)
          .lte("inicio", next7dIso)
          .neq("status", "cancelado"),
        (supabaseAdmin as any)
          .from("agent_config")
          .select("id, canais_ativos")
          .eq("company_id", ctx.companyId)
          .limit(50),
      ]);

      const agentsList = (agentRows ?? []) as Array<{ id: string; canais_ativos?: Record<string, any> | null }>;
      const activeAgentsCount = agentsList.filter((a) => Boolean(a.canais_ativos?.enabled)).length;
      const salesList = (sales ?? []) as Array<{ valor_cents: number | null; canal: string | null }>;
      const totalSalesCents = salesList.reduce((acc, s) => acc + Number(s.valor_cents ?? 0), 0);

      return {
        ok: true,
        period_days: days,
        company: {
          nome: comp?.nome ?? null,
          moeda: comp?.moeda ?? "BRL",
          plan_slug: comp?.selected_plan_slug ?? null,
          creditos_saldo: Number(comp?.creditos_saldo ?? 0),
          financeiro_ativo: Boolean(comp?.financeiro_ativo),
          csat_ativo: Boolean(comp?.csat_ativo),
        },
        kpis: {
          new_leads: newLeadsCount ?? 0,
          sales_count: salesList.length,
          sales_total_cents: totalSalesCents,
          avg_ticket_cents: salesList.length > 0 ? Math.round(totalSalesCents / salesList.length) : 0,
          active_ai_agents: activeAgentsCount,
          total_ai_agents: agentsList.length,
          upcoming_appointments_7d: upcomingAppointmentsCount ?? 0,
          unread_alerts: unreadAlertsCount ?? 0,
        },
        channels: {
          messaging_instances: instances ?? [],
          social_accounts: ((socialAccounts ?? []) as Array<Record<string, any>>).map((acc) => ({
            ...acc,
            username: acc.username || acc.display_name || null,
          })),
        },
      };
    },
  },
  {
    name: "get_sales_and_goals_summary",
    title: "Resumen de ventas, metas y conversión",
    description:
      "Analiza ventas cerradas (crm_venda), avance frente a metas mensuales (crm_goals) y movimientos de etapa recientes (crm_card_stage_history).",
    category: "analytics",
    scope: "analytics:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días (default 30, máx 90)." },
        year_month: { type: "string", description: "Mes para consultar metas en formato YYYY-MM (default mes actual)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { days, sinceIso } = resolveSinceIso(args.days, 30, 90);
      const yearMonth =
        typeof args.year_month === "string" && /^\d{4}-\d{2}$/.test(args.year_month.trim())
          ? args.year_month.trim()
          : new Date().toISOString().slice(0, 7);

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: sales, error: sErr }, { data: goals }, { data: moves }] = await Promise.all([
        (supabaseAdmin as any)
          .from("crm_venda")
          .select("id, card_id, owner_id, contato_nome, descricao, valor_cents, vendido_em, canal, metodo_pagamento, item_nome")
          .eq("company_id", ctx.companyId)
          .gte("vendido_em", sinceIso)
          .order("vendido_em", { ascending: false })
          .limit(300),
        (supabaseAdmin as any)
          .from("crm_goals")
          .select("id, user_id, year_month, value_cents")
          .eq("company_id", ctx.companyId)
          .eq("year_month", yearMonth),
        (supabaseAdmin as any)
          .from("crm_card_stage_history")
          .select("stage_to_nome, tempo_na_etapa_seg, created_at")
          .eq("company_id", ctx.companyId)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(400),
      ]);

      if (sErr) throw new Error(`Error al leer ventas: ${sErr.message}`);

      const salesArr = (sales ?? []) as any[];
      const totalCents = salesArr.reduce((acc, r) => acc + Number(r.valor_cents ?? 0), 0);
      const byChannel: Record<string, { count: number; total_cents: number }> = {};
      for (const s of salesArr) {
        const key = String(s.canal || "otros");
        byChannel[key] = byChannel[key] || { count: 0, total_cents: 0 };
        byChannel[key].count += 1;
        byChannel[key].total_cents += Number(s.valor_cents ?? 0);
      }

      const goalTotalCents = ((goals ?? []) as any[]).reduce((acc, g) => acc + Number(g.value_cents ?? 0), 0);
      const stageCounts: Record<string, number> = {};
      for (const m of (moves ?? []) as any[]) {
        const k = String(m.stage_to_nome || "sin_nombre");
        stageCounts[k] = (stageCounts[k] ?? 0) + 1;
      }

      return {
        ok: true,
        period_days: days,
        year_month: yearMonth,
        sales_count: salesArr.length,
        sales_total_cents: totalCents,
        avg_ticket_cents: salesArr.length > 0 ? Math.round(totalCents / salesArr.length) : 0,
        goal_total_cents: goalTotalCents,
        goal_attainment_pct: goalTotalCents > 0 ? Number(((totalCents / goalTotalCents) * 100).toFixed(1)) : null,
        by_channel: byChannel,
        stage_transitions_summary: stageCounts,
        recent_sales: salesArr.slice(0, 20),
      };
    },
  },
  {
    name: "get_quality_and_csat_summary",
    title: "Calidad de atención y CSAT",
    description:
      "Consulta encuestas CSAT (csat_response), informes de atención (atendimento_relatorio) y análisis en vivo (atendimento_live_analise) para detectar clientes insatisfechos.",
    category: "analytics",
    scope: "analytics:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días (default 30, máx 90)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { days, sinceIso } = resolveSinceIso(args.days, 30, 90);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: csats }, { data: reports }, { data: liveAnalyses }] = await Promise.all([
        (supabaseAdmin as any)
          .from("csat_response")
          .select("id, numero, contato_nome, score, comentario, canal, estado, respondido_em, created_at")
          .eq("company_id", ctx.companyId)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(200),
        (supabaseAdmin as any)
          .from("atendimento_relatorio")
          .select("id, numero, contato_nome, solicitacao, resolucao, situacao, pendente_com, created_at")
          .eq("company_id", ctx.companyId)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(100),
        (supabaseAdmin as any)
          .from("atendimento_live_analise")
          .select("numero, contato_nome, solicitacao, andamento, situacao, analisado_em")
          .eq("company_id", ctx.companyId)
          .order("analisado_em", { ascending: false })
          .limit(50),
      ]);

      const responded = ((csats ?? []) as any[]).filter((c) => typeof c.score === "number");
      const avgScore =
        responded.length > 0
          ? Number((responded.reduce((acc, c) => acc + Number(c.score), 0) / responded.length).toFixed(2))
          : null;
      const lowScores = responded.filter((c) => Number(c.score) <= 3).slice(0, 15);

      const situacaoCounts: Record<string, number> = {};
      for (const r of (reports ?? []) as any[]) {
        const k = String(r.situacao || "sem_situacao");
        situacaoCounts[k] = (situacaoCounts[k] ?? 0) + 1;
      }

      return {
        ok: true,
        period_days: days,
        csat: {
          total_sent: (csats ?? []).length,
          responded_count: responded.length,
          avg_score: avgScore,
          low_score_items: lowScores,
        },
        service_reports: {
          total: (reports ?? []).length,
          by_situacao: situacaoCounts,
          recent: (reports ?? []).slice(0, 15),
        },
        live_analyses: (liveAnalyses ?? []).slice(0, 20),
      };
    },
  },
  {
    name: "get_ads_performance_summary",
    title: "Rendimiento de Meta Ads",
    description:
      "Resume campañas activas y snapshots de métricas de Meta Ads (gasto, impresiones, alcance, clics, CTR, CPC, CPM) en los últimos días.",
    category: "analytics",
    scope: "analytics:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días (default 30, máx 90)." },
        level: {
          type: "string",
          enum: ["account", "campaign", "adset", "ad"],
          description: "Nivel de agregación de snapshots (opcional; por defecto selecciona un único nivel canónico sin doble conteo: campaign > account > adset > ad).",
        },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { days, sinceIso } = resolveSinceIso(args.days, 30, 90);
      const sinceDate = sinceIso.slice(0, 10);
      const validLevels = ["campaign", "account", "adset", "ad"] as const;
      const requestedLevel =
        typeof args.level === "string" && args.level.trim() ? args.level.trim().toLowerCase() : null;
      if (requestedLevel && !(validLevels as readonly string[]).includes(requestedLevel)) {
        throw new Error("level inválido. Valores permitidos: account, campaign, adset, ad.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let snapQuery = (supabaseAdmin as any)
        .from("meta_ad_metric_snapshots")
        .select("level, object_external_id, snapshot_date, spend, impressions, reach, clicks, ctr, cpc, cpm")
        .eq("company_id", ctx.companyId)
        .gte("snapshot_date", sinceDate)
        .order("snapshot_date", { ascending: false })
        .limit(300);
      if (requestedLevel) {
        snapQuery = snapQuery.eq("level", requestedLevel);
      }

      const [{ data: campaigns }, { data: snapshots }] = await Promise.all([
        (supabaseAdmin as any)
          .from("meta_ad_campaigns")
          .select("id, external_id, name, objective, status, effective_status, daily_budget, lifetime_budget, last_synced_at")
          .eq("company_id", ctx.companyId)
          .order("updated_at", { ascending: false })
          .limit(50),
        snapQuery,
      ]);

      const allSnaps = (snapshots ?? []) as any[];
      const aggregatedLevel =
        requestedLevel ??
        validLevels.find((lvl) => allSnaps.some((r) => String(r.level || "").toLowerCase() === lvl)) ??
        null;
      const snaps = aggregatedLevel
        ? allSnaps.filter((r) => String(r.level || "").toLowerCase() === aggregatedLevel)
        : allSnaps;

      const totals = snaps.reduce(
        (acc, r) => ({
          spend: acc.spend + Number(r.spend ?? 0),
          impressions: acc.impressions + Number(r.impressions ?? 0),
          reach: acc.reach + Number(r.reach ?? 0),
          clicks: acc.clicks + Number(r.clicks ?? 0),
        }),
        { spend: 0, impressions: 0, reach: 0, clicks: 0 },
      );

      return {
        ok: true,
        period_days: days,
        aggregated_level: aggregatedLevel,
        totals: {
          ...totals,
          spend: Number(totals.spend.toFixed(2)),
          ctr_pct: totals.impressions > 0 ? Number(((totals.clicks / totals.impressions) * 100).toFixed(2)) : 0,
          cpc: totals.clicks > 0 ? Number((totals.spend / totals.clicks).toFixed(2)) : 0,
        },
        campaigns: campaigns ?? [],
        recent_snapshots_count: snaps.length,
      };
    },
  },
  {
    name: "list_campaigns_and_forms_summary",
    title: "Métricas de campañas y formularios",
    description:
      "Solo lectura: lista el estado y resultados de campañas de mensajería (campaign) y formularios de captación (lead_form + envíos recientes).",
    category: "analytics",
    scope: "analytics:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Máximo de ítems por bloque (default 20, máx 50)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit ?? 20) || 20)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: campaigns }, { data: forms }] = await Promise.all([
        (supabaseAdmin as any)
          .from("campaign")
          .select(
            "id, nome, status, agendado_para, total_destinatarios, total_enviados, total_entregues, total_lidas, total_falhas, iniciado_em, concluido_em, created_at",
          )
          .eq("company_id", ctx.companyId)
          .order("created_at", { ascending: false })
          .limit(limit),
        (supabaseAdmin as any)
          .from("lead_form")
          .select("id, slug, nome, ativo, views, submits, tags, created_at")
          .eq("company_id", ctx.companyId)
          .order("created_at", { ascending: false })
          .limit(limit),
      ]);

      return {
        ok: true,
        campaigns: campaigns ?? [],
        lead_forms: forms ?? [],
      };
    },
  },
];
