import { describe, expect, it } from "vitest";
import { assertMetaResponseWindow, getMetaResponseWindow } from "../meta-response-window.server";

function makeMockAdmin(rowsByInstance: Record<string, string | null>) {
  const capturedFilters: Array<{ col: string; val: any }> = [];
  const admin = {
    from: () => {
      const state: { instanceId: string | null } = { instanceId: null };
      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          capturedFilters.push({ col, val });
          if (col === "instance_id") state.instanceId = String(val);
          return chain;
        },
        in: (col: string, val: any) => {
          capturedFilters.push({ col, val });
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          const ts = state.instanceId ? (rowsByInstance[state.instanceId] ?? null) : (rowsByInstance.default ?? null);
          return { data: ts ? { created_at: ts, provider_timestamp: ts } : null, error: null };
        },
      };
      return chain;
    },
  };
  return { admin, capturedFilters };
}

describe("Meta response window (24h WA per-instance & 7d HUMAN_AGENT for IG/Messenger)", () => {
  const now = new Date("2026-12-27T20:00:00.000Z");

  it("filtra por instance_id en WhatsApp Oficial para no mezclar ventanas entre 2 líneas", async () => {
    const { admin, capturedFilters } = makeMockAdmin({
      "inst-ventas": new Date(now.getTime() - 2 * 3600_000).toISOString(),
      "inst-soporte": null,
    });

    const ventasWin = await getMetaResponseWindow(admin, {
      companyId: "c1",
      provider: "oficial_meta",
      contactId: "584141234567",
      instanceId: "inst-ventas",
      now,
    });
    expect(ventasWin.open).toBe(true);
    expect(ventasWin.windowHours).toBe(24);
    expect(capturedFilters).toContainEqual({ col: "instance_id", val: "inst-ventas" });

    const soporteWin = await getMetaResponseWindow(admin, {
      companyId: "c1",
      provider: "oficial_meta",
      contactId: "584141234567",
      instanceId: "inst-soporte",
      now,
    });
    expect(soporteWin.open).toBe(false);
    await expect(
      assertMetaResponseWindow(admin, {
        companyId: "c1",
        provider: "oficial_meta",
        contactId: "584141234567",
        instanceId: "inst-soporte",
        now,
      }),
    ).rejects.toThrow(/Fuera de la ventana de respuesta de 24 horas.*plantilla HSM aprobada/i);
  });

  it("respeta la ventana oficial de 7 días (HUMAN_AGENT) en Messenger/Instagram cuando allowHumanAgentTag=true", async () => {
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 3600_000).toISOString();
    const { admin } = makeMockAdmin({ default: threeDaysAgo });

    // Sin tag HUMAN_AGENT (automatización/IA): bloqueado a las 24h
    const botWin = await getMetaResponseWindow(admin, {
      companyId: "c1",
      provider: "meta_messenger",
      contactId: "psid_123",
      allowHumanAgentTag: false,
      now,
    });
    expect(botWin.open).toBe(false);
    expect(botWin.windowHours).toBe(24);

    // Con tag HUMAN_AGENT (agente humano): abierto hasta 7 días
    const humanWin = await getMetaResponseWindow(admin, {
      companyId: "c1",
      provider: "meta_messenger",
      contactId: "psid_123",
      allowHumanAgentTag: true,
      now,
    });
    expect(humanWin.open).toBe(true);
    expect(humanWin.windowHours).toBe(168);
  });

  it("bloquea Messenger/Instagram incluso con HUMAN_AGENT cuando pasaron más de 7 días", async () => {
    const eightDaysAgo = new Date(now.getTime() - 8 * 24 * 3600_000).toISOString();
    const { admin } = makeMockAdmin({ default: eightDaysAgo });

    await expect(
      assertMetaResponseWindow(admin, {
        companyId: "c1",
        provider: "meta_instagram",
        contactId: "ig_999",
        allowHumanAgentTag: true,
        now,
      }),
    ).rejects.toThrow(/Fuera de la ventana de respuesta de 7 días de Instagram/i);
  });

  it("reconoce los errores en español de ventana 24h/7d como permanentes en isPermanentMetaSendError", async () => {
    const { isPermanentMetaSendError } = await import("../whatsapp-helpers");
    const { admin } = makeMockAdmin({ "inst-soporte": null });

    let waErr = "";
    try {
      await assertMetaResponseWindow(admin, {
        companyId: "c1",
        provider: "oficial_meta",
        contactId: "584141234567",
        instanceId: "inst-soporte",
        now,
      });
    } catch (e: any) {
      waErr = String(e?.message || "");
    }
    expect(isPermanentMetaSendError("oficial_meta", waErr)).toBe(true);
    expect(isPermanentMetaSendError("dapi_official", waErr)).toBe(true);
    expect(isPermanentMetaSendError("meta_instagram", "Fuera de la ventana de respuesta de 7 días de Instagram")).toBe(true);
    expect(isPermanentMetaSendError("dapi", waErr)).toBe(false);
  });
});
