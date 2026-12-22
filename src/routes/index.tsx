import { createFileRoute } from "@tanstack/react-router";
import { brand } from "@/config/brand";
import { CapiWordmark } from "@/components/capi-wordmark";
import { Channels } from "@/components/landing/channels";
import { HeroVisual } from "@/components/landing/hero-visual";
import { ProductTour } from "@/components/landing/product-tour";
import { networks, networkText } from "@/components/landing/networks";
import { usePlayback } from "@/components/landing/use-playback";
import { Stories } from "@/components/landing/stories";
import { WhatsAppSafety } from "@/components/landing/whatsapp-safety";
import { Showcase } from "@/components/landing/showcase";
import "@/components/landing/home.css";
import "@/components/landing/multichannel.css";
import { translations, type SupportedLanguage } from "@/lib/i18n/translations";

import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState, useRef } from "react";
import { useLanguage } from "@/lib/i18n/context";
import {
  Check,
  Bot,
  MessageSquareText,
  KanbanSquare,
  Calendar,
  Zap,
  ArrowRight,
  ArrowUpRight,
  Plus,
  Minus,
  ChartNoAxesCombined,
  Megaphone,
  ShoppingBag,
  Menu,
  X,
  ArrowDown,
  Globe2,
  ChevronDown,
} from "lucide-react";

const HOME_TITLE = "CapiConversa — CRM multicanal con IA";
const HOME_DESC =
  "Gestiona WhatsApp, Instagram, Messenger y Telegram en un CRM. Automatiza la atención y descubre qué anuncios generan ventas.";
const SITE_URL = "https://capiconversa.com";

const FAQ_DEFAULT_KEYS = [1, 2, 3, 4, 5].map((id) => ({
  qKey: `landing.faq_${id}_q`,
  qDef: translations.es.landing[`faq_${id}_q`],
  aKey: `landing.faq_${id}_a`,
  aDef: translations.es.landing[`faq_${id}_a`],
}));

export const Route = createFileRoute("/")({
  ssr: true,
  head: () => ({
    meta: [
      { title: HOME_TITLE },
      { name: "description", content: HOME_DESC },
      { property: "og:title", content: HOME_TITLE },
      { property: "og:description", content: HOME_DESC },
      { property: "og:url", content: SITE_URL + "/" },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "es_VE" },
      { property: "og:image", content: SITE_URL + "/capiconversa-logo.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_URL + "/capiconversa-logo.png" },
      { property: "og:site_name", content: brand.name },
    ],
    links: [{ rel: "canonical", href: SITE_URL + "/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": SITE_URL + "/#organization",
              name: brand.name,
              url: SITE_URL,
              logo: SITE_URL + "/capiconversa-logo.png",
              description: HOME_DESC,
              areaServed: [
                { "@type": "Country", name: "Venezuela" },
                { "@type": "Place", name: "América Latina" },
              ],
              availableLanguage: ["es", "pt", "en"],
            },
            {
              "@type": "WebSite",
              "@id": SITE_URL + "/#website",
              name: brand.name,
              url: SITE_URL,
              inLanguage: "es",
              publisher: { "@id": SITE_URL + "/#organization" },
            },
            {
              "@type": "SoftwareApplication",
              "@id": SITE_URL + "/#software",
              name: brand.name,
              url: SITE_URL,
              image: SITE_URL + "/capiconversa-logo.png",
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              inLanguage: ["es", "pt", "en"],
              description: HOME_DESC,
              featureList: [
                "Bandeja compartida multicanal (WhatsApp API Oficial, Instagram, Messenger y Telegram)",
                "Agente de IA comercial 24/7 entrenable con catálogo, PDF y chats reales",
                "CRM Kanban con clasificación y movimiento automático por IA",
                "Atribución de anuncios Meta Ads Click-to-WhatsApp y Conversions API",
                "Agenda con Google Calendar y recordatorios por WhatsApp",
              ],
            },
            {
              "@type": "FAQPage",
              mainEntity: FAQ_DEFAULT_KEYS.map((it) => ({
                "@type": "Question",
                name: it.qDef,
                acceptedAnswer: { "@type": "Answer", text: it.aDef },
              })),
            },
          ],
        }),
      },
    ],
  }),
  component: Landing,
  errorComponent: LandingErrorComponent,
});

function LandingErrorComponent({ error }: { error: unknown }) {
  const { tr } = useLanguage();
  const msg = error instanceof Error ? error.message : String(error);
  if (typeof window !== "undefined" && msg.includes("Você ainda não possui uma empresa")) {
    window.location.href = "/entrar";
    return null;
  }
  return (
    <div className="p-8 text-center bg-white min-h-screen flex flex-col items-center justify-center">
      <div className="max-w-md w-full border border-gray-100 rounded-3xl p-8 shadow-sm">
        <h1 className="text-2xl font-black font-display text-[#334155] mb-4">
          {tr("¡Ups!", "Ops!", "Oops!")}
        </h1>
        <p className="mb-6 text-[#12263A]/70 text-sm leading-relaxed">
          {tr(
            "Ocurrió un error al cargar la página.",
            "Ocorreu um erro ao carregar a página.",
            "An error occurred while loading the page.",
          )}
        </p>
        <div className="bg-gray-50 p-4 rounded-xl text-xs text-left font-mono text-gray-500 mb-6 break-words border border-gray-100">
          {msg}
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="w-full py-3 bg-primary text-primary-foreground rounded-full font-bold hover:scale-[1.02] transition-transform shadow-lg shadow-[#334155]/20"
        >
          {tr(
            "Recargar e intentar de nuevo",
            "Recarregar e tentar novamente",
            "Reload and try again",
          )}
        </button>
      </div>
    </div>
  );
}

async function getStarted() {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: null }));
  window.location.href = data?.session ? "/app/dashboard" : "/entrar?modo=signup";
}

function Landing() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (
      !root.current ||
      !window.IntersectionObserver ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("cc-reveal");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -40px" },
    );
    root.current
      .querySelectorAll("#como-funciona, .cc-story, .cc-feature-list article, #faq, .cc-start")
      .forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={root} className="public-surface cc-home">
      <Header />
      <main>
        <Hero />
        <Channels />
        <WhatsAppSafety />
        <Stories />
        <ProductTour />
        <Showcase />
        <Features />
        <Faq />
        <GettingStarted />
      </main>
      <Footer />
    </div>
  );
}

function Header() {
  const { t, language, languages, setLanguage } = useLanguage();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    function outside(event: PointerEvent) {
      if (!(event.target as Element).closest(".cc-header")) setOpen(false);
    }
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  return (
    <header className="cc-header">
      <div className="cc-wrap">
        <a href="/" className="cc-brand">
          <CapiWordmark />
        </a>
        <nav id="cc-nav" data-open={open} onClick={() => setOpen(false)}>
          <a href="#como-funciona">{t("landing.nav_how")}</a>
          <a href="#automacoes">
            {{ es: "Automatización", pt: "Automações", en: "Automation" }[language]}
          </a>
          <a href="#conversoes">
            {{ es: "Conversiones", pt: "Conversões", en: "Conversions" }[language]}
          </a>

          <a href="#faq">{t("landing.nav_faq")}</a>
          <button type="button" className="cc-btn" onClick={getStarted}>
            {t("landing.hero_start")} <ArrowUpRight />
          </button>
        </nav>
        <div className="cc-actions">
          <label className="cc-language">
            <Globe2 size={17} aria-hidden />
            <span>{language.toUpperCase()}</span>
            <ChevronDown size={14} aria-hidden />
            <select
              aria-label={t("common.switch_language")}
              value={language}
              onChange={(event) => setLanguage(event.target.value as SupportedLanguage)}
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeName}
                </option>
              ))}
            </select>
          </label>
          <a href="/entrar?modo=login">{t("auth.enter")}</a>
          <button type="button" className="cc-btn" onClick={getStarted}>
            {t("landing.hero_start")} <ArrowUpRight />
          </button>
          <button
            className="cc-menu"
            ref={toggle}
            aria-label={t("landing.menu")}
            aria-expanded={open}
            aria-controls="cc-nav"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const { t, language } = useLanguage();
  const player = usePlayback(networks.length, 6000);
  const { id, Icon } = networks[player.index];
  const copy = networkText[language];
  const [, question, result, first, second] = copy.slides[player.index];
  return (
    <section
      ref={player.ref}
      className="cc-hero"
      lang={language}
      data-channel={id}
      data-paused={player.paused}
    >
      {networks.map((n) => (
        <div
          key={n.id}
          aria-hidden
          className="mc-glow"
          data-network={n.id}
          data-active={n.id === id}
        />
      ))}
      <svg className="cc-waves" aria-hidden viewBox="0 0 1600 700" preserveAspectRatio="none">
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={`M-30 ${630 + i * 6} C 460 ${820 - i * 6}, 620 ${310 + i * 12}, 1090 ${520 + i * 5} S 1610 ${200 - i * 8}, 1780 ${274 - i * 8}`}
          />
        ))}
      </svg>
      <div className="cc-wrap">
        <div className="cc-intro">
          <h1>
            <span className="cc-kicker">
              <Icon /> {copy.badge}
            </span>
            <span className="cc-hero-display">
              {t("landing.hero_title_1")}
              <br />
              {t("landing.hero_middle")}
              <br />
              <span className="cc-hero-accent">{t("landing.hero_title_2")}</span>
            </span>
          </h1>
          <div className="mc-descriptions" aria-live={player.paused ? "polite" : "off"}>
            {copy.slides.map(([line], i) => (
              <p key={networks[i].id} aria-hidden={i !== player.index}>
                {line}
              </p>
            ))}
          </div>
          <div className="cc-buttons">
            <button className="cc-btn" type="button" onClick={getStarted}>
              {t("auth.create_account")} <ArrowRight />
            </button>
            <a href="#como-funciona" className="cc-btn cc-secondary">
              {t("landing.hero_demo")} <ArrowDown />
            </a>
          </div>
          <div className="cc-terms">
            <span>
              <Check />
              {first}
            </span>
            <span>
              <Check />
              {second}
            </span>
          </div>
          <div className="mc-switch" role="group" aria-label={copy.channels}>
            {networks.map(({ name, id: code, Icon: Glyph }, i) => (
              <button
                key={code}
                type="button"
                title={name}
                aria-label={name}
                aria-pressed={i === player.index}
                data-network={code}
                onClick={() => player.choose(i, { keepPlaying: true })}
              >
                <Glyph />
                <span>{name}</span>
              </button>
            ))}
          </div>
        </div>
        <HeroVisual index={player.index} question={question} result={result} />
      </div>
    </section>
  );
}

const features = [
  ["conversas", MessageSquareText],
  ["crm", KanbanSquare],
  ["agente", Bot],
  ["dashboard", ChartNoAxesCombined],
  ["respostas", Zap],
  ["agendamentos", Calendar],
  ["campanhas", Megaphone],
  ["catalogo", ShoppingBag],
] as const;

function Features() {
  const { t } = useLanguage();
  return (
    <section id="recursos" className="cc-wrap">
      <div className="cc-heading">
        <div>{t("landing.feat_eyebrow")}</div>
        <h2>{t("landing.features_heading")}</h2>
      </div>
      <div className="cc-feature-list">
        {features.map(([key, Icon]) => (
          <article key={key}>
            <Icon size={27} aria-hidden />
            <h3>{t(`landing.feat_${key}_t`)}</h3>
            <p>{t(`landing.feat_${key}_d`)}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function GettingStarted() {
  const { t } = useLanguage();
  return (
    <section className="cc-wrap cc-start">
      <div>
        <h2>{t("landing.start_title")}</h2>
        <p>{t("landing.start_description")}</p>
      </div>
      <button type="button" className="cc-btn" onClick={getStarted}>
        {t("auth.create_account")} <ArrowRight />
      </button>
    </section>
  );
}

function Faq() {
  const { t } = useLanguage();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="cc-wrap">
      <div className="cc-heading">
        <h2>{t("landing.faq_heading")}</h2>
      </div>
      <div className="cc-questions">
        {FAQ_DEFAULT_KEYS.map((it, i) => {
          const isOpen = open === i;
          const q = t(it.qKey, undefined, it.qDef);
          const a = t(it.aKey, undefined, it.aDef);
          return (
            <div key={it.qKey}>
              <button
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                aria-controls={it.aKey}
              >
                {q}
                {isOpen ? <Minus /> : <Plus />}
              </button>
              <p id={it.aKey} hidden={!isOpen}>
                {a}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Footer() {
  const { t, tr } = useLanguage();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-black/5 bg-white">
      <div className="cc-wrap py-10 flex flex-col gap-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <a href="/" className="cc-brand">
              <CapiWordmark />
            </a>
            <span className="text-sm text-[#46635b]">© {year}</span>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#46635b]">
            <a href="/crm-whatsapp-venezuela" className="hover:text-[#334155]">
              CRM WhatsApp Venezuela
            </a>
            <a href="/crm-whatsapp-pago-movil-venezuela" className="hover:text-[#334155]">
              Pagar en Bs / Pago Móvil
            </a>
            <a href="/crm-whatsapp-tiendas-delivery-venezuela" className="hover:text-[#334155]">
              Tiendas y Delivery
            </a>
            <a href="/crm-whatsapp-clinicas-salud-venezuela" className="hover:text-[#334155]">
              Clínicas y Salud
            </a>
            <a href="/rastreo-anuncios-meta-ads-whatsapp" className="hover:text-[#334155]">
              Rastreo Meta Ads
            </a>
            <a href="/agente-ia-whatsapp" className="hover:text-[#334155]">
              Agente IA WhatsApp
            </a>
            <a href="/whatsapp-api-oficial-coexistencia" className="hover:text-[#334155]">
              API Oficial y Coexistencia
            </a>
            <a href="/comparativo/capiconversa-vs-botconversa" className="hover:text-[#334155]">
              vs BotConversa
            </a>
            <a href="/comparativo/capiconversa-vs-kommo" className="hover:text-[#334155]">
              vs Kommo
            </a>
            <a href="/comparativo/capiconversa-vs-manychat" className="hover:text-[#334155]">
              vs ManyChat
            </a>
            <a href="/termos" className="hover:text-[#334155]">
              {t("landing.footer_terms", undefined, "Términos")}
            </a>
            <a href="/privacidade" className="hover:text-[#334155]">
              {t("landing.footer_privacy", undefined, "Privacidad")}
            </a>
            <a href="/reembolso" className="hover:text-[#334155]">
              {t("landing.footer_refund", undefined, "Reembolso")}
            </a>
            <a href="/exclusao-dados" className="hover:text-[#334155]">
              {tr("Eliminación de datos", "Exclusão de dados", "Data Deletion")}
            </a>
            <a href="/entrar?modo=login" className="hover:text-[#334155]">
              {t("auth.enter", undefined, "Entrar")}
            </a>
          </div>
        </div>

        <div className="border-t border-black/5 pt-5 text-xs leading-relaxed text-[#58706b] space-y-1.5">
          <p>
            {tr(
              "CapiConversa es un producto de Thunderbolt Agency Isabel, operado por 61.447.916 Isabel Vatanabe, CNPJ 61.447.916/0001-89, Rua Visconde de Inhomerim, 492 — Mooca, São Paulo/SP, CEP 03120-000, Brasil.",
              "CapiConversa é um produto da Thunderbolt Agency Isabel, operado por 61.447.916 Isabel Vatanabe, CNPJ 61.447.916/0001-89, Rua Visconde de Inhomerim, 492 — Mooca, São Paulo/SP, CEP 03120-000, Brasil.",
              "CapiConversa is a product of Thunderbolt Agency Isabel, operated by 61.447.916 Isabel Vatanabe, CNPJ 61.447.916/0001-89, Rua Visconde de Inhomerim, 492 — Mooca, São Paulo/SP, CEP 03120-000, Brazil.",
            )}
          </p>
          <p>
            {tr(
              "Contacto: soporte@capiconversa.com · Privacidad: privacidade@capiconversa.com",
              "Contato: suporte@capiconversa.com · Privacidade: privacidade@capiconversa.com",
              "Contact: soporte@capiconversa.com · Privacy: privacidade@capiconversa.com",
            )}
          </p>
          <p>
            {tr(
              `© ${year} 61.447.916 Isabel Vatanabe. Todos los derechos reservados. WhatsApp, Instagram, Messenger y Meta son marcas de Meta Platforms, Inc. CapiConversa no está afiliada, asociada ni respaldada por Meta.`,
              `© ${year} 61.447.916 Isabel Vatanabe. Todos os direitos reservados. WhatsApp, Instagram, Messenger e Meta são marcas da Meta Platforms, Inc. CapiConversa não é afiliada, associada nem endossada pela Meta.`,
              `© ${year} 61.447.916 Isabel Vatanabe. All rights reserved. WhatsApp, Instagram, Messenger, and Meta are trademarks of Meta Platforms, Inc. CapiConversa is not affiliated with, associated with, or endorsed by Meta.`,
            )}
          </p>
        </div>
      </div>
    </footer>
  );
}
