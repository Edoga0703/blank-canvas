export type ParsedLocation = {
  lat: number;
  lng: number;
  label?: string | null;
};

/**
 * Formatea una ubicación recibida o enviada en texto estándar reconocible por <ChatLocation />.
 */
export function formatLocationMessageText(input: {
  latitude: number;
  longitude: number;
  name?: string | null;
  address?: string | null;
}): string {
  const lat = Number(input.latitude);
  const lng = Number(input.longitude);
  const cleanName = String(input.name ?? "").trim();
  const cleanAddr = String(input.address ?? "").trim();
  const parts: string[] = [];
  if (cleanName) parts.push(cleanName);
  if (cleanAddr && !cleanName.toLowerCase().includes(cleanAddr.toLowerCase())) {
    parts.push(cleanAddr);
  }
  const label = parts.join(" — ");
  const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
  return label ? `📍 Localização: ${label}\n${mapsUrl}` : `📍 Localização\n${mapsUrl}`;
}

/**
 * Detecta mensajes de ubicación guardados con URL de Google Maps o en formato legado "📍 Localização: lat, lng".
 */
export function parseLocationText(texto?: string | null): ParsedLocation | null {
  if (!texto || !texto.includes("📍")) return null;

  const urlMatch = texto.match(
    /maps(?:\.google\.com)?(?:\/dir)?\/?\?(?:[^ \n]*?&)?(?:q|query|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i,
  );
  if (urlMatch) {
    const lat = Number(urlMatch[1]);
    const lng = Number(urlMatch[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const firstLine = texto.split("\n")[0] ?? "";
    const cleaned = firstLine
      .replace(/^📍\s*/, "")
      .replace(/^(?:Localização|Ubicación|Location):?\s*/i, "")
      .replace(/https?:\/\/\S+/gi, "")
      .trim();
    const isJustCoords = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(cleaned);
    return { lat, lng, label: !cleaned || isJustCoords ? null : cleaned };
  }

  // Retrocompatibilidad con registros anteriores guardados sin enlace de Google Maps
  const legacyMatch = texto.match(
    /📍\s*(?:Localização|Ubicación|Location)?\s*:?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*\(([^)]+)\))?/i,
  );
  if (legacyMatch) {
    const lat = Number(legacyMatch[1]);
    const lng = Number(legacyMatch[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const legacyLabel = legacyMatch[3]?.trim() || null;
    return { lat, lng, label: legacyLabel };
  }

  return null;
}
