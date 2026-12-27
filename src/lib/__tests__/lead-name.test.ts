import { describe, expect, it } from "vitest";
import { firstNameOrEmpty, isGenericLeadName } from "../lead-name";

describe("lead-name", () => {
  it("detecta nombres genéricos: vacío, Contato N, Lead y solo número", () => {
    expect(isGenericLeadName("")).toBe(true);
    expect(isGenericLeadName(null)).toBe(true);
    expect(isGenericLeadName(undefined)).toBe(true);
    expect(isGenericLeadName("Contato 1234")).toBe(true);
    expect(isGenericLeadName("contato")).toBe(true);
    expect(isGenericLeadName("Lead")).toBe(true);
    expect(isGenericLeadName("+55 11 98765-4321")).toBe(true);
  });

  it("detecta el propio número como nombre (incluso con prefijo texto o corto) y no marca nombres reales cuando numero no tiene dígitos", () => {
    expect(isGenericLeadName("5511987654321", "+55 (11) 98765-4321")).toBe(true);
    // Ejercita específicamente la rama de comparación de dígitos contra `numero` (sin disparar el regex de solo número)
    expect(isGenericLeadName("tel 5511987654321", "+55 (11) 98765-4321")).toBe(true);
    expect(isGenericLeadName("1234", "1234")).toBe(true);
    expect(isGenericLeadName("María", "5511987654321")).toBe(false);
    // Regresión corregida: si ni nombre ni numero tienen dígitos, NO es genérico
    expect(isGenericLeadName("María", "manual:abc")).toBe(false);
  });

  it("acepta nombres reales", () => {
    expect(isGenericLeadName("María José")).toBe(false);
    expect(isGenericLeadName("Leadership Consulting")).toBe(false);
  });

  it("firstNameOrEmpty devuelve el primer nombre o vacío si es genérico", () => {
    expect(firstNameOrEmpty("María José Silva")).toBe("María");
    expect(firstNameOrEmpty("  Ana  Paula ")).toBe("Ana");
    expect(firstNameOrEmpty("Contato 42")).toBe("");
    expect(firstNameOrEmpty("tel 5511987654321", "5511987654321")).toBe("");
    expect(firstNameOrEmpty("María José", "manual:xyz")).toBe("María");
    expect(firstNameOrEmpty(null)).toBe("");
  });
});
