import { describe, it, expect } from "vitest";
import {
  MAX_LIVE_TESTS_PER_HOUR,
  MAX_MESSAGES_PER_LIVE_TEST,
  normalizeTestPhone,
  simulateWorkflowInteractive,
} from "../test-runner.server";
import type { WorkflowGraph } from "../schema";
import { validateCanvasWorkflow } from "../../../components/automations/canvas/workflow-validation";

describe("test-runner.server (V23A)", () => {
  it("normalizes valid phones and rejects short ones", () => {
    expect(normalizeTestPhone("+58 412-1234567")).toBe("584121234567");
    expect(() => normalizeTestPhone("12345")).toThrow();
  });

  it("exposes expected rate-limit constants", () => {
    expect(MAX_MESSAGES_PER_LIVE_TEST).toBe(5);
    expect(MAX_LIVE_TESTS_PER_HOUR).toBe(10);
  });

  it("evaluates condition.if_else with has_tag accurately", () => {
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", version: 1, name: "Trigger", position: { x: 0, y: 0 }, config: {} },
        {
          id: "c1",
          type: "condition.if_else",
          version: 1,
          name: "VIP?",
          position: { x: 200, y: 0 },
          config: { logic: "AND", rules: [{ variable: "card.tags", operator: "has_tag", value: "vip" }] },
        },
        { id: "a_true", type: "messaging.send_text", version: 1, name: "VIP msg", position: { x: 400, y: -60 }, config: { text: "Hola VIP" } },
        { id: "a_false", type: "messaging.send_text", version: 1, name: "Normal msg", position: { x: 400, y: 60 }, config: { text: "Hola normal" } },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "c1", targetPort: "in" },
        { id: "e2", source: "c1", sourcePort: "true", target: "a_true", targetPort: "in" },
        { id: "e3", source: "c1", sourcePort: "false", target: "a_false", targetPort: "in" },
      ],
      settings: {} as any,
    };

    const resNoTag = simulateWorkflowInteractive({ graph, sampleText: "hola", channel: "whatsapp", tags: [] });
    expect(resNoTag.visitedNodeIds).toContain("a_false");
    expect(resNoTag.messages.some((m) => m.text === "Hola normal")).toBe(true);

    const resVip = simulateWorkflowInteractive({ graph, sampleText: "hola", channel: "whatsapp", tags: ["vip"] });
    expect(resVip.visitedNodeIds).toContain("a_true");
    expect(resVip.messages.some((m) => m.text === "Hola VIP")).toBe(true);
  });

  it("respects branchOverrides for wait_for_reply and interactive buttons", () => {
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", version: 1, name: "Trigger", position: { x: 0, y: 0 }, config: {} },
        { id: "w1", type: "messaging.wait_for_reply", version: 1, name: "Wait", position: { x: 200, y: 0 }, config: {} },
        { id: "a_to", type: "messaging.send_text", version: 1, name: "Timeout", position: { x: 400, y: 60 }, config: { text: "Sin respuesta" } },
        {
          id: "i1",
          type: "messaging.send_interactive",
          version: 1,
          name: "Menu",
          position: { x: 400, y: -60 },
          config: { body: "Elige", buttons: [{ id: "opt_1", label: "Uno" }, { id: "opt_2", label: "Dos" }] },
        },
        { id: "a_o2", type: "messaging.send_text", version: 1, name: "Opt2", position: { x: 600, y: -60 }, config: { text: "Elegiste dos" } },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "w1", targetPort: "in" },
        { id: "e2", source: "w1", sourcePort: "timeout", target: "a_to", targetPort: "in" },
        { id: "e3", source: "w1", sourcePort: "reply", target: "i1", targetPort: "in" },
        { id: "e4", source: "i1", sourcePort: "opt_2", target: "a_o2", targetPort: "in" },
      ],
      settings: {} as any,
    };

    const resTimeout = simulateWorkflowInteractive({
      graph,
      sampleText: "hola",
      channel: "whatsapp",
      branchOverrides: { w1: "timeout" },
    });
    expect(resTimeout.visitedNodeIds).toContain("a_to");

    const resOpt2 = simulateWorkflowInteractive({
      graph,
      sampleText: "hola",
      channel: "whatsapp",
      branchOverrides: { w1: "reply", i1: "opt_2" },
    });
    expect(resOpt2.visitedNodeIds).toContain("a_o2");
  });

  it("simulates canonical canvas schemas (bodyText/options, mediaUrl, promptText/valid)", () => {
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", version: 1, name: "Trigger", position: { x: 0, y: 0 }, config: {} },
        {
          id: "m1",
          type: "messaging.send_media",
          version: 1,
          name: "Foto",
          position: { x: 100, y: 0 },
          config: { mediaType: "image", mediaUrl: "https://capiconversa.com/demo.png", caption: "Catálogo" },
        },
        {
          id: "i1",
          type: "messaging.send_interactive",
          version: 1,
          name: "Menu",
          position: { x: 200, y: 0 },
          config: { bodyText: "¿Qué buscas?", options: [{ id: "opt_1", label: "Precios" }] },
        },
        {
          id: "c1",
          type: "messaging.collect_input",
          version: 1,
          name: "Email",
          position: { x: 300, y: 0 },
          config: { promptText: "¿Cuál es tu correo?" },
        },
        { id: "end1", type: "messaging.send_text", version: 1, name: "Fin", position: { x: 400, y: 0 }, config: { text: "Gracias" } },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "m1", targetPort: "input" },
        { id: "e2", source: "m1", sourcePort: "next", target: "i1", targetPort: "input" },
        { id: "e3", source: "i1", sourcePort: "opt_1", target: "c1", targetPort: "input" },
        { id: "e4", source: "c1", sourcePort: "valid", target: "end1", targetPort: "input" },
      ],
      settings: {} as any,
    };

    const res = simulateWorkflowInteractive({ graph, sampleText: "hola", channel: "whatsapp" });
    expect(res.visitedNodeIds).toEqual(["t1", "m1", "i1", "c1", "end1"]);
    expect(res.messages.some((m) => m.kind === "media" && m.mediaUrl === "https://capiconversa.com/demo.png")).toBe(true);
    expect(res.messages.some((m) => m.kind === "interactive" && m.text === "¿Qué buscas?" && m.buttons?.[0]?.id === "opt_1")).toBe(true);
    expect(res.messages.some((m) => m.text === "¿Cuál es tu correo?")).toBe(true);
    expect(res.visitedEdgeIds).toEqual(["e1", "e2", "e3", "e4"]);
  });

  it("handles contains empty string, exact branching without wrong fallback, route_to_human terminal and business_hours wait_until_open", () => {
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", version: 1, name: "Trigger", position: { x: 0, y: 0 }, config: {} },
        {
          id: "c1",
          type: "condition.if_else",
          version: 1,
          name: "Empty contains",
          position: { x: 100, y: 0 },
          config: { field: "event.text", operator: "contains", value: "" },
        },
        { id: "should_not_run", type: "messaging.send_text", version: 1, name: "Wrong", position: { x: 200, y: -50 }, config: { text: "BAD" } },
        {
          id: "bh1",
          type: "control.business_hours",
          version: 1,
          name: "Horario",
          position: { x: 200, y: 50 },
          config: { mode: "wait_until_open" },
        },
        { id: "h1", type: "messaging.route_to_human", version: 1, name: "Humano", position: { x: 300, y: 50 }, config: { note: "Atender" } },
        { id: "after_human", type: "messaging.send_text", version: 1, name: "After", position: { x: 400, y: 50 }, config: { text: "NEVER" } },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "c1", targetPort: "input" },
        { id: "e2", source: "c1", sourcePort: "true", target: "should_not_run", targetPort: "input" },
        { id: "e3", source: "c1", sourcePort: "false", target: "bh1", targetPort: "input" },
        { id: "e4", source: "bh1", sourcePort: "next", target: "h1", targetPort: "input" },
        { id: "e5", source: "h1", sourcePort: "next", target: "after_human", targetPort: "input" },
      ],
      settings: {} as any,
    };

    const res = simulateWorkflowInteractive({ graph, sampleText: "hola", channel: "whatsapp" });
    expect(res.visitedNodeIds).toEqual(["t1", "c1", "bh1", "h1"]);
    expect(res.visitedNodeIds).not.toContain("should_not_run");
    expect(res.visitedNodeIds).not.toContain("after_human");
    expect(res.visitedEdgeIds).toEqual(["e1", "e3", "e4"]);
  });

  it("validateCanvasWorkflow catches missing trigger, empty send_text, specific connection without instance, and oversized interactive label", () => {
    const report = validateCanvasWorkflow(
      [
        {
          id: "n1",
          type: "actionNode",
          position: { x: 0, y: 0 },
          data: {
            type: "messaging.send_text",
            label: "Texto vacío",
            config: { text: "   ", connectionPolicy: "specific" },
          },
        } as any,
        {
          id: "n2",
          type: "actionNode",
          position: { x: 100, y: 0 },
          data: {
            type: "messaging.send_interactive",
            label: "Botones",
            config: {
              bodyText: "Elige",
              options: [{ id: "opt_1", label: "Este texto excede los veinticuatro caracteres" }],
            },
          },
        } as any,
      ],
      [],
      "es"
    );

    expect(report.valid).toBe(false);
    expect(report.globalErrors.length).toBeGreaterThanOrEqual(1);
    expect((report.nodeErrors.n1 || []).length).toBeGreaterThanOrEqual(2);
    expect((report.nodeErrors.n2 || []).length).toBeGreaterThanOrEqual(1);
  });
});
