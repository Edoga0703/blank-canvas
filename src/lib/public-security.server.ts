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
