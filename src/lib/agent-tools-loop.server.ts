import { parseAiOutput, type StageBrief } from "./ai-prompt";
import { executeVerifiedTool, type AgentToolRecord } from "./agent-tools.server";

export interface ParsedToolCallItem {
  nombre: string;
  argumentos: Record<string, any>;
}

export interface ExecutedToolTrace {
  name: string;
  ok: boolean;
  status: number | string | null;
  latencyMs: number;
  args: Record<string, any>;
  requiresApproval?: boolean;
  requiresConfirmation?: boolean;
  blockedInSimulation?: boolean;
  guardTriggered?: "bs_rate_required" | "empty_reply_guard";
  round: number;
  preview?: string | null;
}

export interface ReadOnlySimulationCardContext {
  found: boolean;
  cardId: string | null;
  nome: string | null;
  numero: string | null;
  estagioAtual: string | null;
  canal: string | null;
  clientMemory: Record<string, any> | null;
  activeTask: Record<string, any> | null;
  resumoContato: string | null;
}

export function normalizeSimulatedPhone(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 16) return "";
  return `+${digits}`;
}

export async function loadReadOnlySimulationContext(
  admin: any,
  companyId: string,
  rawPhone?: string | null,
): Promise<ReadOnlySimulationCardContext> {
  const normalized = normalizeSimulatedPhone(rawPhone);
  const digits = normalized.replace(/\D/g, "");
  const empty: ReadOnlySimulationCardContext = {
    found: false,
    cardId: null,
    nome: null,
    numero: normalized || null,
    estagioAtual: null,
    canal: null,
    clientMemory: null,
    activeTask: null,
    resumoContato: null,
  };
  if (!companyId || !digits) return empty;

  try {
    const tail = digits.slice(-10);
    const { data: rows } = await admin
      .from("crm_cards")
      .select("id, nome, numero, stage_id, canal_chat, observacao, client_memory, active_task")
      .eq("company_id", companyId)
      .or(`numero.eq.${digits},numero.eq.+${digits},numero.ilike.%${tail}`)
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .limit(1);

    const card = Array.isArray(rows) ? rows[0] : null;
    if (!card) return empty;

    let stageName: string | null = null;
    if (card.stage_id) {
      const { data: st } = await admin
        .from("crm_stage")
        .select("nome")
        .eq("id", card.stage_id)
        .maybeSingle();
      stageName = st?.nome ?? null;
    }

    const mem =
      card.client_memory && typeof card.client_memory === "object" && !Array.isArray(card.client_memory)
        ? (card.client_memory as Record<string, any>)
        : null;
    const task =
      card.active_task && typeof card.active_task === "object" && !Array.isArray(card.active_task)
        ? (card.active_task as Record<string, any>)
        : null;

    return {
      found: true,
      cardId: card.id ?? null,
      nome: card.nome ?? null,
      numero: normalized || card.numero || null,
      estagioAtual: stageName,
      canal: card.canal_chat ?? null,
      clientMemory: mem && Object.keys(mem).length > 0 ? mem : null,
      activeTask: task && Object.keys(task).length > 0 ? task : null,
      resumoContato: card.observacao ? String(card.observacao).slice(0, 400) : null,
    };
  } catch (err: any) {
    console.warn("[agent-tools-loop] loadReadOnlySimulationContext error:", err?.message);
    return empty;
  }
}

function summarizeToolData(data: any): string | null {
  if (data === null || data === undefined) return null;
  try {
    const raw = typeof data === "string" ? data : JSON.stringify(data);
    return raw.slice(0, 320);
  } catch {
    return null;
  }
}

export function isIntentionalSilenceCandidate(rawText?: string | null): boolean {
  const txt = String(rawText || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!txt) return true;
  if (/^\[?\s*(sticker|audio vacio|imagen sin texto)\s*\]?$/.test(txt)) return true;
  if (/(mensagem apagada|mensaje eliminado|este mensaje fue eliminado)/i.test(txt)) return true;
  if (/(doxeo|doxxing)/i.test(txt)) return true;
  if (txt.includes("?")) return false;
  // Pure thanks / closing acknowledgments (no question, short)
  const stripped = txt.replace(/[!.,;:\u00a1\u00bf]+/g, " ").replace(/\s+/g, " ").trim();
  const pureClosing = /^(?:muchas |mil )?(?:gracias|ok|okay|oka|okey|vale|listo|perfecto|dale|genial|excelente|bien|bueno|entendido|esta bien|todo bien)(?:\s+(?:gracias|muchas gracias|oka|ok|vale|listo|perfecto|entendido|amigo|pana|por todo))*$/;
  return pureClosing.test(stripped);
}

function findLiveRateTool(verifiedTools: AgentToolRecord[]): AgentToolRecord | null {
  const byName = verifiedTools.find(
    (t) => t.kind === "http" && /tasa_usdt|criptoya|usdt_rate/i.test(t.name),
  );
  if (byName) return byName;
  return (
    verifiedTools.find(
      (t) =>
        t.kind === "http" &&
        Boolean((t.input_schema as any)?.properties?.amount_usd || (t.input_schema as any)?.properties?.usd),
    ) || null
  );
}

function extractToolCallsFromList(parsed: ReturnType<typeof parseAiOutput>): ParsedToolCallItem[] {
  const list = Array.isArray((parsed as any).toolCalls)
    ? ((parsed as any).toolCalls as ParsedToolCallItem[])
    : parsed.toolCall?.nombre
      ? [parsed.toolCall]
      : [];
  const seen = new Set<string>();
  const out: ParsedToolCallItem[] = [];
  for (const item of list) {
    if (!item?.nombre) continue;
    const key = `${item.nombre}::${JSON.stringify(item.argumentos || {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ nombre: item.nombre, argumentos: item.argumentos || {} });
    if (out.length >= 3) break;
  }
  return out;
}

export async function runAgentToolFollowUpLoop(params: {
  admin: any;
  companyId: string;
  agentId: string;
  verifiedTools: AgentToolRecord[];
  stages?: StageBrief[];
  initialResponse: string;
  initialParsed: ReturnType<typeof parseAiOutput>;
  systemPrompt: string;
  history: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  incomingText: string;
  toolContext: Record<string, any>;
  simulationMode?: boolean;
  maxRounds?: number;
  callFollowUpLlm: (
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  ) => Promise<string>;
}): Promise<{
  finalResponse: string;
  parsed: ReturnType<typeof parseAiOutput>;
  toolsExecuted: ExecutedToolTrace[];
  pendingOwnerToolApproval: Record<string, any> | null;
}> {
  const {
    admin,
    companyId,
    agentId,
    verifiedTools,
    stages,
    systemPrompt,
    history,
    incomingText,
    toolContext,
    simulationMode = false,
    maxRounds = 2,
    callFollowUpLlm,
  } = params;

  let finalResponse = params.initialResponse;
  let parsed = params.initialParsed;
  const toolsExecuted: ExecutedToolTrace[] = [];
  let pendingOwnerToolApproval: Record<string, any> | null = null;
  let usedBsRateGuard = false;
  let usedEmptyReplyGuard = false;
  const liveRateTool = findLiveRateTool(verifiedTools);
  const calledToolNames = new Set<string>();

  const conversationMsgs: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: incomingText },
  ];

  const safeMaxRounds = Math.max(1, Math.min(3, maxRounds));

  const executeBatchAndFollowUp = async (
    requested: ParsedToolCallItem[],
    round: number,
    isLastRound: boolean,
  ): Promise<boolean> => {
    const payloadItems: Array<Record<string, any>> = [];
    let executedAnyReal = false;

    const batchResults = await Promise.all(
      requested.map(async (reqItem) => {
        const matchedTool = verifiedTools.find(
          (t) => t.name === reqItem.nombre && t.kind === "http",
        );
        if (!matchedTool) {
          const trace: ExecutedToolTrace = {
            name: reqItem.nombre,
            ok: false,
            status: 404,
            latencyMs: 0,
            args: reqItem.argumentos || {},
            round,
            preview: "Herramienta no encontrada o no verificada.",
          };
          return {
            trace,
            payload: { tool: reqItem.nombre, ok: false, status: 404, error: "tool_not_found" },
            ranReal: false,
          };
        }

        if (matchedTool.permission_level === "write_require_owner_approval") {
          const trace: ExecutedToolTrace = {
            name: matchedTool.name,
            ok: false,
            status: "awaiting_owner_approval",
            latencyMs: 0,
            args: reqItem.argumentos || {},
            requiresApproval: true,
            blockedInSimulation: simulationMode,
            round,
            preview: simulationMode
              ? "Bloqueada en simulación (requiere aprobación del dueño)."
              : "Esperando aprobación del dueño.",
          };
          if (!pendingOwnerToolApproval) {
            pendingOwnerToolApproval = {
              tipo: "tool_approval",
              estado: "awaiting_owner_approval",
              tool: matchedTool.name,
              args: reqItem.argumentos || {},
              updated_at: new Date().toISOString(),
            };
          }
          return {
            trace,
            payload: {
              tool: matchedTool.name,
              ok: false,
              requiresApproval: true,
              reason: "owner_approval_required",
            },
            ranReal: false,
          };
        }

        if (simulationMode && matchedTool.permission_level !== "read_only") {
          const trace: ExecutedToolTrace = {
            name: matchedTool.name,
            ok: false,
            status: "blocked_in_simulation",
            latencyMs: 0,
            args: reqItem.argumentos || {},
            blockedInSimulation: true,
            round,
            preview: `Bloqueada en simulación (permiso: ${matchedTool.permission_level}).`,
          };
          return {
            trace,
            payload: {
              tool: matchedTool.name,
              ok: false,
              reason: "blocked_in_simulation_read_only",
            },
            ranReal: false,
          };
        }

        try {
          const toolRes = await executeVerifiedTool(admin, {
            companyId,
            agentId,
            toolName: matchedTool.name,
            args: reqItem.argumentos || {},
            context: toolContext,
          });
          if (toolRes.ok) calledToolNames.add(matchedTool.name);
          const trace: ExecutedToolTrace = {
            name: matchedTool.name,
            ok: toolRes.ok,
            status: toolRes.status ?? (toolRes.requiresConfirmation ? 409 : null),
            latencyMs: toolRes.latencyMs ?? 0,
            args: reqItem.argumentos || {},
            requiresConfirmation: Boolean(toolRes.requiresConfirmation),
            round,
            preview: summarizeToolData(toolRes.data ?? toolRes.error ?? toolRes.reason),
          };
          return {
            trace,
            payload: {
              tool: matchedTool.name,
              ok: toolRes.ok,
              status: toolRes.status ?? null,
              requiresConfirmation: Boolean(toolRes.requiresConfirmation),
              reason: toolRes.reason ?? null,
              data: toolRes.data ?? null,
              error: toolRes.error ?? null,
            },
            ranReal: true,
          };
        } catch (toolErr: any) {
          const trace: ExecutedToolTrace = {
            name: matchedTool.name,
            ok: false,
            status: 500,
            latencyMs: 0,
            args: reqItem.argumentos || {},
            round,
            preview: String(toolErr?.message || "tool_execution_error").slice(0, 200),
          };
          return {
            trace,
            payload: {
              tool: matchedTool.name,
              ok: false,
              status: 500,
              error: String(toolErr?.message || "tool_execution_error").slice(0, 200),
            },
            ranReal: true,
          };
        }
      }),
    );

    for (const item of batchResults) {
      toolsExecuted.push(item.trace);
      payloadItems.push(item.payload);
      if (item.ranReal) executedAnyReal = true;
    }

    if (!executedAnyReal) return false;

    const safeToolPayload = (
      payloadItems.length === 1 ? JSON.stringify(payloadItems[0]) : JSON.stringify(payloadItems)
    ).slice(0, 5600);
    const toolLabel =
      payloadItems.length === 1
        ? `Resultado real de la herramienta "${payloadItems[0].tool}": ${safeToolPayload}`
        : `Resultados reales de las herramientas ejecutadas en paralelo: ${safeToolPayload}`;

    conversationMsgs.push({ role: "assistant", content: finalResponse });
    conversationMsgs.push({
      role: "user",
      content: `${toolLabel}\n\nRedacta ahora la respuesta final para el cliente usando exactamente el mismo protocolo JSON canónico${
        isLastRound ? ' (con "usar_herramienta": null)' : " (si aún falta una herramienta distinta obligatoria puedes pedirla, de lo contrario usa \"usar_herramienta\": null)"
      }. Nunca reveles credenciales, contraseñas ni URLs internas.`,
    });

    const followUpResponse = await callFollowUpLlm(conversationMsgs);
    if (!followUpResponse) return false;

    const nextParsed = parseAiOutput(followUpResponse, stages);
    const hasNextTools = extractToolCallsFromList(nextParsed).length > 0 && !isLastRound;
    if (nextParsed.parts.length > 0 || nextParsed.handoff || hasNextTools) {
      finalResponse = followUpResponse;
      parsed = {
        ...nextParsed,
        stage: nextParsed.stage ?? parsed.stage,
        intent: nextParsed.intent ?? parsed.intent,
        qualified: nextParsed.qualified || parsed.qualified,
        handoff: nextParsed.handoff || parsed.handoff,
        webhookSaliente: nextParsed.webhookSaliente ?? parsed.webhookSaliente,
        clientMemoryUpdate: nextParsed.clientMemoryUpdate ?? parsed.clientMemoryUpdate,
        activeTaskUpdate: nextParsed.activeTaskUpdate ?? parsed.activeTaskUpdate,
      };
      return true;
    }
    return false;
  };

  for (let round = 1; round <= safeMaxRounds; round++) {
    const requested = extractToolCallsFromList(parsed);
    if (requested.length === 0) break;
    const progressed = await executeBatchAndFollowUp(requested, round, round === safeMaxRounds);
    if (!progressed) break;
  }

  // GUARDIA 1: Anti-silencio accidental (mensajes: [] sin handoff ni tool en una pregunta real)
  if (
    !usedEmptyReplyGuard &&
    parsed.parts.length === 0 &&
    !parsed.handoff &&
    extractToolCallsFromList(parsed).length === 0 &&
    !isIntentionalSilenceCandidate(incomingText)
  ) {
    usedEmptyReplyGuard = true;
    toolsExecuted.push({
      name: "empty_reply_guard",
      ok: true,
      status: "guard_retry",
      latencyMs: 0,
      args: {},
      guardTriggered: "empty_reply_guard",
      round: safeMaxRounds + 1,
      preview: "Respuesta vacía inesperada en pregunta real; disparado reintento correctivo.",
    });
    const retryMsgs = [
      ...conversationMsgs,
      { role: "assistant" as const, content: finalResponse },
      {
        role: "user" as const,
        content:
          "No puedes devolver mensajes vacío para esta solicitud real del cliente. " +
          "Si pide un código OTP llama a la herramienta de OTP correspondiente; si pregunta por sus cuentas/datos llama a la herramienta de consulta; " +
          "si pregunta precio llama a la herramienta de tasa; de lo contrario responde al cliente en español usando el mismo JSON canónico.",
      },
    ];
    const retryRaw = await callFollowUpLlm(retryMsgs);
    if (retryRaw) {
      const retryParsed = parseAiOutput(retryRaw, stages);
      const retryTools = extractToolCallsFromList(retryParsed);
      if (retryTools.length > 0) {
        finalResponse = retryRaw;
        parsed = retryParsed;
        await executeBatchAndFollowUp(retryTools, safeMaxRounds + 1, true);
      } else if (retryParsed.parts.length > 0 || retryParsed.handoff) {
        finalResponse = retryRaw;
        parsed = { ...retryParsed, stage: retryParsed.stage ?? parsed.stage };
      }
    }
  }

  // GUARDIA 2: Anti-precio-inventado en Bs (si cotizó en Bs sin haber llamado la tool de tasa en vivo)
  const replyTextAfter = parsed.parts.join(" ");
  const quotedBsAmount = /\b\d[\d.,]*\s*Bs\b/i.test(replyTextAfter);
  const historyAlreadyQuotedBs = history.some(
    (m) => m.role === "assistant" && /\b\d[\d.,]*\s*Bs\b/i.test(m.content),
  );
  if (
    !usedBsRateGuard &&
    liveRateTool &&
    quotedBsAmount &&
    !calledToolNames.has(liveRateTool.name) &&
    !historyAlreadyQuotedBs
  ) {
    usedBsRateGuard = true;
    toolsExecuted.push({
      name: "bs_rate_required",
      ok: true,
      status: "guard_retry",
      latencyMs: 0,
      args: { tool: liveRateTool.name },
      guardTriggered: "bs_rate_required",
      round: safeMaxRounds + 2,
      preview: `Precio en Bs detectado sin llamar ${liveRateTool.name}; forzado recálculo exacto.`,
    });
    const fixMsgs = [
      ...conversationMsgs,
      { role: "assistant" as const, content: finalResponse },
      {
        role: "user" as const,
        content:
          `PROHIBIDO responder un monto en Bs sin haber consultado antes "${liveRateTool.name}" en este turno. ` +
          `Invoca AHORA MISMO {"usar_herramienta":{"nombre":"${liveRateTool.name}","argumentos":{"amount_usd":<total_en_usd_del_producto_o_combo>}}} con "respuesta_cliente.mensajes": [].`,
      },
    ];
    const fixRaw = await callFollowUpLlm(fixMsgs);
    if (fixRaw) {
      const fixParsed = parseAiOutput(fixRaw, stages);
      const fixTools = extractToolCallsFromList(fixParsed);
      if (fixTools.length > 0) {
        finalResponse = fixRaw;
        parsed = fixParsed;
        await executeBatchAndFollowUp(fixTools, safeMaxRounds + 2, true);
      }
    }
  }

  return {
    finalResponse,
    parsed,
    toolsExecuted,
    pendingOwnerToolApproval,
  };
}
