import { describe, expect, it } from "vitest";
import { formatLocationMessageText, parseLocationText } from "../location-format";

describe("location-format", () => {
  it("formats location with name and address without duplicating address", () => {
    const out = formatLocationMessageText({
      latitude: 10.4806,
      longitude: -66.9036,
      name: "Oficina Caracas",
      address: "Av. Principal",
    });
    expect(out).toBe(
      "📍 Localização: Oficina Caracas — Av. Principal\nhttps://www.google.com/maps?q=10.4806,-66.9036",
    );

    const dedup = formatLocationMessageText({
      latitude: -23.5505,
      longitude: -46.6333,
      name: "Rua Augusta 100",
      address: "rua augusta 100",
    });
    expect(dedup).toBe(
      "📍 Localização: Rua Augusta 100\nhttps://www.google.com/maps?q=-23.5505,-46.6333",
    );
  });

  it("parses Google Maps URL format with and without label", () => {
    expect(
      parseLocationText(
        "📍 Ubicación: Café Centro\nhttps://www.google.com/maps?q=10.4806,-66.9036",
      ),
    ).toEqual({ lat: 10.4806, lng: -66.9036, label: "Café Centro" });

    expect(
      parseLocationText(
        "📍 Location\nhttps://maps.google.com/?query=-23.55,-46.63",
      ),
    ).toEqual({ lat: -23.55, lng: -46.63, label: null });
  });

  it("parses legacy coordinate format with optional parenthesized label", () => {
    expect(
      parseLocationText("📍 Localização: 10.4806, -66.9036 (Sucursal Este)"),
    ).toEqual({ lat: 10.4806, lng: -66.9036, label: "Sucursal Este" });

    expect(parseLocationText("📍 -23.55, -46.63")).toEqual({
      lat: -23.55,
      lng: -46.63,
      label: null,
    });
  });

  it("strips bare coordinate label from Google Maps URL message", () => {
    expect(
      parseLocationText(
        "📍 Localização: 10.4806, -66.9036\nhttps://www.google.com/maps?q=10.4806,-66.9036",
      ),
    ).toEqual({ lat: 10.4806, lng: -66.9036, label: null });
  });

  it("returns null for empty or non-location messages", () => {
    expect(parseLocationText(null)).toBeNull();
    expect(parseLocationText("")).toBeNull();
    expect(parseLocationText("Hola, te envío la dirección")).toBeNull();
    expect(parseLocationText("📍 Sin coordenadas")).toBeNull();
  });
});

