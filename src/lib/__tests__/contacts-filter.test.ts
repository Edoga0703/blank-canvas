import { describe, expect, it } from "vitest";
import {
  buildBlockedNumeroCandidates,
  combinePostgrestOrClauses,
  contactBlockKey,
  formatPostgrestInList,
} from "../contacts-filter";

describe("contacts-filter SQL helpers", () => {
  it("normaliza y expande variantes de números bloqueados (BR y VE)", () => {
    const candidates = buildBlockedNumeroCandidates([
      { numero: "+58 0414-1234567" },
      { numero: "5511987654321" },
      { numero: "manual:123" },
      { numero: "120363@g.us" },
    ]);

    expect(candidates).toContain("584141234567");
    expect(candidates).toContain("5511987654321");
    expect(candidates).toContain("551187654321");
    expect(candidates.some((c) => c.startsWith("manual:") || c.includes("@"))).toBe(false);
  });

  it("contactBlockKey ignora manuales y grupos y normaliza teléfonos reales", () => {
    expect(contactBlockKey("manual:abc")).toBe("");
    expect(contactBlockKey("12345@g.us")).toBe("");
    expect(contactBlockKey("+58 414-4302520")).toBe("584144302520");
  });

  it("formatea lista segura para PostgREST .not('numero', 'in', ...)", () => {
    expect(formatPostgrestInList(["584141234567", '55"11'])).toBe('("584141234567","55\\"11")');
  });

  it("combina múltiples cláusulas OR con and(or(...),or(...)) sin sobrescribirse", () => {
    expect(combinePostgrestOrClauses([])).toBeNull();
    expect(combinePostgrestOrClauses(["tipo_contato.is.null,tipo_contato.neq.interno"])).toBe(
      "tipo_contato.is.null,tipo_contato.neq.interno",
    );
    expect(
      combinePostgrestOrClauses([
        "tipo_contato.is.null,tipo_contato.neq.interno",
        "nome.ilike.%ana%,numero.ilike.%ana%",
      ]),
    ).toBe("and(or(tipo_contato.is.null,tipo_contato.neq.interno),or(nome.ilike.%ana%,numero.ilike.%ana%))");
  });
});
