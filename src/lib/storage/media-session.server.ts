import { createHmac, timingSafeEqual } from "node:crypto";

export const MEDIA_SESSION_COOKIE_NAME = "cc_media_sess";
export const MEDIA_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 horas

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSigningSecrets(): string[] {
  const list: string[] = [];
  const primary = (process.env.MEDIA_SIGNING_SECRET || "").trim();
  if (primary) list.push(primary);
  if (process.env.MEDIA_ALLOW_LEGACY_V1 === "true") {
    const prev = (process.env.MEDIA_SIGNING_SECRET_PREVIOUS || "").trim();
    if (prev && prev !== primary) list.push(prev);
  }
  return list;
}

export function signMediaSessionValue(
  companyId: string,
  userId: string,
  ttlSeconds = MEDIA_SESSION_TTL_SECONDS,
  nowMs = Date.now(),
): string {
  const secret = (process.env.MEDIA_SIGNING_SECRET || "").trim();
  if (!secret) {
    throw new Error("MEDIA_SIGNING_SECRET no está configurado en el servidor.");
  }
  if (!UUID_RE.test(companyId) || !UUID_RE.test(userId)) {
    throw new Error("Identificadores inválidos para sesión multimedia.");
  }
  const exp = nowMs + ttlSeconds * 1000;
  const sig = createHmac("sha256", secret)
    .update(`media-sess:${companyId}:${userId}:${exp}`)
    .digest("hex");
  return `${companyId}.${userId}.${exp}.${sig}`;
}

export function verifyMediaSessionValue(
  rawValue: string | null | undefined,
  nowMs = Date.now(),
): { companyId: string; userId: string; exp: number } | null {
  if (!rawValue) return null;
  const parts = rawValue.trim().split(".");
  if (parts.length !== 4) return null;
  const [companyId, userId, expStr, sig] = parts;
  if (!UUID_RE.test(companyId) || !UUID_RE.test(userId)) return null;
  if (!/^\d{10,16}$/.test(expStr)) return null;
  if (!/^[a-f0-9]{64}$/i.test(sig)) return null;

  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= nowMs) return null;

  const secrets = getSigningSecrets();
  if (secrets.length === 0) return null;

  const providedBuf = Buffer.from(sig, "hex");
  for (const sec of secrets) {
    const expectedHex = createHmac("sha256", sec)
      .update(`media-sess:${companyId}:${userId}:${exp}`)
      .digest("hex");
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)) {
      return { companyId, userId, exp };
    }
  }
  return null;
}

export function extractCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function verifyMediaSessionFromRequest(
  request: Request,
  nowMs = Date.now(),
): { companyId: string; userId: string; exp: number } | null {
  const cookieHeader = request.headers.get("cookie");
  const raw = extractCookieValue(cookieHeader, MEDIA_SESSION_COOKIE_NAME);
  return verifyMediaSessionValue(raw, nowMs);
}

export function isRequestHttps(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto") || "";
  if (proto.toLowerCase().includes("https")) return true;
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

export function buildMediaSessionSetCookie(
  companyId: string,
  userId: string,
  opts?: { ttlSeconds?: number; secure?: boolean },
): string {
  const ttlSeconds = opts?.ttlSeconds ?? MEDIA_SESSION_TTL_SECONDS;
  const secure = opts?.secure !== false;
  const value = signMediaSessionValue(companyId, userId, ttlSeconds);
  const attrs = [
    `${MEDIA_SESSION_COOKIE_NAME}=${value}`,
    "Path=/api/public/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${ttlSeconds}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearMediaSessionCookie(opts?: { secure?: boolean }): string {
  const secure = opts?.secure !== false;
  const attrs = [
    `${MEDIA_SESSION_COOKIE_NAME}=`,
    "Path=/api/public/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}
