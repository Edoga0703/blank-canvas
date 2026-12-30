// src/lib/agent-async-jobs.server.ts
// Finalización idempotente (lock atómico finalized_at IS NULL) para agent_async_jobs.

export async function finalizeAgentAsyncJob(jobId: string): Promise<{
  ok: boolean;
  status: string;
  alreadyFinalized?: boolean;
  result?: any;
  error?: string | null;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: current } = await (supabaseAdmin as any)
    .from("agent_async_jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();

  if (!current) {
    return { ok: false, status: "not_found", error: "Job no encontrado." };
  }

  if (current.status === "failed") {
    return {
      ok: false,
      status: "failed",
      error: current.error_message || "No se pudo obtener respuesta de la IA.",
    };
  }

  if (current.status !== "completed") {
    return { ok: true, status: current.status };
  }

  if (current.result_json) {
    return { ok: true, status: "completed", alreadyFinalized: true, result: current.result_json };
  }

  // Lock atómico: exactamente un caller (hook del worker o polling) finaliza el turno.
  const nowIso = new Date().toISOString();
  const { data: claimed } = await (supabaseAdmin as any)
    .from("agent_async_jobs")
    .update({ finalized_at: nowIso, updated_at: nowIso })
    .eq("id", jobId)
    .eq("status", "completed")
    .is("finalized_at", null)
    .select("*")
    .maybeSingle();

  if (!claimed) {
    // Otro caller ya adquirió el lock; devolver el estado más reciente.
    const { data: refreshed } = await (supabaseAdmin as any)
      .from("agent_async_jobs")
      .select("status, result_json, error_message")
      .eq("id", jobId)
      .maybeSingle();
    return {
      ok: refreshed?.status === "completed",
      status: refreshed?.status || "completed",
      alreadyFinalized: true,
      result: refreshed?.result_json ?? null,
      error: refreshed?.error_message ?? null,
    };
  }

  try {
  const rawOutput = String(claimed.raw_output || "");
  const input = (claimed.input_json || {}) as Record<string, any>;
  const meta = (input.meta || {}) as Record<string, any>;

  if (claimed.kind === "agent_copilot") {
    const {
      parseCopilotOutput,
      redactCopilotSecretsInText,
      sanitizeCopilotProposalsForStorage,
    } = await import("./agent-copilot.server");

    const parsed = parseCopilotOutput(rawOutput);
    const sessionId = meta.sessionId ? String(meta.sessionId) : null;
    const currentTitle = meta.currentTitle ? String(meta.currentTitle) : null;
    const latestUserContent = typeof meta.latestUserContent === "string" ? meta.latestUserContent : null;
    const extractedAttachments = Array.isArray(meta.extractedAttachments) ? meta.extractedAttachments : [];

    let userMessageId: string | null = null;
    let assistantMessageId: string | null = null;

    if (sessionId) {
      if (latestUserContent !== null) {
        try {
          const baseUserText = redactCopilotSecretsInText(latestUserContent);
          const persistedRefs = extractedAttachments
            .map((att: any) =>
              att?.text ? `[Archivo: ${att.fileName}]\n${att.text}` : `[Archivo: ${att?.fileName || "adjunto"}]`,
            )
            .join("\n\n");
          const safeUserText = persistedRefs ? `${baseUserText}\n\n${persistedRefs}` : baseUserText;

          const { data: insUser } = await (supabaseAdmin as any)
            .from("agent_copilot_messages")
            .insert({
              session_id: sessionId,
              company_id: claimed.company_id,
              role: "user",
              content: safeUserText,
              proposals: [],
            })
            .select("id")
            .single();
          userMessageId = insUser?.id ?? null;
        } catch {
          // best-effort
        }
      }

      try {
        const safeReply = redactCopilotSecretsInText(parsed.reply);
        const safeProposals = sanitizeCopilotProposalsForStorage(parsed.proposals);
        const { data: insAsst } = await (supabaseAdmin as any)
          .from("agent_copilot_messages")
          .insert({
            session_id: sessionId,
            company_id: claimed.company_id,
            role: "assistant",
            content: safeReply,
            proposals: safeProposals,
          })
          .select("id")
          .single();
        assistantMessageId = insAsst?.id ?? null;
      } catch {
        // best-effort
      }

      try {
        const sessionUpdate: Record<string, any> = { updated_at: nowIso };
        if ((!currentTitle || currentTitle === "Nueva sesión") && latestUserContent) {
          const derivedTitle = redactCopilotSecretsInText(latestUserContent)
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 72);
          if (derivedTitle) sessionUpdate.title = derivedTitle;
        }
        await (supabaseAdmin as any)
          .from("agent_copilot_sessions")
          .update(sessionUpdate)
          .eq("id", sessionId)
          .eq("company_id", claimed.company_id);
      } catch {
        // best-effort
      }
    }

    const resultJson = {
      sessionId: sessionId || undefined,
      userMessageId,
      assistantMessageId,
      reply: parsed.reply,
      proposals: parsed.proposals,
    };

    await (supabaseAdmin as any)
      .from("agent_async_jobs")
      .update({ result_json: resultJson, updated_at: new Date().toISOString() })
      .eq("id", jobId);

    return { ok: true, status: "completed", result: resultJson };
  }

  // kind === "agent_playground"
  const { parseAiOutput } = await import("./ai-prompt");
  const stages = Array.isArray(meta.stages) ? meta.stages : [];
  const parsed = parseAiOutput(rawOutput, stages);
  const startedAtMs = Number(meta.startedAtMs || Date.now());
  const latencyMs = Math.max(
    0,
    (claimed.completed_at ? new Date(claimed.completed_at).getTime() : Date.now()) - startedAtMs,
  );

  if (parsed.sugestao) {
    try {
      await (supabaseAdmin as any).from("audit_log").insert({
        company_id: claimed.company_id,
        acao: "ai_prompt_suggestion",
        detalhes: {
          numero: "Playground Test",
          inbound_text: String(meta.inboundText || "").slice(0, 500),
          previous_reply: parsed.parts.join("\n\n").slice(0, 500),
          history: Array.isArray(meta.historyTail) ? meta.historyTail : [],
          intent: parsed.intent || "NEUTRA",
          duda: parsed.sugestao.duda,
          regra_sugerida: parsed.sugestao.regra,
          status: "pending",
          created_at: nowIso,
        },
      });
    } catch {
      // best-effort
    }
  }

  const resultJson = {
    ok: true as const,
    reply: parsed.parts.join("\n\n"),
    parts: parsed.parts,
    stage: parsed.stage,
    sugestao: parsed.sugestao,
    system: meta.systemPrompt || "",
    xray: {
      ...(meta.xrayBase || {}),
      provider: meta.actualProvider || meta.xrayBase?.provider || input.provider || "unknown",
      model: meta.actualModel || meta.xrayBase?.model || input.model || "unknown",
      latencyMs,
      proposedToolCall: parsed.toolCall ?? null,
      proposedMemoryUpdate: parsed.clientMemoryUpdate ?? null,
      proposedActiveTask: parsed.activeTaskUpdate ?? null,
    },
  };

  await (supabaseAdmin as any)
    .from("agent_async_jobs")
    .update({ result_json: resultJson, updated_at: new Date().toISOString() })
    .eq("id", jobId);

  return { ok: true, status: "completed", result: resultJson };
  } catch (err: any) {
    const errMsg = String(err?.message || "Error inesperado al finalizar el job de IA.").slice(0, 400);
    await (supabaseAdmin as any)
      .from("agent_async_jobs")
      .update({
        status: "failed",
        error_message: errMsg,
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    return { ok: false, status: "failed", error: errMsg };
  }
}
