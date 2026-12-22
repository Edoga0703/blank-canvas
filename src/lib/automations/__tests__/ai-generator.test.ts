import { describe, expect, it } from "vitest";
import {
  extractJsonFromAiResponse,
  validateAndNormalizeAiGraph,
} from "../ai-generator.server";
import { computeNodeHeatmapMetrics } from "../analytics.server";

describe("V23B — AI Workflow Generator & Heatmap Analytics", () => {
  it("extrae JSON limpio incluso envuelto en bloques markdown", () => {
    const raw = 'Aquí tienes:\n```json\n{"name":"Test","graph":{"schemaVersion":1,"nodes":[],"edges":[]}}\n```';
    const parsed = extractJsonFromAiResponse(raw);
    expect(parsed.name).toBe("Test");
  });

  it("valida grafo correcto, fuerza stopOnContactReply=true y genera posiciones", () => {
    const res = validateAndNormalizeAiGraph({
      name: "Bienvenida IA",
      description: "Flujo simple",
      graph: {
        schemaVersion: 1,
        nodes: [
          {
            id: "t1",
            type: "messaging.inbound_received",
            version: 1,
            position: { x: 0, y: 0 },
            config: { connectionMode: "any", instanceIds: [], channels: ["whatsapp"], keywords: ["hola"], conversationType: "direct" },
          },
          {
            id: "m1",
            type: "messaging.send_text",
            version: 1,
            position: { x: 0, y: 0 },
            config: { text: "Hola {{lead_name}}" },
          },
        ],
        edges: [{ id: "e1", source: "t1", sourcePort: "next", target: "m1", targetPort: "input" }],
        settings: { stopOnContactReply: false },
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.graph.settings.stopOnContactReply).toBe(true);
      expect(res.graph.nodes[0].position.y).toBeLessThan(res.graph.nodes[1].position.y);
    }
  });

  it("rechaza crm.move_card_stage y puerto 'replied' en wait_for_reply", () => {
    const res = validateAndNormalizeAiGraph({
      name: "Inválido",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "t1", type: "messaging.inbound_received", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "w1", type: "messaging.wait_for_reply", version: 1, position: { x: 0, y: 0 }, config: { timeoutMinutes: 60 } },
          { id: "c1", type: "crm.move_card_stage", version: 1, position: { x: 0, y: 0 }, config: {} },
        ],
        edges: [
          { id: "e1", source: "t1", sourcePort: "next", target: "w1", targetPort: "input" },
          { id: "e2", source: "w1", sourcePort: "replied", target: "c1", targetPort: "input" },
        ],
      },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("crm.move_card_stage"))).toBe(true);
      expect(res.errors.some((e) => e.includes('"reply"'))).toBe(true);
    }
  });

  it("calcula porcentajes por puerto y nivel térmico del mapa de calor", () => {
    const metrics = computeNodeHeatmapMetrics([
      { node_id: "ab1", selected_port: "variant_a", entered_count: 60, succeeded_count: 60, failed_count: 0, waiting_count: 0 },
      { node_id: "ab1", selected_port: "variant_b", entered_count: 40, succeeded_count: 40, failed_count: 0, waiting_count: 0 },
      { node_id: "err1", selected_port: "next", entered_count: 10, succeeded_count: 5, failed_count: 5, waiting_count: 0 },
    ]);
    expect(metrics.ab1.heatLevel).toBe("healthy");
    expect(metrics.ab1.ports.variant_a.pct).toBe(60);
    expect(metrics.ab1.ports.variant_b.pct).toBe(40);
    expect(metrics.err1.heatLevel).toBe("critical");
    expect(metrics.err1.errorRate).toBe(50);
  });

  it("acepta puertos dinámicos de ai.classify_and_route y rechaza salidas desde nodos terminales", () => {
    const okRes = validateAndNormalizeAiGraph({
      name: "Clasificación IA",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "t1", type: "messaging.inbound_received", version: 1, position: { x: 0, y: 0 }, config: {} },
          {
            id: "ai1",
            type: "ai.classify_and_route",
            version: 1,
            position: { x: 0, y: 0 },
            config: {
              intents: [
                { id: "ventas", label: "Ventas", description: "Quiere comprar" },
                { id: "soporte", label: "Soporte", description: "Necesita ayuda" },
              ],
            },
          },
          { id: "m1", type: "messaging.send_text", version: 1, position: { x: 0, y: 0 }, config: { text: "Te atiende ventas" } },
          { id: "end1", type: "control.end", version: 1, position: { x: 0, y: 0 }, config: {} },
        ],
        edges: [
          { id: "e1", source: "t1", sourcePort: "next", target: "ai1", targetPort: "input" },
          { id: "e2", source: "ai1", sourcePort: "ventas", target: "m1", targetPort: "input" },
          { id: "e3", source: "ai1", sourcePort: "fallback", target: "end1", targetPort: "input" },
        ],
      },
    });
    expect(okRes.ok).toBe(true);

    const badTerminal = validateAndNormalizeAiGraph({
      name: "Terminal inválido",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "t1", type: "messaging.inbound_received", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "end1", type: "control.end", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "m1", type: "messaging.send_text", version: 1, position: { x: 0, y: 0 }, config: { text: "Inalcanzable" } },
        ],
        edges: [
          { id: "e1", source: "t1", sourcePort: "next", target: "end1", targetPort: "input" },
          { id: "e2", source: "end1", sourcePort: "next", target: "m1", targetPort: "input" },
        ],
      },
    });
    expect(badTerminal.ok).toBe(false);
    if (!badTerminal.ok) {
      expect(badTerminal.errors.some((e) => e.includes("terminal"))).toBe(true);
    }
  });
});
