// src/lib/automations/http-security.server.ts
const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^\[?::\]?$/,
  /^\[?::1\]?$/,
  /^\[?(?:0:){5}ffff:/i,
  /^\[?::ffff:/i,
  /^\[?64:ff9b:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /\.local$/i,
  /\.internal$/i,
  /^metadata\.google\.internal$/i,
];

export function assertSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL de webhook inválida.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Por segurança, apenas URLs HTTPS são permitidas em webhooks de saída.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credenciais embutidas na URL não são permitidas; use cabeçalhos.");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || PRIVATE_HOST_PATTERNS.some((rx) => rx.test(host))) {
    throw new Error(`Destino bloqueado por política anti-SSRF: ${host || parsed.hostname}`);
  }
  return parsed;
}

export function isPrivateIpAddress(ip: string): boolean {
  const cleaned = String(ip || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!cleaned) return true;

  // IPv6 privadas / reservadas / IPv4-mapped / NAT64
  if (cleaned.includes(":")) {
    if (cleaned === "::" || cleaned === "::1" || /^(?:0+:){7}0+$/.test(cleaned)) return true;
    if (cleaned.startsWith("::ffff:") || /^(?:0+:){5}ffff:/.test(cleaned)) return true;
    if (cleaned.startsWith("64:ff9b:")) return true;
    if (cleaned.startsWith("fe80:") || /^fe[89ab][0-9a-f]:/.test(cleaned)) return true;
    if (cleaned.startsWith("fc") || cleaned.startsWith("fd")) return true;
    return false;
  }

  // IPv4
  const parts = cleaned.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) return false;
  const [a, b] = parts.map((p) => Number(p));
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isIpLiteral(host: string): boolean {
  const cleaned = host.trim().replace(/^\[|\]$/g, "");
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned) || cleaned.includes(":");
}

export async function assertSafeWebhookUrlWithDns(
  rawUrl: string,
  dohFetch: typeof fetch = fetch
): Promise<URL> {
  const parsed = assertSafeWebhookUrl(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");

  if (isIpLiteral(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error(`Destino bloqueado por política anti-SSRF (DNS privado): ${host}`);
    }
    return parsed;
  }

  let verifiedResponses = 0;
  for (const type of ["A", "AAAA"] as const) {
    try {
      const res = await dohFetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
        {
          headers: { Accept: "application/dns-json" },
          signal: AbortSignal.timeout(1500),
        }
      );
      if (!res.ok) continue;
      const payload = (await res.json()) as {
        Answer?: Array<{ type?: number; data?: string }>;
      };
      if (!payload || typeof payload !== "object") continue;
      verifiedResponses += 1;
      for (const ans of payload.Answer || []) {
        if ((ans.type === 1 || ans.type === 28) && ans.data && isPrivateIpAddress(ans.data)) {
          throw new Error(
            `Destino bloqueado por política anti-SSRF (DNS privado): ${host} -> ${ans.data}`
          );
        }
      }
    } catch (err: any) {
      if (String(err?.message || "").includes("anti-SSRF")) {
        throw err;
      }
    }
  }

  if (verifiedResponses === 0) {
    throw new Error(`Destino bloqueado por política anti-SSRF (no se pudo verificar DNS público): ${host}`);
  }

  return parsed;
}

const SENSITIVE_HEADER_KEYS = /authorization|api[-_]?key|token|secret|cookie|password/i;

export function redactHeadersForLog(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    safe[k] = SENSITIVE_HEADER_KEYS.test(k) ? "***REDACTED***" : String(v).slice(0, 120);
  }
  return safe;
}
