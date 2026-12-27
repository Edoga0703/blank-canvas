import { describe, it, expect } from "vitest";
import { AUTOMATION_NODE_CATALOG, getDefaultNodeConfig } from "../node-catalog";
import { getNodeDefinition } from "../registry.server";

const NEWLY_EXPOSED_12 = [
  "webhook.inbound",
  "form.submitted",
  "meta.lead_ad_received",
  "appointment.created",
  "appointment.status_changed",
  "condition.router",
  "control.business_hours",
  "control.split_ab",
  "crm.update_field",
  "crm.round_robin_assign",
  "internal.notify",
  "http.webhook",
];

describe("node-catalog.ts (V22B)", () => {
  it("contains exactly 48 unique active nodes", () => {
    const types = AUTOMATION_NODE_CATALOG.map((item) => item.type);
    const unique = new Set(types);
    expect(AUTOMATION_NODE_CATALOG.length).toBe(48);
    expect(unique.size).toBe(48);
  });

  it("excludes legacy duplicate crm.move_card_stage", () => {
    expect(AUTOMATION_NODE_CATALOG.some((n) => n.type === "crm.move_card_stage")).toBe(false);
  });

  it("verifies EVERY one of the 48 catalog nodes exists in registry.server.ts and includes the 12 newly exposed nodes", () => {
    for (const type of NEWLY_EXPOSED_12) {
      expect(AUTOMATION_NODE_CATALOG.some((n) => n.type === type)).toBe(true);
    }
    for (const item of AUTOMATION_NODE_CATALOG) {
      const def = getNodeDefinition(item.type);
      expect(def, `Catalog node missing in registry.server.ts: ${item.type}`).toBeDefined();
    }
  });

  it("provides non-empty PT/ES/EN labels and localized default configs", () => {
    for (const item of AUTOMATION_NODE_CATALOG) {
      expect(item.label.pt.trim().length).toBeGreaterThan(0);
      expect(item.label.es.trim().length).toBeGreaterThan(0);
      expect(item.label.en.trim().length).toBeGreaterThan(0);
    }

    const ptText = getDefaultNodeConfig("messaging.send_text", "pt").text;
    const esText = getDefaultNodeConfig("messaging.send_text", "es").text;
    expect(ptText).toContain("Olá");
    expect(esText).toContain("Hola");
  });

  it("aligns terminal outputPorts and canonical config keys with registry.server.ts", () => {
    const routeHuman = AUTOMATION_NODE_CATALOG.find((n) => n.type === "messaging.route_to_human");
    const tgRouteHuman = AUTOMATION_NODE_CATALOG.find((n) => n.type === "telegram.route_to_human");
    const collectInput = AUTOMATION_NODE_CATALOG.find((n) => n.type === "messaging.collect_input");
    expect(routeHuman?.outputPorts).toEqual([]);
    expect(tgRouteHuman?.outputPorts).toEqual([]);
    expect(collectInput?.outputPorts).toEqual(["valid", "invalid", "timeout"]);

    const interactiveCfg = getDefaultNodeConfig("messaging.send_interactive", "es");
    expect(interactiveCfg.bodyText).toBeTruthy();
    expect(Array.isArray(interactiveCfg.options)).toBe(true);
    expect(getDefaultNodeConfig("messaging.send_media", "es")).toHaveProperty("mediaUrl");
    expect(getDefaultNodeConfig("crm.assign_card", "es")).toHaveProperty("ownerId");
    expect(getDefaultNodeConfig("control.wait_duration", "es")).toHaveProperty("amount");
  });
});
