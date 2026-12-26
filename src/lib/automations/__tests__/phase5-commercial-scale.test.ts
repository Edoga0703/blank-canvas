import { describe, it, expect } from "vitest";
import { formatInteractiveFallbackText, getNodeDefinition } from "../registry.server";
import { WorkflowSettingsSchema, type WorkflowGraph } from "../schema";
import { simulateWorkflowInteractive } from "../test-runner.server";
import { validateCanvasWorkflow } from "../../../components/automations/canvas/workflow-validation";

describe("Phase 5 — Native Channels, Commercial Nodes & Cooldown", () => {
  it("formatInteractiveFallbackText preserves URL, call, copy CTAs and numbers quick replies", () => {
    const out = formatInteractiveFallbackText({
      title: "Catálogo VIP",
      body: "Elige cómo continuar:",
      footer: "Capiconversa",
      options: [
        { id: "opt_1", label: "Ver planes", type: "quick_reply" },
        { id: "opt_2", label: "Abrir web", type: "url", url: "https://capiconversa.com" },
        { id: "opt_3", label: "Llamar", type: "call", phone: "+584121234567" },
        { id: "opt_4", label: "Cupón", type: "copy", copy_code: "PROMO20" },
        { id: "opt_5", label: "Hablar con asesor", type: "quick_reply" },
      ],
    });

    expect(out).toContain("*Catálogo VIP*");
    expect(out).toContain("1. Ver planes");
    expect(out).toContain("🔗 Abrir web: https://capiconversa.com");
    expect(out).toContain("📞 Llamar: +584121234567");
    expect(out).toContain("📋 Cupón: PROMO20");
    expect(out).toContain("2. Hablar con asesor");
    expect(out).toContain("_Capiconversa_");
  });

  it("WorkflowSettingsSchema defaults cooldownMinutes to 0 and enforces 0..43200 bounds", () => {
    const parsedDefault = WorkflowSettingsSchema.parse({});
    expect(parsedDefault.cooldownMinutes).toBe(0);

    const parsedValid = WorkflowSettingsSchema.parse({ cooldownMinutes: 1440 });
    expect(parsedValid.cooldownMinutes).toBe(1440);

    expect(() => WorkflowSettingsSchema.parse({ cooldownMinutes: -5 })).toThrow();
    expect(() => WorkflowSettingsSchema.parse({ cooldownMinutes: 50000 })).toThrow();
  });

  it("registers the 3 commercial nodes in registry.server.ts with valid schemas", () => {
    const prod = getNodeDefinition("messaging.send_catalog_product");
    const qr = getNodeDefinition("messaging.send_quick_reply");
    const toggle = getNodeDefinition("messaging.toggle_ai_agent");

    expect(prod).toBeDefined();
    expect(qr).toBeDefined();
    expect(toggle).toBeDefined();

    expect(prod!.outputPorts).toEqual(["next"]);
    expect(qr!.outputPorts).toEqual(["next"]);
    expect(toggle!.outputPorts).toEqual(["next"]);

    expect(prod!.configSchema.safeParse({ productId: "prod-1" }).success).toBe(true);
    expect(prod!.configSchema.safeParse({ productId: "" }).success).toBe(false);
    expect(qr!.configSchema.safeParse({ quickReplyId: "qr-1" }).success).toBe(true);
    expect(toggle!.configSchema.safeParse({ mode: "pause" }).success).toBe(true);
    expect(toggle!.configSchema.safeParse({ mode: "resume" }).success).toBe(true);
  });

  it("simulates commercial nodes sequentially without terminating on toggle_ai_agent", () => {
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [
        { id: "t1", type: "messaging.inbound_received", version: 1, name: "Trigger", position: { x: 0, y: 0 }, config: {} },
        { id: "ai1", type: "messaging.toggle_ai_agent", version: 1, name: "Pausar IA", position: { x: 100, y: 0 }, config: { mode: "pause", reason: "Checkout" } },
        { id: "p1", type: "messaging.send_catalog_product", version: 1, name: "Producto", position: { x: 200, y: 0 }, config: { productId: "sku-99", customFooter: "Escríbenos" } },
        { id: "q1", type: "messaging.send_quick_reply", version: 1, name: "Rápida", position: { x: 300, y: 0 }, config: { quickReplyId: "qr-pay" } },
      ],
      edges: [
        { id: "e1", source: "t1", sourcePort: "next", target: "ai1", targetPort: "input" },
        { id: "e2", source: "ai1", sourcePort: "next", target: "p1", targetPort: "input" },
        { id: "e3", source: "p1", sourcePort: "next", target: "q1", targetPort: "input" },
      ],
      settings: {} as any,
    };

    const res = simulateWorkflowInteractive({ graph, sampleText: "precio", channel: "whatsapp" });
    expect(res.visitedNodeIds).toEqual(["t1", "ai1", "p1", "q1"]);
    expect(res.messages.some((m) => m.text.includes("Pausar Agente IA"))).toBe(true);
    expect(res.messages.some((m) => m.text.includes("Catálogo: sku-99"))).toBe(true);
    expect(res.messages.some((m) => m.text.includes("Respuesta Rápida: qr-pay"))).toBe(true);
  });

  it("validateCanvasWorkflow requires productId, quickReplyId, and specificInstanceId on telegram reply", () => {
    const report = validateCanvasWorkflow(
      [
        { id: "t1", type: "triggerNode", position: { x: 0, y: 0 }, data: { type: "messaging.inbound_received", config: {} } } as any,
        { id: "p1", type: "actionNode", position: { x: 100, y: 0 }, data: { type: "messaging.send_catalog_product", config: { productId: "" } } } as any,
        { id: "q1", type: "actionNode", position: { x: 200, y: 0 }, data: { type: "messaging.send_quick_reply", config: { quickReplyId: "" } } } as any,
        { id: "tg1", type: "actionNode", position: { x: 300, y: 0 }, data: { type: "telegram.send_business_reply", config: { text: "Hola", connectionPolicy: "specific" } } } as any,
      ],
      [
        { id: "e1", source: "t1", target: "p1", sourceHandle: "next" } as any,
        { id: "e2", source: "p1", target: "q1", sourceHandle: "next" } as any,
        { id: "e3", source: "q1", target: "tg1", sourceHandle: "next" } as any,
      ],
      "es"
    );

    expect(report.valid).toBe(false);
    expect((report.nodeErrors.p1 || []).length).toBe(1);
    expect((report.nodeErrors.q1 || []).length).toBe(1);
    expect((report.nodeErrors.tg1 || []).length).toBe(1);
  });

  it("validateCanvasWorkflow accepts legacy media url and interactive body/buttons aliases without blocking publish", () => {
    const report = validateCanvasWorkflow(
      [
        { id: "t1", type: "triggerNode", position: { x: 0, y: 0 }, data: { type: "messaging.inbound_received", config: {} } } as any,
        { id: "m1", type: "actionNode", position: { x: 100, y: 0 }, data: { type: "messaging.send_media", config: { url: "https://cdn.example.com/a.jpg" } } } as any,
        {
          id: "i1",
          type: "interactiveNode",
          position: { x: 200, y: 0 },
          data: {
            type: "messaging.send_interactive",
            config: { body: "Elige una", buttons: [{ id: "opt_1", title: "Ventas" }] },
          },
        } as any,
      ],
      [
        { id: "e1", source: "t1", target: "m1", sourceHandle: "next" } as any,
        { id: "e2", source: "m1", target: "i1", sourceHandle: "next" } as any,
      ],
      "es"
    );

    expect(report.valid).toBe(true);
    expect(Object.keys(report.nodeErrors)).toHaveLength(0);
  });
});
