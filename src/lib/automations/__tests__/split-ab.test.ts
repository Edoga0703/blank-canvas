import { describe, it, expect } from "vitest";
import { pickDeterministicAbVariant } from "../registry.server";

describe("control.split_ab determinism (V22A)", () => {
  const variants = [
    { id: "variant_a", weight: 70 },
    { id: "variant_b", weight: 30 },
  ];

  it("always returns the same variant for the same contact/node seed", () => {
    const seed = "wf-1:node-ab:card-12345";
    const first = pickDeterministicAbVariant(seed, variants);
    for (let i = 0; i < 20; i++) {
      expect(pickDeterministicAbVariant(seed, variants)).toBe(first);
    }
  });

  it("respects roughly a 70/30 distribution across 1,000 distinct contacts", () => {
    let countA = 0;
    const total = 1000;
    for (let i = 0; i < total; i++) {
      const v = pickDeterministicAbVariant(`wf-1:node-ab:contact-${i}`, variants);
      if (v === "variant_a") countA++;
    }
    expect(countA).toBeGreaterThan(630);
    expect(countA).toBeLessThan(770);
  });
});
