import { createHash, timingSafeEqual } from "node:crypto";

const DEFAULT_PUBLIC_ORIGIN = "https://capiconversa.com";
const PROD_ALLOWED_HOSTS = new Set([
  "capiconversa.com",
  "www.capiconversa.com",
]);
const DEV_ALLOWED_HOSTS = new Set([
  "localhost:3000",
  "127.0.0.1:3000",
]);

/**
 * Resuelve el origen público canónico de la app de forma segura (anti Host-header spoofing).
 * Usar `allowLocalhost: false` al construir URLs de webhook que servicios externos (Google/Meta) deben invocar.
 */
export function resolvePublicAppOrigin(
  request?: Request,
  opts?: { allowLocalhost?: boolean },
): string {
  const allowLocalhost = opts?.allowLocalhost !== false;
  const envUrl = (process.env.PUBLIC_APP_URL || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol === "https:" || (allowLocalhost && parsed.protocol === "http:" && isLocal)) {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // ignorar URL inválida en env y continuar al fallback seguro
    }
  }

  if (request) {
    try {
      const url = new URL(request.url);
      const host = url.host.toLowerCase();
      if (PROD_ALLOWED_HOSTS.has(host)) {
        return `https://${host}`;
      }
      if (allowLocalhost && DEV_ALLOWED_HOSTS.has(host)) {
        return url.origin;
      }
    } catch {
      // ignorar request.url inválida
    }
  }

  return DEFAULT_PUBLIC_ORIGIN;
}

/**
 * Comparación en tiempo constante resistente a diferencias de longitud (SHA-256 + timingSafeEqual).
 */
export function safeTokenEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ha = createHash("sha256").update(String(a), "utf8").digest();
  const hb = createHash("sha256").update(String(b), "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Guardia anti-SSRF endurecida: bloquea localhost, rangos privados/link-local/CGNAT,
 * IPv6 privados/mapeados y representaciones IPv4 decimal/octal/hexadecimal.
 */
export function isSafeUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return false;
  }
  if (
    host === "::" ||
    host === "::1" ||
    /^(?:0+:){7}0+$/.test(host) ||
    /^fe[89ab][0-9a-f]:/i.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) ||
    host.startsWith("::ffff:") ||
    /^(?:0+:){5}ffff:/i.test(host) ||
    host.startsWith("64:ff9b:")
  ) {
    return false;
  }
  // IPv4 decimal / octal / hex puro
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split(".").map((p) => Number(p));
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  return true;
}
