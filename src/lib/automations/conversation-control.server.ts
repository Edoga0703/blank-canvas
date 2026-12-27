// src/lib/automations/conversation-control.server.ts
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type ConversationOwnerKind = "human" | "workflow" | "ai" | "none";

export interface ConversationControlState {
  ownerKind: ConversationOwnerKind;
  ownerExecutionId: string | null;
  leaseUntil: Date | null;
  reason?: string | null;
}

// Sentinel UUID para cuando la conversación no tiene una instancia fijada (evita duplicados NULL en PostgreSQL)
export const GLOBAL_INSTANCE_SENTINEL = "00000000-0000-0000-0000-000000000000";

export function resolveInstanceScope(instanceId?: string | null): string {
  return instanceId && instanceId.trim().length > 0 ? instanceId.trim() : GLOBAL_INSTANCE_SENTINEL;
}

/**
 * Consulta el árbitro de la conversación para determinar quién tiene el turno de responder.
 * Prioridad 1: Humano (si un asesor intervino o pausó el contacto)
 * Prioridad 2: Workflow (si una automatización tiene el control activo y no ha expirado su lease)
 * Prioridad 3: IA conversacional o nada
 */
export async function getConversationControl(params: {
  companyId: string;
  externalConversationId: string;
  instanceId?: string | null;
}): Promise<ConversationControlState> {
  const { companyId, externalConversationId, instanceId } = params;
  const scopedInstanceId = resolveInstanceScope(instanceId);

  // 1. Buscar primero por la instancia específica
  const { data: specificRow, error: specificErr } = await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .select("owner_kind, owner_execution_id, lease_until, reason")
    .eq("company_id", companyId)
    .eq("instance_id", scopedInstanceId)
    .eq("external_conversation_id", externalConversationId)
    .maybeSingle();

  if (specificErr) throw specificErr;
  let target = specificRow;

  // 2. Verificar el control global incluso si ya existe una fila específica.
  if (scopedInstanceId !== GLOBAL_INSTANCE_SENTINEL) {
    const { data: globalRow, error: globalErr } = await (supabaseAdmin as any)
      .from("automation_conversation_control")
      .select("owner_kind, owner_execution_id, lease_until, reason")
      .eq("company_id", companyId)
      .eq("instance_id", GLOBAL_INSTANCE_SENTINEL)
      .eq("external_conversation_id", externalConversationId)
      .maybeSingle();
    if (globalErr) throw globalErr;
    if (globalRow?.owner_kind === "human" || !target) target = globalRow;
  }

  if (!target) {
    return { ownerKind: "none", ownerExecutionId: null, leaseUntil: null };
  }

  const leaseUntil = target.lease_until ? new Date(target.lease_until) : null;
  const isLeaseActive = leaseUntil ? leaseUntil.getTime() > Date.now() : false;

  if (target.owner_kind === "workflow" && !isLeaseActive) {
    return { ownerKind: "none", ownerExecutionId: null, leaseUntil: null };
  }
  if (target.owner_kind === "ai" && leaseUntil && !isLeaseActive) {
    return { ownerKind: "none", ownerExecutionId: null, leaseUntil: null };
  }

  return {
    ownerKind: (target.owner_kind as ConversationOwnerKind) || "none",
    ownerExecutionId: target.owner_execution_id,
    leaseUntil,
    reason: target.reason,
  };
}

/**
 * Adquiere el control de la conversación para un workflow activo con un tiempo límite (lease).
 * Respeta rigurosamente si un humano ya tiene el control.
 */
export async function acquireWorkflowControl(params: {
  companyId: string;
  externalConversationId: string;
  executionId: string;
  instanceId?: string | null;
  cardId?: string | null;
  leaseMinutes?: number;
}): Promise<boolean> {
  const {
    companyId,
    externalConversationId,
    executionId,
    instanceId,
    cardId,
    leaseMinutes = 60,
  } = params;

  const { data, error } = await (supabaseAdmin as any)
    .rpc("automation_claim_conversation", {
      p_company_id: companyId,
      p_instance_id: instanceId || null,
      p_conversation_id: externalConversationId,
      p_execution_id: executionId,
      p_card_id: cardId || null,
      p_lease_minutes: leaseMinutes,
    });
  if (error) throw error;
  return data === true;
}

/**
 * Libera el control de la conversación al finalizar el workflow.
 */
export async function releaseWorkflowControl(params: {
  companyId: string;
  externalConversationId: string;
  executionId: string;
  instanceId?: string | null;
}): Promise<void> {
  const { companyId, externalConversationId, executionId, instanceId } = params;
  const scopedInstanceId = resolveInstanceScope(instanceId);

  await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .update({
      owner_kind: "none",
      owner_execution_id: null,
      lease_until: null,
      reason: "Workflow finalizado",
      updated_at: new Date().toISOString(),
    })
    .eq("company_id", companyId)
    .eq("instance_id", scopedInstanceId)
    .eq("external_conversation_id", externalConversationId)
    .eq("owner_execution_id", executionId);
}

/**
 * Handoff explícito hacia asesor humano.
 */
export async function handoffToHuman(params: {
  companyId: string;
  externalConversationId: string;
  instanceId?: string | null;
  reason?: string;
}): Promise<void> {
  const { companyId, externalConversationId, instanceId, reason } = params;
  const scopedInstanceId = resolveInstanceScope(instanceId);

  const { error } = await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .upsert(
      {
        company_id: companyId,
        instance_id: scopedInstanceId,
        external_conversation_id: externalConversationId,
        owner_kind: "human",
        owner_execution_id: null,
        lease_until: null,
        changed_by: "workflow_handoff",
        reason: reason || "Derivado a humano por automatización",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "company_id,instance_id,external_conversation_id" }
    );
  if (error) throw error;
}

/**
 * Handoff explícito hacia el Agente de IA Conversacional.
 * Despausa contact_pause y otorga un lease corto de cortesía (10 min) para evitar
 * que triggers genéricos sin keywords vuelvan a capturar el chat en bucle.
 */
export async function handoffToAi(params: {
  companyId: string;
  externalConversationId: string;
  instanceId?: string | null;
  leaseMinutes?: number;
}): Promise<void> {
  const { companyId, externalConversationId, instanceId, leaseMinutes = 10 } = params;
  const scopedInstanceId = resolveInstanceScope(instanceId);
  const nowIso = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + leaseMinutes * 60_000).toISOString();

  const { error } = await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .upsert(
      {
        company_id: companyId,
        instance_id: scopedInstanceId,
        external_conversation_id: externalConversationId,
        owner_kind: "ai",
        owner_execution_id: null,
        lease_until: leaseUntil,
        changed_by: "workflow_handoff",
        reason: "Derivado a IA conversacional",
        updated_at: nowIso,
      },
      { onConflict: "company_id,instance_id,external_conversation_id" }
    );
  if (error) throw error;

  // Limpiar cualquier control humano/workflow previo en otras instancias del mismo contacto y despausar IA
  try {
    await (supabaseAdmin as any)
      .from("automation_conversation_control")
      .update({
        owner_kind: "none",
        owner_execution_id: null,
        lease_until: null,
        reason: "Liberado por handoff a IA",
        updated_at: nowIso,
      })
      .eq("company_id", companyId)
      .eq("external_conversation_id", externalConversationId)
      .neq("instance_id", scopedInstanceId)
      .in("owner_kind", ["human", "workflow"]);

    let fallbackUserId: string | null = null;
    try {
      const { data: comp } = await (supabaseAdmin as any)
        .from("company")
        .select("created_by")
        .eq("id", companyId)
        .maybeSingle();
      fallbackUserId = comp?.created_by || null;
      if (!fallbackUserId) {
        const { data: member } = await (supabaseAdmin as any)
          .from("company_user")
          .select("user_id")
          .eq("company_id", companyId)
          .eq("ativo", true)
          .limit(1)
          .maybeSingle();
        fallbackUserId = member?.user_id || null;
      }
    } catch {
      // best-effort
    }

    await (supabaseAdmin as any)
      .from("contact_pause")
      .upsert(
        {
          company_id: companyId,
          ...(fallbackUserId ? { user_id: fallbackUserId } : {}),
          numero: externalConversationId,
          pausado: false,
          pausado_por: "workflow_handoff_to_ai",
          pausado_em: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "company_id,numero" },
      );
  } catch (err: any) {
    console.warn("[handoffToAi] Aviso limpiando contact_pause:", err?.message || err);
  }
}

/**
 * Libera el bloqueo owner_kind='human' en automation_conversation_control cuando
 * un asesor reactiva manualmente la IA desde Conversaciones o /despausar.
 */
export async function releaseHumanControlForContact(params: {
  companyId: string;
  externalConversationId: string;
}): Promise<void> {
  const { companyId, externalConversationId } = params;
  if (!externalConversationId) return;
  const nowIso = new Date().toISOString();
  await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .update({
      owner_kind: "none",
      owner_execution_id: null,
      lease_until: null,
      changed_by: "human_reactivate_ai",
      reason: "IA reactivada manualmente",
      updated_at: nowIso,
    })
    .eq("company_id", companyId)
    .eq("external_conversation_id", externalConversationId)
    .in("owner_kind", ["human", "workflow"]);
}

/**
 * Sincroniza la intervención humana: cancela ejecuciones activas/waiting del contacto
 * y asigna el control conversacional al humano para evitar que los flujos escriban encima.
 */
export async function cancelActiveWorkflowsForConversation(params: {
  companyId: string;
  externalConversationId: string;
  instanceId?: string | null;
  reason?: string;
}): Promise<number> {
  const { companyId, externalConversationId, instanceId, reason } = params;
  if (!externalConversationId) return 0;
  const nowIso = new Date().toISOString();

  let cancelledCount = 0;
  try {
    const { data: cancelledExecs } = await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "cancelled",
        wake_at: null,
        error_code: "HUMAN_INTERVENTION",
        error_summary: reason || "Asesor humano tomó la conversación.",
        finished_at: nowIso,
      })
      .eq("company_id", companyId)
      .eq("external_conversation_id", externalConversationId)
      .in("status", ["queued", "running", "waiting"])
      .select("id");

    const ids = (cancelledExecs || []).map((r: any) => r.id).filter(Boolean);
    cancelledCount = ids.length;
    if (ids.length > 0) {
      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "cancelled", lease_owner: null, lease_until: null })
        .eq("company_id", companyId)
        .in("execution_id", ids)
        .eq("status", "pending");
    }
  } catch (err: any) {
    console.warn("[cancelActiveWorkflowsForConversation] Aviso cancelando ejecuciones:", err?.message || err);
  }

  try {
    await handoffToHuman({
      companyId,
      externalConversationId,
      instanceId: instanceId || null,
      reason: reason || "Asesor humano tomó la conversación",
    });
  } catch (err: any) {
    console.warn("[cancelActiveWorkflowsForConversation] Aviso registrando control humano:", err?.message || err);
  }

  return cancelledCount;
}

/**
 * Cancela todas las ejecuciones en curso/waiting, sus jobs pendientes y libera los leases
 * conversacionales cuando un flujo es pausado o eliminado/archivado.
 */
export async function cancelActiveExecutionsForWorkflow(params: {
  companyId: string;
  workflowId: string;
  reasonCode: "WORKFLOW_PAUSED" | "WORKFLOW_ARCHIVED";
  reasonSummary: string;
}): Promise<number> {
  const { companyId, workflowId, reasonCode, reasonSummary } = params;
  const nowIso = new Date().toISOString();

  const { data: cancelledExecs, error: execErr } = await (supabaseAdmin as any)
    .from("automation_executions")
    .update({
      status: "cancelled",
      wake_at: null,
      error_code: reasonCode,
      error_summary: reasonSummary,
      finished_at: nowIso,
    })
    .eq("company_id", companyId)
    .eq("workflow_id", workflowId)
    .in("status", ["queued", "running", "waiting"])
    .select("id, external_conversation_id, source_instance_id");

  if (execErr) {
    console.warn("[cancelActiveExecutionsForWorkflow] Error cancelando ejecuciones:", execErr.message);
    return 0;
  }

  const rows = cancelledExecs || [];
  const ids = rows.map((r: any) => r.id).filter(Boolean);
  if (ids.length === 0) return 0;

  await (supabaseAdmin as any)
    .from("automation_jobs")
    .update({ status: "cancelled", lease_owner: null, lease_until: null })
    .eq("company_id", companyId)
    .in("execution_id", ids)
    .eq("status", "pending");

  await (supabaseAdmin as any)
    .from("automation_conversation_control")
    .update({
      owner_kind: "none",
      owner_execution_id: null,
      lease_until: null,
      reason: reasonSummary,
      updated_at: nowIso,
    })
    .eq("company_id", companyId)
    .in("owner_execution_id", ids);

  return ids.length;
}

/**
 * Consulta si el contacto está pausado explícitamente por un humano o por route_to_human.
 */
export async function isContactPausedByHuman(params: {
  companyId: string;
  externalConversationId: string;
}): Promise<boolean> {
  const { companyId, externalConversationId } = params;
  if (!externalConversationId) return false;
  try {
    const { data } = await (supabaseAdmin as any)
      .from("contact_pause")
      .select("pausado, pausado_por")
      .eq("company_id", companyId)
      .eq("numero", externalConversationId)
      .maybeSingle();
    if (!data?.pausado) return false;
    const by = String(data.pausado_por || "");
    return by === "humano" || by === "workflow_route_to_human" || by === "phone_echo";
  } catch {
    return false;
  }
}
