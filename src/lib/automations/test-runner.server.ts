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
  nodeName: string;
  nodeType: string;
  portTaken: string | null;
  summary: string;
  availablePorts: string[];
}

export interface InteractiveSimulationResult {
  visitedNodeIds: string[];
  visitedEdgeIds: string[];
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

function normalizeSimOperator(op?: string): string {
  const raw = String(op || "contains").trim().toLowerCase();
  if (raw === "not_empty" || raw === "exists") return "is_not_empty";
  if (raw === "empty") return "is_empty";
  if (raw === "eq" || raw === "==") return "equals";
  if (raw === "neq" || raw === "!=") return "not_equals";
  if (raw === "greater_than" || raw === ">") return "gt";
  if (raw === "less_than" || raw === "<") return "lt";
  if (raw === ">=") return "gte";
  if (raw === "<=") return "lte";
  return raw;
}

function evalRule(
  rule: { variable?: string; field?: string; operator?: string; value?: any },
  ctx: Record<string, any>
): boolean {
  const varName = String(rule.variable || rule.field || "").trim();
  const op = normalizeSimOperator(rule.operator);
  const expected = String(rule.value ?? "").trim();
  const expectedLower = expected.toLowerCase();
  const rawVar = varName.replace(/^\{\{\s*|\s*\}\}$/g, "");
  const actual = rawVar ? getByPath(ctx, rawVar) : ctx.trigger?.text;
  const actualStr = actual === undefined || actual === null ? "" : String(actual).trim();
  const actualLower = actualStr.toLowerCase();

  if (op === "has_tag" || op === "not_has_tag") {
    const tags: string[] = Array.isArray(ctx.card?.tags) ? ctx.card.tags : [];
    const has = expectedLower.length > 0 && tags.some((t) => String(t).trim().toLowerCase() === expectedLower);
    return op === "has_tag" ? has : !has;
  }
  if (op === "is_empty") return actualStr.length === 0;
  if (op === "is_not_empty") return actualStr.length > 0;
  if (op === "equals") return actualLower === expectedLower;
  if (op === "not_equals") return actualLower !== expectedLower;
  if (op === "starts_with") return expectedLower.length > 0 && actualLower.startsWith(expectedLower);
  if (op === "ends_with") return expectedLower.length > 0 && actualLower.endsWith(expectedLower);
  if (op === "not_contains") return expectedLower.length > 0 ? !actualLower.includes(expectedLower) : true;
  if (op === "gt" || op === "lt" || op === "gte" || op === "lte") {
    const aNum = Number(actualStr.replace(",", "."));
    const bNum = Number(expected.replace(",", "."));
    if (!Number.isFinite(aNum) || !Number.isFinite(bNum)) return false;
    if (op === "gt") return aNum > bNum;
    if (op === "lt") return aNum < bNum;
    if (op === "gte") return aNum >= bNum;
    return aNum <= bNum;
  }
  if (op === "regex") {
    if (!expected || expected.length > 200) return false;
    try {
      return new RegExp(expected, "i").test(actualStr);
    } catch {
      return false;
    }
  }
  // default: contains (valor vacío nunca hace match, igual al motor real)
  return expectedLower.length > 0 && actualLower.includes(expectedLower);
}

function evalRuleGroup(
  logic: string | undefined,
  rules: Array<any> | undefined,
  ctx: Record<string, any>
): boolean {
  if (!Array.isArray(rules) || rules.length === 0) return false;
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
    trigger: { text: sampleText, channel, senderId: "584120000000" },
    lastReply: { text: sampleText },
    card: {
      id: "sim-card-001",
      nome: leadName,
      tags,
      numero: "584120000000",
      email: "lead@ejemplo.com",
      valor: 150,
    },
    lead_name: leadName,
    collected: {},
    extracted: {},
  };

  const visitedNodeIds: string[] = [];
  const visitedEdgeIds: string[] = [];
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

  // Buscar nodo inicial compatible con el canal (priorizando triggers de ese canal)
  const triggerNodes = nodes.filter((n) => getCatalogItem(n.type)?.category === "trigger");
  let current: any =
    triggerNodes.find((n) => {
      if (channel === "telegram") return n.type.startsWith("telegram.") || n.type === "messaging.inbound_received";
      if (channel === "instagram_dm" || channel === "facebook_messenger") {
        return n.type === "messaging.inbound_received" || n.type === "meta.comment_received";
      }
      return n.type === "messaging.inbound_received";
    }) ||
    triggerNodes[0] ||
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
    const nodeName = String(current.name || getCatalogItem(current.type)?.label?.es || current.type);
    let summary = nodeName;
    let isTerminal = false;
    let allowSingleEdgeFallback = false;

    if (current.type === "control.end") {
      steps.push({ nodeId: current.id, nodeName, nodeType: current.type, portTaken: null, summary: "Fin del flujo", availablePorts: [] });
      messages.push({ id: `sys-${msgSeq++}`, direction: "system", kind: "action", text: "Fin del flujo", nodeId: current.id });
      break;
    }

    if (current.type === "messaging.route_to_human" || current.type === "telegram.route_to_human") {
      isTerminal = true;
      summary = "Transferido a asesor humano (terminal)";
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `Transferido a equipo humano${cfg.reason ? `: ${cfg.reason}` : ""}`,
        nodeId: current.id,
      });
    } else if (current.type === "condition.if_else") {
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
    } else if (current.type === "control.wait_duration") {
      const amount = Number(cfg.amount || 1);
      const unit = String(cfg.unit || "minutes");
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = `Esperar ${amount} ${unit}`;
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `Espera programada: ${amount} ${unit}`,
        nodeId: current.id,
      });
    } else if (current.type === "control.business_hours") {
      if (cfg.mode === "wait_until_open") {
        portTaken = overridePort || "next";
        allowSingleEdgeFallback = true;
        summary = "Horario comercial → esperar apertura";
        messages.push({
          id: `sys-${msgSeq++}`,
          direction: "system",
          kind: "action",
          text: "Pausa hasta próximo horario comercial",
          nodeId: current.id,
        });
      } else {
        portTaken = overridePort || "open";
        summary = `Horario comercial → ${portTaken}`;
      }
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
      allowSingleEdgeFallback = true;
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
      allowSingleEdgeFallback = true;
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
        label: interpolate(String(b.label || b.title || `Opción ${i + 1}`), ctx),
      }));
      const hasQuickReply = rawButtons.some((b: any) => !b?.type || b.type === "quick_reply");
      messages.push({
        id: `out-${msgSeq++}`,
        direction: "out",
        kind: "interactive",
        text,
        buttons,
        nodeId: current.id,
      });
      if (!hasQuickReply) {
        portTaken = overridePort || "next";
        allowSingleEdgeFallback = true;
      } else {
        portTaken = overridePort || buttons[0]?.id || "fallback";
      }
      summary = `Interactivo → ${portTaken}`;
    } else if (current.type === "messaging.send_template") {
      const text = `[HSM: ${cfg.templateName || "template"}]`;
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "template", text, nodeId: current.id });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = text;
    } else if (current.type === "messaging.send_catalog_product") {
      const footer = cfg.customFooter ? `\n${interpolate(cfg.customFooter, ctx)}` : "";
      const text = `[Catálogo: ${cfg.productId || "sin producto"}]${footer}`;
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text, nodeId: current.id });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = text.slice(0, 60);
    } else if (current.type === "messaging.send_quick_reply") {
      const text = `[Respuesta Rápida: ${cfg.quickReplyId || "sin seleccionar"}]`;
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text, nodeId: current.id });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = text;
    } else if (current.type === "messaging.toggle_ai_agent") {
      const modeLabel = cfg.mode === "resume" ? "Reanudar Agente IA" : "Pausar Agente IA";
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `${modeLabel}${cfg.reason ? `: ${cfg.reason}` : ""}`,
        nodeId: current.id,
      });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = modeLabel;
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
    } else if (current.type === "meta.send_private_reply" || current.type === "meta.reply_comment") {
      const text = interpolate(cfg.message || (Array.isArray(cfg.variants) ? cfg.variants[0] : "") || "", ctx);
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text, nodeId: current.id });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = text.slice(0, 60) || nodeName;
    } else if (current.type === "telegram.send_business_reply" || current.type === "telegram.publish_to_channel") {
      const text = interpolate(cfg.text || "", ctx);
      messages.push({ id: `out-${msgSeq++}`, direction: "out", kind: "text", text, nodeId: current.id });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = text.slice(0, 60) || nodeName;
    } else if (getCatalogItem(current.type)?.category === "action") {
      messages.push({
        id: `sys-${msgSeq++}`,
        direction: "system",
        kind: "action",
        text: `Acción: ${nodeName}`,
        nodeId: current.id,
      });
      portTaken = overridePort || "next";
      allowSingleEdgeFallback = true;
      summary = `Acción: ${nodeName}`;
    } else {
      portTaken = overridePort || availablePorts[0] || "next";
      allowSingleEdgeFallback = true;
    }

    steps.push({
      nodeId: current.id,
      nodeName,
      nodeType: current.type,
      portTaken,
      summary,
      availablePorts,
    });

    if (isTerminal || !portTaken) break;

    // Coincidencia exacta de puerto; solo caer a outEdges[0] en nodos secuenciales simples ("next")
    const nextEdge =
      outEdges.find((e) => String(e.sourcePort || "next") === portTaken) ||
      (allowSingleEdgeFallback && availablePorts.length === 1 ? outEdges[0] : undefined);
    if (nextEdge?.id) visitedEdgeIds.push(nextEdge.id);
    current = nextEdge ? nodeMap.get(nextEdge.target) || null : null;
  }

  return { visitedNodeIds, visitedEdgeIds, steps, messages };
}
