import { isSafeUrl } from "@/lib/public-security.server";
import { assertSafeWebhookUrlWithDns } from "@/lib/automations/http-security.server";

export type SafeFetchOptions = {
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  maxHops?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Permite saltar resolución DoH en pruebas unitarias controladas. */
  skipDnsCheck?: boolean;
};

export type SafeFetchResult = {
  response: Response | null;
  finalUrl: string;
  hops: number;
  blockedReason?: string;
};

const SENSITIVE_REDIRECT_HEADERS = new Set(["authorization", "cookie", "x-api-key"]);

function stripSensitiveHeadersForCrossOrigin(
  headers: Record<string, string>,
  fromUrl: string,
  toUrl: string,
): Record<string, string> {
  try {
    const a = new URL(fromUrl);
    const b = new URL(toUrl);
    if (a.origin === b.origin) return { ...headers };
  } catch {
    // if URL parse fails, strip conservatively
  }
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!SENSITIVE_REDIRECT_HEADERS.has(k.toLowerCase())) {
      next[k] = v;
    }
  }
  return next;
}

/**
 * Descarga segura con seguimiento controlado de redirecciones 3xx (ej. D-API -> Backblaze B2).
 * Valida anti-SSRF (URL + DNS) en CADA salto y elimina headers sensibles al cambiar de origen.
 */
export async function fetchSafeWithRedirects(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const maxHops = Math.max(0, Math.min(5, options.maxHops ?? 2));
  const timeoutMs = options.timeoutMs ?? 15_000;
  const method = options.method ?? "GET";
  const fetchFn = options.fetchImpl ?? fetch;

  let currentUrl = String(rawUrl || "").trim();
  let currentHeaders: Record<string, string> = { ...(options.headers ?? {}) };

  for (let hop = 0; hop <= maxHops; hop++) {
    if (!isSafeUrl(currentUrl)) {
      return { response: null, finalUrl: currentUrl, hops: hop, blockedReason: "unsafe_url" };
    }
    if (!options.skipDnsCheck) {
      try {
        await assertSafeWebhookUrlWithDns(currentUrl);
      } catch (err: any) {
        return {
          response: null,
          finalUrl: currentUrl,
          hops: hop,
          blockedReason: err?.message || "unsafe_dns",
        };
      }
    }

    let resp: Response;
    try {
      resp = await fetchFn(currentUrl, {
        method,
        headers: Object.keys(currentHeaders).length > 0 ? currentHeaders : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err: any) {
      return {
        response: null,
        finalUrl: currentUrl,
        hops: hop,
        blockedReason: err?.message || "fetch_failed",
      };
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get("location");
      // Liberar el cuerpo del 3xx para no filtrar sockets
      try {
        await resp.body?.cancel();
      } catch {
        // ignore
      }
      if (!location) {
        return { response: null, finalUrl: currentUrl, hops: hop, blockedReason: "redirect_without_location" };
      }
      if (hop === maxHops) {
        return { response: null, finalUrl: currentUrl, hops: hop, blockedReason: "max_redirects_exceeded" };
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        return { response: null, finalUrl: currentUrl, hops: hop, blockedReason: "invalid_redirect_url" };
      }
      currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders, currentUrl, nextUrl);
      currentUrl = nextUrl;
      continue;
    }

    return { response: resp, finalUrl: currentUrl, hops: hop };
  }

  return { response: null, finalUrl: currentUrl, hops: maxHops, blockedReason: "max_redirects_exceeded" };
}

/**
 * Lee el cuerpo de un Response aplicando un límite estricto de bytes en streaming
 * (evita OOM incluso si el servidor upstream miente u omite Content-Length).
 */
export async function readResponseBytesCapped(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declaredLen = Number(res.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    try {
      await res.body?.cancel();
    } catch {
      // ignore
    }
    return null;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > maxBytes) return null;
    return new Uint8Array(ab);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => null);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (total === 0) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
