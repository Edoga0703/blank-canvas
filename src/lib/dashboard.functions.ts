import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string | null> {
  try {
    return await resolveCompanyIdCached(supabase, userId);
  } catch {
    return null;
  }
}
// Períodos fixos ("today" | "7d" | "30d" | "90d") ou personalizado:
// "custom:YYYY-MM-DD:YYYY-MM-DD".
function parseCustom(range: string): { from: Date; to: Date } | null {
  if (!range?.startsWith("custom:")) return null;
  const [, f, t] = range.split(":");
  if (!f || !t) return null;
  const from = new Date(`${f}T00:00:00.000Z`);
  const to = new Date(`${t}T23:59:59.999Z`);
  if (isNaN(from.getTime()) || isNaN(to.getTime())) return null;
  return { from, to };
}

function startFrom(range: string): Date {
  const custom = parseCustom(range);
  if (custom) return custom.from;
  const now = new Date();
  const d = new Date(now);
  if (range === "today") { d.setUTCHours(0, 0, 0, 0); return d; }
  const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}


export const getDashboardMetrics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { range?: string; companyId?: string | null }) => ({ range: d?.range || "30d", companyId: d?.companyId ?? null }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // Se o cliente informar a empresa ativa, usamos ela (RLS garante o acesso).
    let companyId: string | null = null;
    if (data.companyId) {
      const { data: allowed } = await supabase.from("company").select("id").eq("id", data.companyId).maybeSingle();
      if (allowed?.id) companyId = allowed.id as string;
    }
    if (!companyId) companyId = await resolveCompanyId(supabase, userId);

    const empty = {
      revenueWon: 0, revenueDelta: 0, newLeads: 0, leadsDelta: 0,
      conversionRate: 0, pipelineValue: 0, pendingFollowups: 0,
      unreadMessages: 0,
      salesCount: 0, avgTicket: 0, lossCount: 0,
      scheduledCount: 0, unassignedLeads: 0,
      csatAvg: 0, csatCount: 0, csatSent: 0, csatResponseRate: 0,
      csatPromoters: 0, csatNeutrals: 0, csatDetractors: 0,
      convTotal: 0, convAguardando: 0, convEmAtendimento: 0, convFinalizados: 0,
      atendentesOnline: 0, atendentesTotal: 0,
      tempoEsperaMin: 0, tempoAtendimentoMin: 0,
      aiHandledCount: 0,
      aiQualifiedCount: 0,
      aiHandoffCount: 0,
      revenueSeries: [] as { date: string; value: number }[],
      funnelStages: [] as { stage: string; count: number }[],
      sourcesBreakdown: [] as { name: string; value: number }[],
      channelsBreakdown: [] as { name: string; value: number }[],
      leadsByChannel: [] as { name: string; value: number }[],
      salesByItem: [] as { name: string; value: number }[],
      ranking: [] as { name: string; value: number; avatar_url: string | null }[],
      leadsPerUser: [] as { name: string; value: number; avatar_url: string | null }[],
      generalGoalCents: 0,
      totalRevenueCents: 0,
      lossValueCents: 0,
      agentName: null as string | null,
      agentTraits: null as any | null,
      agentAvatarUrl: null as string | null,

    };

    if (!companyId) return empty;

    // Usuários sem 'crm.view_all' / 'relatorios.view' enxergam apenas seus próprios leads.
    const { getUserEffectivePermissions } = await import("./permissions.server");
    const { hasPermission } = await import("./permissions");
    const resolvedPerms = await getUserEffectivePermissions(supabase, companyId, userId);
    const canViewAllMetrics =
      resolvedPerms.isSuperAdmin ||
      hasPermission(resolvedPerms.permissions, "crm.view_all") ||
      hasPermission(resolvedPerms.permissions, "relatorios.view");
    const scopedOwnerId = canViewAllMetrics ? null : userId;



    const custom = parseCustom(data.range);
    const start = startFrom(data.range);
    const startIso = start.toISOString();
    const nowIso = new Date().toISOString();
    // Fim do período: no personalizado é a data final escolhida; nos fixos
    // mantemos a janela futura usada pelos compromissos agendados.
    const endIso = custom ? custom.to.toISOString() : null;
    const rangeEndIso = custom
      ? custom.to.toISOString()
      : new Date(Date.now() + (data.range === "today" ? 1 : data.range === "7d" ? 7 : data.range === "90d" ? 90 : 30) * 24 * 3600 * 1000).toISOString();
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    // Limita a consulta ao fim do período quando ele é personalizado.
    const cap = (q: any, col: string) => (endIso ? q.lte(col, endIso) : q);



    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1 RPC agregada en PostgreSQL + 5 consultas livianas de metadatos (<20 filas)
    const [
      rpcRes,
      { data: stages },
      { count: atendentesTotal },
      { data: goalRows },
      { data: usersInCompany },
      { data: agentCfg },
    ] = await Promise.all([
      (supabaseAdmin as any).rpc("dashboard_crm_summary", {
        _company_id: companyId,
        _start: startIso,
        _end: endIso,
        _range_end: rangeEndIso,
        _owner_id: scopedOwnerId,
      }),
      supabase.from("crm_stage").select("id,nome,tipo,ordem,pipeline_id").eq("company_id", companyId),
      supabase.from("company_user").select("user_id", { count: "exact", head: true })
        .eq("company_id", companyId).eq("ativo", true),
      supabase.from("crm_goals" as any).select("user_id, value_cents")
        .eq("company_id", companyId).eq("year_month", new Date().toISOString().slice(0, 7)),
      supabase.from("company_user").select("user_id, profiles(nome, avatar_url)")
        .eq("company_id", companyId).eq("ativo", true),
      supabase.from("agent_config").select("nome_agente, avatar_traits, avatar_url").eq("company_id", companyId).maybeSingle(),
    ]);

    if (rpcRes?.error) {
      console.error("[dashboard_crm_summary] RPC error:", rpcRes.error.message);
      return empty;
    }

    const summary = (rpcRes?.data ?? {}) as any;
    const primaryPipeId: string | null = summary.primaryPipeId ?? null;
    const cardsSummary = summary.cards ?? {};
    const pipelineValue = Number(cardsSummary.pipelineValue ?? 0);
    const lossCount = Number(cardsSummary.lossCount ?? 0);
    const newLeads = Number(cardsSummary.newLeads ?? 0);
    const pendingFollowups = Number(cardsSummary.pendingFollowups ?? 0);
    const unassignedLeads = Number(cardsSummary.unassignedLeads ?? 0);

    const stageCounts = new Map<string, { nome: string; ordem: number; count: number }>();
    for (const sc of (Array.isArray(summary.stageCounts) ? summary.stageCounts : []) as any[]) {
      if (sc?.id) {
        stageCounts.set(sc.id, {
          nome: String(sc.nome ?? ""),
          ordem: Number(sc.ordem ?? 0),
          count: Number(sc.count ?? 0),
        });
      }
    }

    const salesSummary = summary.sales ?? {};
    const revenueWon = Number(salesSummary.revenueWon ?? 0);
    const salesCount = Number(salesSummary.salesCount ?? 0);
    const avgTicket = salesCount > 0 ? Math.round(revenueWon / salesCount) : 0;
    const conversionRate = newLeads > 0
      ? Math.round((salesCount / newLeads) * 100)
      : (salesCount > 0 ? 100 : 0);

    const revenueByDay = new Map<string, number>();
    const rawRbd = summary.revenueByDay && typeof summary.revenueByDay === "object" ? summary.revenueByDay : {};
    for (const [k, v] of Object.entries(rawRbd)) {
      revenueByDay.set(k, Number(v || 0));
    }

    const ownerWins = new Map<string, number>();
    for (const ow of (Array.isArray(summary.ownerWins) ? summary.ownerWins : []) as any[]) {
      if (ow?.owner_id) ownerWins.set(String(ow.owner_id), Number(ow.value ?? 0));
    }

    const toIsoDay = (d: Date) => d.toISOString().slice(0, 10);
    const toBrLabel = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

    const revenueSeries: { date: string; value: number }[] = [];
    if (custom) {
      const totalDays = Math.max(1, Math.round((custom.to.getTime() - custom.from.getTime()) / 86400000) + 1);
      const step = totalDays > 45 ? Math.ceil(totalDays / 30) : 1;
      for (let i = 0; i < totalDays; i += step) {
        const dStart = new Date(custom.from.getTime() + i * 86400000);
        let bucketVal = 0;
        for (let k = 0; k < step && i + k < totalDays; k++) {
          const dk = new Date(custom.from.getTime() + (i + k) * 86400000);
          bucketVal += revenueByDay.get(toIsoDay(dk)) ?? 0;
        }
        revenueSeries.push({ date: toBrLabel(dStart), value: bucketVal });
      }
    } else {
      const daysBuckets = data.range === "today" ? 1 : data.range === "7d" ? 7 : 30;
      const step = data.range === "90d" ? 3 : 1;
      const todayUtc = new Date();
      todayUtc.setUTCHours(0, 0, 0, 0);
      for (let i = daysBuckets - 1; i >= 0; i--) {
        const dStart = new Date(todayUtc.getTime() - i * step * 86400000);
        let bucketVal = 0;
        for (let k = 0; k < step; k++) {
          const dk = new Date(dStart.getTime() + k * 86400000);
          bucketVal += revenueByDay.get(toIsoDay(dk)) ?? 0;
        }
        revenueSeries.push({ date: toBrLabel(dStart), value: bucketVal });
      }
    }

    const funnelStages = (stages ?? [])
      .filter((s: any) => s.pipeline_id === primaryPipeId && s.tipo !== "perda")
      .sort((a: any, b: any) => Number(a.ordem ?? 0) - Number(b.ordem ?? 0))
      .map((s: any) => ({
        stage: s.nome as string,
        count: s.tipo === "ganho"
          ? Math.max(salesCount, stageCounts.get(s.id)?.count ?? 0)
          : (stageCounts.get(s.id)?.count ?? 0),
      }));

    if (funnelStages.length === 0 || funnelStages.every(s => s.count === 0)) {
      const activeStagesWithCards = Array.from(stageCounts.values())
        .filter(s => s.count > 0)
        .sort((a, b) => a.ordem - b.ordem)
        .slice(0, 5)
        .map(s => ({ stage: s.nome, count: s.count }));
      if (activeStagesWithCards.length > 0) {
        funnelStages.splice(0, funnelStages.length, ...activeStagesWithCards);
      }
    }

    const sourcesBreakdown = (Array.isArray(summary.sources) ? summary.sources : []).map((x: any) => ({
      name: String(x?.name ?? ""),
      value: Number(x?.value ?? 0),
    }));

    const CANAL_LABELS: Record<string, string> = {
      whatsapp: "WhatsApp", messenger: "Messenger",
      instagram: "Instagram", telegram: "Telegram",
    };
    const channelsBreakdown = (Array.isArray(summary.channels) ? summary.channels : []).map((x: any) => {
      const k = String(x?.name ?? "");
      return { name: CANAL_LABELS[k] ?? k, value: Number(x?.value ?? 0) };
    });
    const leadsByChannel = (Array.isArray(summary.leadsByChannel) ? summary.leadsByChannel : []).map((x: any) => {
      const k = String(x?.name ?? "");
      return { name: CANAL_LABELS[k] ?? k, value: Number(x?.value ?? 0) };
    });
    const salesByItem = (Array.isArray(summary.salesByItem) ? summary.salesByItem : []).map((x: any) => ({
      name: String(x?.name ?? ""),
      value: Number(x?.value ?? 0),
    }));

    let ranking: { name: string; value: number; avatar_url: string | null }[] = [];
    const ownerIds = Array.from(ownerWins.keys());
    if (ownerIds.length) {
      const { data: profs } = await supabase
        .from("team_profiles")
        .select("user_id,nome,avatar_url")
        .in("user_id", ownerIds);
      const nameById = new Map((profs ?? []).map((p: any) => [p.user_id, { nome: p.nome || "—", avatar: p.avatar_url }]));
      ranking = Array.from(ownerWins.entries())
        .map(([id, value]) => {
          const info = nameById.get(id);
          return { name: info?.nome || "—", value, avatar_url: info?.avatar || null };
        })
        .sort((a, b) => b.value - a.value)
        .slice(0, 6);
    }

    const rawActiveByUser = summary.activeLeadsByUser && typeof summary.activeLeadsByUser === "object" ? summary.activeLeadsByUser : {};
    const leadsPerUser = (usersInCompany ?? [])
      .filter((u: any) => !scopedOwnerId || u.user_id === scopedOwnerId)
      .map((u: any) => {
        const profile = Array.isArray(u.profiles) ? u.profiles[0] : u.profiles;
        return {
          name: profile?.nome || "Atendente",
          avatar_url: profile?.avatar_url || null,
          value: Number(rawActiveByUser[u.user_id] ?? 0),
        };
      })
      .sort((a: any, b: any) => b.value - a.value);

    const csatSummary = summary.csat ?? {};
    const csatSent = Number(csatSummary.csatSent ?? 0);
    const csatCount = Number(csatSummary.csatCount ?? 0);
    const csatSumScore = Number(csatSummary.csatSumScore ?? 0);
    const csatAvg = csatCount > 0 ? Number((csatSumScore / csatCount).toFixed(2)) : 0;
    const csatResponseRate = csatSent > 0 ? Math.round((csatCount / csatSent) * 100) : 0;
    const csatPromoters = Number(csatSummary.csatPromoters ?? 0);
    const csatNeutrals = Number(csatSummary.csatNeutrals ?? 0);
    const csatDetractors = Number(csatSummary.csatDetractors ?? 0);

    const convSummary = summary.conv ?? {};
    const convTotal = Number(convSummary.convTotal ?? 0);
    const convAguardando = Number(convSummary.convAguardando ?? 0);
    const convEmAtendimento = Number(convSummary.convEmAtendimento ?? 0);
    const convFinalizados = Number(convSummary.convFinalizados ?? 0);
    const tempoEsperaMin = Number(convSummary.tempoEsperaMin ?? 0);
    const tempoAtendimentoMin = Number(convSummary.tempoAtendimentoMin ?? 0);
    const atendentesOnline = Number(convSummary.atendentesOnline ?? 0);

    const aiSummary = summary.ai ?? {};
    const aiHandledCount = Number(aiSummary.aiHandledCount ?? 0);
    const aiQualifiedCount = Number(aiSummary.aiQualifiedCount ?? 0);
    const aiHandoffCount = Number(aiSummary.aiHandoffCount ?? 0);

    const scheduledCount = Number(summary.scheduledCount ?? 0);
    const lossDescriptions: string[] = Array.isArray(summary.lossDescriptions) ? summary.lossDescriptions : [];

    return {
      ...empty,

      revenueWon,
      newLeads,
      conversionRate,
      pipelineValue,
      pendingFollowups,
      unreadMessages: convAguardando,

      aiHandledCount,
      aiQualifiedCount,
      aiHandoffCount,
      agentName: agentCfg?.nome_agente || null,
      agentTraits: agentCfg?.avatar_traits || null,
      agentAvatarUrl: agentCfg?.avatar_url || null,

      salesCount, avgTicket, lossCount,
      scheduledCount,
      unassignedLeads,
      csatAvg, csatCount, csatSent, csatResponseRate,
      csatPromoters, csatNeutrals, csatDetractors,
      convTotal,
      convAguardando, convEmAtendimento, convFinalizados,
      atendentesOnline,
      atendentesTotal: atendentesTotal ?? 0,
      tempoEsperaMin, tempoAtendimentoMin,

      revenueSeries,
      funnelStages,
      sourcesBreakdown,
      channelsBreakdown,
      leadsByChannel,
      salesByItem,

      ranking,
      leadsPerUser,
      generalGoalCents: scopedOwnerId
        ? Number(((goalRows ?? []) as any[]).find((r: any) => r.user_id === scopedOwnerId)?.value_cents || 0)
        : Number(((goalRows ?? []) as any[]).find((r: any) => !r.user_id)?.value_cents || 0),
      totalRevenueCents: Math.round(revenueWon * 100),
      lossValueCents: lossDescriptions.reduce((sum: number, desc: string) => {
        const m = desc?.match(/(?:R\$|\$|US\$|USD|MXN|COP|ARS|CLP|PEN|EUR|Bs\.?)\s*([0-9][0-9.,]*)/i);
        if (m) {
          const raw = m[1];
          const lastComma = raw.lastIndexOf(",");
          const lastDot = raw.lastIndexOf(".");
          const normalized =
            lastComma > lastDot
              ? raw.replace(/\./g, "").replace(",", ".")
              : lastDot > lastComma
                ? raw.replace(/,/g, "")
                : raw.replace(/,/g, ".");
          const val = Number(normalized);
          if (Number.isFinite(val)) return sum + Math.round(val * 100);
        }
        return sum;
      }, 0),
    };
  });
