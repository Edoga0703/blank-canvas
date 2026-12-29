import crypto from "node:crypto";
import { fetchSafeWithRedirects, readResponseBytesCapped } from "@/lib/storage/media-fetch.server";
import {
  buildCatalogMediaUrl,
  parseCatalogMediaUrl,
  storeMediaObject,
  verifyR2ObjectExists,
} from "@/lib/storage/r2.server";
import { resolveActiveR2UploadConfig } from "@/lib/storage/storage-pool.server";

const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas
const MAX_THUMB_BYTES = 5 * 1024 * 1024; // 5 MB

type CacheEntry = {
  url: string;
  storageKey: string;
  expiresAt: number;
};

const adThumbCache = new Map<string, CacheEntry>();

export function __clearAdCreativeCacheForTests(): void {
  adThumbCache.clear();
}

function getCached(cacheKey: string): CacheEntry | null {
  const entry = adThumbCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    adThumbCache.delete(cacheKey);
    return null;
  }
  // Refrescar LRU
  adThumbCache.delete(cacheKey);
  adThumbCache.set(cacheKey, entry);
  return entry;
}

function setCached(cacheKey: string, url: string, storageKey: string): void {
  if (adThumbCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = adThumbCache.keys().next().value;
    if (oldestKey) adThumbCache.delete(oldestKey);
  }
  adThumbCache.set(cacheKey, {
    url,
    storageKey,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function buildDeterministicAdKey(companyId: string, sourceId?: string | null, remoteUrl?: string | null): string | null {
  const cleanCompany = String(companyId || "").trim();
  if (!cleanCompany || cleanCompany.includes("..") || cleanCompany.includes("/")) return null;

  const safeSource = String(sourceId || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 80);

  if (safeSource) {
    return `${cleanCompany}/ad-creatives/${safeSource}.jpg`;
  }

  if (remoteUrl && /^https?:\/\//i.test(remoteUrl.trim())) {
    const hash = crypto.createHash("sha256").update(remoteUrl.trim()).digest("hex").slice(0, 24);
    return `${cleanCompany}/ad-creatives/url-${hash}.jpg`;
  }

  return null;
}

export interface ArchivedAdCreativeResult {
  url: string | null;
  storageKey: string | null;
  archived: boolean;
}

/**
 * Archiva la miniatura de un anuncio Meta Ads (CTWA / IG / Messenger) en R2
 * deduplicada por (companyId, sourceId), devolviendo una URL permanente firmada
 * en /api/public/catalog-media que no caduca con los 403 de fbcdn.net.
 */
export async function archiveAdCreativeThumbnail(input: {
  companyId: string;
  sourceId?: string | null;
  remoteUrl?: string | null;
}): Promise<ArchivedAdCreativeResult> {
  const rawUrl = String(input.remoteUrl || "").trim() || null;

  // Si ya es una URL permanente de nuestro proxy, no re-archivar
  if (rawUrl && rawUrl.includes("/api/public/catalog-media")) {
    const parsed = parseCatalogMediaUrl(rawUrl);
    return {
      url: rawUrl,
      storageKey: parsed?.storageKey ?? null,
      archived: Boolean(parsed),
    };
  }

  const fixedStorageKey = buildDeterministicAdKey(input.companyId, input.sourceId, rawUrl);
  if (!fixedStorageKey) {
    return { url: rawUrl, storageKey: null, archived: false };
  }

  // 1. Hit instantáneo en caché LRU en memoria (0 ms en ráfagas de anuncios)
  const cached = getCached(fixedStorageKey);
  if (cached) {
    return { url: cached.url, storageKey: cached.storageKey, archived: true };
  }

  try {
    const config = await resolveActiveR2UploadConfig({
      companyId: input.companyId,
      sizeBytes: 50_000,
    });

    if (!config.accountId || !config.accessKeyId || !config.secretAccessKey || !config.bucket) {
      return { url: rawUrl, storageKey: null, archived: false };
    }

    const publicPermanent = config.publicBaseUrl
      ? `${config.publicBaseUrl}/${fixedStorageKey.split("/").map(encodeURIComponent).join("/")}`
      : null;

    // 2. Si ese source_id ya existe en R2, reutilizarlo incluso si Meta mandó una URL ya vencida (403)
    const head = await verifyR2ObjectExists(fixedStorageKey, config.storageAccountId);
    if (head.exists) {
      const permanentUrl = buildCatalogMediaUrl(fixedStorageKey, config.storageAccountId, publicPermanent);
      setCached(fixedStorageKey, permanentUrl, fixedStorageKey);
      return { url: permanentUrl, storageKey: fixedStorageKey, archived: true };
    }

    // 3. Descargar de Meta de forma segura (anti-SSRF) y archivar 1 sola vez en R2
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return { url: rawUrl, storageKey: null, archived: false };
    }

    const fetched = await fetchSafeWithRedirects(rawUrl, {
      timeoutMs: 8_000,
      maxHops: 3,
    });
    const res = fetched.response;
    if (!res || !res.ok) {
      return { url: rawUrl, storageKey: null, archived: false };
    }

    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    // Rechazar páginas de error HTML/texto o videos completos
    if (!contentType.startsWith("image/")) {
      try {
        void res.body?.cancel();
      } catch {
        // ignore
      }
      return { url: rawUrl, storageKey: null, archived: false };
    }

    const bytes = await readResponseBytesCapped(res, MAX_THUMB_BYTES);
    if (!bytes || bytes.byteLength === 0) {
      return { url: rawUrl, storageKey: null, archived: false };
    }

    const stored = await storeMediaObject({
      companyId: input.companyId,
      bytes,
      mimeType: contentType,
      fileName: fixedStorageKey.split("/").pop() || "ad-thumb.jpg",
      prefix: "ad-creatives",
      fixedStorageKey,
      storageAccountId: config.storageAccountId,
    });

    const permanentUrl = buildCatalogMediaUrl(
      stored.storageKey,
      stored.storageAccountId,
      stored.storageUrl,
    );
    setCached(fixedStorageKey, permanentUrl, stored.storageKey);
    return { url: permanentUrl, storageKey: stored.storageKey, archived: true };
  } catch (err: any) {
    console.warn("[ad-creative-media] No se pudo archivar miniatura en R2:", err?.message || err);
    return { url: rawUrl, storageKey: null, archived: false };
  }
}
