import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

const BASE_URL = "https://capiconversa.com";
const LASTMOD = "2026-12-21";

interface SitemapEntry {
  path: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
  lastmod?: string;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries: SitemapEntry[] = [
          { path: "/", changefreq: "weekly", priority: "1.0", lastmod: LASTMOD },
          { path: "/crm-whatsapp-venezuela", changefreq: "weekly", priority: "0.95", lastmod: LASTMOD },
          { path: "/crm-whatsapp-pago-movil-venezuela", changefreq: "weekly", priority: "0.95", lastmod: LASTMOD },
          { path: "/crm-whatsapp-tiendas-delivery-venezuela", changefreq: "weekly", priority: "0.9", lastmod: LASTMOD },
          { path: "/crm-whatsapp-clinicas-salud-venezuela", changefreq: "weekly", priority: "0.9", lastmod: LASTMOD },
          { path: "/rastreo-anuncios-meta-ads-whatsapp", changefreq: "weekly", priority: "0.9", lastmod: LASTMOD },
          { path: "/agente-ia-whatsapp", changefreq: "weekly", priority: "0.9", lastmod: LASTMOD },
          { path: "/whatsapp-api-oficial-coexistencia", changefreq: "weekly", priority: "0.9", lastmod: LASTMOD },
          { path: "/comparativo/capiconversa-vs-botconversa", changefreq: "monthly", priority: "0.85", lastmod: LASTMOD },
          { path: "/comparativo/capiconversa-vs-kommo", changefreq: "monthly", priority: "0.85", lastmod: LASTMOD },
          { path: "/comparativo/capiconversa-vs-manychat", changefreq: "monthly", priority: "0.85", lastmod: LASTMOD },
          { path: "/mobile", changefreq: "monthly", priority: "0.7", lastmod: LASTMOD },
          { path: "/termos", changefreq: "yearly", priority: "0.3", lastmod: LASTMOD },
          { path: "/privacidade", changefreq: "yearly", priority: "0.3", lastmod: LASTMOD },
          { path: "/reembolso", changefreq: "yearly", priority: "0.3", lastmod: LASTMOD },
          { path: "/exclusao-dados", changefreq: "yearly", priority: "0.3", lastmod: LASTMOD },
        ];

        const urls = entries.map((e) =>
          [
            `  <url>`,
            `    <loc>${BASE_URL}${e.path}</loc>`,
            e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
