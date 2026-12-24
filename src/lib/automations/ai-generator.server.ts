// src/lib/automations/ai-generator.server.ts
import {
  WorkflowGraphSchema,
  isTriggerNodeType,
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

export function validateAndNormalizeAiGraph(rawObj: any): ValidateAiGraphResult {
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
      node.config = cfgCheck.data as Record<string, unknown>;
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
      const allowedPorts = new Set(srcDef.outputPorts || ["next"]);
      if (src.type === "messaging.send_interactive") {
        const opts = Array.isArray((src.config as any)?.options) ? (src.config as any).options : [];
        for (const o of opts) if (o?.id) allowedPorts.add(String(o.id));
        allowedPorts.add("fallback");
        allowedPorts.add("timeout");
      } else if (src.type === "condition.router") {
        const branches = Array.isArray((src.config as any)?.branches) ? (src.config as any).branches : [];
        for (const b of branches) if (b?.id) allowedPorts.add(String(b.id));
        allowedPorts.add("fallback");
      } else if (src.type === "control.split_ab") {
        const variants = Array.isArray((src.config as any)?.variants) ? (src.config as any).variants : [];
        for (const v of variants) if (v?.id) allowedPorts.add(String(v.id));
      } else if (src.type === "ai.classify_and_route") {
        const intents = Array.isArray((src.config as any)?.intents) ? (src.config as any).intents : [];
        for (const intent of intents) if (intent?.id) allowedPorts.add(String(intent.id));
        allowedPorts.add("fallback");
      }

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

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const normalizedGraph: WorkflowGraph = {
    schemaVersion: 1,
    nodes: computeAutoLayoutPositions(graph.nodes, graph.edges),
    edges: graph.edges,
    settings: {
      ...graph.settings,
      stopOnContactReply: true,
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

  const catalogSummary = AUTOMATION_NODE_CATALOG.filter(
    (n) => n.type !== "http.webhook" && n.type !== "webhook.inbound",
  )
    .map((n) => `- ${n.type} (${n.category}) | ports: [${n.outputPorts.join(", ")}] | ${n.description.es}`)
    .join("\n");

  const systemPrompt = [
    `Eres un arquitecto de automatizaciones para CapiConversa CRM. Responde SOLO con un JSON válido (sin markdown ni texto extra).`,
    `Idioma de los mensajes del flujo: ${lang === "pt" ? "Portugués (Brasil)" : lang === "en" ? "Inglés" : "Español"}.`,
    `Canal principal solicitado: ${targetChannel}.`,
    `Estructura obligatoria del JSON:`,
    `{ "name": "Nombre corto", "description": "Resumen", "graph": { "schemaVersion": 1, "nodes": [{ "id": "n1", "type": "...", "name": "...", "version": 1, "position": { "x": 0, "y": 0 }, "config": {} }], "edges": [{ "id": "e1", "source": "n1", "sourcePort": "next", "target": "n2", "targetPort": "input" }], "settings": { "reentry": "deny_while_active", "maxRuntimeSeconds": 86400, "maxSteps": 100, "ui_mode": "canvas", "stopOnContactReply": true, "stopOnStageIds": [], "timezone": "America/Sao_Paulo" } } }`,
    `Reglas estrictas:`,
    `1. Exactamente 1 nodo trigger y entre 2 y 10 nodos en total (DAG sin ciclos).`,
    `2. En messaging.wait_for_reply usa siempre sourcePort "reply" o "timeout" (NUNCA "replied").`,
    `3. Usa únicamente estos tipos de nodos del catálogo:`,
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
      const check = validateAndNormalizeAiGraph(parsedJson);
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
