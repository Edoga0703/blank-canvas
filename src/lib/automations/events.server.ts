export { drainImmediateAutomationJobs } from "./queue.server";
// src/lib/automations/events.server.ts
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { DomainEvent } from "./types";
import { isTriggerNodeType, type WorkflowGraph } from "./schema";
import { releaseWorkflowControl } from "./conversation-control.server";
import { randomUUID } from "node:crypto";
import { matchesKeywords, isChannelMatch, normalizeKeywordText } from "./arbitration.server";
import { matchInteractiveOption, validateAndParseCollectedInput } from "./registry.server";

/**
 * Procesa eventos pendientes acumulados en automation_events por el trigger de crm_cards u otras fuentes.
 * Reclama eventos de forma atómica para que múltiples workers no los procesen dos veces.
 */
export async function processPendingAutomationEvents(batchLimit = 15): Promise<number> {
  const now = new Date();
  const nowIso = now.toISOString();
  const leaseUntilIso = new Date(now.getTime() + 60_000).toISOString();

  // Reclamar eventos pending o eventos processing cuyo lease venció (recuperación de caídas)
  const { data: pendingEvents } = await (supabaseAdmin as any)
    .from("automation_events")
    .select("*")
    .or(`processing_state.eq.pending,and(processing_state.eq.processing,lease_until.lt.${nowIso})`)
    .order("created_at", { ascending: true })
    .limit(batchLimit);

  if (!pendingEvents || pendingEvents.length === 0) return 0;

  let processed = 0;

  for (const ev of pendingEvents) {
    const leaseOwner = randomUUID();
    // 1. Reclamo atómico (CAS)
    const { data: claimed } = await (supabaseAdmin as any)
      .from("automation_events")
      .update({
        processing_state: "processing",
        lease_owner: leaseOwner,
        lease_until: leaseUntilIso,
        attempts: (ev.attempts || 0) + 1,
      })
      .eq("id", ev.id)
      .or(`processing_state.eq.pending,and(processing_state.eq.processing,lease_until.lt.${nowIso})`)
      .select("id")
      .maybeSingle();

    if (!claimed) continue; // Otro worker lo reclamó

    try {
      const domainEvent: DomainEvent = {
        id: ev.id,
        companyId: ev.company_id,
        name: ev.event_name as any,
        occurredAt: ev.occurred_at,
        actorId: ev.actor_id,
        entity: { type: ev.entity_type, id: ev.entity_id || "" },
        source: ev.source,
        idempotencyKey: ev.idempotency_key,
        payload: ev.payload,
      };

      const dispatchResult = await dispatchDomainEvent(domainEvent);
      if (domainEvent.name === "messaging.inbound_received.v1" && dispatchResult.triggered === 0) {
        const { enqueueInboundFallback } = await import("./fallback.server");
        await enqueueInboundFallback(domainEvent);
      }

      const { data: closed, error: closeErr } = await (supabaseAdmin as any)
        .from("automation_events")
        .update({ processing_state: "processed", lease_owner: null, lease_until: null })
        .eq("id", ev.id).eq("lease_owner", leaseOwner)
        .select("id").maybeSingle();
      if (closeErr || !closed) throw closeErr || new Error("Lease de evento perdido");
      processed++;
    } catch (err: any) {
      console.error(`[processPendingAutomationEvents] Error procesando evento ${ev.id}:`, err?.message);
      const isExhausted = (ev.attempts || 0) + 1 >= 3;
      await (supabaseAdmin as any)
        .from("automation_events")
        .update({
          processing_state: isExhausted ? "failed" : "pending",
          last_error: String(err?.message || err).slice(0, 500),
          lease_owner: null,
          lease_until: null,
        })
        .eq("id", ev.id).eq("lease_owner", leaseOwner);
    }
  }

  return processed;
}

/**
 * Recibe un evento del dominio (CRM o Mensajería) e inicia o despierta flujos coincidentes.
 */
export async function dispatchDomainEvent(event: DomainEvent): Promise<{ triggered: number }> {
  const { companyId, name, payload } = event;
  let triggeredCount = 0;

  // P1-1: Garantizar persistencia duradera del evento en automation_events para que
  // automation_start_execution siempre encuentre un p_event_id válido y no aborte la ejecución.
  let validEventId = event.id;
  const fallbackBucket = event.occurredAt || String(Math.floor(Date.now() / 5000));
  const idempotencyKey = event.idempotencyKey || `ev_${name}_${event.entity?.id || "none"}_${fallbackBucket}`;

  try {
    const { data: storedEvent } = await (supabaseAdmin as any)
      .from("automation_events")
      .upsert(
        {
          id: validEventId || undefined,
          company_id: companyId,
          event_name: name,
          entity_type: event.entity?.type || "domain",
          entity_id: event.entity?.id ? String(event.entity.id) : null,
          actor_id: event.actorId || null,
          source: event.source || "system",
          occurred_at: event.occurredAt || new Date().toISOString(),
          idempotency_key: idempotencyKey,
          payload: payload || {},
          processing_state: "processing",
        },
        { onConflict: "company_id,idempotency_key" }
      )
      .select("id")
      .maybeSingle();

    if (storedEvent?.id) {
      validEventId = storedEvent.id;
    }
  } catch (persistErr) {
    console.warn("[dispatchDomainEvent] Aviso asegurando persistencia de evento en automation_events:", persistErr);
  }

  // 1. Verificar si hay ejecuciones esperando respuesta en este mismo hilo de conversación
  if (
    (name === "messaging.inbound_received.v1" || name === "telegram.business_message_received.v1") &&
    payload?.externalConversationId
  ) {
    let query = (supabaseAdmin as any)
      .from("automation_executions")
      .select("id, workflow_id, workflow_version_id, current_node_id, context, source_instance_id, card_id")
      .eq("company_id", companyId)
      .eq("external_conversation_id", payload.externalConversationId)
      .eq("status", "waiting")
      .limit(5);

    const { data: waitingExecs, error: waitErr } = await query;
    if (waitErr) throw waitErr;
    let wokeCount = 0;
    if (waitingExecs && waitingExecs.length > 0) {
      // Verificar en lote qué workflows siguen publicados antes de despertar
      const waitWfIds = Array.from(new Set(waitingExecs.map((e: any) => e.workflow_id).filter(Boolean)));
      const activeWaitWfSet = new Set<string>();
      if (waitWfIds.length > 0) {
        const { data: waitWfRows } = await (supabaseAdmin as any)
          .from("automation_workflows")
          .select("id, status, archived_at")
          .eq("company_id", companyId)
          .in("id", waitWfIds);
        for (const w of waitWfRows || []) {
          if (w.status === "published" && !w.archived_at) activeWaitWfSet.add(w.id);
        }
      }

      for (const exec of waitingExecs) {
        if (exec.workflow_id && !activeWaitWfSet.has(exec.workflow_id)) {
          await (supabaseAdmin as any)
            .from("automation_executions")
            .update({
              status: "cancelled",
              wake_at: null,
              error_code: "WORKFLOW_PAUSED",
              error_summary: "Flujo pausado o archivado antes de recibir respuesta.",
              finished_at: new Date().toISOString(),
            })
            .eq("id", exec.id)
            .eq("company_id", companyId)
            .eq("status", "waiting");
          await releaseWorkflowControl({
            companyId,
            externalConversationId: payload.externalConversationId,
            executionId: exec.id,
            instanceId: exec.source_instance_id,
          }).catch(() => {});
          continue;
        }

        // Verificar coincidencia de conexión/instancia si estaba especificada
        if (
          exec.source_instance_id &&
          payload.instanceId &&
          exec.source_instance_id !== payload.instanceId
        ) {
          continue;
        }

        const { data: ver } = await (supabaseAdmin as any)
          .from("automation_workflow_versions")
          .select("graph")
          .eq("id", exec.workflow_version_id)
          .eq("company_id", companyId)
          .maybeSingle();

        const graph = ver?.graph as WorkflowGraph | undefined;
        const currentNode = graph?.nodes?.find((n) => n.id === exec.current_node_id);

        // Despertar según el tipo de nodo de espera conversacional (wait_for_reply, send_interactive, collect_input)
        if (
          currentNode?.type !== "messaging.wait_for_reply" &&
          currentNode?.type !== "messaging.send_interactive" &&
          currentNode?.type !== "messaging.collect_input"
        ) {
          continue; // NUNCA despertar nodos de espera de tiempo ("control.wait_duration")
        }

        const replyPayload = {
          ...payload,
          occurredAt: event.occurredAt,
          messageId: payload.messageId || null,
        };

        if (currentNode.type === "messaging.wait_for_reply") {
          const outEdge = graph?.edges?.find(
            (e) => e.source === exec.current_node_id && (e.sourcePort === "reply" || e.sourcePort === "next")
          );

          if (outEdge?.target) {
            const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
              .rpc("automation_resume_waiting", {
                p_company_id: companyId,
                p_execution_id: exec.id,
                p_expected_node: exec.current_node_id,
                p_target_node: outEdge.target,
                p_job_key: "job_" + exec.id + "_" + outEdge.target + "_reply",
                p_context_patch: { lastReply: replyPayload },
                p_require_due: false,
              });
            if (wakeErr) throw wakeErr;
            if (woke) wokeCount++;
          } else {
            // Sin arista de salida en wait_for_reply: cerrar limpio para no dejar la ejecución colgada en waiting
            const { data: closed } = await (supabaseAdmin as any)
              .from("automation_executions")
              .update({
                status: "succeeded",
                wake_at: null,
                finished_at: new Date().toISOString(),
                context: { ...(exec.context || {}), lastReply: replyPayload },
              })
              .eq("id", exec.id)
              .eq("company_id", companyId)
              .eq("status", "waiting")
              .select("id")
              .maybeSingle();
            if (closed) {
              await releaseWorkflowControl({
                companyId,
                externalConversationId: payload.externalConversationId,
                executionId: exec.id,
                instanceId: exec.source_instance_id,
              }).catch(() => {});
              wokeCount++;
            }
          }
        } else if (currentNode.type === "messaging.send_interactive") {
          const cfg = (currentNode.config || {}) as any;
          const opts = Array.isArray(cfg.options) ? cfg.options : Array.isArray(cfg.buttons) ? cfg.buttons : [];
          const matched =
            (payload.interactiveReplyId ? matchInteractiveOption(String(payload.interactiveReplyId), opts) : null) ||
            matchInteractiveOption(payload.text || "", opts);

          if (matched) {
            const outEdge = graph?.edges?.find(
              (e) => e.source === exec.current_node_id && e.sourcePort === matched.id
            );
            if (outEdge?.target) {
              const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
                .rpc("automation_resume_waiting", {
                  p_company_id: companyId,
                  p_execution_id: exec.id,
                  p_expected_node: exec.current_node_id,
                  p_target_node: outEdge.target,
                  p_job_key: "job_" + exec.id + "_" + outEdge.target + "_" + matched.id,
                  p_context_patch: {
                    lastReply: replyPayload,
                    [exec.current_node_id]: {
                      selectedOptionId: matched.id,
                      selectedLabel: matched.label,
                      rawText: payload.text,
                    },
                  },
                  p_require_due: false,
                });
              if (wakeErr) throw wakeErr;
              if (woke) wokeCount++;
            } else {
              // Si matched es válido pero no existe outEdge?.target, cerrar como succeeded y liberar control
              await (supabaseAdmin as any)
                .from("automation_executions")
                .update({ status: "succeeded", wake_at: null, finished_at: new Date().toISOString() })
                .eq("id", exec.id)
                .eq("company_id", companyId)
                .eq("status", "waiting");
              try {
                const { releaseWorkflowControl } = await import("./conversation-control.server");
                await releaseWorkflowControl({
                  companyId,
                  externalConversationId: payload.externalConversationId,
                  executionId: exec.id,
                  instanceId: exec.source_instance_id,
                });
              } catch {}
              wokeCount++;
            }
          } else {
            // Opción inválida: evaluar reintentos o fallback
            const retries = Number(exec.context?._retries?.[exec.current_node_id] || 0);
            const maxRetries = Number(cfg.maxInvalidRetries ?? cfg.maxRetries ?? 1);
            const invalidReplyText = cfg.invalidReplyText || cfg.repromptText || "";

            if (retries < maxRetries && invalidReplyText) {
              try {
                const { resolveMessagingTarget } = await import("./registry.server");
                const target = await resolveMessagingTarget({
                  companyId,
                  executionId: exec.id,
                  workflowId: (exec as any).workflow_id,
                  versionId: exec.workflow_version_id,
                  nodeId: exec.current_node_id,
                  context: exec.context || {},
                  sourceInstanceId: exec.source_instance_id,
                  externalConversationId: payload.externalConversationId,
                });
                const { waSendText } = await import("@/lib/wa-dispatch.server");
                await waSendText(target.instanceRow, target.destination, invalidReplyText);
              } catch (e: any) {
                console.warn("[dispatchDomainEvent] Error enviando reprompt de menú interactivo:", e?.message);
              }

              const updatedRetries = { ...(exec.context?._retries || {}), [exec.current_node_id]: retries + 1 };
              await (supabaseAdmin as any)
                .from("automation_executions")
                .update({ context: { ...(exec.context || {}), _retries: updatedRetries } })
                .eq("id", exec.id)
                .eq("company_id", companyId);

              wokeCount++; // Bloquea el fallback de IA
            } else {
              // Agotó reintentos: buscar salida "fallback"
              const fallbackEdge = graph?.edges?.find(
                (e) => e.source === exec.current_node_id && e.sourcePort === "fallback"
              );
              if (fallbackEdge?.target) {
                const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
                  .rpc("automation_resume_waiting", {
                    p_company_id: companyId,
                    p_execution_id: exec.id,
                    p_expected_node: exec.current_node_id,
                    p_target_node: fallbackEdge.target,
                    p_job_key: "job_" + exec.id + "_" + fallbackEdge.target + "_fallback",
                    p_context_patch: {
                      lastReply: replyPayload,
                      [exec.current_node_id]: { fallback: true, rawText: payload.text },
                    },
                    p_require_due: false,
                  });
                if (wakeErr) throw wakeErr;
                if (woke) wokeCount++;
              } else {
                // Sin rama fallback: cerrar limpio y liberar control
                await (supabaseAdmin as any)
                  .from("automation_executions")
                  .update({ status: "succeeded", wake_at: null, finished_at: new Date().toISOString() })
                  .eq("id", exec.id)
                  .eq("company_id", companyId)
                  .eq("status", "waiting");
                try {
                  const { releaseWorkflowControl } = await import("./conversation-control.server");
                  await releaseWorkflowControl({
                    companyId,
                    externalConversationId: payload.externalConversationId,
                    executionId: exec.id,
                    instanceId: exec.source_instance_id,
                  });
                } catch {}
                wokeCount++;
              }
            }
          }
        } else if (currentNode.type === "messaging.collect_input") {
          const cfg = (currentNode.config || {}) as any;
          const parsed = validateAndParseCollectedInput(payload.text || "", cfg.validationType || "text");

          if (parsed.valid) {
            const cardId = exec.card_id || exec.context?.card?.id || payload.cardId;
            const fieldName = cfg.targetField === "custom" ? (cfg.customFieldKey || "custom_field") : cfg.targetField;
            if (cardId) {
              try {
                if (cfg.targetField === "nome") {
                  await (supabaseAdmin as any)
                    .from("crm_cards")
                    .update({ nome: String(parsed.value), updated_at: new Date().toISOString() })
                    .eq("id", cardId)
                    .eq("company_id", companyId);
                } else if (cfg.targetField === "email") {
                  await (supabaseAdmin as any)
                    .from("crm_cards")
                    .update({ email: String(parsed.value), updated_at: new Date().toISOString() })
                    .eq("id", cardId)
                    .eq("company_id", companyId);
                } else if (cfg.targetField === "valor") {
                  await (supabaseAdmin as any)
                    .from("crm_cards")
                    .update({ valor: Number(parsed.value) || 0, updated_at: new Date().toISOString() })
                    .eq("id", cardId)
                    .eq("company_id", companyId);
                } else if (cfg.targetField === "telefone" || (cfg.targetField === "custom" && cfg.customFieldKey)) {
                  const extraKey = cfg.targetField === "telefone" ? "telefone" : cfg.customFieldKey;
                  const { data: curCard } = await (supabaseAdmin as any)
                    .from("crm_cards")
                    .select("campos_extras")
                    .eq("id", cardId)
                    .eq("company_id", companyId)
                    .maybeSingle();
                  const mergedExtras = { ...(curCard?.campos_extras || {}), [extraKey]: parsed.value };
                  await (supabaseAdmin as any)
                    .from("crm_cards")
                    .update({ campos_extras: mergedExtras, updated_at: new Date().toISOString() })
                    .eq("id", cardId)
                    .eq("company_id", companyId);
                }
              } catch (e: any) {
                console.warn("[dispatchDomainEvent] Error persistiendo dato capturado en crm_cards:", e?.message);
              }
            }

            const validEdge = graph?.edges?.find(
              (e) => e.source === exec.current_node_id && (e.sourcePort === "valid" || e.sourcePort === "next")
            );
            if (validEdge?.target) {
              const updatedCardContext: any = { ...(exec.context?.card || {}) };
              if (cfg.targetField === "nome") updatedCardContext.nome = String(parsed.value);
              else if (cfg.targetField === "email") updatedCardContext.email = String(parsed.value);
              else if (cfg.targetField === "valor") updatedCardContext.valor = Number(parsed.value) || 0;
              else if (cfg.targetField === "telefone") updatedCardContext.telefone = String(parsed.value);

              const collectContextPatch: any = {
                lastReply: replyPayload,
                card: updatedCardContext,
                collected: { ...(exec.context?.collected || {}), [fieldName]: parsed.value },
              };
              if (cfg.targetField === "nome") {
                collectContextPatch.lead_name = String(parsed.value);
              }

              const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
                .rpc("automation_resume_waiting", {
                  p_company_id: companyId,
                  p_execution_id: exec.id,
                  p_expected_node: exec.current_node_id,
                  p_target_node: validEdge.target,
                  p_job_key: "job_" + exec.id + "_" + validEdge.target + "_valid",
                  p_context_patch: collectContextPatch,
                  p_require_due: false,
                });
              if (wakeErr) throw wakeErr;
              if (woke) wokeCount++;
            } else {
              // Si parsed.valid es true pero no existe validEdge?.target, cerrar como succeeded y liberar control
              await (supabaseAdmin as any)
                .from("automation_executions")
                .update({ status: "succeeded", wake_at: null, finished_at: new Date().toISOString() })
                .eq("id", exec.id)
                .eq("company_id", companyId)
                .eq("status", "waiting");
              try {
                const { releaseWorkflowControl } = await import("./conversation-control.server");
                await releaseWorkflowControl({
                  companyId,
                  externalConversationId: payload.externalConversationId,
                  executionId: exec.id,
                  instanceId: exec.source_instance_id,
                });
              } catch {}
              wokeCount++;
            }
          } else {
            // Formato inválido: reintentos o rama invalid
            const retries = Number(exec.context?._retries?.[exec.current_node_id] || 0);
            const maxRetries = Number(cfg.maxRetries ?? 2);

            if (retries < maxRetries && cfg.invalidMessage) {
              try {
                const { resolveMessagingTarget } = await import("./registry.server");
                const target = await resolveMessagingTarget({
                  companyId,
                  executionId: exec.id,
                  workflowId: (exec as any).workflow_id,
                  versionId: exec.workflow_version_id,
                  nodeId: exec.current_node_id,
                  context: exec.context || {},
                  sourceInstanceId: exec.source_instance_id,
                  externalConversationId: payload.externalConversationId,
                });
                const { waSendText } = await import("@/lib/wa-dispatch.server");
                await waSendText(target.instanceRow, target.destination, cfg.invalidMessage);
              } catch (e: any) {
                console.warn("[dispatchDomainEvent] Error enviando mensaje de formato inválido:", e?.message);
              }

              const updatedRetries = { ...(exec.context?._retries || {}), [exec.current_node_id]: retries + 1 };
              await (supabaseAdmin as any)
                .from("automation_executions")
                .update({ context: { ...(exec.context || {}), _retries: updatedRetries } })
                .eq("id", exec.id)
                .eq("company_id", companyId);

              wokeCount++;
            } else {
              // Agotó reintentos: buscar salida "invalid"
              const invalidEdge = graph?.edges?.find(
                (e) => e.source === exec.current_node_id && e.sourcePort === "invalid"
              );
              if (invalidEdge?.target) {
                const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
                  .rpc("automation_resume_waiting", {
                    p_company_id: companyId,
                    p_execution_id: exec.id,
                    p_expected_node: exec.current_node_id,
                    p_target_node: invalidEdge.target,
                    p_job_key: "job_" + exec.id + "_" + invalidEdge.target + "_invalid",
                    p_context_patch: {
                      lastReply: replyPayload,
                      [exec.current_node_id]: { invalid: true, rawText: payload.text },
                    },
                    p_require_due: false,
                  });
                if (wakeErr) throw wakeErr;
                if (woke) wokeCount++;
              } else {
                await (supabaseAdmin as any)
                  .from("automation_executions")
                  .update({ status: "succeeded", wake_at: null, finished_at: new Date().toISOString() })
                  .eq("id", exec.id)
                  .eq("company_id", companyId)
                  .eq("status", "waiting");
                try {
                  const { releaseWorkflowControl } = await import("./conversation-control.server");
                  await releaseWorkflowControl({
                    companyId,
                    externalConversationId: payload.externalConversationId,
                    executionId: exec.id,
                    instanceId: exec.source_instance_id,
                  });
                } catch {}
                wokeCount++;
              }
            }
          }
        }
      }
      if (wokeCount > 0) {
        triggeredCount += wokeCount;
        if (validEventId) {
          try {
            const { error: markErr } = await (supabaseAdmin as any)
              .from("automation_events")
              .update({ processing_state: "processed" })
              .eq("id", validEventId);
            if (markErr) {
              console.warn("[dispatchDomainEvent] Error SQL al marcar evento como processed (wake):", markErr.message || markErr);
            }
          } catch (markErr: any) {
            console.warn("[dispatchDomainEvent] No se pudo marcar evento como processed (wake):", markErr?.message || markErr);
          }
        }
        return { triggered: triggeredCount };
      }
    }
  }

  // 2. Buscar flujos publicados activos para esta empresa (usando automation_trigger_index con fallback)
  let workflows: Array<{ id: string; active_version_id: string }> | null = null;
  let wfErr: any = null;

  try {
    const triggerTypeCandidate = String(name || "").replace(/\.v\d+$/, "");
    const triggerTypeMap: Record<string, string[]> = {
      "webhook.inbound_received": ["webhook.inbound"],
      "crm.card.stage_changed": ["crm.card_stage_changed"],
      "crm.card.created": ["crm.card_created"],
      "crm.card.owner_changed": ["crm.card_owner_changed"],
      "crm.card.tags_changed": ["crm.card_tags_changed"],
    };
    const triggerTypes = triggerTypeMap[triggerTypeCandidate]
      ? [...triggerTypeMap[triggerTypeCandidate]]
      : [triggerTypeCandidate];
    if (triggerTypeCandidate === "messaging.inbound_received" && payload?.channel === "telegram") {
      triggerTypes.push("telegram.business_message_received");
    }
    const { data: idxRows, error: idxErr } = await (supabaseAdmin as any)
      .from("automation_trigger_index")
      .select("workflow_id, version_id")
      .eq("company_id", companyId)
      .in("trigger_type", triggerTypes);

    if (!idxErr && Array.isArray(idxRows) && idxRows.length > 0) {
      const seen = new Set<string>();
      workflows = [];
      for (const r of idxRows) {
        if (r?.workflow_id && r?.version_id && !seen.has(r.workflow_id)) {
          seen.add(r.workflow_id);
          workflows.push({ id: r.workflow_id, active_version_id: r.version_id });
        }
      }
    }
  } catch {
    // Fallback al query directo si la tabla aún no existe en VPS
  }

  if (!workflows) {
    const res = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("id, active_version_id")
      .eq("company_id", companyId)
      .eq("status", "published");
    workflows = res.data;
    wfErr = res.error;
  }

  if (wfErr) {
    console.error("[dispatchDomainEvent] Error consultando flujos:", wfErr.message);
    throw new Error(`Error consultando flujos: ${wfErr.message}`);
  }

  if (!workflows || workflows.length === 0) {
    return { triggered: triggeredCount };
  }

  const activeVersionIds = workflows
    .map((w: any) => w.active_version_id)
    .filter(Boolean);

  if (activeVersionIds.length === 0) {
    return { triggered: triggeredCount };
  }

  const { data: versions, error: verErr } = await (supabaseAdmin as any)
    .from("automation_workflow_versions")
    .select("id, workflow_id, graph")
    .eq("company_id", companyId).in("id", activeVersionIds);

  if (verErr) {
    console.error("[dispatchDomainEvent] Error consultando versiones de flujos:", verErr.message);
    throw new Error(`Error consultando versiones de flujos: ${verErr.message}`);
  }

  const versionMap = new Map<string, WorkflowGraph>();
  for (const v of versions || []) {
    if (v.id && v.graph) versionMap.set(v.id, v.graph as WorkflowGraph);
  }

  // triggeredCount já foi inicializado no topo (acumula wakes + novos starts)
  // Para mensajería entrante, consultar una sola vez si el contacto está pausado por humano o en control de IA
  let inboundPausedByHuman = false;
  let inboundAiControlActive = false;
  if (
    (name === "messaging.inbound_received.v1" || name === "telegram.business_message_received.v1") &&
    payload?.externalConversationId
  ) {
    try {
      const { isContactPausedByHuman, getConversationControl } = await import("./conversation-control.server");
      const [pausedHuman, ctrl] = await Promise.all([
        isContactPausedByHuman({
          companyId,
          externalConversationId: String(payload.externalConversationId),
        }),
        getConversationControl({
          companyId,
          externalConversationId: String(payload.externalConversationId),
          instanceId: payload.instanceId || null,
        }),
      ]);
      inboundPausedByHuman = pausedHuman || ctrl.ownerKind === "human";
      inboundAiControlActive = ctrl.ownerKind === "ai";
    } catch {
      // best-effort
    }
  }

  for (const wf of workflows) {
    const graph = versionMap.get(wf.active_version_id);
    if (!graph || !graph.nodes) continue;

    const triggerNodes = graph.nodes.filter((n) => isTriggerNodeType(n.type));
    if (triggerNodes.length === 0) continue;

    for (const triggerNode of triggerNodes) {
      // Comprobar coincidencia del evento
      let matches = false;

      if (name === "messaging.inbound_received.v1" && triggerNode.type === "messaging.inbound_received") {
        if (inboundPausedByHuman) continue;
        const cfg = (triggerNode.config || {}) as any;
        // Si un flujo derivó recientemente a IA, no volver a capturar el chat con un trigger genérico sin keywords
        const hasKeywords = Array.isArray(cfg.keywords) && cfg.keywords.length > 0;
        if (inboundAiControlActive && !hasKeywords) continue;
        // Validar canal
        const chOk = isChannelMatch(cfg.channels, payload.channel);
        // Validar conexión
        const instOk =
          cfg.connectionMode !== "selected" ||
          (Array.isArray(cfg.instanceIds) && cfg.instanceIds.includes(payload.instanceId));

        // Validar tipo de conversación (direct, group, all)
        const convType = cfg.conversationType || "direct";
        const isGroup = Boolean(payload.isGroup || (payload.externalConversationId && String(payload.externalConversationId).includes("@g.us")));
        let convOk = true;
        if (convType === "direct") {
          convOk = !isGroup;
        } else if (convType === "group") {
          convOk = isGroup;
        } else if (convType === "all") {
          convOk = true;
        }

        let kwOk = true;
        if (Array.isArray(cfg.keywords) && cfg.keywords.length > 0) {
          kwOk = matchesKeywords(payload.text || "", cfg.keywords);
        }

        matches = Boolean(chOk && instOk && convOk && kwOk);
      } else if (
        (name === "telegram.business_message_received.v1" || (name === "messaging.inbound_received.v1" && payload.channel === "telegram")) &&
        triggerNode.type === "telegram.business_message_received"
      ) {
        const cfg = (triggerNode.config || {}) as any;
        const instOk =
          cfg.connectionMode !== "selected" ||
          (Array.isArray(cfg.instanceIds) && cfg.instanceIds.includes(payload.instanceId));

        const convType = cfg.conversationType || "direct";
        const isGroup = Boolean(payload.isGroup || (payload.externalConversationId && String(payload.externalConversationId).includes("@g.us")));
        let convOk = true;
        if (convType === "direct") convOk = !isGroup;
        else if (convType === "group") convOk = isGroup;

        let kwOk = true;
        if (Array.isArray(cfg.keywords) && cfg.keywords.length > 0) {
          kwOk = matchesKeywords(payload.text || "", cfg.keywords);
        }

        matches = Boolean(instOk && convOk && kwOk);
      } else if (name === "telegram.channel_post_published.v1" && triggerNode.type === "telegram.channel_post_published") {
        const cfg = (triggerNode.config || {}) as any;
        const chOk = !cfg.channelId || String(cfg.channelId).trim() === String(payload.channelId).trim();
        const formatOk = !cfg.postFormat || cfg.postFormat === "all" || cfg.postFormat === payload.format;
        matches = Boolean(chOk && formatOk);
      } else if (name === "telegram.channel_comment_received.v1" && triggerNode.type === "telegram.channel_comment_received") {
        const cfg = (triggerNode.config || {}) as any;
        const chOk = !cfg.channelId || String(cfg.channelId).trim() === String(payload.channelId).trim();
        let kwOk = true;
        if (Array.isArray(cfg.keywords) && cfg.keywords.length > 0) {
          kwOk = matchesKeywords(payload.text || "", cfg.keywords);
        }
        matches = Boolean(chOk && kwOk);
      } else if (name === "meta.comment_received.v1" && triggerNode.type === "meta.comment_received") {
        const cfg = (triggerNode.config || {}) as any;
        // Validar post específico si se configuró ("all" o vacío significa cualquier post)
        const targetPostId = String(cfg.postId || "").trim();
        const postOk = !targetPostId || targetPostId.toLowerCase() === "all" || targetPostId === String(payload.postId || "").trim();

        // Validar si ignora respuestas anidadas a otros comentarios
        const ignoreNested = Boolean(cfg.ignoreReplies ?? cfg.ignoreNestedReplies ?? false);
        const nestOk = !ignoreNested || !payload.isNestedReply;

        // Validar canal
        const chOk = isChannelMatch(cfg.channels, payload.channel || payload.rawChannel);

        // Validar conexión / instancia específica
        const instOk =
          cfg.connectionMode !== "selected" ||
          (Array.isArray(cfg.instanceIds) && cfg.instanceIds.includes(payload.instanceId));

        // Validar palabras clave con normalización semántica
        let kwOk = true;
        if (Array.isArray(cfg.keywords) && cfg.keywords.length > 0) {
          kwOk = matchesKeywords(payload.text || "", cfg.keywords);
        }

        // Validar cooldown por (workflow_id, sender_id, post_id) (once_per_user_per_post)
        let cooldownOk = true;
        const oncePerUser = Boolean(cfg.oncePerUserPerPost ?? true);
        if (oncePerUser && payload.senderId && payload.postId) {
          const { data: priorExec } = await (supabaseAdmin as any)
            .from("automation_executions")
            .select("id")
            .eq("company_id", companyId)
            .eq("workflow_id", wf.id)
            .filter("context->trigger->>senderId", "eq", String(payload.senderId))
            .filter("context->trigger->>postId", "eq", String(payload.postId))
            .limit(1)
            .maybeSingle();

          if (priorExec?.id) {
            cooldownOk = false;
          }
        }

        matches = Boolean(postOk && nestOk && chOk && instOk && kwOk && cooldownOk);
      } else if (name === "crm.card.stage_changed.v1" && triggerNode.type === "crm.card_stage_changed") {
        const cfg = (triggerNode.config || {}) as any;
        const pipeOk = !cfg.pipelineId || cfg.pipelineId === payload.pipelineId;
        const fromOk = !cfg.fromStageId || cfg.fromStageId === payload.fromStageId;
        const toOk = !cfg.toStageId || cfg.toStageId === payload.toStageId;
        matches = Boolean(pipeOk && fromOk && toOk);
      } else if (name === "crm.card.created.v1" && triggerNode.type === "crm.card_created") {
        const cfg = (triggerNode.config || {}) as any;
        const pipeOk = !cfg.pipelineId || cfg.pipelineId === payload.pipelineId;
        const stOk = !cfg.stageId || cfg.stageId === payload.stageId;
        matches = Boolean(pipeOk && stOk);
      } else if (name === "crm.card.owner_changed.v1" && triggerNode.type === "crm.card_owner_changed") {
        const cfg = (triggerNode.config || {}) as any;
        const ownerOk = !cfg.toOwnerId || cfg.toOwnerId === payload.toOwnerId;
        matches = Boolean(ownerOk);
      } else if (name === "crm.card.tags_changed.v1" && triggerNode.type === "crm.card_tags_changed") {
        const cfg = (triggerNode.config || {}) as any;
        const targetTag = String(cfg.tag || "").trim().toLowerCase();
        const tagsAfter = Array.isArray(payload.tagsAfter) ? payload.tagsAfter : [];
        const tagOk = !targetTag || tagsAfter.some((t: string) => String(t).toLowerCase() === targetTag);
        matches = Boolean(tagOk);
      } else if (name === "webhook.inbound_received.v1" && triggerNode.type === "webhook.inbound") {
        matches = Boolean(triggerNode.id === payload.nodeId && wf.id === payload.workflowId);
      } else if (name === "form.submitted.v1" && triggerNode.type === "form.submitted") {
        const cfg = (triggerNode.config || {}) as any;
        matches = Boolean(!cfg.formId || cfg.formId === payload.formId);
      } else if (name === "meta.lead_ad_received.v1" && triggerNode.type === "meta.lead_ad_received") {
        const cfg = (triggerNode.config || {}) as any;
        const formOk = !cfg.formId || cfg.formId === payload.formId;
        const pageOk = !cfg.pageId || cfg.pageId === payload.pageId;
        matches = Boolean(formOk && pageOk);
      } else if (name === "appointment.created.v1" && triggerNode.type === "appointment.created") {
        const cfg = (triggerNode.config || {}) as any;
        matches = Boolean(!cfg.serviceFilter || cfg.serviceFilter === payload.service);
      } else if (name === "appointment.status_changed.v1" && triggerNode.type === "appointment.status_changed") {
        const cfg = (triggerNode.config || {}) as any;
        matches = Boolean(!cfg.toStatus || cfg.toStatus === payload.status);
      }

      if (matches) {
        // Reentrada y cooldown por contacto (alineado con arbitration.server.ts usando external_conversation_id o subject_id)
        const subjectId = payload.cardId || payload.phone || payload.externalConversationId || payload.senderId || payload.commentId;
        const convKey = payload.externalConversationId || payload.phone || null;
        const quoteOrVal = (v: unknown) => `"${String(v).replace(/["\\]/g, "")}"`;
        const cooldownMinutes = Number((graph.settings as any)?.cooldownMinutes || 0);
        if (cooldownMinutes > 0 && (convKey || subjectId)) {
          const cutoffIso = new Date(Date.now() - cooldownMinutes * 60_000).toISOString();
          let cooldownQuery = (supabaseAdmin as any)
            .from("automation_executions")
            .select("id, event_id")
            .eq("company_id", companyId)
            .eq("workflow_id", wf.id)
            .neq("status", "cancelled")
            .gte("created_at", cutoffIso)
            .limit(1);
          if (convKey && subjectId && String(convKey) !== String(subjectId)) {
            cooldownQuery = cooldownQuery.or(
              `external_conversation_id.eq.${quoteOrVal(convKey)},subject_id.eq.${quoteOrVal(subjectId)}`
            );
          } else if (convKey) {
            cooldownQuery = cooldownQuery.eq("external_conversation_id", String(convKey));
          } else {
            cooldownQuery = cooldownQuery.eq("subject_id", String(subjectId));
          }
          const { data: recentExec } = await cooldownQuery.maybeSingle();
          if (recentExec && recentExec.event_id !== event.id) continue;
        }

        if (graph.settings?.reentry === "deny_while_active" && (convKey || subjectId)) {
          let activeQuery = (supabaseAdmin as any)
            .from("automation_executions")
            .select("id, event_id")
            .eq("company_id", companyId)
            .eq("workflow_id", wf.id)
            .in("status", ["queued", "running", "waiting"])
            .limit(1);
          if (convKey && subjectId && String(convKey) !== String(subjectId)) {
            activeQuery = activeQuery.or(
              `external_conversation_id.eq.${quoteOrVal(convKey)},subject_id.eq.${quoteOrVal(subjectId)}`
            );
          } else if (convKey) {
            activeQuery = activeQuery.eq("external_conversation_id", String(convKey));
          } else {
            activeQuery = activeQuery.eq("subject_id", String(subjectId));
          }
          const { data: activeExec } = await activeQuery.maybeSingle();

          if (activeExec && activeExec.event_id !== event.id) continue;
        }

        if (graph.settings?.reentry === "replace_active" && subjectId) {
          try {
            const { data: cancelledExecs } = await (supabaseAdmin as any)
              .from("automation_executions")
              .update({
                status: "cancelled",
                finished_at: new Date().toISOString(),
                error_code: "REPLACED_BY_REENTRY",
              })
              .eq("company_id", companyId)
              .eq("workflow_id", wf.id)
              .eq("subject_id", String(subjectId))
              .in("status", ["queued", "running", "waiting"])
              .select("id, external_conversation_id, source_instance_id");

            const cancelledIds = (cancelledExecs || []).map((r: any) => r.id).filter(Boolean);
            if (cancelledIds.length > 0) {
              await (supabaseAdmin as any)
                .from("automation_jobs")
                .update({ status: "cancelled" })
                .eq("company_id", companyId)
                .in("execution_id", cancelledIds)
                .eq("status", "pending");

              for (const prev of cancelledExecs || []) {
                if (prev.external_conversation_id) {
                  await releaseWorkflowControl({
                    companyId,
                    externalConversationId: prev.external_conversation_id,
                    executionId: prev.id,
                    instanceId: prev.source_instance_id,
                  }).catch(() => {});
                }
              }
            }
          } catch (e) {
            console.warn("[dispatchDomainEvent] Error cancelando ejecuciones activas en replace_active:", e);
          }
        }

        const firstEdge = graph.edges.find((e) => e.source === triggerNode.id);
        if (!firstEdge) continue;

        // Cargar datos de tarjeta con aislamiento estricto de empresa
        const { data: cardRow } = payload.cardId
          ? await (supabaseAdmin as any)
              .from("crm_cards")
              .select("id, company_id, nome, numero, canal_chat, canal_entrada, pipeline_id, stage_id, owner_id, tags, valor, email, campos_extras")
              .eq("company_id", companyId)
              .eq("id", payload.cardId)
              .maybeSingle()
          : { data: null };

        const initialContext = {
          trigger: payload,
          card: cardRow || null,
        };

        const resolvedChannel = payload.channel || cardRow?.canal_chat || null;
        const resolvedInstanceId = payload.instanceId || cardRow?.campos_extras?.instance_id || null;

        const { data: started, error: startErr } = await (supabaseAdmin as any)
          .rpc("automation_start_execution", {
            p_company_id: companyId, p_workflow_id: wf.id,
            p_version_id: wf.active_version_id, p_event_id: validEventId,
            p_subject_type: payload.cardId ? "crm_card" : "contact",
            p_subject_id: String(subjectId || ""), p_channel: resolvedChannel,
            p_instance_id: resolvedInstanceId,
            p_conversation_id: payload.externalConversationId || payload.phone || cardRow?.numero || payload.numero || null,
            p_card_id: payload.cardId || null, p_node_id: firstEdge.target,
            p_context: initialContext,
          });
        if (startErr) throw startErr;
        if (started?.state === "started" || started?.state === "repaired") triggeredCount++;
        break; // Respetar índice único por (company_id, workflow_id, event_id)
      }
    }
  }

  if (validEventId) {
    try {
      const { error: markErr } = await (supabaseAdmin as any)
        .from("automation_events")
        .update({ processing_state: "processed" })
        .eq("id", validEventId);
      if (markErr) {
        console.warn("[dispatchDomainEvent] Error SQL al marcar evento como processed:", markErr.message || markErr);
      }
    } catch (markErr: any) {
      console.warn("[dispatchDomainEvent] No se pudo marcar evento como processed:", markErr?.message || markErr);
    }
  }

  return { triggered: triggeredCount };
}

/**
 * Sincroniza el índice materializado de triggers (`automation_trigger_index`)
 * para un workflow específico (V22A). Tolerante si la tabla aún no existe.
 */
export async function syncWorkflowTriggerIndex(
  companyId: string,
  workflowId: string,
  versionId: string | null,
  graph: WorkflowGraph | null,
  active: boolean
): Promise<void> {
  try {
    await (supabaseAdmin as any)
      .from("automation_trigger_index")
      .delete()
      .eq("company_id", companyId)
      .eq("workflow_id", workflowId);

    if (!active || !versionId || !graph?.nodes?.length) return;

    const triggerNodes = graph.nodes.filter((n) => isTriggerNodeType(n.type));
    if (triggerNodes.length === 0) return;

    const nowIso = new Date().toISOString();
    const rows = triggerNodes.map((node) => {
      const cfg = (node.config || {}) as any;
      const channel =
        Array.isArray(cfg.channels) && cfg.channels.length === 1
          ? String(cfg.channels[0])
          : cfg.channel
            ? String(cfg.channel)
            : null;
      const instanceId =
        cfg.connectionMode === "selected" && typeof cfg.instanceId === "string"
          ? cfg.instanceId
          : null;
      return {
        company_id: companyId,
        workflow_id: workflowId,
        version_id: versionId,
        trigger_type: String(node.type),
        channel,
        instance_id: instanceId,
        priority: 100,
        updated_at: nowIso,
      };
    });

    await (supabaseAdmin as any).from("automation_trigger_index").insert(rows);
  } catch (err: any) {
    console.warn("[syncWorkflowTriggerIndex] Ignorado:", err?.message || err);
  }
}
