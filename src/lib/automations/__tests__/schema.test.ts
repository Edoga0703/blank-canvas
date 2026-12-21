import { describe, expect, it } from "vitest";
import {
  WorkflowGraphSchema,
  WorkflowSettingsSchema,
  validateWorkflowGraphStructure,
} from "../schema";

describe("automations schema & graph structure", () => {
  it("preserves stopOnContactReply === false by default in WorkflowSettingsSchema (backwards compatibility)", () => {
    const parsed = WorkflowSettingsSchema.parse({});
    expect(parsed.stopOnContactReply).toBe(false);
    expect(parsed.reentry).toBe("deny_while_active");
    expect(parsed.timezone).toBe("America/Sao_Paulo");
  });

  it("validates a minimal connected workflow graph", () => {
    const graph = WorkflowGraphSchema.parse({
      schemaVersion: 1,
      nodes: [
        { id: "n1", type: "messaging.inbound_received", position: { x: 0, y: 0 }, config: {} },
        { id: "n2", type: "messaging.send_text", position: { x: 0, y: 180 }, config: { text: "Hola" } },
      ],
      edges: [
        { id: "e1", source: "n1", sourcePort: "next", target: "n2", targetPort: "input" },
      ],
    });

    const result = validateWorkflowGraphStructure(graph);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("enforces max 100 nodes and max 200 edges limits", () => {
    const tooManyNodes = Array.from({ length: 101 }, (_, i) => ({
      id: `n_${i}`,
      type: i === 0 ? "messaging.inbound_received" : "messaging.send_text",
      position: { x: 0, y: i * 10 },
      config: {},
    }));
    expect(() =>
      WorkflowGraphSchema.parse({ schemaVersion: 1, nodes: tooManyNodes, edges: [] }),
    ).toThrow(/Máximo 100 nodos/);

    const tooManyEdges = Array.from({ length: 201 }, (_, i) => ({
      id: `e_${i}`,
      source: "n1",
      sourcePort: `p_${i}`,
      target: "n2",
      targetPort: "input",
    }));
    expect(() =>
      WorkflowGraphSchema.parse({
        schemaVersion: 1,
        nodes: [
          { id: "n1", type: "messaging.inbound_received", position: { x: 0, y: 0 }, config: {} },
          { id: "n2", type: "messaging.send_text", position: { x: 0, y: 100 }, config: {} },
        ],
        edges: tooManyEdges,
      }),
    ).toThrow(/Máximo 200 aristas/);
  });

  it("rejects multiple outgoing edges on the same sourcePort and outgoing edges from terminal nodes", () => {
    const graph = WorkflowGraphSchema.parse({
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", position: { x: 0, y: 0 }, config: {} },
        { id: "a1", type: "messaging.route_to_human", position: { x: 0, y: 150 }, config: {} },
        { id: "a2", type: "messaging.send_text", position: { x: 200, y: 150 }, config: {} },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "a1", targetPort: "input" },
        { id: "e2", source: "t1", sourcePort: "next", target: "a2", targetPort: "input" },
        { id: "e3", source: "a1", sourcePort: "next", target: "a2", targetPort: "input" },
      ],
    });

    const result = validateWorkflowGraphStructure(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.message.includes("múltiplos destinos"))).toBe(true);
    expect(result.errors.some((e) => e.message.includes("terminal"))).toBe(true);
  });
});
