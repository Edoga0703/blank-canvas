import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { lovableAiChat } from "@/lib/lovable-ai.server";
import { mergeAgentDraftOverlay, resolveEffectiveAgentRow } from "@/lib/agent-versions.server";

export type ChatTrainingMode = "won" | "human_intervention" | "recent";

export interface ChatTrainingSampleCard {
  id: string;
  numero: string;
  nome: string | null;
  owner_id: string | null;
  stage_id: string | null;
  ultima_em: string | null;
}

export interface ChatTrainingBatchOutput {
  analyzedCount: number;
  skippedCount: number;
  greetingsAndTone: string[];
  missingInfoHabits: string[];
  patterns: Array<{ when: string; action: string; evidence: string }>;
  faqItems: Array<{ question: string; answer: string }>;
  fewShotCandidates: Array<{ cliente: string; agente: string; reason: string }>;
}

export interface ChatTrainingProposal {
  id: string;
  kind: "few_shot" | "rule" | "faq" | "playbook" | "style";
  title: string;
  description: string;
  payload: Record<string, any>;
}

export interface ChatTrainingSynthesis {
  summary: string;
  greetingsInsight: string;
  habitsInsight: string;
  proposals: ChatTrainingProposal[];
}

function parseJsonSafe<T = any>(raw: string): T | null {
  const txt = String(raw || "").trim();
  if (!txt) return null;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

export async function fetchChatTrainingSample(params: {
  companyId: string;
  mode: ChatTrainingMode;
  stageId?: string | null;
  ownerId?: string | null;
  days?: number;
  limit?: number;
}): Promise<ChatTrainingSampleCard[]> {
  const limit = Math.max(5, Math.min(80, Number(params.limit) || 30));
  const days = Math.max(1, Math.min(180, Number(params.days) || 30));
  const cutoffIso = new Date(Date.now() - days * 86400000).toISOString();

  let targetStageIds: string[] | null = null;
  if (params.stageId) {
    targetStageIds = [params.stageId];
  } else if (params.mode === "won") {
    const { data: wonStages } = await (supabaseAdmin as any)
      .from("crm_stage")
      .select("id")
      .eq("company_id", params.companyId)
      .eq("tipo", "ganho");
    const ids = ((wonStages ?? []) as any[]).map((s) => s.id).filter(Boolean);
    if (ids.length > 0) targetStageIds = ids;
  }

  let q = (supabaseAdmin as any)
    .from("crm_cards")
    .select("id, numero, nome, owner_id, stage_id, ultima_em")
    .eq("company_id", params.companyId)
    .not("numero", "ilike", "%@g.us%")
    .gte("ultima_em", cutoffIso)
    .or("tipo_contato.is.null,tipo_contato.neq.interno");

  if (targetStageIds && targetStageIds.length > 0) {
    q = q.in("stage_id", targetStageIds);
  }
  if (params.ownerId) {
    q = q.eq("owner_id", params.ownerId);
  } else if (params.mode === "human_intervention") {
    q = q.not("owner_id", "is", null);
  }

  const { data, error } = await q
    .order("ultima_em", { ascending: false, nullsFirst: false })
    .limit(limit);

  if (error) throw new Error(`Error al buscar conversaciones de muestra: ${error.message}`);
  return (data ?? []) as ChatTrainingSampleCard[];
}

function formatMessageForTrainer(m: any): string | null {
  const rawText = String(m?.texto || "").trim();
  if (rawText.startsWith("__SYS_EVENT__")) return null;
  const mediaLabel = m?.midia_tipo ? `[${String(m.midia_tipo).toUpperCase()}]` : "";
  const body = [mediaLabel, rawText].filter(Boolean).join(" ").trim();
  if (!body) return null;
  const isInbound = m?.direcao === "entrada";
  const speaker = isInbound
    ? "Cliente"
    : m?.autor === "ia"
      ? "Bot"
      : "Asesor";
  return `${speaker}: ${body.slice(0, 220)}`;
}

export async function analyzeChatTrainingBatch(params: {
  companyId: string;
  agentId: string;
  contacts: ChatTrainingSampleCard[];
  userId?: string;
}): Promise<ChatTrainingBatchOutput> {
  const transcripts: string[] = [];
  let skippedCount = 0;

  await Promise.all(
    params.contacts.map(async (c, idx) => {
      const { data: msgs } = await (supabaseAdmin as any)
        .from("mensagens")
        .select("autor, direcao, texto, midia_tipo, created_at")
        .eq("company_id", params.companyId)
        .eq("numero", c.numero)
        .is("deletado_em", null)
        .order("created_at", { ascending: false })
        .limit(14);

      const ordered = ((msgs ?? []) as any[]).reverse();
      const lines = ordered.map(formatMessageForTrainer).filter(Boolean) as string[];
      const hasInbound = ordered.some((m) => m.direcao === "entrada");
      const hasOutbound = ordered.some((m) => m.direcao !== "entrada");

      if (lines.length < 2 || !hasInbound || !hasOutbound) {
        skippedCount += 1;
        return;
      }

      transcripts.push(`--- CHAT #${idx + 1} (${c.nome ? "Lead" : "Contacto"}) ---\n${lines.join("\n")}`);
    }),
  );

  if (transcripts.length === 0) {
    return {
      analyzedCount: 0,
      skippedCount,
      greetingsAndTone: [],
      missingInfoHabits: [],
      patterns: [],
      faqItems: [],
      fewShotCandidates: [],
    };
  }

  const sysPrompt = `Eres un analista experto en ventas por WhatsApp y entrenamiento de agentes IA.
Analiza este lote de conversaciones reales (anonimizadas) y extrae ÚNICAMENTE patrones útiles para entrenar al bot del negocio.
Responde EXCLUSIVAMENTE en JSON válido con esta estructura:
{
  "greetingsAndTone": ["cómo saludan, modismos, forma de pedir info o tono de los clientes (máx 4)"],
  "missingInfoHabits": ["qué datos suelen enviar de entrada o qué suelen olvidar enviar (máx 4)"],
  "patterns": [
    { "when": "Cuando el cliente dice/hace X", "action": "El asesor responde/pide Y", "evidence": "cita breve" }
  ],
  "faqItems": [
    { "question": "Pregunta frecuente real", "answer": "Respuesta clara usada por el negocio" }
  ],
  "fewShotCandidates": [
    { "cliente": "mensaje real típico del cliente (sin nombres propios ni teléfonos)", "agente": "mejor respuesta del asesor/bot", "reason": "por qué sirve de ejemplo" }
  ]
}
Reglas:
- Máximo 4 items por arreglo.
- Anonimiza nombres propios, teléfonos o direcciones privadas.
- Responde en español claro.`;

  const raw = await lovableAiChat(
    [
      { role: "system", content: sysPrompt },
      { role: "user", content: transcripts.join("\n\n") },
    ],
    {
      provider: "default",
      model: "default",
      reasoningEffort: "low",
      maxTokens: 1200,
      temperature: 0.2,
      timeoutMs: 18_000,
      telemetry: {
        companyId: params.companyId,
        userId: params.userId || null,
        agentId: params.agentId,
        feature: "agent_chat_trainer_batch",
      },
    },
  );

  const parsed = parseJsonSafe<any>(raw) || {};
  return {
    analyzedCount: transcripts.length,
    skippedCount,
    greetingsAndTone: Array.isArray(parsed.greetingsAndTone) ? parsed.greetingsAndTone.map(String).slice(0, 5) : [],
    missingInfoHabits: Array.isArray(parsed.missingInfoHabits) ? parsed.missingInfoHabits.map(String).slice(0, 5) : [],
    patterns: Array.isArray(parsed.patterns) ? parsed.patterns.slice(0, 5) : [],
    faqItems: Array.isArray(parsed.faqItems) ? parsed.faqItems.slice(0, 5) : [],
    fewShotCandidates: Array.isArray(parsed.fewShotCandidates) ? parsed.fewShotCandidates.slice(0, 4) : [],
  };
}

export async function synthesizeChatTraining(params: {
  companyId: string;
  agentId: string;
  mode: ChatTrainingMode;
  batches: ChatTrainingBatchOutput[];
  userId?: string;
}): Promise<ChatTrainingSynthesis> {
  const { data: rawAgent } = await (supabaseAdmin as any)
    .from("agent_config")
    .select("*")
    .eq("company_id", params.companyId)
    .eq("id", params.agentId)
    .maybeSingle();

  const agent = resolveEffectiveAgentRow(rawAgent) || {};
  const merged = {
    greetingsAndTone: params.batches.flatMap((b) => b.greetingsAndTone || []),
    missingInfoHabits: params.batches.flatMap((b) => b.missingInfoHabits || []),
    patterns: params.batches.flatMap((b) => b.patterns || []),
    faqItems: params.batches.flatMap((b) => b.faqItems || []),
    fewShotCandidates: params.batches.flatMap((b) => b.fewShotCandidates || []),
  };

  const sysPrompt = `Eres el entrenador principal de agentes de IA en CapiConversa.
Recibirás hallazgos extraídos de múltiples lotes de conversaciones reales (modo: ${params.mode}) junto con la configuración actual del bot.
Consolida, deduplica y genera propuestas concretas y listas para guardar en el Borrador del agente.

Configuración actual del bot:
- Estilo comunicación: ${String(agent.estilo_comunicacao || "(no definido)").slice(0, 400)}
- Guion (como_vender): ${String(agent.como_vender || "(no definido)").slice(0, 700)}
- Reglas rígidas actuales: ${String(agent.regras_rigidas || "(ninguna)").slice(0, 900)}
- FAQ actual: ${String(agent.faq || "(vacío)").slice(0, 700)}

Devuelve EXCLUSIVAMENTE JSON válido con esta estructura:
{
  "summary": "Resumen claro en 2-3 frases de los principales patrones detectados.",
  "greetingsInsight": "Cómo saludan y piden información los clientes realmente.",
  "habitsInsight": "Qué datos suelen enviar o qué suelen omitir (ej. zona, método de pago, comprobante).",
  "proposals": [
    {
      "id": "p1",
      "kind": "few_shot" | "rule" | "faq" | "playbook" | "style",
      "title": "Título corto y claro",
      "description": "Por qué mejora al bot según los chats",
      "payload": {
        // Si kind === "few_shot": { "cliente": "...", "agente": "..." }
        // Si kind === "rule": { "ruleText": "Cuando el cliente..., hacer..." }
        // Si kind === "faq": { "question": "...", "answer": "..." }
        // Si kind === "playbook": { "como_vender": "guion mejorado o paso adicional" }
        // Si kind === "style": { "estilo_comunicacao": "tono recomendado" }
      }
    }
  ]
}
Reglas:
- Genera entre 4 y 10 propuestas de alto impacto, sin duplicar lo que ya está en las reglas actuales.
- Incluye al menos 2-4 ejemplos "few_shot" reales y limpios si hubo candidatos.
- Todo en español.`;

  const raw = await lovableAiChat(
    [
      { role: "system", content: sysPrompt },
      { role: "user", content: JSON.stringify(merged).slice(0, 14000) },
    ],
    {
      provider: "default",
      model: "default",
      reasoningEffort: "low",
      maxTokens: 2000,
      temperature: 0.25,
      timeoutMs: 22_000,
      telemetry: {
        companyId: params.companyId,
        userId: params.userId || null,
        agentId: params.agentId,
        feature: "agent_chat_trainer_synthesis",
      },
    },
  );

  const parsed = parseJsonSafe<any>(raw) || {};
  const proposals: ChatTrainingProposal[] = Array.isArray(parsed.proposals)
    ? parsed.proposals
        .filter((p: any) => p && typeof p === "object" && p.kind && p.title)
        .map((p: any, idx: number) => ({
          id: String(p.id || `prop-${idx + 1}`),
          kind: p.kind,
          title: String(p.title),
          description: String(p.description || ""),
          payload: p.payload && typeof p.payload === "object" ? p.payload : {},
        }))
    : [];

  return {
    summary: String(parsed.summary || "Se analizaron las conversaciones seleccionadas y se extrajeron patrones de atención."),
    greetingsInsight: String(parsed.greetingsInsight || ""),
    habitsInsight: String(parsed.habitsInsight || ""),
    proposals,
  };
}

export async function applyChatTrainingProposalsToDraft(params: {
  companyId: string;
  agentId: string;
  userId: string;
  proposals: ChatTrainingProposal[];
}) {
  const { data: rawRow, error: fetchErr } = await (supabaseAdmin as any)
    .from("agent_config")
    .select("*")
    .eq("company_id", params.companyId)
    .eq("id", params.agentId)
    .maybeSingle();

  if (fetchErr || !rawRow) {
    throw new Error(fetchErr?.message || "Agente no encontrado.");
  }

  const effective = resolveEffectiveAgentRow(rawRow);
  const updates: Record<string, any> = {};

  let nextExamples: Array<{ cliente: string; agente: string }> = Array.isArray(effective.exemplos_few_shot)
    ? [...effective.exemplos_few_shot]
    : [];
  let nextRules = String(effective.regras_rigidas || "").trim();
  let nextFaq = String(effective.faq || "").trim();

  for (const prop of params.proposals) {
    if (prop.kind === "few_shot" && prop.payload?.cliente && prop.payload?.agente) {
      const cli = String(prop.payload.cliente).trim().slice(0, 800);
      const age = String(prop.payload.agente).trim().slice(0, 1200);
      if (cli && age && !nextExamples.some((e) => e.cliente.toLowerCase() === cli.toLowerCase())) {
        nextExamples.push({ cliente: cli, agente: age });
      }
      updates.exemplos_few_shot = nextExamples.slice(-12);
    } else if (prop.kind === "rule" && prop.payload?.ruleText) {
      const ruleText = String(prop.payload.ruleText).trim();
      if (ruleText && !nextRules.toLowerCase().includes(ruleText.toLowerCase())) {
        const formatted = ruleText.startsWith("-") || /^\d+\./.test(ruleText) ? ruleText : `- ${ruleText}`;
        nextRules = nextRules ? `${nextRules}\n${formatted}` : formatted;
        updates.regras_rigidas = nextRules;
      }
    } else if (prop.kind === "faq" && prop.payload?.question && prop.payload?.answer) {
      const q = String(prop.payload.question).trim();
      const a = String(prop.payload.answer).trim();
      if (q && a && !nextFaq.toLowerCase().includes(q.toLowerCase())) {
        const entry = `P: ${q}\nR: ${a}`;
        nextFaq = nextFaq ? `${nextFaq}\n\n${entry}` : entry;
        updates.faq = nextFaq;
      }
    } else if (prop.kind === "playbook" && prop.payload?.como_vender) {
      updates.como_vender = String(prop.payload.como_vender).trim();
    } else if (prop.kind === "style" && prop.payload?.estilo_comunicacao) {
      updates.estilo_comunicacao = String(prop.payload.estilo_comunicacao).trim();
    }
  }

  if (Object.keys(updates).length === 0) {
    return { ok: true, appliedCount: 0, config: rawRow };
  }

  const nextDraft = mergeAgentDraftOverlay(rawRow, updates);
  const nowIso = new Date().toISOString();

  const { data: updatedRow, error: updErr } = await (supabaseAdmin as any)
    .from("agent_config")
    .update({
      draft_config: nextDraft,
      draft_updated_at: nowIso,
      draft_updated_by: params.userId,
    })
    .eq("company_id", params.companyId)
    .eq("id", params.agentId)
    .select("*")
    .single();

  if (updErr) throw new Error(`Error al guardar entrenamiento en borrador: ${updErr.message}`);

  try {
    await (supabaseAdmin as any).from("audit_log").insert({
      company_id: params.companyId,
      user_id: params.userId,
      acao: "agent_chat_training_draft",
      detalhes: {
        agent_id: params.agentId,
        applied_count: params.proposals.length,
        updated_fields: Object.keys(updates),
        applied_at: nowIso,
      },
    });
  } catch {}

  return { ok: true, appliedCount: params.proposals.length, config: updatedRow };
}
