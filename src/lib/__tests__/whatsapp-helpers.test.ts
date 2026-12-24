import { describe, expect, it } from "vitest";
import { deriveInstanceName, sortInstances } from "../whatsapp-helpers";

describe("whatsapp-helpers", () => {
  it("deriveInstanceName genera prefijo dapi_ con primeros 8 hex del companyId y sufijo opcional", () => {
    expect(deriveInstanceName("12345678-abcd-ef01-2345-6789abcdef01")).toBe("dapi_12345678");
    expect(deriveInstanceName("12345678-abcd-ef01-2345-6789abcdef01", "ventas")).toBe("dapi_12345678_ventas");
  });

  it("sortInstances prioriza connected > connecting > otros, oficial > dapi y luego updated_at DESC", () => {
    const input = [
      { id: "disc", status: "disconnected", provider: "oficial_meta", updated_at: "2026-12-24T10:00:00Z" },
      { id: "conn-dapi-new", status: "connected", provider: "dapi", updated_at: "2026-12-24T12:00:00Z" },
      { id: "conn-meta-old", status: "connected", provider: "oficial_meta", updated_at: "2026-12-20T08:00:00Z" },
      { id: "conn-meta-new", status: "connected", provider: "dapi_official", updated_at: "2026-12-24T09:00:00Z" },
      { id: "connecting", status: "connecting", provider: "dapi", updated_at: "2026-12-24T11:00:00Z" },
    ];
    const sorted = sortInstances(input);
    expect(sorted.map((r) => r.id)).toEqual([
      "conn-meta-new",
      "conn-meta-old",
      "conn-dapi-new",
      "connecting",
      "disc",
    ]);
    // No debe mutar el arreglo original
    expect(input[0].id).toBe("disc");
  });
});
