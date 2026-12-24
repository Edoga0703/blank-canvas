import { createHmac, timingSafeEqual } from "node:crypto";
import { getMetaWhatsAppConfig } from "@/lib/meta-whatsapp-config.server";
import { getMetaAppSecrets } from "@/lib/meta-config.server";

export type MetaSignedRequestPayload = {
  user_id?: string;
  algorithm?: string;
  issued_at?: number;
  [key: string]: unknown;
};

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
  return Buffer.from(padded, "base64");
}

const MAX_SIGNED_REQUEST_BYTES = 64 * 1024;

export async function extractSignedRequestFromBody(request: Request): Promise<string> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_SIGNED_REQUEST_BYTES) return "";
  const rawText = await request.text();
  if (!rawText || Buffer.byteLength(rawText, "utf8") > MAX_SIGNED_REQUEST_BYTES) return "";
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/json")) {
    try {
      const json = JSON.parse(rawText) as Record<string, unknown>;
      return String(json?.signed_request || "").trim();
    } catch {
      return "";
    }
  }
  const params = new URLSearchParams(rawText);
  const fromForm = params.get("signed_request");
  if (fromForm) return fromForm.trim();
  try {
    const json = JSON.parse(rawText) as Record<string, unknown>;
    return String(json?.signed_request || "").trim();
  } catch {
    return "";
  }
}

export async function verifyMetaSignedRequest(
  signedRequest: string,
): Promise<{ ok: true; payload: MetaSignedRequestPayload } | { ok: false; error: string }> {
  const raw = String(signedRequest || "").trim();
  if (!raw || !raw.includes(".")) {
    return { ok: false, error: "missing_or_malformed_signed_request" };
  }

  const parts = raw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, error: "invalid_signed_request_format" };
  }

  const [encodedSig, encodedPayload] = parts;
  let sigBuf: Buffer;
  let payload: MetaSignedRequestPayload;

  try {
    sigBuf = base64UrlToBuffer(encodedSig);
    const payloadStr = base64UrlToBuffer(encodedPayload).toString("utf8");
    payload = JSON.parse(payloadStr) as MetaSignedRequestPayload;
  } catch {
    return { ok: false, error: "invalid_base64_or_json" };
  }

  const algo = String(payload?.algorithm || "HMAC-SHA256").toUpperCase();
  if (algo !== "HMAC-SHA256") {
    return { ok: false, error: "unsupported_algorithm" };
  }

  const waCfg = await getMetaWhatsAppConfig().catch(() => null);
  const legacySecrets = await getMetaAppSecrets().catch(() => []);
  const secrets = Array.from(
    new Set([waCfg?.appSecret || "", ...legacySecrets].map((s) => s.trim()).filter(Boolean)),
  );

  if (secrets.length === 0) {
    return { ok: false, error: "app_secret_not_configured" };
  }

  const valid = secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(encodedPayload).digest();
    return expected.length === sigBuf.length && timingSafeEqual(expected, sigBuf);
  });

  if (!valid) {
    return { ok: false, error: "invalid_signature" };
  }

  return { ok: true, payload };
}
