import { describe, expect, it } from "vitest";
import { customRange, labelOf, monthRange, prevMonthRange, previousOf } from "../comercial-range";

describe("comercial-range", () => {
  it("calcula monthRange y prevMonthRange correctamente en cambio de año", () => {
    const jan = new Date(2026, 0, 15, 12, 0, 0);
    const cur = monthRange(jan);
    const prev = prevMonthRange(jan);
    expect(new Date(cur.from).getFullYear()).toBe(2026);
    expect(new Date(cur.from).getMonth()).toBe(0);
    expect(new Date(cur.to).getMonth()).toBe(1);
    expect(new Date(prev.from).getFullYear()).toBe(2025);
    expect(new Date(prev.from).getMonth()).toBe(11);
    expect(prev.to).toBe(cur.from);
  });

  it("customRange convierte YYYY-MM-DD a rango semiabierto inclusivo del último día", () => {
    const r = customRange("2026-12-01", "2026-12-03");
    const spanDays = (new Date(r.to).getTime() - new Date(r.from).getTime()) / 86_400_000;
    expect(Math.round(spanDays)).toBe(3);
  });

  it("previousOf devuelve el período inmediato anterior con igual duración", () => {
    const r = customRange("2026-12-10", "2026-12-14");
    const p = previousOf(r);
    expect(p.to).toBe(r.from);
    expect(new Date(p.to).getTime() - new Date(p.from).getTime()).toBe(
      new Date(r.to).getTime() - new Date(r.from).getTime(),
    );
  });

  it("previousOf evita span cero o negativo cuando to <= from", () => {
    const iso = "2026-12-10T00:00:00.000Z";
    const p = previousOf({ from: iso, to: iso });
    expect(new Date(p.from).getTime()).toBeLessThan(new Date(p.to).getTime());
  });

  it("labelOf formatea un rango con separador", () => {
    const r = customRange("2026-12-01", "2026-12-31");
    expect(labelOf(r)).toContain("—");
  });
});
