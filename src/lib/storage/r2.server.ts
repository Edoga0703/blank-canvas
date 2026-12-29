import crypto from "node:crypto";
const { createHash, createHmac, randomUUID, timingSafeEqual } = crypto;
import {
  resolveActiveR2UploadConfig,
  resolveR2ConfigById,
  getCachedR2Config,
  getDefaultR2EnvConfig,
  recordStorageUsageDelta,
  type R2ResolvedConfig,
} from "./storage-pool.server";

export type R2Config = R2ResolvedConfig;

export type StoredMediaObject = {
  storageKey: string;
  storageUrl: string | null;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  storageAccountId?: string | null;
};

function getConfig(): R2Config {
  return getDefaultR2EnvConfig();
}

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET
  );
}

function hmac(key: string | Uint8Array, value: string): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function awsDate(date: Date): { amzDate: string; dateStamp: string } {
  const compact = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: compact, dateStamp: compact.slice(0, 8) };
}

function signingKey(secret: string, dateStamp: string): Buffer {
  const dateKey = hmac(`AWS4${secret}`, dateStamp);
  const regionKey = hmac(dateKey, "auto");
  const serviceKey = hmac(regionKey, "s3");
  return hmac(serviceKey, "aws4_request");
}

function encodePath(value: string): string {
  return value
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function safeFileName(value: string | null | undefined): string {
  const normalized = (value || "archivo")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return normalized || "archivo";
}

function objectParts(config: R2Config, storageKey: string) {
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodePath(config.bucket)}/${encodePath(storageKey)}`;
  return { host, canonicalUri, endpoint: `https://${host}${canonicalUri}` };
}

function permanentUrl(config: R2Config, storageKey: string): string | null {
  return config.publicBaseUrl ? `${config.publicBaseUrl}/${encodePath(storageKey)}` : null;
}

export async function storeMediaObject(input: {
  companyId: string;
  bytes: Uint8Array | ArrayBuffer;
  mimeType?: string | null;
  fileName?: string | null;
  occurredAt?: string | Date | null;
  storageAccountId?: string | null;
  prefix?: string | null;
  fixedStorageKey?: string | null;
}): Promise<StoredMediaObject> {
  const bytes = input.bytes instanceof ArrayBuffer ? new Uint8Array(input.bytes) : input.bytes;
  if (bytes.byteLength === 0) throw new Error("El archivo recibido esta vacio.");

  // Resolver cuenta R2 activa desde el pool (o usar la cuenta indicada o fallback a env)
  const config = input.storageAccountId
    ? await resolveR2ConfigById(input.storageAccountId, input.companyId)
    : await resolveActiveR2UploadConfig({ companyId: input.companyId, sizeBytes: bytes.byteLength });

  if (bytes.byteLength > config.maxFileBytes) {
    throw new Error(`El archivo supera el limite de ${config.maxFileBytes} bytes.`);
  }

  const digest = sha256(bytes);
  const fileName = safeFileName(input.fileName);
  const mimeType = input.mimeType?.trim() || "application/octet-stream";
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) throw new Error("La fecha del archivo no es valida.");
  const year = occurredAt.getUTCFullYear();
  const month = String(occurredAt.getUTCMonth() + 1).padStart(2, "0");
  const cleanPrefix = (input.prefix || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const pathBase = cleanPrefix ? `${input.companyId}/${cleanPrefix}/${year}/${month}` : `${input.companyId}/${year}/${month}`;
  let storageKey = `${pathBase}/${digest.slice(0, 20)}-${randomUUID().slice(0, 8)}-${fileName}`;
  if (input.fixedStorageKey) {
    const trimmedFixed = input.fixedStorageKey.replace(/^\/+/, "");
    if (!trimmedFixed.startsWith(`${input.companyId}/`) || trimmedFixed.includes("..")) {
      throw new Error("fixedStorageKey inválido.");
    }
    storageKey = trimmedFixed;
  }
  const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
  const payloadHash = digest;
  const now = new Date();
  const { amzDate, dateStamp } = awsDate(now);
  const canonicalHeaders = `content-type:${mimeType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(30_000),
    method: "PUT",
    headers: {
      Authorization: authorization,
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Amz-Content-Sha256": payloadHash,
      "X-Amz-Date": amzDate,
    },
    body: Buffer.from(bytes),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`R2 rechazo el archivo (${response.status}): ${detail || response.statusText}`);
  }

  // Registrar métrica de uso en el pool
  if (config.storageAccountId) {
    recordStorageUsageDelta(config.storageAccountId, bytes.byteLength, 1).catch(() => null);
  }

  return {
    storageKey,
    storageUrl: permanentUrl(config, storageKey),
    mimeType,
    fileName,
    sizeBytes: bytes.byteLength,
    sha256: digest,
    storageAccountId: config.storageAccountId,
  };
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Entrega acceso corto a objetos privados. Sincrónico para máxima compatibilidad. */
export function createR2DownloadUrl(
  storageKey: string,
  ttlSeconds?: number,
  storageAccountId?: string | null,
): string {
  const config = storageAccountId ? getCachedR2Config(storageAccountId) : getConfig();
  const publicUrl = permanentUrl(config, storageKey);
  if (publicUrl) return publicUrl;

  const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
  const now = new Date();
  const { amzDate, dateStamp } = awsDate(now);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const expires = Math.min(604800, Math.max(1, ttlSeconds ?? config.signedUrlTtlSeconds));
  const queryEntries = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ].sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([key, value]) => `${encodeQuery(key)}=${encodeQuery(value)}`)
    .join("&");
  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  return `${endpoint}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Versión asíncrona que resuelve la cuenta exacta desde la base de datos si no estuviera en caché. */
export async function resolveR2DownloadUrlAsync(
  storageKey: string,
  ttlSeconds?: number,
  storageAccountId?: string | null,
): Promise<string> {
  const config = await resolveR2ConfigById(storageAccountId);
  const publicUrl = permanentUrl(config, storageKey);
  if (publicUrl) return publicUrl;

  const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
  const now = new Date();
  const { amzDate, dateStamp } = awsDate(now);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const expires = Math.min(604800, Math.max(1, ttlSeconds ?? config.signedUrlTtlSeconds));
  const queryEntries = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ].sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([key, value]) => `${encodeQuery(key)}=${encodeQuery(value)}`)
    .join("&");
  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  return `${endpoint}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Verifica se um objeto já foi carregado e está íntegro no R2 através de HEAD HTTP assinado (SigV4). */
export async function verifyR2ObjectExists(
  storageKey: string,
  storageAccountId?: string | null,
): Promise<{ exists: boolean; sizeBytes?: number; mimeType?: string }> {
  try {
    const config = await resolveR2ConfigById(storageAccountId);
    const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
    const now = new Date();
    const { amzDate, dateStamp } = awsDate(now);
    const payloadHash = sha256("");
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = [
      "HEAD",
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
      .update(stringToSign)
      .digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(endpoint, {
      method: "HEAD",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: authorization,
        "X-Amz-Content-Sha256": payloadHash,
        "X-Amz-Date": amzDate,
      },
    });
    if (res.ok) {
      const lengthHeader = res.headers.get("content-length");
      const sizeBytes = lengthHeader ? parseInt(lengthHeader, 10) : undefined;
      const mimeType = res.headers.get("content-type") || undefined;
      return { exists: true, sizeBytes, mimeType };
    }
    console.warn(`[verifyR2ObjectExists] HEAD ${storageKey} retornou HTTP ${res.status}`);
    return { exists: false };
  } catch (e) {
    console.warn("[verifyR2ObjectExists] Erro ao checar objeto R2:", e);
    return { exists: false };
  }
}

export async function createR2UploadTarget(input: {
  companyId: string;
  fileName?: string | null;
  mimeType?: string | null;
  sizeBytes: number;
  storageAccountId?: string | null;
  prefix?: string | null;
}): Promise<{
  uploadUrl: string;
  downloadUrl: string;
  storageKey: string;
  mimeType: string;
  storageAccountId: string | null;
  publicBaseUrl: string | null;
}> {
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    throw new Error("El tamaño del archivo no es válido.");
  }

  // Resolver la cuenta activa según la estrategia del pool
  const config = input.storageAccountId
    ? await resolveR2ConfigById(input.storageAccountId, input.companyId)
    : await resolveActiveR2UploadConfig({ companyId: input.companyId, sizeBytes: input.sizeBytes });

  if (input.sizeBytes > config.maxFileBytes) {
    throw new Error(`El archivo supera el límite de ${config.maxFileBytes} bytes.`);
  }

  const mimeType = (input.mimeType?.trim() || "application/octet-stream").replace(/[\r\n]/g, "");
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const cleanPrefix = (input.prefix || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const pathBase = cleanPrefix ? `${input.companyId}/${cleanPrefix}/${year}/${month}` : `${input.companyId}/${year}/${month}`;
  const storageKey = `${pathBase}/out-${randomUUID()}-${safeFileName(input.fileName)}`;
  const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
  const { amzDate, dateStamp } = awsDate(now);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const expires = Math.min(3600, config.signedUrlTtlSeconds);
  const queryEntries = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "content-type;host"],
  ].sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([key, value]) => `${encodeQuery(key)}=${encodeQuery(value)}`)
    .join("&");
  const canonicalHeaders = `content-type:${mimeType}\nhost:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "content-type;host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");

  // Registrar reserva provisional del tamaño del archivo en la cuenta
  if (config.storageAccountId) {
    recordStorageUsageDelta(config.storageAccountId, input.sizeBytes, 1).catch(() => null);
  }

  return {
    uploadUrl: `${endpoint}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    downloadUrl: createR2DownloadUrl(storageKey, undefined, config.storageAccountId),
    storageKey,
    mimeType,
    storageAccountId: config.storageAccountId,
    publicBaseUrl: permanentUrl(config, storageKey),
  };
}

export const R2_FREE_TIER_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB/mes gratis en Cloudflare R2
export const R2_PRICE_PER_GB_USD = 0.015; // $0.015 USD / GB-mes excedente

export function estimateR2MonthlyUsd(totalBytes: number): {
  freeTierBytes: number;
  billableBytes: number;
  estimatedMonthlyUsd: number;
} {
  const safeBytes = Math.max(0, Number(totalBytes) || 0);
  const billableBytes = Math.max(0, safeBytes - R2_FREE_TIER_BYTES);
  const billableGb = billableBytes / (1024 * 1024 * 1024);
  return {
    freeTierBytes: R2_FREE_TIER_BYTES,
    billableBytes,
    estimatedMonthlyUsd: Number((billableGb * R2_PRICE_PER_GB_USD).toFixed(4)),
  };
}

/** Elimina un objeto del bucket R2 tras confirmarse su respaldo en Google Drive. */
export async function deleteR2Object(
  storageKey: string,
  storageAccountId?: string | null,
): Promise<{ ok: boolean; status: number }> {
  const config = await resolveR2ConfigById(storageAccountId);
  const { host, canonicalUri, endpoint } = objectParts(config, storageKey);
  const now = new Date();
  const { amzDate, dateStamp } = awsDate(now);
  const payloadHash = sha256("");
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "DELETE",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(endpoint, {
    signal: AbortSignal.timeout(30_000),
    method: "DELETE",
    headers: {
      Authorization: authorization,
      "X-Amz-Content-Sha256": payloadHash,
      "X-Amz-Date": amzDate,
    },
  });

  if (!res.ok && res.status !== 204 && res.status !== 404) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`Erro ao deletar objeto do R2 (${res.status}): ${detail || res.statusText}`);
  }
  return { ok: true, status: res.status };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/** Mede o total real de objetos e bytes armazenados no bucket R2 via S3 ListObjectsV2. */
export async function measureR2BucketUsage(storageAccountId?: string | null): Promise<{
  bucket: string;
  totalObjects: number;
  totalBytes: number;
  freeTierBytes: number;
  billableBytes: number;
  estimatedMonthlyUsd: number;
}> {
  const config = storageAccountId ? await resolveR2ConfigById(storageAccountId) : getDefaultR2EnvConfig();
  if (!config.accountId || !config.accessKeyId || !config.secretAccessKey || !config.bucket) {
    throw new Error("Credenciais Cloudflare R2 não configuradas no servidor.");
  }

  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodePath(config.bucket)}`;
  const payloadHash = sha256("");

  let totalObjects = 0;
  let totalBytes = 0;
  let continuationToken: string | null = null;

  for (let page = 0; page < 200; page++) {
    const now = new Date();
    const { amzDate, dateStamp } = awsDate(now);
    const queryEntries: Array<[string, string]> = [["list-type", "2"]];
    if (continuationToken) {
      queryEntries.push(["continuation-token", continuationToken]);
    }
    queryEntries.sort(([a], [b]) => a.localeCompare(b));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${encodeQuery(k)}=${encodeQuery(v)}`)
      .join("&");

    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = [
      "GET",
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
      .update(stringToSign)
      .digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(`https://${host}${canonicalUri}?${canonicalQuery}`, {
      signal: AbortSignal.timeout(30_000),
      method: "GET",
      headers: {
        Authorization: authorization,
        "X-Amz-Content-Sha256": payloadHash,
        "X-Amz-Date": amzDate,
      },
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      throw new Error(`Erro ao medir bucket R2 (${res.status}): ${detail || res.statusText}`);
    }

    const xml = await res.text();
    const sizeMatches = xml.matchAll(/<Size>(\d+)<\/Size>/g);
    for (const m of sizeMatches) {
      totalObjects += 1;
      totalBytes += Number(m[1]) || 0;
    }

    const truncated = /<IsTruncated>true<\/IsTruncated>/i.test(xml);
    const nextMatch = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    if (truncated && nextMatch?.[1]) {
      continuationToken = decodeXmlEntities(nextMatch[1]);
    } else {
      break;
    }
  }

  return {
    bucket: config.bucket,
    totalObjects,
    totalBytes,
    ...estimateR2MonthlyUsd(totalBytes),
  };
}

function getCatalogSigningSecrets(): string[] {
  return [
    (process.env.MEDIA_SIGNING_SECRET || "").trim(),
    (process.env.EXTERNAL_SERVICE_ROLE_KEY || "").trim(),
    (process.env.APP_SERVICE_ROLE_KEY || "").trim(),
    (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim(),
  ].filter(Boolean);
}

/** Firma HMAC permanente para servir mídias imutáveis de catálogo em R2 sem expiração (fail-closed). */
export function signCatalogMediaKey(storageKey: string, storageAccountId?: string | null): string {
  const secret = getCatalogSigningSecrets()[0];
  if (!secret) {
    throw new Error("MEDIA_SIGNING_SECRET não está configurado no servidor.");
  }
  return createHmac("sha256", secret)
    .update(`catalog:${storageKey}:${storageAccountId || ""}`)
    .digest("hex");
}

function isAllowedPublicMediaKey(storageKey: string): boolean {
  if (!storageKey || storageKey.includes("..")) return false;
  return storageKey.includes("/catalog/") || storageKey.includes("/ad-creatives/");
}

export function verifyCatalogMediaSignature(
  storageKey: string,
  storageAccountId: string | null | undefined,
  sig: string,
): boolean {
  if (!storageKey || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  if (!isAllowedPublicMediaKey(storageKey)) return false;
  const candidates = getCatalogSigningSecrets();
  if (candidates.length === 0) return false;
  const sigBuf = Buffer.from(sig, "hex");
  for (const sec of candidates) {
    const expected = createHmac("sha256", sec)
      .update(`catalog:${storageKey}:${storageAccountId || ""}`)
      .digest("hex");
    const expBuf = Buffer.from(expected, "hex");
    if (expBuf.length === sigBuf.length && timingSafeEqual(expBuf, sigBuf)) {
      return true;
    }
  }
  return false;
}

/** Gera a URL pública permanente e imutável de um objeto de catálogo no R2. */
export function buildCatalogMediaUrl(
  storageKey: string,
  storageAccountId?: string | null,
  permanentPublicUrl?: string | null,
): string {
  if (permanentPublicUrl && permanentPublicUrl.startsWith("http")) {
    return permanentPublicUrl;
  }
  const sig = signCatalogMediaKey(storageKey, storageAccountId);
  const params = new URLSearchParams({ key: storageKey, sig });
  if (storageAccountId) params.set("sa", storageAccountId);
  return `/api/public/catalog-media?${params.toString()}`;
}

/** Extrai key e storageAccountId de uma URL /api/public/catalog-media?... se for o caso. */
export function parseCatalogMediaUrl(
  url: string | null | undefined,
): { storageKey: string; storageAccountId: string | null } | null {
  if (!url || !url.includes("/api/public/catalog-media")) return null;
  try {
    const parsed = url.startsWith("http") ? new URL(url) : new URL(url, "https://local.invalid");
    if (!parsed.pathname.endsWith("/api/public/catalog-media")) return null;
    const key = parsed.searchParams.get("key") || "";
    if (!isAllowedPublicMediaKey(key)) return null;
    const sa = parsed.searchParams.get("sa") || null;
    const sig = parsed.searchParams.get("sig") || "";
    if (!verifyCatalogMediaSignature(key, sa, sig)) return null;
    return { storageKey: key, storageAccountId: sa };
  } catch {
    return null;
  }
}
