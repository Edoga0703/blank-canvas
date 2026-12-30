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
  let parsed = parseAiOutput(rawOutput, stages);
  let toolsExecuted: any[] = [];
  const startedAtMs = Number(meta.startedAtMs || Date.now());

  // Simulación real de herramientas (SOLO read_only; nunca altera tarjetas ni envía mensajes reales)
  if (
    meta.executeTools === true &&
    claimed.agent_id &&
    (parsed.toolCall?.nombre || (Array.isArray(parsed.toolCalls) && parsed.toolCalls.length > 0))
  ) {
    try {
      const [{ listVerifiedToolsForAgent }, { runAgentToolFollowUpLoop }, { lovableAiChat }] = await Promise.all([
        import("./agent-tools.server"),
        import("./agent-tools-loop.server"),
        import("./lovable-ai.server"),
      ]);
      const verifiedTools = await listVerifiedToolsForAgent(supabaseAdmin, claimed.company_id, claimed.agent_id);
      const simPhone = meta.simulatedPhone ? String(meta.simulatedPhone) : "";
      const inputMessages = Array.isArray(input.messages) ? input.messages : [];
      const historyMsgs = inputMessages
        .slice(1, Math.max(1, inputMessages.length - 1))
        .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .map((m: any) => ({ role: m.role as "user" | "assistant", content: m.content }));

      const loopRes = await runAgentToolFollowUpLoop({
        admin: supabaseAdmin,
        companyId: claimed.company_id,
        agentId: claimed.agent_id,
        verifiedTools,
        stages,
        initialResponse: rawOutput,
        initialParsed: parsed,
        systemPrompt: String(meta.systemPrompt || ""),
        history: historyMsgs,
        incomingText: String(meta.inboundText || ""),
        toolContext: {
          phone: simPhone,
          numero: simPhone,
          sender_id: simPhone || "playground",
          cardId: meta.simulatedCardId || null,
          companyId: claimed.company_id,
          channel: meta.simulatedChannel || "whatsapp",
          name: meta.simulatedName || null,
        },
        simulationMode: true,
        maxRounds: 3,
        callFollowUpLlm: (msgs) =>
          lovableAiChat(msgs, {
            provider: String(meta.actualProvider || input.provider || "capigpu"),
            model: String(meta.actualModel || input.model || "Qwen/Qwen3-VL-4B-Thinking-FP8"),
            jsonMode: true,
            maxTokens: 8192,
            telemetry: {
              companyId: claimed.company_id,
              userId: claimed.user_id || null,
              agentId: claimed.agent_id || null,
              feature: "agent_playground_tool_followup",
              priority: 1,
            },
          }),
      });
      parsed = loopRes.parsed;
      toolsExecuted = loopRes.toolsExecuted;
    } catch (simToolErr: any) {
      toolsExecuted = [
        {
          name: parsed.toolCall?.nombre || "tool_loop",
          ok: false,
          status: 500,
          latencyMs: 0,
          args: parsed.toolCall?.argumentos || {},
          round: 1,
          preview: String(simToolErr?.message || "simulation_tool_error").slice(0, 200),
        },
      ];
    }
  }

  const latencyMs = Math.max(
    0,
    (meta.executeTools === true && toolsExecuted.length > 0 ? Date.now() : (claimed.completed_at ? new Date(claimed.completed_at).getTime() : Date.now())) - startedAtMs,
  );

  if (meta.executeTools === true || meta.simulatedPhone) {
    try {
      await (supabaseAdmin as any).from("audit_log").insert({
        company_id: claimed.company_id,
        acao: "agent_simulation_test",
        detalhes: {
          simulation: true,
          agent_id: claimed.agent_id,
          simulated_phone: meta.simulatedPhone || null,
          execute_tools: Boolean(meta.executeTools),
          tools_executed: toolsExecuted.map((t) => ({ name: t.name, ok: t.ok, status: t.status, latencyMs: t.latencyMs })),
          inbound_text: String(meta.inboundText || "").slice(0, 300),
          created_at: nowIso,
        },
      });
    } catch {
      // best-effort
    }
  }

  if (parsed.sugestao) {
    try {
      await (supabaseAdmin as any).from("audit_log").insert({
        company_id: claimed.company_id,
        acao: "ai_prompt_suggestion",
        detalhes: {
          numero: meta.simulatedPhone || "Playground Test",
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
      proposedToolCalls: parsed.toolCalls ?? [],
      toolsExecuted,
      simulatedPhone: meta.simulatedPhone || null,
      simulationMode: Boolean(meta.executeTools || meta.simulatedPhone),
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
