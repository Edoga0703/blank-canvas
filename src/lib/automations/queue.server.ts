// src/lib/automations/queue.server.ts
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getNodeDefinition } from "./registry.server";
import type { WorkflowGraph } from "./schema";
import type { AutomationExecutionContext } from "./types";
import { acquireWorkflowControl, releaseWorkflowControl } from "./conversation-control.server";

/**
 * Reclama y procesa un trabajo pendiente de la cola.
 * Utiliza CAS (Compare-And-Swap) para garantizar ejecución única ante workers concurrentes.
 */
export async function runOneAutomationJob(params: {
  workerId: string;
  leaseSeconds?: number;
}): Promise<boolean> {
  const { workerId, leaseSeconds = 60 } = params;
  const now = new Date();
  const nowIso = now.toISOString();
  const leaseUntilIso = new Date(now.getTime() + leaseSeconds * 1000).toISOString();

  // 1. Encontrar el próximo job listo (pending o lease vencido)
  const { data: jobs } = await (supabaseAdmin as any)
    .from("automation_jobs")
    .select("id, company_id, execution_id, node_id, attempts, max_attempts")
    .or(`status.eq.pending,and(status.eq.leased,lease_until.lt.${nowIso})`)
    .lte("run_after", nowIso)
    .order("run_after", { ascending: true })
    .limit(1);

  const job = jobs?.[0];
  if (!job) return false;

  // 2. Reclamo atómico (CAS): solo tiene éxito si el estado sigue pending o el lease sigue vencido
  const { data: claimed } = await (supabaseAdmin as any)
    .from("automation_jobs")
    .update({
      status: "leased",
      lease_owner: workerId,
      lease_until: leaseUntilIso,
      attempts: (job.attempts || 0) + 1,
    })
    .eq("id", job.id)
    .or(`status.eq.pending,and(status.eq.leased,lease_until.lt.${nowIso})`)
    .select("id")
    .maybeSingle();

  if (!claimed) return false; // Otro worker concurrente lo reclamó primero

  return executeClaimedAutomationJob(
    { ...job, attempts: (job.attempts || 0) + 1 },
    workerId,
    nowIso
  );
}

async function executeClaimedAutomationJob(
  job: { id: string; company_id: string; execution_id: string; node_id: string; attempts: number; max_attempts: number },
  workerId: string,
  nowIso = new Date().toISOString()
): Promise<boolean> {
  // 3. Cargar ejecución y versión de flujo
  const { data: exec } = await (supabaseAdmin as any)
    .from("automation_executions")
    .select("*")
    .eq("id", job.execution_id)
    .eq("company_id", job.company_id)
    .maybeSingle();

  if (!exec || exec.status !== "running" || exec.current_node_id !== job.node_id) {
    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "done" })
      .eq("id", job.id);
    return true;
  }

  const { companyCanWrite } = await import("@/lib/billing/access.server");
  if (!(await companyCanWrite(job.company_id))) {
    await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "cancelled",
        error_code: "BILLING_WRITE_BLOCKED",
        error_summary: "Cuenta en modo solo lectura o suspendida.",
        finished_at: nowIso,
      })
      .eq("id", exec.id)
      .eq("company_id", job.company_id);

    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "dead", last_error: "BILLING_WRITE_BLOCKED" })
      .eq("id", job.id);

    if (exec.external_conversation_id) {
      await releaseWorkflowControl({
        companyId: job.company_id,
        externalConversationId: exec.external_conversation_id,
        executionId: exec.id,
        instanceId: exec.source_instance_id,
      });
    }
    return true;
  }

  const { data: versionRow } = await (supabaseAdmin as any)
    .from("automation_workflow_versions")
    .select("graph")
    .eq("id", exec.workflow_version_id)
    .eq("company_id", job.company_id)
    .maybeSingle();

  const graph = versionRow?.graph as WorkflowGraph | undefined;
  const node = graph?.nodes?.find((n) => n.id === job.node_id);

  if (!node) {
    await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "failed",
        wake_at: null,
        error_code: "NODE_NOT_FOUND",
        error_summary: `Nodo "${job.node_id}" no encontrado en el grafo`,
        finished_at: nowIso,
      })
      .eq("id", exec.id)
      .eq("company_id", job.company_id);

    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "dead", last_error: `Node ${job.node_id} not found`, lease_owner: null, lease_until: null })
      .eq("id", job.id)
      .eq("company_id", job.company_id)
      .eq("lease_owner", workerId);

    if (exec.external_conversation_id) {
      await releaseWorkflowControl({
        companyId: job.company_id,
        externalConversationId: exec.external_conversation_id,
        executionId: exec.id,
        instanceId: exec.source_instance_id,
      });
    }
    return true;
  }

  // 3a. Control de presupuesto de pasos y tiempo para evitar bucles infinitos
  const maxSteps = graph?.settings?.maxSteps || 100;
  const currentStepCount = Number(exec.context?.stepCount || 0);
  if (currentStepCount >= maxSteps) {
    await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "failed",
        error_code: "MAX_STEPS_EXCEEDED",
        error_summary: `Se superó el límite de pasos permitido (${maxSteps}). Posible bucle infinito detectado.`,
        finished_at: nowIso,
      })
      .eq("id", exec.id);

    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "dead", last_error: "Max steps exceeded" })
      .eq("id", job.id);

    if (exec.external_conversation_id) {
      await releaseWorkflowControl({
        companyId: job.company_id,
        externalConversationId: exec.external_conversation_id,
        executionId: exec.id,
        instanceId: exec.source_instance_id,
      });
    }
    return true;
  }

  const maxRuntimeSec = graph?.settings?.maxRuntimeSeconds || 86400 * 7;
  const elapsedSec = (Date.now() - new Date(exec.started_at || exec.created_at).getTime()) / 1000;
  if (elapsedSec > maxRuntimeSec) {
    await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "failed",
        error_code: "MAX_RUNTIME_EXCEEDED",
        error_summary: `La ejecución superó el tiempo máximo permitido (${maxRuntimeSec}s).`,
        finished_at: nowIso,
      })
      .eq("id", exec.id);

    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "dead", last_error: "Max runtime exceeded" })
      .eq("id", job.id);

    if (exec.external_conversation_id) {
      await releaseWorkflowControl({
        companyId: job.company_id,
        externalConversationId: exec.external_conversation_id,
        executionId: exec.id,
        instanceId: exec.source_instance_id,
      });
    }
    return true;
  }

  // 3b. Evaluación de Reglas de Parada / Metas del flujo (solo en pasos posteriores al trigger)
  const settings = graph?.settings as any;
  if (currentStepCount > 0 && settings) {
    let goalReason: string | null = null;

    // A) stopOnContactReply: si el contacto envió un mensaje entrante después de iniciar (o tras último reply capturado)
    if (settings.stopOnContactReply && exec.external_conversation_id && (exec.started_at || exec.created_at)) {
      const baseSince = exec.started_at || exec.created_at;
      const lastReplyIso = exec.context?.lastReply?.occurredAt;
      const sinceIso = lastReplyIso && new Date(lastReplyIso) > new Date(baseSince)
        ? lastReplyIso
        : baseSince;

      let replyQuery = (supabaseAdmin as any)
        .from("mensagens")
        .select("id")
        .eq("company_id", job.company_id)
        .eq("numero", exec.external_conversation_id)
        .eq("direcao", "entrada")
        .gt("created_at", sinceIso)
        .limit(1);

      if (exec.context?.trigger?.messageId) {
        replyQuery = replyQuery.neq("id", exec.context.trigger.messageId);
      }
      if (exec.context?.lastReply?.messageId) {
        replyQuery = replyQuery.neq("id", exec.context.lastReply.messageId);
      }
      const { data: newerReply } = await replyQuery.maybeSingle();
      if (newerReply?.id) {
        goalReason = "Objetivo cumplido: el contacto respondió (stopOnContactReply).";
      }
    }

    // B) stopOnStageIds: si el lead ya alcanzó una etapa de parada (ej. Ganado / Perdido / Agendado)
    if (!goalReason && Array.isArray(settings.stopOnStageIds) && settings.stopOnStageIds.length > 0) {
      const targetCardId = exec.card_id || exec.context?.card?.id || exec.context?.trigger?.cardId || null;
      if (targetCardId) {
        const { data: liveCard } = await (supabaseAdmin as any)
          .from("crm_cards")
          .select("stage_id")
          .eq("company_id", job.company_id)
          .eq("id", targetCardId)
          .maybeSingle();
        if (liveCard?.stage_id && settings.stopOnStageIds.includes(liveCard.stage_id)) {
          goalReason = `Objetivo cumplido: el lead alcanzó la etapa ${liveCard.stage_id} (stopOnStageIds).`;
        }
      }
    }

    if (goalReason) {
      await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: "succeeded",
          wake_at: null,
          error_code: "GOAL_MET",
          error_summary: goalReason,
          finished_at: new Date().toISOString(),
          current_node_id: node.id,
        })
        .eq("id", exec.id)
        .eq("company_id", job.company_id);

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "done", last_error: null })
        .eq("id", job.id)
        .eq("company_id", job.company_id);

      const convIdToRelease = exec.external_conversation_id;
      if (convIdToRelease) {
        await releaseWorkflowControl({
          companyId: job.company_id,
          externalConversationId: convIdToRelease,
          executionId: exec.id,
          instanceId: exec.source_instance_id,
        });
      }
      return true;
    }
  }

  const handler = getNodeDefinition(node.type, node.version);
  if (!handler) {
    await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "failed",
        wake_at: null,
        error_code: "HANDLER_NOT_REGISTERED",
        error_summary: `Manejador para el nodo "${node.type}" no está registrado`,
        finished_at: nowIso,
      })
      .eq("id", exec.id)
      .eq("company_id", job.company_id);

    await (supabaseAdmin as any)
      .from("automation_jobs")
      .update({ status: "dead", last_error: `Handler ${node.type} not found` })
      .eq("id", job.id)
      .eq("company_id", job.company_id);

    if (exec.external_conversation_id) {
      await releaseWorkflowControl({
        companyId: job.company_id,
        externalConversationId: exec.external_conversation_id,
        executionId: exec.id,
        instanceId: exec.source_instance_id,
      });
    }
    return true;
  }

  // 4. Ejecutar el nodo
  const startTime = Date.now();
  const execContext: AutomationExecutionContext = {
    companyId: job.company_id,
    executionId: exec.id,
    workflowId: exec.workflow_id,
    versionId: exec.workflow_version_id,
    nodeId: node.id,
    context: exec.context || {},
    subject: exec.subject_id ? { type: exec.subject_type || "lead", id: exec.subject_id } : undefined,
    sourceChannel: exec.source_channel as any,
    sourceInstanceId: exec.source_instance_id,
    externalConversationId: exec.external_conversation_id,
  };

  try {
    // A12: Verificar se este passo já foi executado e confirmado com sucesso anteriormente
    // (impede envio duplicado para WhatsApp/Meta caso ocorra falha de rede/banco posterior)
    const { data: priorStepRun } = await (supabaseAdmin as any)
      .from("automation_step_runs")
      .select("status, selected_port")
      .eq("execution_id", exec.id)
      .eq("node_id", node.id)
      .eq("status", "succeeded")
      .maybeSingle();

    let result: any;
    if (priorStepRun) {
      console.log(`[runOneAutomationJob] Passo "${node.id}" já executado anteriormente com sucesso; reutilizando transição.`);
      result = { kind: "next", port: priorStepRun.selected_port || "next" };
    } else {
      const parsedConfig = handler.configSchema.parse(node.config || {});
      result = await handler.execute(execContext, parsedConfig);
      const durationMs = Date.now() - startTime;

      // Registrar passo executado com verificação estrita de persistência (P1)
      const currentAttempt = Math.max(1, Number(job.attempts || 1));
      const { error: stepErr } = await (supabaseAdmin as any).from("automation_step_runs").insert({
        company_id: job.company_id,
        execution_id: exec.id,
        node_id: node.id,
        attempt: currentAttempt,
        status: result.kind === "wait" ? "waiting" : "succeeded",
        input_redacted: { configKeys: Object.keys(node.config || {}) },
        output_redacted: { outputKeys: Object.keys(result.output || {}) },
        selected_port: (result as any).port || null,
        started_at: nowIso,
        finished_at: new Date().toISOString(),
        duration_ms: durationMs,
      });

      if (stepErr) {
        console.error(`[runOneAutomationJob] Erro crítico ao persistir step_run para nó ${node.id}:`, stepErr);
        throw new Error(`Falha de persistência na trilha do passo (${node.id}): ${stepErr.message}`);
      }
    }

    if (result.kind === "finish") {
      const isFatal = Boolean((result.output as any)?.fatal || (result.output as any)?.permanent);
      const targetStatus = isFatal ? "failed" : "succeeded";
      const errorSummary = isFatal ? String((result.output as any)?.error || "Meta permanent error") : null;
      const errorCode = isFatal ? "META_PERMANENT_ERROR" : null;

      await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: targetStatus,
          wake_at: null,
          error_code: errorCode,
          error_summary: errorSummary,
          finished_at: new Date().toISOString(),
          current_node_id: node.id,
        })
        .eq("id", exec.id)
        .eq("company_id", job.company_id);

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({
          status: "done",
          last_error: isFatal ? errorSummary : null,
        })
        .eq("id", job.id)
        .eq("company_id", job.company_id);

      const convIdToRelease = execContext.externalConversationId || exec.external_conversation_id;
      if (convIdToRelease) {
        await releaseWorkflowControl({
          companyId: job.company_id,
          externalConversationId: convIdToRelease,
          executionId: exec.id,
          instanceId: exec.source_instance_id,
        });
      }
    } else if (result.kind === "wait") {
      const updatedContext = result.output
        ? { ...(execContext.context || {}), [node.id]: result.output }
        : execContext.context || {};

      await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: "waiting",
          wake_at: result.resumeAt,
          current_node_id: node.id,
          context: updatedContext,
        })
        .eq("id", exec.id);

      const isConversationalWait =
        node.type === "messaging.wait_for_reply" ||
        node.type === "messaging.send_interactive" ||
        node.type === "messaging.collect_input";
      const convIdToHold = execContext.externalConversationId || exec.external_conversation_id;

      if (isConversationalWait && convIdToHold && result.resumeAt) {
        const msUntilWake = new Date(result.resumeAt).getTime() - Date.now();
        const leaseMinutes = Math.min(
          Math.max(60, Math.ceil(msUntilWake / 60_000) + 5),
          60 * 24 * 7
        );
        await acquireWorkflowControl({
          companyId: job.company_id,
          externalConversationId: convIdToHold,
          executionId: exec.id,
          instanceId: exec.source_instance_id,
          leaseMinutes,
        }).catch((leaseErr: any) => {
          console.warn("[runOneAutomationJob] No se pudo extender lease de conversación:", leaseErr?.message || leaseErr);
        });
      }

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "done", lease_owner: null, lease_until: null })
        .eq("id", job.id)
        .eq("lease_owner", workerId);
    } else if (result.kind === "next") {
      const selectedPort = result.port || "next";
      const edge = graph?.edges.find(
        (e) => e.source === node.id && (e.sourcePort === selectedPort || (!result.port && e.sourcePort === "next"))
      );

      if (edge?.target) {
        const nextStepCount = currentStepCount + 1;
        // Chave estável e idempotente de transição (sem Date.now() aleatório)
        const jobKey = `job_${exec.id}_${node.id}_to_${edge.target}_s${nextStepCount}`;

        // Cálculo de retardo / jitter não bloqueante via automation_jobs (run_after)
        const targetNode = graph?.nodes?.find((n) => n.id === edge.target);
        let runAfterDate = new Date();
        if (targetNode?.type === "meta.reply_comment") {
          const cfg = (targetNode.config || {}) as any;
          let delaySec = Number(cfg.delaySeconds || 0);
          if (
            cfg.minDelaySeconds !== undefined &&
            cfg.maxDelaySeconds !== undefined &&
            Number(cfg.maxDelaySeconds) >= Number(cfg.minDelaySeconds)
          ) {
            const min = Math.max(0, Number(cfg.minDelaySeconds));
            const max = Math.min(300, Number(cfg.maxDelaySeconds));
            delaySec = Math.floor(Math.random() * (max - min + 1)) + min;
          } else if (delaySec === 0 && (cfg.minDelaySeconds !== undefined || cfg.maxDelaySeconds !== undefined)) {
            delaySec = Math.floor(Math.random() * (25 - 5 + 1)) + 5;
          }
          if (delaySec > 0) {
            runAfterDate = new Date(Date.now() + delaySec * 1000);
          }
        }

        // Actualizar current_node_id primero para que ningún worker concurrente descarte el siguiente job
        const { error: execAdvanceErr } = await (supabaseAdmin as any)
          .from("automation_executions")
          .update({
            current_node_id: edge.target,
            context: {
              ...(execContext.context || {}),
              stepCount: nextStepCount,
              ...(result.output ? { [node.id]: result.output } : {}),
            },
          })
          .eq("id", exec.id)
          .eq("company_id", job.company_id)
          .eq("status", "running")
          .eq("current_node_id", node.id);

        if (execAdvanceErr) {
          throw new Error(`Fallo al avanzar ejecución al siguiente nodo: ${execAdvanceErr.message}`);
        }

        // Encolar job siguiente
        const { error: jobErr } = await (supabaseAdmin as any).from("automation_jobs").insert({
          company_id: job.company_id,
          execution_id: exec.id,
          node_id: edge.target,
          status: "pending",
          run_after: runAfterDate.toISOString(),
          idempotency_key: jobKey,
        });

        if (jobErr && !jobErr.message?.includes("duplicate") && !jobErr.message?.includes("unique")) {
          // Revertir current_node_id para que el reintento del job actual pueda volver a encolar
          await (supabaseAdmin as any)
            .from("automation_executions")
            .update({ current_node_id: node.id, context: execContext.context || {} })
            .eq("id", exec.id)
            .eq("company_id", job.company_id)
            .eq("current_node_id", edge.target);
          console.error(`[runOneAutomationJob] Fallo al encolar job siguiente:`, jobErr.message);
          throw new Error(`Fallo al encolar job siguiente: ${jobErr.message}`);
        }
      } else {
        // Fin natural del flujo
        await (supabaseAdmin as any)
          .from("automation_executions")
          .update({
            status: "succeeded",
            wake_at: null,
            finished_at: new Date().toISOString(),
          })
          .eq("id", exec.id)
          .eq("company_id", job.company_id);

        const convIdToRelease = execContext.externalConversationId || exec.external_conversation_id;
        if (convIdToRelease) {
          await releaseWorkflowControl({
            companyId: job.company_id,
            externalConversationId: convIdToRelease,
            executionId: exec.id,
            instanceId: exec.source_instance_id,
          });
        }
      }

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "done", lease_owner: null, lease_until: null })
        .eq("id", job.id)
        .eq("lease_owner", workerId);
    }

    return true;
  } catch (err: any) {
    const durationMs = Date.now() - startTime;
    console.error(`[runOneAutomationJob] Error en nodo ${node.id}:`, err?.message);

    const errMsg = String(err?.message || err);
    const isOptOutSuppressed = errMsg.trim().startsWith("OPT_OUT_SUPPRESSED:");
    const isTerminalErr = isTerminalAutomationError(errMsg);

    const currentAttempt = Math.max(1, Number(job.attempts || 1));
    await (supabaseAdmin as any).from("automation_step_runs").insert({
      company_id: job.company_id,
      execution_id: exec.id,
      node_id: node.id,
      attempt: currentAttempt,
      status: "failed",
      error_code: isOptOutSuppressed
        ? "OPT_OUT_SUPPRESSED"
        : isTerminalErr
          ? "PERMANENT_ERROR"
          : "EXECUTION_ERROR",
      error_summary: errMsg.slice(0, 500),
      started_at: nowIso,
      finished_at: new Date().toISOString(),
      duration_ms: durationMs,
    });

    if (isTerminalErr || currentAttempt >= (job.max_attempts || 5)) {
      await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: isOptOutSuppressed ? "cancelled" : "failed",
          wake_at: null,
          error_code: isOptOutSuppressed
            ? "OPT_OUT_SUPPRESSED"
            : isTerminalErr
              ? "PERMANENT_ERROR"
              : "MAX_ATTEMPTS_EXCEEDED",
          error_summary: errMsg.slice(0, 500),
          finished_at: new Date().toISOString(),
        })
        .eq("id", exec.id)
        .eq("company_id", job.company_id);

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "dead", last_error: errMsg, lease_owner: null, lease_until: null })
        .eq("id", job.id)
        .eq("company_id", job.company_id)
        .eq("lease_owner", workerId);

      const convIdToRelease = execContext.externalConversationId || exec.external_conversation_id;
      if (convIdToRelease) {
        await releaseWorkflowControl({
          companyId: job.company_id,
          externalConversationId: convIdToRelease,
          executionId: exec.id,
          instanceId: exec.source_instance_id,
        });
      }
    } else {
      // Reintentar con backoff exponencial
      const delayMs = computeRetryBackoffSeconds(currentAttempt - 1) * 1000;
      const nextRunAfter = new Date(Date.now() + delayMs).toISOString();

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({
          status: "pending",
          run_after: nextRunAfter,
          last_error: String(err?.message || err),
          lease_owner: null,
          lease_until: null,
        })
        .eq("id", job.id)
        .eq("company_id", job.company_id)
        .eq("lease_owner", workerId);
    }

    return true;
  }
}

/**
 * Reanuda ejecuciones vencidas con CAS atómico.
 */
export async function resumeExpiredWaitingExecutions(limit = 20): Promise<number> {
  const nowIso = new Date().toISOString();

  const { data: waitingList } = await (supabaseAdmin as any)
    .from("automation_executions")
    .select("id, company_id, workflow_version_id, current_node_id, context, external_conversation_id, source_instance_id")
    .eq("status", "waiting")
    .lte("wake_at", nowIso)
    .limit(limit);

  if (!waitingList || waitingList.length === 0) return 0;

  let resumed = 0;
  for (const exec of waitingList) {
    try {
      const { data: ver } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("graph")
        .eq("id", exec.workflow_version_id)
        .eq("company_id", exec.company_id)
        .maybeSingle();

      const graph = ver?.graph as WorkflowGraph | undefined;
      const currentNode = graph?.nodes?.find((n) => n.id === exec.current_node_id);

      let targetPort = "next";
      if (
        currentNode?.type === "messaging.wait_for_reply" ||
        currentNode?.type === "messaging.send_interactive" ||
        currentNode?.type === "messaging.collect_input"
      ) {
        targetPort = "timeout";
      }

      const outEdge = graph?.edges?.find(
        (e) => e.source === exec.current_node_id && (e.sourcePort === targetPort || (!e.sourcePort && targetPort === "next"))
      );

      if (outEdge?.target) {
        const { data: woke, error: wakeErr } = await (supabaseAdmin as any)
          .rpc("automation_resume_waiting", {
            p_company_id: exec.company_id,
            p_execution_id: exec.id,
            p_expected_node: exec.current_node_id,
            p_target_node: outEdge.target,
            p_job_key: "job_" + exec.id + "_" + outEdge.target + "_wake_" + targetPort,
            p_context_patch: {},
            p_require_due: true,
          });
        if (wakeErr) throw wakeErr;
        if (woke) resumed++;
      } else {
        const { data: claimedEnd } = await (supabaseAdmin as any)
          .from("automation_executions")
          .update({
            status: "succeeded",
            wake_at: null,
            finished_at: nowIso,
          })
          .eq("id", exec.id)
          .eq("company_id", exec.company_id)
          .eq("status", "waiting")
          .lte("wake_at", nowIso)
          .select("id")
          .maybeSingle();

        if (!claimedEnd) continue;

        if (exec.external_conversation_id) {
          await releaseWorkflowControl({
            companyId: exec.company_id,
            externalConversationId: exec.external_conversation_id,
            executionId: exec.id,
            instanceId: exec.source_instance_id,
          });
        }
        resumed++;
      }
    } catch (err: any) {
      console.error("[resumeExpiredWaitingExecutions] Error en exec", exec.id, err?.message || err);
    }
  }

  return resumed;
}

export function isTerminalAutomationError(message: string): boolean {
  const normalized = String(message || "").trim();
  return normalized.startsWith("OPT_OUT_SUPPRESSED:") || normalized.startsWith("PERMANENT_ERROR:");
}

export function computeRetryBackoffSeconds(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(Number(attempt) || 0));
  return Math.min(300, Math.pow(2, safeAttempt) * 5);
}

/**
 * Reconcilia ejecuciones que quedaron en status "running" pero no tienen ningún trabajo pendiente o leased.
 */
export async function reconcileOrphanRunningExecutions(limit = 10): Promise<number> {
  const fiveMinAgoIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const { data: orphans } = await (supabaseAdmin as any)
    .from("automation_executions")
    .select("id, company_id, current_node_id, status, created_at, external_conversation_id, source_instance_id")
    .eq("status", "running")
    .lte("created_at", fiveMinAgoIso)
    .limit(limit);

  if (!orphans || orphans.length === 0) return 0;

  let reconciled = 0;
  for (const exec of orphans) {
    const { data: activeJobs } = await (supabaseAdmin as any)
      .from("automation_jobs")
      .select("id")
      .eq("execution_id", exec.id)
      .in("status", ["pending", "leased"])
      .limit(1);

    if (!activeJobs || activeJobs.length === 0) {
      // No tiene jobs vivos: marcar como needs_review con CAS y liberar el control de conversación para no secuestrar el chat
      const { data: claimedOrphan } = await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: "needs_review",
          error_code: "ORPHAN_RUNNING_EXECUTION",
          error_summary: "La ejecución quedó sin trabajos activos tras tiempo límite.",
          finished_at: new Date().toISOString(),
        })
        .eq("id", exec.id)
        .eq("company_id", exec.company_id)
        .eq("status", "running")
        .select("id")
        .maybeSingle();

      if (!claimedOrphan) continue;

      if (exec.external_conversation_id) {
        await releaseWorkflowControl({
          companyId: exec.company_id,
          externalConversationId: exec.external_conversation_id,
          executionId: exec.id,
          instanceId: exec.source_instance_id,
        }).catch(() => {});
      }
      reconciled++;
    }
  }

  return reconciled;
}

/**
 * Drena de forma síncrona (con presupuesto acotado para Cloudflare Workers)
 * los jobs inmediatamente ejecutables (run_after <= now()).
 * Nunca usa sleep/setTimeout; jobs con jitter o esperas futuras quedan para el cron.
 */
export async function drainImmediateAutomationJobs(params?: {
  workerId?: string;
  maxJobs?: number;
  maxTimeMs?: number;
}): Promise<number> {
  const workerId = params?.workerId || `hot_${Date.now()}`;
  const maxJobs = params?.maxJobs ?? 8;
  const maxTimeMs = params?.maxTimeMs ?? 3000;
  const startedAt = Date.now();
  let processed = 0;

  while (processed < maxJobs && Date.now() - startedAt < maxTimeMs) {
    const didWork = await runOneAutomationJob({ workerId, leaseSeconds: 60 });
    if (!didWork) break;
    processed++;
  }
  return processed;
}

/**
 * Cola justa multi-tenant (V22A): reclama jobs vía RPC `claim_automation_jobs_fair`
 * con un máximo de jobs simultáneos por empresa. Si la RPC aún no existe en BD,
 * hace fallback transparente al loop secuencial de `runOneAutomationJob`.
 */
export async function drainAutomationJobsFair(params?: {
  workerId?: string;
  maxJobs?: number;
  maxPerCompany?: number;
  leaseSeconds?: number;
  maxTimeMs?: number;
}): Promise<number> {
  const workerId = params?.workerId || `fair_${Date.now()}`;
  const maxJobs = params?.maxJobs ?? 20;
  const maxPerCompany = params?.maxPerCompany ?? 3;
  const leaseSeconds = params?.leaseSeconds ?? 60;
  const maxTimeMs = params?.maxTimeMs ?? 7000;
  const startedAt = Date.now();

  const { data: claimedJobs, error } = await (supabaseAdmin as any).rpc(
    "claim_automation_jobs_fair",
    {
      p_worker: workerId,
      p_limit: maxJobs,
      p_max_per_company: maxPerCompany,
      p_lease_seconds: leaseSeconds,
    }
  );

  if (error || !Array.isArray(claimedJobs)) {
    // Fallback transparente antes de aplicar SQL #42 en VPS
    let processed = 0;
    while (processed < maxJobs && Date.now() - startedAt < maxTimeMs) {
      const didWork = await runOneAutomationJob({ workerId, leaseSeconds });
      if (!didWork) break;
      processed++;
    }
    return processed;
  }

  let processed = 0;
  const nowIso = new Date().toISOString();
  let stoppedAtIdx = claimedJobs.length;
  for (let i = 0; i < claimedJobs.length; i++) {
    if (Date.now() - startedAt >= maxTimeMs) {
      stoppedAtIdx = i;
      break;
    }
    const didWork = await executeClaimedAutomationJob(claimedJobs[i], workerId, nowIso);
    if (didWork) processed++;
  }
  if (stoppedAtIdx < claimedJobs.length) {
    const remainingIds = claimedJobs
      .slice(stoppedAtIdx)
      .map((j: any) => j?.id)
      .filter(Boolean);
    if (remainingIds.length > 0) {
      try {
        const { error: relErr } = await (supabaseAdmin as any)
          .from("automation_jobs")
          .update({ status: "pending", lease_owner: null, lease_until: null })
          .in("id", remainingIds)
          .eq("status", "leased")
          .eq("lease_owner", workerId);
        if (relErr) {
          console.warn("[drainAutomationJobsFair] Error SQL al liberar jobs sobrantes:", relErr.message || relErr);
        }
      } catch (relErr: any) {
        console.warn("[drainAutomationJobsFair] No se pudieron liberar jobs sobrantes:", relErr?.message || relErr);
      }
    }
  }
  return processed;
}

