import { describe, expect, it } from "vitest";
import {
  defaultHours,
  getNextBusinessHoursOpen,
  isWithinBusinessHours,
  type BusinessHours,
} from "../business-hours";

describe("business-hours", () => {
  it("retorna true cuando enabled=false o config nula", () => {
    expect(isWithinBusinessHours(null, new Date("2026-12-23T03:00:00Z"))).toBe(true);
    expect(isWithinBusinessHours(defaultHours(), new Date("2026-12-27T15:00:00Z"))).toBe(true);
  });

  it("evalúa correctamente horario laboral y pausa en America/Sao_Paulo", () => {
    const cfg: BusinessHours = {
      enabled: true,
      timezone: "America/Sao_Paulo",
      dias: {
        "0": null,
        "1": { abre: "09:00", fecha: "18:00", pausa_ativa: true, pausa_abre: "12:00", pausa_fecha: "13:00" },
        "2": null,
        "3": null,
        "4": null,
        "5": null,
        "6": null,
      },
    };
    // Lunes 2026-12-21 en BRT (-03:00)
    expect(isWithinBusinessHours(cfg, new Date("2026-12-21T13:00:00Z"))).toBe(true);  // 10:00 BRT
    expect(isWithinBusinessHours(cfg, new Date("2026-12-21T15:30:00Z"))).toBe(false); // 12:30 BRT (pausa)
    expect(isWithinBusinessHours(cfg, new Date("2026-12-21T21:00:00Z"))).toBe(false); // 18:00 BRT (cerrado)
  });

  it("maneja medianoche (00:15 BRT) en ventana que cruza medianoche sin fallo de hora 24", () => {
    const cfg: BusinessHours = {
      enabled: true,
      timezone: "America/Sao_Paulo",
      dias: {
        "0": { abre: "22:00", fecha: "02:00" },
        "1": { abre: "22:00", fecha: "02:00" },
        "2": null,
        "3": null,
        "4": null,
        "5": null,
        "6": null,
      },
    };
    // Lunes 00:15 BRT = 2026-12-21T03:15:00Z
    expect(isWithinBusinessHours(cfg, new Date("2026-12-21T03:15:00Z"))).toBe(true);
    // Lunes 03:00 BRT = 2026-12-21T06:00:00Z
    expect(isWithinBusinessHours(cfg, new Date("2026-12-21T06:00:00Z"))).toBe(false);
  });

  it("getNextBusinessHoursOpen encuentra la apertura exacta del lunes 09:00 BRT", () => {
    const cfg: BusinessHours = { ...defaultHours(), enabled: true };
    const sundayNoonBrt = new Date("2026-12-20T15:00:00Z"); // Domingo 12:00 BRT
    const next = getNextBusinessHoursOpen(cfg, sundayNoonBrt);
    expect(next.toISOString()).toBe("2026-12-21T12:00:00.000Z"); // Lunes 09:00 BRT
  });
});
