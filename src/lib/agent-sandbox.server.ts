// Sandbox seguro de pruebas para Webhooks y APIs externas del Copilot

export interface WebhookTestParams {
  url: string;
  method?: "GET" | "POST" | "PUT";
  headers?: Record<string, string>;
  body?: any;
}

export interface WebhookTestResult {
  ok: boolean;
  status: number;
  statusText: string;
  latencyMs: number;
  responseSample: any;
  error?: string;
}

/**
 * Valida que una URL no intente atacar IPs de metadatos de nube o loopback interno
 */
export function isSafeUrl(rawUrl: string, opts?: { allowHttp?: boolean }): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const allowedProtocols = opts?.allowHttp ? ["https:", "http:"] : ["https:"];
    if (!allowedProtocols.includes(parsed.protocol)) return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.startsWith("127.") ||
      host.startsWith("0.") ||
      host.startsWith("169.254.") ||
      host === "::" ||
      host === "::1" ||
      /^(?:0+:){7}0+$/.test(host) ||
      /^::ffff:/i.test(host) ||
      /^(?:0+:){5}ffff:/i.test(host) ||
      /^64:ff9b:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      host === "metadata.google.internal" ||
      host.endsWith(".internal") ||
      host.endsWith(".local") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host) ||
      /^0\d+\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Ejecuta una petición de prueba en el sandbox con timeout controlado
 */
export async function testExternalWebhook(params: WebhookTestParams): Promise<WebhookTestResult> {
  const start = Date.now();
  const rawUrl = (params.url || "").trim();

  if (!rawUrl) {
    return {
      ok: false,
      status: 400,
      statusText: "Bad Request",
      latencyMs: 0,
      responseSample: null,
      error: "La URL del webhook es requerida.",
    };
  }

  if (!isSafeUrl(rawUrl)) {
    return {
      ok: false,
      status: 403,
      statusText: "Forbidden",
      latencyMs: 0,
      responseSample: null,
      error: "La URL proporcionada no es válida o apunta a una dirección no permitida.",
    };
  }

  try {
    const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
    await assertSafeWebhookUrlWithDns(rawUrl);
  } catch {
    return {
      ok: false,
      status: 403,
      statusText: "Forbidden",
      latencyMs: Date.now() - start,
      responseSample: null,
      error: "La URL proporcionada resuelve a una dirección privada o no permitida.",
    };
  }

  const method = (params.method || "POST").toUpperCase();
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "User-Agent": "Capiconversa-Copilot-Sandbox/1.0",
    ...(params.headers || {}),
  };

  let bodyStr: string | undefined = undefined;
  if (method === "POST" || method === "PUT") {
    if (params.body != null) {
      if (typeof params.body === "string") {
        bodyStr = params.body;
      } else {
        bodyStr = JSON.stringify(params.body);
        if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
      }
    } else {
      bodyStr = JSON.stringify({});
      if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
    }
  }

  try {
    const res = await fetch(rawUrl, {
      method,
      headers,
      body: bodyStr,
      redirect: "manual",
      signal: AbortSignal.timeout(8000), // 8s timeout máximo
    });

    const latencyMs = Date.now() - start;
    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        status: 403,
        statusText: "Forbidden",
        latencyMs,
        responseSample: null,
        error: `Redirección bloqueada por seguridad SSRF (HTTP ${res.status}).`,
      };
    }
    const contentType = res.headers.get("content-type") || "";
    const MAX_SANDBOX_BYTES = 256 * 1024;
    const rawBuf = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const rawText = new TextDecoder("utf-8", { fatal: false }).decode(rawBuf.subarray(0, MAX_SANDBOX_BYTES));

    let responseSample: any = null;
    if (contentType.includes("application/json")) {
      try {
        responseSample = JSON.parse(rawText);
      } catch {
        responseSample = rawText.slice(0, 1000);
      }
    } else {
      responseSample = rawText.slice(0, 1000);
    }

    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText || (res.ok ? "OK" : "Error"),
      latencyMs,
      responseSample,
      error: res.ok ? undefined : `El endpoint respondió con HTTP ${res.status}: ${res.statusText}`,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - start;
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return {
      ok: false,
      status: isTimeout ? 408 : 500,
      statusText: isTimeout ? "Request Timeout" : "Network Error",
      latencyMs,
      responseSample: null,
      error: isTimeout
        ? "Tiempo de espera agotado (timeout de 8s). El servidor no respondió a tiempo."
        : `Fallo de conexión: ${err?.message || "Error desconocido"}`,
    };
  }
}
