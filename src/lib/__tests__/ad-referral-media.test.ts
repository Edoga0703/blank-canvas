import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractAdContext, extractCtwaFromPayload } from "@/lib/tracking-utils";
import {
  buildCatalogMediaUrl,
  parseCatalogMediaUrl,
  signCatalogMediaKey,
  verifyCatalogMediaSignature,
} from "@/lib/storage/r2.server";

// Mocks para probar archiveAdCreativeThumbnail sin llamadas reales a red/R2
const mockResolveActiveR2UploadConfig = vi.fn();
const mockVerifyR2ObjectExists = vi.fn();
const mockStoreMediaObject = vi.fn();
const mockFetchSafeWithRedirects = vi.fn();
const mockReadResponseBytesCapped = vi.fn();

vi.mock("@/lib/storage/storage-pool.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/storage-pool.server")>();
  return {
    ...actual,
    resolveActiveR2UploadConfig: (...args: any[]) => mockResolveActiveR2UploadConfig(...args),
  };
});

vi.mock("@/lib/storage/r2.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/r2.server")>();
  return {
    ...actual,
    verifyR2ObjectExists: (...args: any[]) => mockVerifyR2ObjectExists(...args),
    storeMediaObject: (...args: any[]) => mockStoreMediaObject(...args),
  };
});

vi.mock("@/lib/storage/media-fetch.server", () => ({
  fetchSafeWithRedirects: (...args: any[]) => mockFetchSafeWithRedirects(...args),
  readResponseBytesCapped: (...args: any[]) => mockReadResponseBytesCapped(...args),
}));

describe("Meta Ads CTWA extraction (tracking-utils)", () => {
  it("extrae external_ad_reply en snake_case (D-API Cloud / Pisos Atermico Renacer)", () => {
    const payload = {
      event: "messages.received",
      data: {
        text: "Quero conhecer os pisos atérmicos",
        referral: null,
        externalAdReply: null,
        external_ad_reply: {
          title: "Piso atérmico para piscinas",
          body: "Descubra os pisos atérmicos da Renascer",
          ctwa_clid: "AfjioFy8zzi5xxjUeUzvF0ngLKzsQl91",
          media_url: "https://scontent-gig4-1.cdninstagram.com/v/t45.1600-4/img.png?oh=00_ABC&oe=6B391AA9",
          source_id: "120255943051460628",
          source_url: "https://www.instagram.com/p/DeQOsSlslrR/",
        },
      },
    };

    const ctx = extractAdContext(payload);
    expect(ctx).not.toBeNull();
    expect(ctx?.title).toBe("Piso atérmico para piscinas");
    expect(ctx?.body).toBe("Descubra os pisos atérmicos da Renascer");
    expect(ctx?.sourceId).toBe("120255943051460628");
    expect(ctx?.sourceUrl).toBe("https://www.instagram.com/p/DeQOsSlslrR/");
    expect(ctx?.thumbnailUrl).toBe(
      "https://scontent-gig4-1.cdninstagram.com/v/t45.1600-4/img.png?oh=00_ABC&oe=6B391AA9",
    );
    expect(ctx?.ctwaClid).toBe("AfjioFy8zzi5xxjUeUzvF0ngLKzsQl91");
    expect(extractCtwaFromPayload(payload)).toBe("AfjioFy8zzi5xxjUeUzvF0ngLKzsQl91");
  });

  it("no trunca URLs de fbcdn.net de mas de 500 caracteres (conserva firma &oh=&oe=)", () => {
    const longQuery = "x".repeat(520);
    const longThumb = `https://scontent-mia3-1.xx.fbcdn.net/v/t15.5256-10/pic.jpg?pad=${longQuery}&oh=00_VALID_SIG&oe=6B390FC7`;
    expect(longThumb.length).toBeGreaterThan(580);

    const payload = {
      data: {
        referral: {
          headline: "La Mansión del Dulce",
          source_id: "120246384532570176",
          thumbnail_url: longThumb,
          source_url: `https://fb.me/ad?ref=${"a".repeat(520)}&end=ok`,
        },
      },
    };

    const ctx = extractAdContext(payload);
    expect(ctx?.thumbnailUrl).toBe(longThumb);
    expect(ctx?.thumbnailUrl?.endsWith("&oe=6B390FC7")).toBe(true);
    expect(ctx?.sourceUrl?.endsWith("&end=ok")).toBe(true);
  });
});

describe("R2 HMAC proxy para /ad-creatives/", () => {
  const prevSecret = process.env.MEDIA_SIGNING_SECRET;

  beforeEach(() => {
    process.env.MEDIA_SIGNING_SECRET = "test-secret-ad-creatives-123456";
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.MEDIA_SIGNING_SECRET;
    else process.env.MEDIA_SIGNING_SECRET = prevSecret;
  });

  it("acepta claves bajo /ad-creatives/ y /catalog/, y rechaza traversal o prefijos privados", () => {
    const adKey = "9eaf3e10-5ccb-46da-aba4-66326096bdba/ad-creatives/120246384532570176.jpg";
    const sig = signCatalogMediaKey(adKey, null);
    expect(verifyCatalogMediaSignature(adKey, null, sig)).toBe(true);

    const proxyUrl = buildCatalogMediaUrl(adKey, null, null);
    expect(proxyUrl).toContain("/api/public/catalog-media?");
    expect(parseCatalogMediaUrl(proxyUrl)).toEqual({ storageKey: adKey, storageAccountId: null });

    // Prefijo no permitido (ej. adjunto privado de chat) debe ser rechazado aunque esté bien firmado
    const privateKey = "9eaf3e10-5ccb-46da-aba4-66326096bdba/2026/12/private-doc.pdf";
    const privateSig = signCatalogMediaKey(privateKey, null);
    expect(verifyCatalogMediaSignature(privateKey, null, privateSig)).toBe(false);

    // Path traversal debe ser rechazado
    const traversalKey = "9eaf3e10-5ccb-46da-aba4-66326096bdba/ad-creatives/../secret.jpg";
    const traversalSig = signCatalogMediaKey(traversalKey, null);
    expect(verifyCatalogMediaSignature(traversalKey, null, traversalSig)).toBe(false);
  });
});

describe("archiveAdCreativeThumbnail (deduplicacion R2 y rescate de URLs 403)", () => {
  const prevSecret = process.env.MEDIA_SIGNING_SECRET;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.MEDIA_SIGNING_SECRET = "test-secret-ad-creatives-123456";
    const { __clearAdCreativeCacheForTests } = await import("@/lib/ad-creative-media.server");
    __clearAdCreativeCacheForTests();
    mockResolveActiveR2UploadConfig.mockResolvedValue({
      accountId: "acc-1",
      accessKeyId: "key-1",
      secretAccessKey: "sec-1",
      bucket: "capiversa-media",
      publicBaseUrl: null,
      maxFileBytes: 50_000_000,
      signedUrlTtlSeconds: 900,
      storageAccountId: "sa-1",
      label: "R2 Test",
      isFallback: false,
    });
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.MEDIA_SIGNING_SECRET;
    else process.env.MEDIA_SIGNING_SECRET = prevSecret;
  });

  it("reutiliza el objeto existente en R2 por sourceId incluso si la URL de Meta viene vencida (403)", async () => {
    mockVerifyR2ObjectExists.mockResolvedValue({ exists: true, sizeBytes: 32000, mimeType: "image/jpeg" });

    const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
    const res = await archiveAdCreativeThumbnail({
      companyId: "9eaf3e10-5ccb-46da-aba4-66326096bdba",
      sourceId: "120250937380600176",
      remoteUrl: "https://scontent.xx.fbcdn.net/expired-url-403.jpg",
    });

    expect(res.archived).toBe(true);
    expect(res.storageKey).toBe("9eaf3e10-5ccb-46da-aba4-66326096bdba/ad-creatives/120250937380600176.jpg");
    expect(res.url).toContain("/api/public/catalog-media?");
    // No hizo descarga HTTP ni re-subida
    expect(mockFetchSafeWithRedirects).not.toHaveBeenCalled();
    expect(mockStoreMediaObject).not.toHaveBeenCalled();

    // Segunda llamada del mismo anuncio debe resolver por caché en memoria (0 llamadas a R2)
    const res2 = await archiveAdCreativeThumbnail({
      companyId: "9eaf3e10-5ccb-46da-aba4-66326096bdba",
      sourceId: "120250937380600176",
      remoteUrl: "https://scontent.xx.fbcdn.net/another-url.jpg",
    });
    expect(res2.url).toBe(res.url);
    expect(mockVerifyR2ObjectExists).toHaveBeenCalledTimes(1);
  });

  it("descarga y archiva 1 sola vez cuando el sourceId aun no existe en R2", async () => {
    mockVerifyR2ObjectExists.mockResolvedValue({ exists: false });
    mockFetchSafeWithRedirects.mockResolvedValue({
      response: new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    });
    mockReadResponseBytesCapped.mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff]));
    mockStoreMediaObject.mockResolvedValue({
      storageKey: "9eaf3e10-5ccb-46da-aba4-66326096bdba/ad-creatives/120246384532570176.jpg",
      storageUrl: null,
      mimeType: "image/jpeg",
      fileName: "120246384532570176.jpg",
      sizeBytes: 3,
      sha256: "abc",
      storageAccountId: "sa-1",
    });

    const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
    const res = await archiveAdCreativeThumbnail({
      companyId: "9eaf3e10-5ccb-46da-aba4-66326096bdba",
      sourceId: "120246384532570176",
      remoteUrl: "https://scontent-mia3-1.xx.fbcdn.net/fresh.jpg",
    });

    expect(res.archived).toBe(true);
    expect(res.url).toContain("/api/public/catalog-media?");
    expect(mockStoreMediaObject).toHaveBeenCalledWith(
      expect.objectContaining({
        prefix: "ad-creatives",
        fixedStorageKey: "9eaf3e10-5ccb-46da-aba4-66326096bdba/ad-creatives/120246384532570176.jpg",
      }),
    );
  });

  it("hace fallback limpio a remoteUrl si Meta devuelve text/plain o 403 en el primer intento", async () => {
    mockVerifyR2ObjectExists.mockResolvedValue({ exists: false });
    mockFetchSafeWithRedirects.mockResolvedValue({
      response: new Response("URL signature expired", {
        status: 403,
        headers: { "content-type": "text/plain" },
      }),
    });

    const { archiveAdCreativeThumbnail } = await import("@/lib/ad-creative-media.server");
    const res = await archiveAdCreativeThumbnail({
      companyId: "9eaf3e10-5ccb-46da-aba4-66326096bdba",
      sourceId: "999999",
      remoteUrl: "https://scontent.xx.fbcdn.net/already-dead.jpg",
    });

    expect(res.archived).toBe(false);
    expect(res.url).toBe("https://scontent.xx.fbcdn.net/already-dead.jpg");
    expect(mockStoreMediaObject).not.toHaveBeenCalled();
  });
});
