import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { hasPermission } from "./permissions";

const KANBAN_CARD_COLS =
  "id,company_id,numero,nome,foto_url,owner_id,pipeline_id,stage_id,department_id,canal_entrada,canal_custom,tipo_contato,tags,valor,proxima_acao,ultima_mensagem,ultima_direcao,ultima_em,entrou_stage_em,primeiro_contato_em,perdido_em,updated_at,ultimo_analise_ia_em,status";

export type KanbanDateField = "ultima_em" | "entrou_stage_em" | "primeiro_contato_em";

function sanitizeDateField(val: unknown): KanbanDateField {
  if (val === "entrou_stage_em" || val === "primeiro_contato_em") return val;
  return "ultima_em";
}

function sanitizeIsoTimestamp(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const s = val.trim();
  if (!s) return null;
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export type StageStatRow = {
  stage_id: string;
  count: number;
  total_valor: number;
};

async function resolveBoardVisibility(companyId: string, userId: string, perms: { role: string | null; isSuperAdmin: boolean; permissions: Record<string, boolean> }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const canViewAllLeads =
    perms.role === "owner" ||
    perms.role === "admin" ||
    perms.isSuperAdmin ||
    hasPermission(perms.permissions, "crm.view_all");

  const [{ data: compRow }, { data: myPipes }, { data: myDeps }] = await Promise.all([
    (supabaseAdmin as any)
      .from("company")
      .select("atendimento_operacional")
      .eq("id", companyId)
      .maybeSingle(),
    (supabaseAdmin as any)
      .from("company_user_pipeline")
      .select("pipeline_id")
      .eq("company_id", companyId)
      .eq("user_id", userId),
    (supabaseAdmin as any)
      .from("department_member")
      .select("department_id, department!inner(company_id)")
      .eq("user_id", userId)
      .eq("department.company_id", companyId),
  ]);

  const modoOperacional = Boolean(compRow?.atendimento_operacional === true);
  const myPipelineIds = ((myPipes ?? []) as any[]).map((r) => String(r.pipeline_id)).filter(Boolean);
  const myDeptIds = ((myDeps ?? []) as any[]).map((r) => String(r.department_id)).filter(Boolean);

  return {
    canViewAllLeads,
    modoOperacional,
    myPipelineIds,
    myDeptIds,
  };
}

export const fetchKanbanBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      pipelineId?: string | null;
      ownerFilter?: string;
      canalFilter?: string;
      showArchived?: boolean;
      search?: string;
      dateField?: KanbanDateField | string;
      dateFrom?: string | null;
      dateTo?: string | null;
      includeMeta?: boolean;
      stageLimits?: Record<string, number>;
      defaultLimit?: number;
    }) => {
      const rawDefaultLimit = Number(d?.defaultLimit);
      return {
        pipelineId: typeof d?.pipelineId === "string" && d.pipelineId.trim() ? d.pipelineId.trim() : null,
        ownerFilter: typeof d?.ownerFilter === "string" && d.ownerFilter.trim() ? d.ownerFilter.trim() : "all",
        canalFilter: typeof d?.canalFilter === "string" && d.canalFilter.trim() ? d.canalFilter.trim() : "all",
        showArchived: Boolean(d?.showArchived),
        search: typeof d?.search === "string" ? d.search.trim() : "",
        dateField: sanitizeDateField(d?.dateField),
        dateFrom: sanitizeIsoTimestamp(d?.dateFrom),
        dateTo: sanitizeIsoTimestamp(d?.dateTo),
        includeMeta: d?.includeMeta !== false,
        stageLimits: d?.stageLimits && typeof d.stageLimits === "object" ? d.stageLimits : {},
        defaultLimit: Number.isFinite(rawDefaultLimit) ? Math.max(10, Math.min(200, Math.floor(rawDefaultLimit))) : 40,
      };
    },
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertPermission } = await import("./permissions.server");
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const perms = await assertPermission(supabase, companyId, userId, "crm.view");

    const vis = await resolveBoardVisibility(companyId, userId, perms);

    let pipelines: any[] | undefined;
    let stages: any[] | undefined;
    let members: any[] | undefined;
    let agents: any[] | undefined;
    let queues: any[] | undefined;
    let myDeptNames: string[] | undefined;
    let resolvedPipelineId = data.pipelineId;

    if (data.includeMeta) {
      const [
        { data: pipes },
        { data: st },
        { data: mem },
        { data: ags },
        { data: qs },
        { data: depRows },
      ] = await Promise.all([
        (supabaseAdmin as any).from("crm_pipeline").select("*").eq("company_id", companyId).order("ordem", { ascending: true }),
        (supabaseAdmin as any).from("crm_stage").select("*, pipeline_id, ordem").eq("company_id", companyId).order("ordem", { ascending: true }),
        (supabaseAdmin as any).from("company_user").select("user_id").eq("company_id", companyId).eq("ativo", true),
        (supabaseAdmin as any).from("agent_config").select("id,nome,tipo,nome_agente,avatar_traits").eq("company_id", companyId).order("nome", { ascending: true }),
        (supabaseAdmin as any).from("crm_distribution_queues").select("id,nome,ativo").eq("company_id", companyId).eq("ativo", true).order("nome", { ascending: true }),
        vis.myDeptIds.length
          ? (supabaseAdmin as any).from("department").select("nome").eq("company_id", companyId).in("id", vis.myDeptIds)
          : Promise.resolve({ data: [] }),
      ]);

      const restringe = vis.myPipelineIds.length > 0 && !vis.canViewAllLeads && !vis.modoOperacional;
      pipelines = ((pipes ?? []) as any[]).filter((p) => !restringe || vis.myPipelineIds.includes(p.id));
      stages = (st ?? []) as any[];
      agents = (ags ?? []) as any[];
      queues = (qs ?? []) as any[];
      myDeptNames = ((depRows ?? []) as any[])
        .map((d) => String(d.nome || "").trim().toLowerCase())
        .filter(Boolean);

      const ids = ((mem ?? []) as any[]).map((m) => m.user_id).filter(Boolean);
      let teamPerfis: any[] = [];
      let userPerfis: any[] = [];
      if (ids.length) {
        const [{ data: tp }, { data: pf }] = await Promise.all([
          (supabaseAdmin as any).from("team_profiles").select("user_id,nome").in("user_id", ids),
          (supabaseAdmin as any).from("profiles").select("user_id,nome,nome_completo,email").in("user_id", ids),
        ]);
        teamPerfis = tp ?? [];
        userPerfis = pf ?? [];
      }
      members = ids.map((uid: string) => {
        const tp = teamPerfis.find((x) => x.user_id === uid);
        const p = userPerfis.find((x) => x.user_id === uid);
        return {
          user_id: uid,
          email: p?.email ?? null,
          nome: tp?.nome || p?.nome || p?.nome_completo || p?.email || null,
        };
      });

      if (!resolvedPipelineId || !pipelines.some((p) => p.id === resolvedPipelineId)) {
        resolvedPipelineId =
          pipelines.find((p) => !p.oculto)?.id ?? pipelines[0]?.id ?? null;
      }
    } else if (
      vis.myPipelineIds.length > 0 &&
      !vis.canViewAllLeads &&
      !vis.modoOperacional &&
      (!resolvedPipelineId || !vis.myPipelineIds.includes(resolvedPipelineId))
    ) {
      resolvedPipelineId = vis.myPipelineIds[0] ?? null;
    }

    const { data: snap, error: rpcErr } = await (supabaseAdmin as any).rpc("crm_kanban_snapshot", {
      _company_id: companyId,
      _pipeline_id: resolvedPipelineId,
      _user_id: userId,
      _can_view_all: vis.canViewAllLeads,
      _modo_operacional: vis.modoOperacional,
      _my_dept_ids: vis.myDeptIds,
      _my_pipeline_ids: vis.myPipelineIds,
      _owner_filter: data.ownerFilter,
      _canal_filter: data.canalFilter,
      _show_archived: data.showArchived,
      _search: data.search,
      _stage_limits: data.stageLimits,
      _default_limit: data.defaultLimit,
      _date_field: data.dateField,
      _date_from: data.dateFrom,
      _date_to: data.dateTo,
    });

    if (rpcErr) {
      throw new Error(`Erro ao carregar Kanban: ${rpcErr.message}`);
    }

    const stageStats: Record<string, StageStatRow> = {};
    for (const st of (snap?.stage_stats ?? []) as any[]) {
      if (st?.stage_id) {
        stageStats[st.stage_id] = {
          stage_id: st.stage_id,
          count: Number(st.count) || 0,
          total_valor: Number(st.total_valor) || 0,
        };
      }
    }

    const allStageCounts: Record<string, number> = {};
    for (const ac of (snap?.all_stage_counts ?? []) as any[]) {
      if (ac?.stage_id) {
        allStageCounts[ac.stage_id] = Number(ac.count) || 0;
      }
    }

    const pausedMap: Record<string, boolean> = {};
    for (const num of (snap?.paused_numeros ?? []) as string[]) {
      if (num) pausedMap[num] = true;
    }

    return {
      resolvedPipelineId,
      cards: (snap?.cards ?? []) as any[],
      stageStats,
      allStageCounts,
      pauses: pausedMap,
      ...(data.includeMeta
        ? {
            pipelines,
            stages,
            members,
            agents,
            queues,
            myPipelineIds: vis.myPipelineIds,
            myDeptIds: vis.myDeptIds,
            myDeptNames,
          }
        : {}),
    };
  });

export const fetchKanbanStageMore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      pipelineId?: string | null;
      stageId: string;
      offset: number;
      limit?: number;
      ownerFilter?: string;
      canalFilter?: string;
      showArchived?: boolean;
      search?: string;
      dateField?: KanbanDateField | string;
      dateFrom?: string | null;
      dateTo?: string | null;
    }) => {
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const rawStageId = typeof d?.stageId === "string" ? d.stageId.trim() : "";
      if (!UUID_RE.test(rawStageId)) throw new Error("stageId inválido");
      const rawPipelineId = typeof d?.pipelineId === "string" && d.pipelineId.trim() ? d.pipelineId.trim() : null;
      if (rawPipelineId && !UUID_RE.test(rawPipelineId)) throw new Error("pipelineId inválido");
      const rawOffset = Number(d?.offset);
      const rawLimit = Number(d?.limit);
      return {
        pipelineId: rawPipelineId,
        stageId: rawStageId,
        offset: Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0,
        limit: Number.isFinite(rawLimit) ? Math.max(10, Math.min(200, Math.floor(rawLimit))) : 40,
        ownerFilter: typeof d?.ownerFilter === "string" && d.ownerFilter.trim() ? d.ownerFilter.trim() : "all",
        canalFilter: typeof d?.canalFilter === "string" && d.canalFilter.trim() ? d.canalFilter.trim() : "all",
        showArchived: Boolean(d?.showArchived),
        search: typeof d?.search === "string" ? d.search.trim() : "",
        dateField: sanitizeDateField(d?.dateField),
        dateFrom: sanitizeIsoTimestamp(d?.dateFrom),
        dateTo: sanitizeIsoTimestamp(d?.dateTo),
      };
    },
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertPermission } = await import("./permissions.server");
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const perms = await assertPermission(supabase, companyId, userId, "crm.view");
    const vis = await resolveBoardVisibility(companyId, userId, perms);

    const { data: stageCfg } = await (supabaseAdmin as any)
      .from("crm_stage")
      .select("id,pipeline_id,tipo,arquivar_perdidos_dias")
      .eq("id", data.stageId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!stageCfg) return { cards: [], pauses: {} };

    const restringePipelines = vis.myPipelineIds.length > 0 && !vis.canViewAllLeads && !vis.modoOperacional;
    if (restringePipelines) {
      const targetPipeId = stageCfg.pipeline_id ?? data.pipelineId;
      if (targetPipeId && !vis.myPipelineIds.includes(targetPipeId)) {
        return { cards: [], pauses: {} };
      }
    }

    let q = (supabaseAdmin as any)
      .from("crm_cards")
      .select(
        `${KANBAN_CARD_COLS},diag_sugerida_id:campos_extras->ultimo_diagnostico_ia->>etapa_sugerida_id,diag_sugerida_nome:campos_extras->ultimo_diagnostico_ia->>etapa_sugerida_nome`,
      )
      .eq("company_id", companyId)
      .eq("stage_id", data.stageId)
      .or("tipo_contato.is.null,tipo_contato.neq.interno");

    if (data.pipelineId) {
      q = q.or(`pipeline_id.eq.${data.pipelineId},pipeline_id.is.null`);
    }

    if (!vis.canViewAllLeads) {
      if (vis.modoOperacional) {
        if (vis.myDeptIds.length === 0) return { cards: [], pauses: {} };
        q = q.in("department_id", vis.myDeptIds);
      } else if (vis.myPipelineIds.length > 0 && vis.myDeptIds.length > 0) {
        q = q.or(`owner_id.is.null,owner_id.eq.${userId},department_id.in.(${vis.myDeptIds.join(",")})`);
      } else {
        q = q.or(`owner_id.is.null,owner_id.eq.${userId}`);
      }
    }

    if (data.ownerFilter !== "all") {
      if (data.ownerFilter === "_none") q = q.is("owner_id", null);
      else q = q.eq("owner_id", data.ownerFilter);
    }

    if (data.canalFilter !== "all") {
      if (data.canalFilter === "_none") q = q.is("canal_entrada", null);
      else q = q.eq("canal_entrada", data.canalFilter);
    }

    if (!data.showArchived) {
      const dias = Number(stageCfg?.arquivar_perdidos_dias) || 0;
      if (stageCfg?.tipo === "perda" && dias > 0) {
        const cutoff = new Date(Date.now() - dias * 86400000).toISOString();
        q = q.or(`perdido_em.gt.${cutoff},entrou_stage_em.gt.${cutoff},updated_at.gt.${cutoff}`);
      }
    }

    if (data.search) {
      const safe = data.search.replace(/[,()*]/g, "").replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safe) {
        q = q.or(`nome.ilike.%${safe}%,numero.ilike.%${safe}%`);
      }
    }

    if (data.dateFrom || data.dateTo) {
      if (data.dateField === "primeiro_contato_em") {
        if (data.dateFrom) {
          q = q.or(
            `primeiro_contato_em.gte.${data.dateFrom},and(primeiro_contato_em.is.null,entrou_stage_em.gte.${data.dateFrom})`,
          );
        }
        if (data.dateTo) {
          q = q.or(
            `primeiro_contato_em.lte.${data.dateTo},and(primeiro_contato_em.is.null,entrou_stage_em.lte.${data.dateTo})`,
          );
        }
      } else {
        if (data.dateFrom) q = q.gte(data.dateField, data.dateFrom);
        if (data.dateTo) q = q.lte(data.dateField, data.dateTo);
      }
    }

    const { data: rows, error } = await q
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(data.offset, data.offset + data.limit - 1);

    if (error) throw new Error(error.message);

    const cards = (rows ?? []) as any[];
    const nums = Array.from(new Set(cards.map((c) => c.numero).filter(Boolean)));
    const pauses: Record<string, boolean> = {};
    if (nums.length > 0) {
      const { phoneVariants } = await import("./br-phone");
      const variantToNums = new Map<string, string[]>();
      const allVariants = new Set<string>();
      for (const num of nums) {
        const vs = Array.from(new Set([String(num), ...phoneVariants(String(num))].filter(Boolean)));
        for (const v of vs) {
          allVariants.add(v);
          const list = variantToNums.get(v) || [];
          list.push(num);
          variantToNums.set(v, list);
        }
      }
      const { data: pRows } = await (supabaseAdmin as any)
        .from("contact_pause")
        .select("numero")
        .eq("company_id", companyId)
        .eq("pausado", true)
        .in("numero", Array.from(allVariants));
      for (const r of (pRows ?? []) as any[]) {
        if (!r?.numero) continue;
        pauses[r.numero] = true;
        for (const orig of variantToNums.get(r.numero) || []) {
          pauses[orig] = true;
        }
      }
    }

    return { cards, pauses };
  });
