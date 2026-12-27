import { describe, expect, it } from "vitest";
import { isLidNumber, isNonContactJid } from "../jid";

describe("jid", () => {
  it("identifica grupos, broadcast, newsletter, status y formato criador-timestamp como no-contacto", () => {
    expect(isNonContactJid("120363012345678901@g.us")).toBe(true);
    expect(isNonContactJid("status@broadcast")).toBe(true);
    expect(isNonContactJid("status@s.whatsapp.net")).toBe(true);
    expect(isNonContactJid("12345@newsletter")).toBe(true);
    expect(isNonContactJid(null, "120363012345678901")).toBe(true);
    expect(isNonContactJid("5511999999999-1700000000@g.us")).toBe(true);
    // Sin @g.us: ejercita directamente el fallback criador-timestamp
    expect(isNonContactJid("5511999999999-1700000000")).toBe(true);
  });

  it("permite contactos individuales y @lid", () => {
    expect(isNonContactJid("5511999999999@s.whatsapp.net")).toBe(false);
    expect(isNonContactJid("123456789012345@lid")).toBe(false);
    expect(isNonContactJid("120363012345678901@lid")).toBe(false);
    expect(isNonContactJid(null, null)).toBe(false);
    expect(isNonContactJid("", "")).toBe(false);
  });

  it("identifica correctamente números LID (frontera 14 vs 15 dígitos) sin confundir grupos 120363", () => {
    expect(isLidNumber("123456789012345@lid")).toBe(true);
    expect(isLidNumber("123456789012345")).toBe(true);
    expect(isLidNumber("12345678901234")).toBe(false);
    expect(isLidNumber("120363012345678901")).toBe(false);
    expect(isLidNumber("5511999999999")).toBe(false);
    expect(isLidNumber(null)).toBe(false);
  });
});
