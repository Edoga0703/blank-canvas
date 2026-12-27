import { describe, expect, it } from "vitest";
import { buildChatMediaHeaders } from "@/routes/api/public/chat-media";

describe("buildChatMediaHeaders (PDF iframe CSP, legacy MIME & XSS isolation)", () => {
  it("usa frame-ancestors 'self' para application/pdf sin bloquear PDFium", () => {
    const h = buildChatMediaHeaders({
      rawMime: "application/pdf",
      contentLength: 42000,
    });

    expect(h.get("Content-Type")).toBe("application/pdf");
    expect(h.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(h.get("Content-Disposition")).toBe("inline");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("Accept-Ranges")).toBe("bytes");
    expect(h.get("Content-Length")).toBe("42000");
  });

  it("recupera application/pdf en PDFs viejos etiquetados como application/octet-stream", () => {
    const h = buildChatMediaHeaders({
      rawMime: "application/octet-stream",
      sourceHint: "https://supabase.cuentastupana.com/storage/v1/object/sign/chat-media/factura_2025.pdf",
      contentLength: 18500,
    });

    expect(h.get("Content-Type")).toBe("application/pdf");
    expect(h.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(h.get("Content-Disposition")).toBe("inline");
  });

  it("mantiene CSP sandbox estricta en imágenes, audios y videos con Content-Range", () => {
    const h = buildChatMediaHeaders({
      rawMime: "video/mp4",
      contentLength: 1024,
      contentRange: "bytes 0-1023/50000",
    });

    expect(h.get("Content-Type")).toBe("video/mp4");
    expect(h.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(h.get("Content-Range")).toBe("bytes 0-1023/50000");
    expect(h.get("Content-Disposition")).toBe("inline");
  });

  it("neutraliza archivos activos (HTML/SVG/JS) a octet-stream + attachment + sandbox", () => {
    for (const dangerous of ["text/html; charset=utf-8", "image/svg+xml", "application/javascript"]) {
      const h = buildChatMediaHeaders({ rawMime: dangerous });
      expect(h.get("Content-Type")).toBe("application/octet-stream");
      expect(h.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
      expect(h.get("Content-Disposition")).toBe("attachment");
    }
  });

  it("respeta downloadName como attachment codificado, aisla caché por tenant y aplica fallbackMime/.ogg/.webp", () => {
    const h = buildChatMediaHeaders({
      rawMime: "application/pdf",
      downloadName: "factura cliente.pdf",
    });
    expect(h.get("Content-Disposition")).toBe('attachment; filename="factura%20cliente.pdf"');
    expect(h.get("Cache-Control")).toBe("private, max-age=3600");
    expect(h.get("Vary")).toBe("Cookie");

    const hFallback = buildChatMediaHeaders({
      rawMime: "application/octet-stream",
      fallbackMime: "audio/ogg",
    });
    expect(hFallback.get("Content-Type")).toBe("audio/ogg");
    expect(hFallback.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");

    const hWebp = buildChatMediaHeaders({
      rawMime: "application/octet-stream",
      sourceHint: "https://cdn.example.com/media/sticker.webp",
    });
    expect(hWebp.get("Content-Type")).toBe("image/webp");
  });
});
