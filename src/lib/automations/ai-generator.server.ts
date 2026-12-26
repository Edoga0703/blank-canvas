// src/lib/automations/ai-generator.server.ts
import {
  WorkflowGraphSchema,
  isTriggerNodeType,
  validateWorkflowGraphStructure,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
} from "./schema";
import { getNodeDefinition } from "./registry.server";
import { AUTOMATION_NODE_CATALOG } from "./node-catalog";

export const MAX_AI_GENERATED_NODES = 15;

export function extractJsonFromAiResponse(raw: string): any {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("La IA no devolvió un objeto JSON válido.");
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

export function computeAutoLayoutPositions(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): WorkflowNode[] {
  const depthMap = new Map<string, number>();
  const childrenMap = new Map<string, string[]>();

  for (const e of edges) {
    const list = childrenMap.get(e.source) || [];
    list.push(e.target);
    childrenMap.set(e.source, list);
  }

  const roots = nodes.filter((n) => isTriggerNodeType(n.type));
  const queue: Array<{ id: string; depth: number }> = (roots.length > 0 ? roots : nodes.slice(0, 1)).map(
    (n) => ({ id: n.id, depth: 0 }),
  );

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (depthMap.has(cur.id)) continue;
    depthMap.set(cur.id, cur.depth);
    for (const childId of childrenMap.get(cur.id) || []) {
      if (!depthMap.has(childId)) {
        queue.push({ id: childId, depth: cur.depth + 1 });
      }
    }
  }

  let fallbackDepth = Math.max(0, ...Array.from(depthMap.values()));
  for (const n of nodes) {
    if (!depthMap.has(n.id)) {
      fallbackDepth += 1;
      depthMap.set(n.id, fallbackDepth);
    }
  }

  const rowBuckets = new Map<number, WorkflowNode[]>();
  for (const n of nodes) {
    const d = depthMap.get(n.id) ?? 0;
    const arr = rowBuckets.get(d) || [];
    arr.push(n);
    rowBuckets.set(d, arr);
  }

  const positioned = new Map<string, { x: number; y: number }>();
  for (const [depth, rowNodes] of rowBuckets.entries()) {
    rowNodes.forEach((n, idx) => {
      const offsetX = idx * 360 - ((rowNodes.length - 1) * 360) / 2;
      positioned.set(n.id, {
        x: Math.round(320 + offsetX),
        y: Math.round(80 + depth * 220),
      });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: positioned.get(n.id) || { x: 320, y: 80 },
  }));
}

export type ValidateAiGraphResult =
  | { ok: true; name: string; description: string; graph: WorkflowGraph }
  | { ok: false; errors: string[] };

export function validateAndNormalizeAiGraph(rawObj: any, lang: "es" | "pt" | "en" = "es"): ValidateAiGraphResult {
  const errors: string[] = [];

  if (!rawObj || typeof rawObj !== "object") {
    return { ok: false, errors: ["La respuesta raíz debe ser un objeto JSON."] };
  }

  const candidateGraph = rawObj.graph ?? rawObj;
  const parsed = WorkflowGraphSchema.safeParse(candidateGraph);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }

  const graph = parsed.data;
  if (graph.nodes.length > MAX_AI_GENERATED_NODES) {
    errors.push(`Máximo ${MAX_AI_GENERATED_NODES} nodos en generación inicial (recibidos: ${graph.nodes.length}).`);
  }

  const triggers = graph.nodes.filter((n) => isTriggerNodeType(n.type));
  if (triggers.length !== 1) {
    errors.push(`El flujo debe tener exactamente 1 nodo trigger (recibidos: ${triggers.length}).`);
  }

  const nodeMap = new Map<string, WorkflowNode>();
  for (const node of graph.nodes) {
    if (node.type === "crm.move_card_stage") {
      errors.push(`Nodo "${node.id}": crm.move_card_stage es legado y no está permitido.`);
      continue;
    }
    if (node.type === "http.webhook" || node.type === "webhook.inbound") {
      errors.push(`Nodo "${node.id}": ${node.type} no está permitido en generación automática por seguridad.`);
      continue;
    }
    if (nodeMap.has(node.id)) {
      errors.push(`ID de nodo duplicado: "${node.id}".`);
      continue;
    }
    nodeMap.set(node.id, node);

    const def = getNodeDefinition(node.type);
    if (!def) {
      errors.push(`Tipo de nodo desconocido: "${node.type}".`);
      continue;
    }

    const cfgCheck = def.configSchema.safeParse(node.config || {});
    if (!cfgCheck.success) {
      errors.push(
        `Config inválida en "${node.id}" (${node.type}): ${cfgCheck.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")}`,
      );
    } else {
      const normalizedCfg = { ...(cfgCheck.data as Record<string, unknown>) };
      // Localizar defaults en español/inglés si el usuario no pidió portugués
      if (lang !== "pt") {
        if (node.type === "messaging.send_interactive" && String(normalizedCfg.invalidReplyText || "").startsWith("Não entendi")) {
          normalizedCfg.invalidReplyText =
            lang === "en"
              ? "I didn't understand your reply. Please choose one of the options above."
              : "No entendí tu respuesta. Por favor elige una de las opciones anteriores.";
        }
        if (node.type === "messaging.collect_input" && String(normalizedCfg.invalidMessage || "").startsWith("Formato inválido. Por favor, informe")) {
          normalizedCfg.invalidMessage =
            lang === "en"
              ? "Invalid format. Please enter it again."
              : "Formato inválido. Por favor, ingrésalo nuevamente.";
        }
        if (node.type === "messaging.send_template" && normalizedCfg.languageCode === "pt_BR") {
          normalizedCfg.languageCode = lang === "en" ? "en_US" : "es";
        }
        if (node.type === "internal.notify" && normalizedCfg.title === "Alerta de Automação") {
          normalizedCfg.title = lang === "en" ? "Automation Alert" : "Alerta de Automatización";
        }
      }
      node.config = normalizedCfg;
    }
  }

  for (const edge of graph.edges) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (!src) {
      errors.push(`Arista "${edge.id}": source "${edge.source}" no existe.`);
      continue;
    }

    const srcDef = getNodeDefinition(src.type);
    if (srcDef) {
      const dynamicPorts = srcDef.resolveOutputPorts ? srcDef.resolveOutputPorts(src.config) : srcDef.outputPorts || ["next"];
      const allowedPorts = new Set(dynamicPorts);

      if (allowedPorts.size === 0) {
        errors.push(`Arista "${edge.id}": el nodo terminal "${src.id}" (${src.type}) no admite conexiones de salida.`);
      } else if (src.type === "messaging.wait_for_reply" && edge.sourcePort === "replied") {
        errors.push(`Arista "${edge.id}": messaging.wait_for_reply usa puerto "reply", no "replied".`);
      } else if (!allowedPorts.has(edge.sourcePort)) {
        errors.push(
          `Arista "${edge.id}": puerto "${edge.sourcePort}" inválido para "${src.type}" (válidos: ${Array.from(allowedPorts).join(", ")}).`,
        );
      }
    }

    if (!dst) {
      errors.push(`Arista "${edge.id}": target "${edge.target}" no existe.`);
      continue;
    }
    if (edge.source === edge.target) {
      errors.push(`Arista "${edge.id}": auto-ciclo no permitido.`);
      continue;
    }
  }

  // Validación estructural DAG completa (detecta ciclos >= 2, huérfanos, fan-out, entradas a trigger)
  const structCheck = validateWorkflowGraphStructure(graph);
  if (!structCheck.valid) {
    for (const se of structCheck.errors) {
      errors.push(se.message);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Solo activar stopOnContactReply cuando el flujo NO es conversacional interactivo
  const hasConversationalNodes = graph.nodes.some(
    (n) =>
      n.type === "messaging.wait_for_reply" ||
      n.type === "messaging.send_interactive" ||
      n.type === "messaging.collect_input",
  );

  const normalizedGraph: WorkflowGraph = {
    schemaVersion: 1,
    nodes: computeAutoLayoutPositions(graph.nodes, graph.edges),
    edges: graph.edges,
    settings: {
      ...graph.settings,
      stopOnContactReply: !hasConversationalNodes,
      ui_mode: "canvas",
    },
  };

  const name = String(rawObj.name || "Flujo generado con IA").trim().slice(0, 120);
  const description = String(rawObj.description || "").trim().slice(0, 400);

  return { ok: true, name, description, graph: normalizedGraph };
}

export async function generateWorkflowWithAi(params: {
  supabase: any;
  companyId: string;
  userId: string;
  prompt: string;
  channel?: "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram";
  language?: string | null;
}): Promise<{ name: string; description: string; graph: WorkflowGraph }> {
  const [{ assertCompanyCanUseAi }, { lovableAiChat }, { resolveCompanyAiLanguage }] = await Promise.all([
    import("@/lib/billing/access.server"),
    import("@/lib/lovable-ai.server"),
    import("@/lib/ai-language.server"),
  ]);
  await assertCompanyCanUseAi(params.companyId);

  const lang = await resolveCompanyAiLanguage(params.supabase, params.companyId, params.language || null);
  const targetChannel = params.channel || "whatsapp";

  const normalizedLang: "es" | "pt" | "en" = lang === "pt" ? "pt" : lang === "en" ? "en" : "es";
  const defaultTz = normalizedLang === "pt" ? "America/Sao_Paulo" : normalizedLang === "en" ? "America/New_York" : "America/Caracas";

  const catalogSummary = AUTOMATION_NODE_CATALOG.filter(
    (n) => n.type !== "http.webhook" && n.type !== "webhook.inbound",
  )
    .map((n) => `- ${n.type} (${n.category}) | ports: [${n.outputPorts.join(", ")}] | ${n.description.es}`)
    .join("\n");

  const configExamples = [
    `- messaging.inbound_received: { "channels": ["${targetChannel}"], "keywords": ["precio"], "conversationType": "direct" }`,
    `- messaging.send_text: { "text": "Hola {{lead_name}}, ...", "connectionPolicy": "same_as_trigger" }`,
    `- messaging.send_interactive: { "bodyText": "Elige:", "options": [{ "id": "opt_1", "label": "Planes (<=24 chars)", "kind": "quick_reply" }], "timeoutMinutes": 60 } (puertos: cada option.id, "fallback", "timeout")`,
    `- messaging.collect_input: { "promptText": "¿Tu correo?", "fieldName": "email", "validation": "email", "timeoutMinutes": 60 } (puertos: "valid", "invalid", "timeout")`,
    `- messaging.wait_for_reply: { "timeoutMinutes": 60 } (puertos: "reply", "timeout")`,
    `- condition.if_else: { "variable": "trigger.text", "operator": "contains", "value": "precio" } (puertos: "true", "false")`,
    `- condition.router: { "branches": [{ "id": "branch_1", "label": "Ventas", "logic": "OR", "rules": [{ "variable": "trigger.text", "operator": "contains", "value": "precio" }] }] } (puertos: cada branch.id, "else")`,
    `- control.wait_duration: { "amount": 24, "unit": "hours" } (unit SOLO "minutes"|"hours"|"days")`,
    `- control.business_hours: { "mode": "branch", "timezone": "${defaultTz}" } (puertos: "open"/"closed" si mode="branch", o "next" si mode="wait_until_open")`,
    `- crm.add_tag: { "tag": "interesado" } | messaging.handoff_to_ai: {} | messaging.route_to_human: { "reason": "Solicitó asesor" }`,
  ].join("\n");

  const systemPrompt = [
    `Eres un arquitecto de automatizaciones para CapiConversa CRM. Responde SOLO con un JSON válido (sin markdown ni texto extra).`,
    `Idioma de TODOS los mensajes, etiquetas y botones del flujo: ${normalizedLang === "pt" ? "Portugués (Brasil)" : normalizedLang === "en" ? "Inglés" : "Español"}.`,
    `Canal principal solicitado: ${targetChannel}.`,
    `Estructura obligatoria del JSON:`,
    `{ "name": "Nombre corto", "description": "Resumen", "graph": { "schemaVersion": 1, "nodes": [{ "id": "n1", "type": "...", "name": "...", "version": 1, "position": { "x": 0, "y": 0 }, "config": {} }], "edges": [{ "id": "e1", "source": "n1", "sourcePort": "next", "target": "n2", "targetPort": "input" }], "settings": { "reentry": "deny_while_active", "maxRuntimeSeconds": 86400, "maxSteps": 100, "ui_mode": "canvas", "stopOnContactReply": false, "stopOnStageIds": [], "timezone": "${defaultTz}" } } }`,
    `Reglas estrictas:`,
    `1. Exactamente 1 nodo trigger y entre 2 y 10 nodos en total, todos conectados desde el trigger (DAG sin ciclos, sin nodos huérfanos, sin fan-out en un mismo sourcePort).`,
    `2. En messaging.send_interactive cada option.label debe tener MÁXIMO 24 caracteres.`,
    `3. En messaging.wait_for_reply usa siempre sourcePort "reply" o "timeout" (NUNCA "replied").`,
    `4. NO inventes UUIDs falsos de stageId/ownerId/templateName: si el usuario pide clasificar en CRM sin indicar ID, usa crm.add_tag.`,
    `5. Esquemas exactos de config clave:`,
    configExamples,
    `6. Catálogo permitido:`,
    catalogSummary,
  ].join("\n");

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    { role: "user", content: params.prompt.trim() },
  ];

  let lastErrors: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await lovableAiChat(
      messages,
      { provider: "drael", model: "drael-v1", jsonMode: true, temperature: 0.2, maxTokens: 3500 },
      { companyId: params.companyId, userId: params.userId, feature: "automation_ai_generator", priority: 2 },
    );

    try {
      const parsedJson = extractJsonFromAiResponse(raw);
      const check = validateAndNormalizeAiGraph(parsedJson, normalizedLang);
      if (check.ok) {
        return { name: check.name, description: check.description, graph: check.graph };
      }
      lastErrors = check.errors;
    } catch (e: any) {
      lastErrors = [e?.message || "JSON inválido"];
    }

    messages.push({ role: "assistant", content: raw.slice(0, 3000) });
    messages.push({
      role: "user",
      content: `Corrige estos errores exactos y devuelve SOLO el JSON completo corregido:\n- ${lastErrors.join("\n- ")}`,
    });
  }

  throw new Error(`No se pudo generar un flujo válido tras 2 intentos: ${lastErrors.slice(0, 3).join(" | ")}`);
}
