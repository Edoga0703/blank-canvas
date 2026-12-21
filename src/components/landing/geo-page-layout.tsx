import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, X } from "lucide-react";
import { CapiWordmark } from "@/components/capi-wordmark";
import { brand } from "@/config/brand";

export const GEO_SITE_URL = "https://capiconversa.com";
export const GEO_OG_IMAGE = `${GEO_SITE_URL}/capiconversa-logo.png`;

export interface GeoFaqItem {
  q: string;
  a: string;
}

export interface GeoComparisonRow {
  feature: string;
  left: string | boolean;
  right: string | boolean;
}

export interface GeoBulletCard {
  title: string;
  description: string;
}

export function buildGeoHead(params: {
  path: string;
  title: string;
  description: string;
  breadcrumbName: string;
  faqs: GeoFaqItem[];
  dateModified?: string;
}) {
  const url = `${GEO_SITE_URL}${params.path}`;
  const dateModified = params.dateModified || "2026-12-16";
  return {
    meta: [
      { title: params.title },
      { name: "description", content: params.description },
      { property: "og:title", content: params.title },
      { property: "og:description", content: params.description },
      { property: "og:url", content: url },
      { property: "og:type", content: "article" },
      { property: "og:locale", content: "es_VE" },
      { property: "og:image", content: GEO_OG_IMAGE },
      { property: "og:site_name", content: brand.name },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: params.title },
      { name: "twitter:description", content: params.description },
      { name: "twitter:image", content: GEO_OG_IMAGE },
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: "Inicio", item: `${GEO_SITE_URL}/` },
                { "@type": "ListItem", position: 2, name: params.breadcrumbName, item: url },
              ],
            },
            {
              "@type": "Article",
              headline: params.title,
              description: params.description,
              url,
              inLanguage: "es",
              dateModified,
              image: GEO_OG_IMAGE,
              author: { "@type": "Organization", name: brand.name, url: GEO_SITE_URL },
              publisher: {
                "@type": "Organization",
                name: brand.name,
                url: GEO_SITE_URL,
                logo: { "@type": "ImageObject", url: GEO_OG_IMAGE },
              },
            },
            {
              "@type": "FAQPage",
              mainEntity: params.faqs.map((item) => ({
                "@type": "Question",
                name: item.q,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: item.a,
                },
              })),
            },
          ],
        }),
      },
    ],
  };
}

function TableCellValue({ value, highlight }: { value: string | boolean; highlight?: boolean }) {
  if (value === true) {
    return (
      <span className="inline-flex items-center justify-center size-6 rounded-full bg-emerald-500/15 text-emerald-700">
        <Check className="size-4" />
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="inline-flex items-center justify-center size-6 rounded-full bg-slate-200/70 text-slate-500">
        <X className="size-4" />
      </span>
    );
  }
  return (
    <span className={highlight ? "text-xs sm:text-sm font-semibold text-[#076850]" : "text-xs sm:text-sm text-[#46635b]"}>
      {value}
    </span>
  );
}

const RELATED_LINKS = [
  { href: "/crm-whatsapp-venezuela", label: "CRM WhatsApp Venezuela" },
  { href: "/crm-whatsapp-pago-movil-venezuela", label: "Pagar en Bs / Pago Móvil" },
  { href: "/crm-whatsapp-tiendas-delivery-venezuela", label: "Tiendas y Delivery" },
  { href: "/crm-whatsapp-clinicas-salud-venezuela", label: "Clínicas y Salud" },
  { href: "/rastreo-anuncios-meta-ads-whatsapp", label: "Rastreo Meta Ads" },
  { href: "/agente-ia-whatsapp", label: "Agente IA WhatsApp" },
  { href: "/whatsapp-api-oficial-coexistencia", label: "API Oficial y Coexistencia" },
  { href: "/comparativo/capiconversa-vs-botconversa", label: "CapiConversa vs BotConversa" },
  { href: "/comparativo/capiconversa-vs-kommo", label: "CapiConversa vs Kommo" },
  { href: "/comparativo/capiconversa-vs-manychat", label: "CapiConversa vs ManyChat" },
];

export function GeoArticlePage({
  currentPath,
  eyebrow,
  h1,
  directAnswer,
  updatedLabel = "Actualizado: diciembre de 2026 · Planes en USD",
  highlights,
  tableTitle,
  leftColLabel,
  rightColLabel,
  rows,
  sections,
  faqs,
  ctaTitle,
  ctaDesc,
}: {
  currentPath: string;
  eyebrow: string;
  h1: string;
  directAnswer: string;
  updatedLabel?: string;
  highlights: GeoBulletCard[];
  tableTitle: string;
  leftColLabel: string;
  rightColLabel: string;
  rows: GeoComparisonRow[];
  sections?: Array<{ title: string; body: string; bullets?: string[] }>;
  faqs: GeoFaqItem[];
  ctaTitle: string;
  ctaDesc: string;
}) {
  return (
    <div
      className="public-surface min-h-screen overflow-x-hidden bg-[#f8fbfa] text-[#16362f] antialiased"
      style={{ fontFamily: "'Manrope', system-ui, sans-serif" }}
    >
      <header className="sticky top-0 z-30 border-b border-[#e0e9e6] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-3.5">
          <a href="/" aria-label="CapiConversa" className="shrink-0">
            <CapiWordmark />
          </a>
          <div className="flex items-center gap-2.5 sm:gap-3 text-sm shrink-0">
            <Link to="/entrar" search={{ modo: "login" }} className="hidden sm:inline font-semibold text-[#46635b] hover:text-[#076850]">
              Entrar
            </Link>
            <Link
              to="/entrar"
              search={{ modo: "signup" }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#08775c] px-3.5 py-2 sm:px-4 text-xs sm:text-sm font-semibold text-white hover:bg-[#055543] transition-colors"
            >
              Crear cuenta <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-7 sm:px-6 sm:py-14 space-y-8 sm:space-y-10">
        <nav aria-label="Breadcrumb" className="text-xs text-[#58706b] flex flex-wrap items-center gap-x-2 gap-y-1">
          <a href="/" className="hover:text-[#076850]">Inicio</a>
          <span>/</span>
          <span className="font-semibold text-[#16362f]">{eyebrow}</span>
        </nav>

        <header className="space-y-3.5 sm:space-y-4">
          <div className="inline-flex items-center rounded-full border border-[#08775c]/25 bg-[#def4ea] px-3 py-1 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#076850]">
            {eyebrow}
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.15] text-[#102924]">
            {h1}
          </h1>
          <div className="rounded-2xl border border-[#08775c]/20 bg-white p-4 sm:p-5 shadow-xs space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#076850]">
              Respuesta directa
            </p>
            <p className="text-sm sm:text-base leading-relaxed text-[#16362f]">
              {directAnswer}
            </p>
            <p className="text-xs text-[#58706b] pt-1">{updatedLabel}</p>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          {highlights.map((item) => (
            <article key={item.title} className="rounded-2xl border border-[#e0e9e6] bg-white p-5 space-y-1.5 shadow-2xs">
              <h2 className="text-sm font-bold text-[#102924]">{item.title}</h2>
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#46635b]">{item.description}</p>
            </article>
          ))}
        </section>

        <section className="space-y-4">
          <h2 className="text-lg sm:text-2xl font-extrabold tracking-tight text-[#102924]">{tableTitle}</h2>
          {/* Vista móvil en tarjetas apiladas (sin scroll horizontal) */}
          <div className="space-y-2.5 sm:hidden">
            {rows.map((row) => (
              <div key={row.feature} className="rounded-2xl border border-[#e0e9e6] bg-white p-4 space-y-2.5 shadow-2xs">
                <p className="text-xs font-bold text-[#102924] leading-snug">{row.feature}</p>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#e0e9e6]/70">
                  <div className="space-y-1">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#076850]">
                      {leftColLabel}
                    </span>
                    <div className="flex items-center">
                      <TableCellValue value={row.left} highlight />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#58706b]">
                      {rightColLabel}
                    </span>
                    <div className="flex items-center">
                      <TableCellValue value={row.right} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Vista desktop en tabla */}
          <div className="hidden sm:block overflow-x-auto rounded-2xl border border-[#e0e9e6] bg-white shadow-2xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e0e9e6] bg-[#f2f6f5] text-xs uppercase tracking-wider text-[#46635b]">
                  <th className="px-4 py-3.5 font-bold">Capacidad</th>
                  <th className="px-4 py-3.5 text-center font-bold text-[#076850]">{leftColLabel}</th>
                  <th className="px-4 py-3.5 text-center font-bold">{rightColLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e9e6]">
                {rows.map((row) => (
                  <tr key={row.feature} className="hover:bg-[#eff9f5]/60">
                    <td className="px-4 py-3 text-xs sm:text-sm font-medium text-[#16362f]">{row.feature}</td>
                    <td className="px-4 py-3 text-center">
                      <TableCellValue value={row.left} highlight />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <TableCellValue value={row.right} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {sections && sections.length > 0 && (
          <div className="space-y-6">
            {sections.map((sec) => (
              <section key={sec.title} className="rounded-2xl border border-[#e0e9e6] bg-white p-6 space-y-3 shadow-2xs">
                <h2 className="text-lg sm:text-xl font-bold text-[#102924]">{sec.title}</h2>
                <p className="text-sm leading-relaxed text-[#46635b]">{sec.body}</p>
                {sec.bullets && sec.bullets.length > 0 && (
                  <ul className="space-y-2 pt-1">
                    {sec.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2 text-sm text-[#16362f]">
                        <Check className="size-4 text-[#08775c] shrink-0 mt-0.5" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}

        <section className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#102924]">
            Preguntas frecuentes
          </h2>
          <div className="space-y-3">
            {faqs.map((faq) => (
              <article key={faq.q} className="rounded-2xl border border-[#e0e9e6] bg-white p-5 space-y-2 shadow-2xs">
                <h3 className="text-sm sm:text-base font-bold text-[#102924]">{faq.q}</h3>
                <p className="text-sm leading-relaxed text-[#46635b]">{faq.a}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-[#102924] p-6 sm:p-9 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-5 sm:gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">{ctaTitle}</h2>
            <p className="text-sm text-white/80 leading-relaxed">{ctaDesc}</p>
          </div>
          <Link
            to="/entrar"
            search={{ modo: "signup" }}
            className="inline-flex w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full bg-[#22c55e] px-6 py-3 text-sm font-bold text-[#0b231d] hover:bg-[#16a34a] hover:text-white transition-colors"
          >
            Empezar ahora <ArrowRight className="size-4" />
          </Link>
        </section>
      </main>

      <footer className="border-t border-[#e0e9e6] bg-white">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-[#46635b]">
            {RELATED_LINKS.filter((l) => l.href !== currentPath).map((link) => (
              <a key={link.href} href={link.href} className="hover:text-[#076850] font-medium">
                {link.label}
              </a>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#e0e9e6] pt-4 text-xs text-[#58706b]">
            <span>© {new Date().getFullYear()} {brand.name} · Venezuela y América Latina</span>
            <div className="flex flex-wrap gap-4">
              <a href="/termos" className="hover:text-[#076850]">Términos</a>
              <a href="/privacidade" className="hover:text-[#076850]">Privacidad</a>
              <a href="/reembolso" className="hover:text-[#076850]">Reembolso</a>
              <a href="/exclusao-dados" className="hover:text-[#076850]">Eliminación de datos</a>
            </div>
          </div>
          <div className="space-y-1 text-[11px] leading-relaxed text-[#58706b]">
            <p>
              CapiConversa es un producto de Thunderbolt Agency Isabel, operado por 61.447.916 Isabel Vatanabe, CNPJ 61.447.916/0001-89, Rua Visconde de Inhomerim, 492 — Mooca, São Paulo/SP, CEP 03120-000, Brasil.
            </p>
            <p>
              Contacto: soporte@capiconversa.com · Privacidad: privacidade@capiconversa.com
            </p>
            <p>
              © {new Date().getFullYear()} 61.447.916 Isabel Vatanabe. Todos los derechos reservados. WhatsApp, Instagram, Messenger y Meta son marcas de Meta Platforms, Inc. CapiConversa no está afiliada, asociada ni respaldada por Meta.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
