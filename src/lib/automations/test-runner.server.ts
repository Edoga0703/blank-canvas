// src/lib/automations/test-runner.server.ts
// Motor puro de simulación interactiva y gobierno de pruebas en vivo (V23A).
import type { WorkflowGraph } from "./schema";
import { pickDeterministicAbVariant } from "./registry.server";
import { getCatalogItem } from "./node-catalog";

export const MAX_TEST_NUMBERS_PER_COMPANY = 10;
export const MAX_LIVE_TESTS_PER_HOUR = 10;
export const MAX_MESSAGES_PER_LIVE_TEST = 5;

export type PreviewChannel =
  | "whatsapp"
  | "instagram_dm"
  | "facebook_messenger"
  | "telegram";

export interface SimulatedMessage {
  id: string;
  direction: "in" | "out" | "system";
  kind: "text" | "media" | "interactive" | "template" | "action";
  text: string;
  mediaUrl?: string;
  buttons?: Array<{ id: string; label: string }>;
  nodeId: string;
}

export interface SimulatedStep {
  nodeId: string;
  nodeType: string;
  portTaken: string | null;
  summary: string;
  availablePorts: string[];
}

export interface InteractiveSimulationResult {
  visitedNodeIds: string[];
  steps: SimulatedStep[];
  messages: SimulatedMessage[];
}

export function normalizeTestPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) {
    throw new Error("Número de teléfono inválido. Debe tener entre 10 y 15 dígitos.");
  }
  return digits;
}

function getByPath(obj: Record<string, any>, path: string): any {
  const parts = String(path || "").split(".").filter(Boolean);
  let cur: any = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return cur;
}

function interpolate(template: string, ctx: Record<string, any>): string {
  return String(template || "").replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, key: string) => {
    const val = getByPath(ctx, key.trim());
    if (val === undefined || val === null) return "";
    return Array.isArray(val) ? val.join(", ") : String(val);
  });
}

function evalRule(
  rule: { variable?: string; field?: string; operator?: string; value?: any },
  ctx: Record<string, any>
): boolean {
  const varName = rule.variable || rule.field || "";
  const op = rule.operator || "contains";
  const expected = String(rule.value ?? "");
  const actual = varName ? getByPath(ctx, varName) : ctx.trigger?.text;

  if (op === "has_tag") {
    const tags: string[] = Array.isArray(ctx.card?.tags) ? ctx.card.tags : [];
    const target = expected.toLowerCase();
    return tags.some((t) => String(t).toLowerCase() === target);
  }
  if (op === "not_empty") {
    return actual !== undefined && actual !== null && String(actual).trim().length > 0;
  }
  if (op === "equals") {
    return String(actual ?? "").trim().toLowerCase() === expected.trim().toLowerCase();
  }
  if (op === "starts_with") {
    return String(actual ?? "").toLowerCase().startsWith(expected.toLowerCase());
  }
  // default: contains
  return String(actual ?? "").toLowerCase().includes(expected.toLowerCase());
}

function evalRuleGroup(
  logic: string | undefined,
  rules: Array<any> | undefined,
  ctx: Record<string, any>
): boolean {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  if (String(logic || "AND").toUpperCase() === "OR") {
    return rules.some((r) => evalRule(r, ctx));
  }
  return rules.every((r) => evalRule(r, ctx));
}

export function simulateWorkflowInteractive(params: {
  graph: WorkflowGraph;
  sampleText: string;
  channel: PreviewChannel;
  leadName?: string;
  tags?: string[];
  branchOverrides?: Record<string, string>;
}): InteractiveSimulationResult {
  const {
    graph,
    sampleText,
    channel,
    leadName = "Lead de Prueba",
    tags = [],
    branchOverrides = {},
  } = params;

  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const ctx: Record<string, any> = {
    trigger: { text: sampleText, channel },
    card: {
      id: "sim-card-001",
      nome: leadName,
      tags,
      numero: "584120000000",
    },
    lead_name: leadName,
  };

  const visitedNodeIds: string[] = [];
  const steps: SimulatedStep[] = [];
  const messages: SimulatedMessage[] = [
    {
      id: "in-0",
      direction: "in",
      kind: "text",
      text: sampleText,
      nodeId: "trigger",
    },
  ];

  // Buscar nodo inicial (primer trigger)
  let current: any =
    nodes.find((n) => getCatalogItem(n.type)?.category === "trigger") ||
    nodes[0] ||
    null;

  const visitCount = new Map<string, number>();
  const maxSteps = 40;
  let msgSeq = 1;

  while (current && steps.length < maxSteps) {
    const count = (visitCount.get(current.id) || 0) + 1;
    if (count > 2) break; // protección anti-ciclo
    visitCount.set(current.id, count);
    visitedNodeIds.push(current.id);

    const cfg = (current.config || {}) as Record<string, any>;
    const outEdges = edges.filter((e) => e.source === current!.id);
    const availablePorts = Array.from(
      new Set(outEdges.map((e) => String(e.sourcePort || "next")))
    );

    const overridePort = branchOverrides[current.id];
    let portTaken: string | null = null;
    let summary = current.name || current.type;

    if (current.type === "control.end") {
      steps.push({ nodeId: current.id, nodeType: current.type, portTaken: null, summary: "Fin del flujo", availablePorts: [] });
      break;
    }

    if (current.type === "condition.if_else") {
      const normalizedRules = Array.isArray(cfg.rules) && cfg.rules.length > 0
        ? cfg.rules
        : (cfg.variable || cfg.field || cfg.operator || cfg.value !== undefined)
          ? [{ variable: cfg.variable || cfg.field || "trigger.text", operator: cfg.operator || "contains", value: cfg.value ?? "" }]
          : [];
      const ok = evalRuleGroup(cfg.logic, normalizedRules, ctx);
      portTaken = overridePort || (ok ? "true" : "false");
      summary = `Condición → ${portTaken}`;
    } else if (current.type === "condition.router") {
      const branches = Array.isArray(cfg.branches) ? cfg.branches : [];
      if (overridePort) {
        portTaken = overridePort;
      } else {
        const matched = branches.find((b: any) => evalRuleGroup(b.logic, b.rules, ctx));
        const defaultPort = availablePorts.includes("else") ? "else" : (availablePorts.includes("fallback") ? "fallback" : "else");
        portTaken = matched ? String(matched.id) : defaultPort;
      }
      summary = `Router → ${portTaken}`;
    } else if (current.type === "control.business_hours") {
      portTaken = overridePort || "open";
      summary = `Horario comercial → ${portTaken}`;
    } else if (current.type === "control.split_ab") {
      const variants = Array.isArray(cfg.variants) ? cfg.variants : [];
      portTaken =
        overridePort ||
        pickDeterministicAbVariant(`sim:${current.id}:${leadName}`, variants);
      summary = `Split A/B → ${portTaken}`;
    } else if (current.type === "messaging.send_text") {
      const text = interpolate(cfg.text || "", ctx);
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text, nodeId: current.id });
      portTaken = overridePort || "next";
      summary = text.slice(0, 60);
    } else if (current.type === "messaging.send_media") {
      const text = interpolate(cfg.caption || "", ctx);
      messages.push({
        id: `out-${msgSeq++}`,
        direction: "out",
        kind: "media",
        text,
        mediaUrl: cfg.mediaUrl || cfg.url || "",
        nodeId: current.id,
      });
      portTaken = overridePort || "next";
      summary = `Media (${cfg.mediaType || "file"})`;
    } else if (current.type === "messaging.send_interactive") {
      const text = interpolate(cfg.bodyText || cfg.body || "", ctx);
      const rawButtons = Array.isArray(cfg.options)
        ? cfg.options
        : Array.isArray(cfg.buttons)
          ? cfg.buttons
          : [];
      const buttons = rawButtons.map((b: any, i: number) => ({
        id: String(b.id || `opt_${i + 1}`),
        label: String(b.label || b.title || `Opción ${i + 1}`),
      }));
      messages.push({
        id: `out-${msgSeq++}`,
        direction: "out",
        kind: "interactive",
        text,
        buttons,
        nodeId: current.id,
      });
      portTaken = overridePort || buttons[0]?.id || "next";
      summary = `Interactivo → ${portTaken}`;
    } else if (current.type === "messaging.send_template") {
      const text = `[HSM: ${cfg.templateName || "template"}]`;
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "template", text, nodeId: current.id });
      portTaken = overridePort || "next";
      summary = text;
    } else if (current.type === "messaging.wait_for_reply") {
      portTaken = overridePort || "reply";
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `Esperar respuesta → ${portTaken}`,
        nodeId: current.id,
      });
      summary = `Espera → ${portTaken}`;
    } else if (current.type === "messaging.collect_input") {
      const prompt = interpolate(cfg.promptText || cfg.prompt || "", ctx);
      if (prompt) {
        messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text: prompt, nodeId: current.id });
      }
      const defaultCollectPort = outEdges.some((e) => e.sourcePort === "valid") ? "valid" : "next";
      portTaken = overridePort || defaultCollectPort;
      summary = `Capturar dato → ${portTaken}`;
    } else if (current.type === "ai.classify_and_route") {
      const intents = Array.isArray(cfg.intents) ? cfg.intents : [];
      portTaken = overridePort || (intents[0]?.id ? String(intents[0].id) : "fallback");
      summary = `IA Clasificar → ${portTaken}`;
    } else if (getCatalogItem(current.type)?.category === "action") {
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `Acción simulada: ${current.name || current.type}`,
        nodeId: current.id,
      });
      portTaken = overridePort || "next";
      summary = `Acción: ${current.type}`;
    } else {
      portTaken = overridePort || availablePorts[0] || "next";
    }

    steps.push({
      nodeId: current.id,
      nodeType: current.type,
      portTaken,
      summary,
      availablePorts,
    });

    const nextEdge =
      outEdges.find((e) => String(e.sourcePort || "next") === portTaken) ||
      (availablePorts.length === 1 ? outEdges[0] : undefined);
    current = nextEdge ? nodeMap.get(nextEdge.target) || null : null;
  }

  return { visitedNodeIds, steps, messages };
}
