import { describe, expect, it } from "vitest";
import { allowsProvider, featuresFor, normalizePlanSlug } from "../plan-features";

describe("plan-features", () => {
  it("normalizePlanSlug normaliza alias master/mayúsculas y cae a starter en desconocidos", () => {
    expect(normalizePlanSlug("MASTER")).toBe("enterprise");
    expect(normalizePlanSlug("enterprise")).toBe("enterprise");
    expect(normalizePlanSlug("Pro")).toBe("pro");
    expect(normalizePlanSlug("business")).toBe("business");
    expect(normalizePlanSlug("cortesia")).toBe("cortesia");
    expect(normalizePlanSlug("desconocido")).toBe("starter");
    expect(normalizePlanSlug(null)).toBe("starter");
  });

  it("featuresFor expone los proveedores correctos para starter y pro", () => {
    expect(featuresFor("starter").providersIA).toEqual(["gemini", "drael"]);
    expect(featuresFor("pro").providersIA).toEqual(["gemini", "openai", "anthropic", "drael"]);
  });

  it("allowsProvider bloquea openai/anthropic en starter y los permite en planes superiores", () => {
    expect(allowsProvider("starter", "gemini")).toBe(true);
    expect(allowsProvider("starter", "drael")).toBe(true);
    expect(allowsProvider("starter", "openai")).toBe(false);
    expect(allowsProvider("starter", "anthropic")).toBe(false);
    expect(allowsProvider("pro", "openai")).toBe(true);
    expect(allowsProvider("enterprise", "anthropic")).toBe(true);
    expect(allowsProvider("master", "openai")).toBe(true);
    expect(allowsProvider("cortesia", "anthropic")).toBe(true);
  });
});
