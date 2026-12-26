import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const assertSafeMock = vi.fn().mockResolvedValue(new URL("https://supabase.cuentastupana.com/storage/v1/object/sign/chat-media/old.jpg"));

vi.mock("@/lib/automations/http-security.server", () => ({
  assertSafeWebhookUrlWithDns: assertSafeMock,
}));

import { dapiSendMedia } from "../dapi.server";

describe("dapiSendMedia memory safety and legacy photo compatibility", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.DAPI_API_KEY;

  beforeEach(() => {
    process.env.DAPI_API_KEY = "test-dapi-key";
    assertSafeMock.mockClear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.DAPI_API_KEY;
    else process.env.DAPI_API_KEY = originalApiKey;
  });

  it("envía URL presignada R2 directo a D-API sin descargar a RAM cuando D-API la acepta", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ messageId: "wamid.r2-direct-1" }), { status: 200 });
    }) as any;

    const r2Url = "https://acct123.r2.cloudflarestorage.com/bucket/foto.jpg?X-Amz-Signature=abc";
    const res = await dapiSendMedia("sess-1", "+58 414-1234567", {
      type: "image",
      url: r2Url,
      caption: "Foto catálogo",
    });

    expect(res.id).toBe("wamid.r2-direct-1");
    // Solo 1 llamada (directo a D-API, 0 descargas previas a R2)
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/messages/send/image");
    expect(calls[0].body.image).toBe(r2Url);
    expect(calls[0].body.imageUrl).toBe(r2Url);
    expect(calls[0].body.url).toBe(r2Url);
  });

  it("NO triplica payloads Base64 inline (solo envía campo canónico 1x)", async () => {
    let sentBody: any = null;
    globalThis.fetch = vi.fn(async (_input: any, init?: any) => {
      sentBody = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({ messageId: "wamid.b64-doc-1" }), { status: 200 });
    }) as any;

    const res = await dapiSendMedia("sess-1", "584141234567", {
      type: "document",
      url: "data:application/pdf;base64,JVBERi0xLjQ=",
      fileName: "factura.pdf",
      mime: "application/pdf",
    });

    expect(res.id).toBe("wamid.b64-doc-1");
    expect(sentBody.document).toBe("data:application/pdf;base64,JVBERi0xLjQ=");
    expect(sentBody.documentUrl).toBeUndefined();
    expect(sentBody.url).toBeUndefined();
    expect(sentBody.fileName).toBe("factura.pdf");
  });

  it("hace fallback automático a Base64 (1x) si D-API rechaza una URL presignada R2", async () => {
    const dapiBodies: any[] = [];
    let dapiAttempt = 0;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes(".r2.cloudflarestorage.com")) {
        return new Response(Uint8Array.from([0x52, 0x49, 0x46, 0x46]), {
          status: 200,
          headers: { "content-type": "image/webp" },
        });
      }
      dapiAttempt += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      dapiBodies.push(body);
      if (dapiAttempt === 1) {
        return new Response(JSON.stringify({ error: "failed to fetch url" }), { status: 400 });
      }
      return new Response(JSON.stringify({ messageId: "wamid.r2-fallback-ok" }), { status: 200 });
    }) as any;

    const r2Url = "https://acct123.r2.cloudflarestorage.com/bucket/foto-vieja.webp?X-Amz-Signature=abc";
    const res = await dapiSendMedia("sess-1", "584141234567", {
      type: "image",
      url: r2Url,
    });

    expect(res.id).toBe("wamid.r2-fallback-ok");
    expect(dapiBodies).toHaveLength(2);
    // Segundo intento: Base64 con MIME real detectado y SIN triplicación
    expect(dapiBodies[1].image).toBe("data:image/webp;base64,UklGRg==");
    expect(dapiBodies[1].imageUrl).toBeUndefined();
    expect(dapiBodies[1].url).toBeUndefined();
    // Al ser host R2 confiable validado, no dependió de DoH externo
    expect(assertSafeMock).not.toHaveBeenCalled();
  });

  it("preserva reenvío de fotos viejas en Supabase Storage con fallback seguro", async () => {
    const dapiBodies: any[] = [];
    let dapiAttempt = 0;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes("supabase.cuentastupana.com")) {
        return new Response(Uint8Array.from([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      dapiAttempt += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      dapiBodies.push(body);
      if (dapiAttempt === 1) {
        return new Response(JSON.stringify({ error: "url download error" }), { status: 400 });
      }
      return new Response(JSON.stringify({ messageId: "wamid.old-photo-ok" }), { status: 200 });
    }) as any;

    const oldPhotoUrl = "https://supabase.cuentastupana.com/storage/v1/object/sign/chat-media/old.jpg?token=xyz";
    const res = await dapiSendMedia("sess-1", "584141234567", {
      type: "image",
      url: oldPhotoUrl,
    });

    expect(res.id).toBe("wamid.old-photo-ok");
    expect(assertSafeMock).toHaveBeenCalledWith(oldPhotoUrl);
    expect(dapiBodies[1].image).toBe("data:image/jpeg;base64,/9j/");
    expect(dapiBodies[1].imageUrl).toBeUndefined();
    expect(dapiBodies[1].url).toBeUndefined();
  });

  it("aborta el fallback sin OOM si el archivo remoto supera 16 MB", async () => {
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes(".r2.cloudflarestorage.com")) {
        return new Response(null, {
          status: 200,
          headers: { "content-length": String(25 * 1024 * 1024), "content-type": "application/pdf" },
        });
      }
      return new Response(JSON.stringify({ error: "file too large" }), { status: 400 });
    }) as any;

    await expect(
      dapiSendMedia("sess-1", "584141234567", {
        type: "document",
        url: "https://acct123.r2.cloudflarestorage.com/bucket/big.pdf?X-Amz-Signature=abc",
      }),
    ).rejects.toThrow();
  });
});
