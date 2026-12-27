import { describe, it, expect } from "vitest";
import { interpolateVariables, getNodeDefinition } from "../registry.server";
import { validateAndNormalizeAiGraph } from "../ai-generator.server";

describe("Flows Phase 1 & Phase 2 Core Fixes", () => {
  it("preserves {{secret.*}} placeholders in interpolateVariables and escapes JSON strings", () => {
    const ctx = {
      trigger: { text: 'Hola "mundo"\nsegunda linea' },
      card: { nome: "Edgar" },
    };

    const headerVal = interpolateVariables("Bearer {{secret.MY_API_KEY}} - {{lead_name}}", ctx);
    expect(headerVal).toBe("Bearer {{secret.MY_API_KEY}} - Edgar");

    const jsonBody = interpolateVariables(
      '{"name":"{{lead_name}}","text":"{{trigger.text}}","token":"{{secret.WEBHOOK_TOKEN}}"}',
      ctx,
      { escapeJsonStrings: true },
    );
    const parsed = JSON.parse(jsonBody);
    expect(parsed.name).toBe("Edgar");
    expect(parsed.text).toBe('Hola "mundo"\nsegunda linea');
    expect(parsed.token).toBe("{{secret.WEBHOOK_TOKEN}}");
  });

  it("condition.if_else supports flat and catalog rules[] and rejects empty contains", async () => {
    const def = getNodeDefinition("condition.if_else");
    expect(def).toBeTruthy();

    const baseCtx: any = {
      companyId: "c1",
      executionId: "e1",
      workflowId: "w1",
      versionId: "v1",
      nodeId: "n1",
      context: { trigger: { text: "quiero saber el precio" }, card: { tags: ["vip"] } },
    };

    const emptyContains = await def!.execute(
      baseCtx,
      def!.configSchema.parse({ variable: "trigger.text", operator: "contains", value: "" }),
    );
    expect(emptyContains.kind === "next" && emptyContains.port).toBe("false");

    const catalogRules = await def!.execute(
      baseCtx,
      def!.configSchema.parse({
        logic: "AND",
        rules: [
          { variable: "trigger.text", operator: "contains", value: "precio" },
          { variable: "card.tags", operator: "has_tag", value: "vip" },
        ],
      }),
    );
    expect(catalogRules.kind === "next" && catalogRules.port).toBe("true");
  });

  it("condition.router prioritizes rule.variable edited in inspector over stale rule.field", async () => {
    const def = getNodeDefinition("condition.router");
    expect(def).toBeTruthy();

    const res = await def!.execute(
      {
        companyId: "c1",
        executionId: "e1",
        workflowId: "w1",
        versionId: "v1",
        nodeId: "n1",
        context: {
          trigger: { text: "hola sin keyword" },
          lastReply: { text: "quiero comprar hoy" },
        },
      } as any,
      def!.configSchema.parse({
        branches: [
          {
            id: "branch_1",
            label: "Compra",
            logic: "AND",
            rules: [{ field: "trigger.text", variable: "lastReply.text", operator: "contains", value: "comprar" }],
          },
        ],
      }),
    );
    expect(res.kind === "next" && res.port).toBe("branch_1");

    // Empty contains must NOT match in condition.router either (consistent with if_else & simulator)
    const emptyRouter = await def!.execute(
      {
        companyId: "c1",
        executionId: "e1",
        workflowId: "w1",
        versionId: "v1",
        nodeId: "n1",
        context: { trigger: { text: "hola" } },
      } as any,
      def!.configSchema.parse({
        branches: [
          {
            id: "branch_empty",
            label: "Vacío",
            logic: "AND",
            rules: [{ variable: "trigger.text", operator: "contains", value: "" }],
          },
        ],
      }),
    );
    expect(emptyRouter.kind === "next" && emptyRouter.port).toBe("else");
  });

  it("validateAndNormalizeAiGraph blocks cycles >= 2, blocks http.webhook/webhook.inbound, localizes Spanish defaults and disables stopOnContactReply for conversational flows", () => {
    const cyclic = validateAndNormalizeAiGraph({
      name: "Ciclico",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "n1", type: "messaging.inbound_received", name: "T", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "n2", type: "messaging.send_text", name: "A", version: 1, position: { x: 0, y: 0 }, config: { text: "Hola" } },
          { id: "n3", type: "messaging.send_text", name: "B", version: 1, position: { x: 0, y: 0 }, config: { text: "Chao" } },
        ],
        edges: [
          { id: "e1", source: "n1", sourcePort: "next", target: "n2", targetPort: "input" },
          { id: "e2", source: "n2", sourcePort: "next", target: "n3", targetPort: "input" },
          { id: "e3", source: "n3", sourcePort: "next", target: "n2", targetPort: "input" },
        ],
      },
    });
    expect(cyclic.ok).toBe(false);
    if (!cyclic.ok) {
      expect(cyclic.errors.join(" ")).toMatch(/ciclo|bucle/i);
    }

    const withWebhook = validateAndNormalizeAiGraph({
      name: "Con HTTP Webhook",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "n1", type: "messaging.inbound_received", name: "T", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "n2", type: "http.webhook", name: "Call", version: 1, position: { x: 0, y: 0 }, config: { url: "https://example.com" } },
        ],
        edges: [{ id: "e1", source: "n1", sourcePort: "next", target: "n2", targetPort: "input" }],
      },
    });
    expect(withWebhook.ok).toBe(false);
    if (!withWebhook.ok) {
      expect(withWebhook.errors.join(" ")).toMatch(/http\.webhook|seguridad|bloqueado|prohibid/i);
    }

    const withInboundWebhook = validateAndNormalizeAiGraph({
      name: "Con Inbound Webhook",
      graph: {
        schemaVersion: 1,
        nodes: [
          { id: "n1", type: "webhook.inbound", name: "WH", version: 1, position: { x: 0, y: 0 }, config: {} },
          { id: "n2", type: "messaging.send_text", name: "A", version: 1, position: { x: 0, y: 0 }, config: { text: "Hola" } },
        ],
        edges: [{ id: "e1", source: "n1", sourcePort: "next", target: "n2", targetPort: "input" }],
      },
    });
    expect(withInboundWebhook.ok).toBe(false);
    if (!withInboundWebhook.ok) {
      expect(withInboundWebhook.errors.join(" ")).toMatch(/webhook\.inbound|seguridad|bloqueado|prohibid/i);
    }

    const interactive = validateAndNormalizeAiGraph(
      {
        name: "Menu ES",
        graph: {
          schemaVersion: 1,
          nodes: [
            { id: "n1", type: "messaging.inbound_received", name: "Inicio", version: 1, position: { x: 0, y: 0 }, config: {} },
            {
              id: "n2",
              type: "messaging.send_interactive",
              name: "Menu",
              version: 1,
              position: { x: 0, y: 0 },
              config: {
                bodyText: "Elige una opción:",
                options: [{ id: "opt_1", label: "Ver planes", type: "quick_reply" }],
              },
            },
            { id: "n3", type: "messaging.send_text", name: "Planes", version: 1, position: { x: 0, y: 0 }, config: { text: "Planes aquí" } },
          ],
          edges: [
            { id: "e1", source: "n1", sourcePort: "next", target: "n2", targetPort: "input" },
            { id: "e2", source: "n2", sourcePort: "opt_1", target: "n3", targetPort: "input" },
          ],
        },
      },
      "es",
    );
    expect(interactive.ok).toBe(true);
    if (interactive.ok) {
      expect(interactive.graph.settings?.stopOnContactReply).toBe(false);
      const menuNode = interactive.graph.nodes.find((n) => n.id === "n2");
      expect(String(menuNode?.config?.invalidReplyText || "")).toMatch(/No entendí/i);
    }
  });
});
