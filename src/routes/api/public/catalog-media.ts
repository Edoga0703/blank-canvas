import { createFileRoute } from "@tanstack/react-router";

function fallbackMimeFromKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return "image/jpeg";
}

async function handleCatalogMedia(request: Request, method: "GET" | "HEAD"): Promise<Response> {
  const url = new URL(request.url);
  const key = url.searchParams.get("key") || "";
  const sa = url.searchParams.get("sa") || null;
  const sig = url.searchParams.get("sig") || "";

  const { verifyCatalogMediaSignature, resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
  if (!verifyCatalogMediaSignature(key, sa, sig)) {
    return new Response("Forbidden", { status: 403 });
  }

  const r2SignedUrl = await resolveR2DownloadUrlAsync(key, 3600, sa);
  const fetchHeaders: Record<string, string> = {};
  const range = method === "GET" ? request.headers.get("range") : null;
  if (range) fetchHeaders["Range"] = range;

  let upstream = await fetch(r2SignedUrl, {
    method,
    headers: fetchHeaders,
    redirect: "manual",
    signal: AbortSignal.timeout(25_000),
  }).catch(() => null);

  if ((!upstream || (!upstream.ok && upstream.status !== 206)) && range) {
    upstream = await fetch(r2SignedUrl, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(25_000),
    }).catch(() => null);
  }

  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    return new Response("Catalog media not found", { status: upstream?.status || 502 });
  }

  let contentType = upstream.headers.get("content-type") || fallbackMimeFromKey(key);
  if (contentType === "application/octet-stream") {
    contentType = fallbackMimeFromKey(key);
  }
  const isActiveMime = /(?:^|[;\s])(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|application\/xml|text\/xml|text\/javascript|application\/javascript|application\/x-javascript)/i.test(contentType);
  const safeContentType = isActiveMime ? "application/octet-stream" : contentType;

  const headers = new Headers();
  headers.set("Content-Type", safeContentType);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Accept-Ranges", "bytes");
  // Objetos de catálogo são imutáveis por storageKey: cache agressivo em edge/navegador
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Content-Disposition", isActiveMime ? "attachment" : "inline");

  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);

  if (method === "HEAD") {
    try {
      void upstream.body?.cancel();
    } catch {
      // ignore
    }
    return new Response(null, { status: upstream.status, headers });
  }

  return new Response(upstream.body, { status: upstream.status, headers });
}

export const Route = createFileRoute("/api/public/catalog-media")({
  server: {
    handlers: {
      OPTIONS: async () =>
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Range",
          },
        }),
      HEAD: async ({ request }) => handleCatalogMedia(request, "HEAD"),
      GET: async ({ request }) => handleCatalogMedia(request, "GET"),
    },
  },
});
