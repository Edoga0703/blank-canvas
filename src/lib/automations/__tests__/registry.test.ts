import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {},
}));

import { getAllNodeDefinitions, getNodeDefinition } from "../registry.server";

describe("automations node registry", () => {
  it("registers valid definitions with type, category, outputPorts, and configSchema", () => {
    const all = getAllNodeDefinitions();
    expect(all.length).toBeGreaterThan(15);
    for (const def of all) {
      expect(typeof def.type).toBe("string");
      expect(def.type.length).toBeGreaterThan(0);
      expect(typeof def.category).toBe("string");
      expect(Array.isArray(def.outputPorts)).toBe(true);
      expect(def.configSchema).toBeDefined();
      expect(typeof def.execute).toBe("function");
    }
  });

  it("exposes 'reply' (never 'replied') on messaging.wait_for_reply (regression guard for V19D P0)", () => {
    const waitReply = getNodeDefinition("messaging.wait_for_reply");
    expect(waitReply).toBeDefined();
    expect(waitReply!.outputPorts).toContain("reply");
    expect(waitReply!.outputPorts).toContain("timeout");
    expect(waitReply!.outputPorts).not.toContain("replied");
  });

  it("evaluates condition.if_else operators (contains, equals, is_empty, has_tag)", async () => {
    const cond = getNodeDefinition("condition.if_else");
    expect(cond).toBeDefined();

    const makeCtx = (text: string, tags: string[] = []): any => ({
      companyId: "comp-1",
      executionId: "exec-1",
      workflowId: "wf-1",
      nodeId: "node-1",
      context: {
        trigger: { text },
        card: { tags },
      },
    });

    const containsTrue = await cond!.execute(makeCtx("Quiero info de precios"), {
      variable: "trigger.text",
      operator: "contains",
      value: "precio",
    });
    expect(containsTrue).toEqual({ kind: "next", port: "true" });

    const equalsTrue = await cond!.execute(makeCtx("SI"), {
      variable: "trigger.text",
      operator: "equals",
      value: "si",
    });
    expect(equalsTrue).toEqual({ kind: "next", port: "true" });

    const emptyTrue = await cond!.execute(makeCtx("   "), {
      variable: "trigger.text",
      operator: "is_empty",
      value: "",
    });
    expect(emptyTrue).toEqual({ kind: "next", port: "true" });

    const hasTagTrue = await cond!.execute(makeCtx("hola", ["VIP", "lead"]), {
      variable: "trigger.text",
      operator: "has_tag",
      value: "vip",
    });
    expect(hasTagTrue).toEqual({ kind: "next", port: "true" });

    const hasTagFalse = await cond!.execute(makeCtx("hola", []), {
      variable: "trigger.text",
      operator: "has_tag",
      value: "vip",
    });
    expect(hasTagFalse).toEqual({ kind: "next", port: "false" });
  });
});
