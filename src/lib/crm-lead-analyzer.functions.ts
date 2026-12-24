// src/lib/crm-lead-analyzer.functions.ts
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export const analyzeLeadNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { cardId: string }) => {
    const cardId = typeof d?.cardId === "string" ? d.cardId.trim().slice(0, 64) : "";
    if (!cardId) throw new Error("cardId requerido");
    return { cardId };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.view");
    await assertCompanyCanUseAi(companyId);
    const { analyzeLeadInternal } = await import("./crm-lead-analyzer.server");
    return analyzeLeadInternal(companyId, data.cardId, 2);
  });

export const applyStageMovement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { cardId: string; stageId?: string; targetStageId?: string; reason?: string }) => {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const resolvedCardId = String(d?.cardId || "").trim();
    const resolvedStageId = String(d?.stageId || d?.targetStageId || "").trim();
    if (!UUID_RE.test(resolvedCardId) || !UUID_RE.test(resolvedStageId)) {
      throw new Error("cardId y stageId inválidos");
    }
    return { cardId: resolvedCardId, stageId: resolvedStageId, reason: d.reason };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.view");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { moveCardToStage, pickLeadOwner } = await import("./crm-engine.server");
    const { processKanbanReguaForNumero } = await import("./kanban-engine.server");

    const [{ data: card }, { data: targetStage }] = await Promise.all([
      supabaseAdmin
        .from("crm_cards")
        .select("id, numero, owner_id, campos_extras")
        .eq("id", data.cardId)
        .eq("company_id", companyId)
        .maybeSingle(),
      supabaseAdmin
        .from("crm_stage")
        .select("id, nome, pipeline_id, modo_atendimento")
        .eq("id", data.stageId)
        .eq("company_id", companyId)
        .maybeSingle(),
    ]);

    if (!card || !targetStage) {
      throw new Error("Lead o etapa de destino no encontrada");
    }

    const extra: Record<string, any> = {};
    if (!card.owner_id && targetStage.modo_atendimento === "manual") {
      const assignedOwner = await pickLeadOwner(supabaseAdmin, companyId, targetStage.id);
      if (assignedOwner) extra.owner_id = assignedOwner;
    }

    await moveCardToStage(supabaseAdmin, data.cardId, data.stageId, extra);

    try {
      await supabaseAdmin.from("lead_evento").insert({
        company_id: companyId,
        card_id: data.cardId,
        tipo: "mudanca_etapa",
        descricao: data.reason || `Movido a "${targetStage.nome}" (confirmado en CRM)`,
      });
    } catch {
      // best-effort
    }

    if (card.numero) {
      try {
        await processKanbanReguaForNumero(supabaseAdmin, companyId, card.numero);
      } catch (e) {
        console.warn("[applyStageMovement] Error al procesar régua inmediata:", e);
      }
    }

    return {
      ok: true,
      stageId: targetStage.id,
      stageName: targetStage.nome,
      pipelineId: targetStage.pipeline_id,
      ownerId: extra.owner_id ?? card.owner_id ?? null,
    };
  });


export const syncPendingLeadsAnalysis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { limit?: number }) => ({
    limit: Math.min(Math.max(1, Number(d?.limit) || 6), 50),
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.view");
    await assertCompanyCanUseAi(companyId);
    const { analyzePendingCompanyLeads } = await import("./crm-lead-analyzer.server");
    return await analyzePendingCompanyLeads(companyId, data.limit);
  });


export const getStageCardsForBulkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { stageId?: string | null; pipelineId?: string | null; forceAll?: boolean }) => ({
    stageId: typeof d?.stageId === "string" ? d.stageId.trim().slice(0, 64) || null : null,
    pipelineId: typeof d?.pipelineId === "string" ? d.pipelineId.trim().slice(0, 64) || null : null,
    forceAll: Boolean(d?.forceAll),
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "crm.view");
    const { getCardsForBulkAnalysis } = await import("./crm-lead-analyzer.server");
    return getCardsForBulkAnalysis(companyId, data);
  });

export const processBulkAnalyzeChunkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    cardIds: string[];
    sendMetaEvents?: boolean;
    autoMove?: boolean;
    includeProductNames?: boolean;
    includeValues?: boolean;
    includeCustomerNames?: boolean;
    allowedMetaEvents?: string[];
  }) => {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const rawIds = Array.isArray(d?.cardIds) ? d.cardIds.map((id) => String(id).trim()) : [];
    const safeCardIds = Array.from(new Set(rawIds.filter((id) => UUID_RE.test(id)))).slice(0, 50);
    return {
      cardIds: safeCardIds,
      sendMetaEvents: d?.sendMetaEvents !== false,
      autoMove: d?.autoMove !== false,
      includeProductNames: Boolean(d?.includeProductNames),
      includeValues: d?.includeValues !== false,
      includeCustomerNames: d?.includeCustomerNames !== false,
      allowedMetaEvents: Array.isArray(d?.allowedMetaEvents) ? d.allowedMetaEvents.map(String) : ["QualifiedLead", "Purchase"],
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.edit_stages");
    await assertCompanyCanUseAi(companyId);
    const { executeBulkAnalyzeChunk } = await import("./crm-lead-analyzer.server");
    return executeBulkAnalyzeChunk(companyId, data.cardIds, {
      sendMetaEvents: data.sendMetaEvents,
      autoMove: data.autoMove,
      includeProductNames: data.includeProductNames,
      includeValues: data.includeValues,
      includeCustomerNames: data.includeCustomerNames,
      allowedMetaEvents: data.allowedMetaEvents,
    });
  });
export const startBackgroundReanalysisFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    stageId?: string | null;
    pipelineId?: string | null;
    forceAll?: boolean;
    sendMetaEvents?: boolean;
    autoMove?: boolean;
    allowedMetaEvents?: string[];
  }) => ({
    stageId: typeof d?.stageId === "string" ? d.stageId.trim().slice(0, 64) || null : null,
    pipelineId: typeof d?.pipelineId === "string" ? d.pipelineId.trim().slice(0, 64) || null : null,
    forceAll: Boolean(d?.forceAll),
    sendMetaEvents: d?.sendMetaEvents !== false,
    autoMove: d?.autoMove !== false,
    allowedMetaEvents: Array.isArray(d?.allowedMetaEvents)
      ? d.allowedMetaEvents.map((e) => String(e).trim().slice(0, 64)).filter(Boolean).slice(0, 20)
      : ["QualifiedLead", "Purchase"],
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.edit_stages");
    await assertCompanyCanUseAi(companyId);
    const { startBackgroundReanalysis } = await import("./crm-analysis-worker.server");
    return startBackgroundReanalysis(companyId, data);
  });

export const pauseBackgroundReanalysisFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.edit_stages");
    await assertCompanyCanWrite(companyId);
    const { pauseBackgroundReanalysis } = await import("./crm-analysis-worker.server");
    return pauseBackgroundReanalysis(companyId);
  });

export const getBackgroundReanalysisStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { getBackgroundReanalysisStatus } = await import("./crm-analysis-worker.server");
    return getBackgroundReanalysisStatus(companyId);
  });
