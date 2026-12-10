// Capiversa - Premium Visual Identity.
import { createFileRoute } from "@tanstack/react-router";
import { brand } from "@/config/brand";
import capiversaLogo from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import mascoteNotebook from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import mascoteOferta from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { listPublicPlansFn } from "@/lib/plan-admin.functions";
import { extractEnabledModuleKeys } from "@/lib/plan-features";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useLanguage } from "@/lib/i18n/context";
import {
  Check,
  Bot,
  MessageSquareText,
  KanbanSquare,
  Calendar,
  Users,
  Zap,
  Shield,
  ArrowRight,
  Plus,
  Minus,
  
  TrendingUp,
  MessageCircle,
  Sparkles,
  LayoutDashboard,
  Megaphone,
  ShoppingBag,
} from "lucide-react";


const HOME_TITLE = "Capiconversa — IA que atiende WhatsApp y organiza tu CRM";
const HOME_DESC =
  "Capiconversa es una plataforma de atención, ventas y CRM con IA, integrada con WhatsApp, redes sociales y Google Calendar para calificar leads y agendar citas en automático.";
const SITE_URL = "https://capiconversa.com";

const FAQ_DEFAULT_KEYS = [
  { qKey: "landing.faq_1_q", qDef: "¿Cómo atiende el Agente de IA a mis clientes en WhatsApp?", aKey: "landing.faq_1_a", aDef: "Conectas tu WhatsApp por QR Code o API Oficial de Meta y entrenas la IA en minutos con la info de tu negocio. Desde ahí responde 24/7, califica al cliente y pasa a un humano solo cuando corresponde." },
  { qKey: "landing.faq_2_q", qDef: "¿El CRM Kanban organiza los leads automáticamente?", aKey: "landing.faq_2_a", aDef: "Sí. Cada conversación crea una tarjeta en tu embudo y la IA mueve el lead por las etapas según avanza la calificación, sin usar hojas de cálculo." },
  { qKey: "landing.faq_3_q", qDef: "¿Puedo agendar reuniones y citas con ayuda de la IA?", aKey: "landing.faq_3_a", aDef: "Sí. El módulo de Agendamientos cuenta con calendario propio e integración con Google Calendar para que la IA confirme horarios y envíe recordatorios directo en WhatsApp." },
  { qKey: "landing.faq_4_q", qDef: "¿Cómo funcionan las Campañas y el Catálogo?", aKey: "landing.faq_4_a", aDef: "En Campañas envías mensajes segmentados por etapa del CRM o etiquetas. En Catálogo cargas productos o servicios con foto y precio para que la IA los recomiende en la charla." },
  { qKey: "landing.faq_5_q", qDef: "¿Puedo tener varios agentes y más de un WhatsApp?", aKey: "landing.faq_5_a", aDef: "¡Sí! Nuestros planes soportan equipos completos con múltiples líneas de WhatsApp (QR y API Oficial), Instagram, Facebook y Telegram, además de permisos por rol." },
];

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
       { name: "twitter:card", content: "summary" },
      { property: "og:site_name", content: brand.name },
    ],
    links: [{ rel: "canonical", href: SITE_URL + "/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "Organization", name: brand.name, url: SITE_URL },
            { "@type": "WebSite", name: brand.name, url: SITE_URL },
            {
              "@type": "SoftwareApplication",
              name: brand.name,
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              description: HOME_DESC,
              offers: { "@type": "Offer", price: "14.90", priceCurrency: "USD" },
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
  errorComponent: ({ error }) => {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("Você ainda não possui uma empresa") || msg.includes("500")) {
       window.location.href = "/entrar";
       return null;
    }
    return (
      <div className="p-8 text-center bg-white min-h-screen flex flex-col items-center justify-center">
        <div className="max-w-md w-full border border-gray-100 rounded-3xl p-8 shadow-sm">
          <h1 className="text-2xl font-black font-display text-[#334155] mb-4">Ops!</h1>
          <p className="mb-6 text-[#12263A]/70 text-sm leading-relaxed">
            Ocorreu um erro ao carregar a página.
          </p>
          <div className="bg-gray-50 p-4 rounded-xl text-xs text-left font-mono text-gray-500 mb-6 break-words border border-gray-100">
            {msg}
          </div>
          <button 
            onClick={() => window.location.reload()}
            className="w-full py-3 bg-primary text-primary-foreground rounded-full font-bold hover:scale-[1.02] transition-transform shadow-lg shadow-[#334155]/20"
          >
            Recarregar e tentar novamente
          </button>
        </div>
      </div>
    );
  }
});

const BLUE = "#334155";

async function goCta(path: string, isPlanSpecific = false) {
  if (path === "#planos") {
    const el = document.getElementById("planos");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (path === "/entrar" || path.startsWith("/entrar?")) {
    const qs = path.includes("?") ? path.slice(path.indexOf("?")) : "";
    try {
      const { data } = await supabase.auth.getUser();
      if (data.user) {
        window.location.href = isPlanSpecific && qs ? `/app/checkout${qs}` : "/app/dashboard";
        return;
      }
    } catch {}
    window.location.href = path === "/entrar" ? "/entrar?modo=signup" : path;
    return;
  }
  window.location.href = path;
}

function Landing() {
  return (
    <div
      className="public-surface min-h-screen w-full bg-[#F4F5F9] text-[#12263A] selection:bg-[#334155] selection:text-white antialiased overflow-x-hidden"
      style={{ fontFamily: "'Manrope', system-ui, sans-serif" }}
    >
      <Header />
      <main className="max-w-7xl w-full mx-auto flex flex-col gap-16 sm:gap-20 md:gap-28 px-4 md:px-8 pt-24 md:pt-28 pb-16 md:pb-20">
        <Hero />
        <Features />
        
        <HowItWorks />
        <CtaImpacto />
        <Pricing />
        <Faq />
      </main>
      <Footer />
      <style>{`
        html { scroll-behavior: smooth; }
        .font-display { font-family: 'Manrope', system-ui, sans-serif; letter-spacing: -0.02em; }
      `}</style>
    </div>
  );
}

function Header() {
  const { t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
        scrolled ? "bg-white/80 backdrop-blur-xl border-b border-black/5" : "bg-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-3">
        <a href="/" className="flex items-center min-w-0 shrink">
          <img src={capiversaLogo.url} alt="Capiconversa" className="h-7 sm:h-8 md:h-9 w-auto" />
        </a>
        <nav className="hidden lg:flex items-center gap-8 text-sm font-medium text-[#12263A]/70">
          <a href="#como-funciona" className="hover:text-[#334155] transition-colors">{t("landing.nav_how", undefined, "Cómo funciona")}</a>
          <a href="#recursos" className="hover:text-[#334155] transition-colors">{t("landing.nav_features", undefined, "Funciones")}</a>
          <a href="#planos" className="hover:text-[#334155] transition-colors">{t("landing.nav_plans", undefined, "Planes")}</a>
          <a href="#faq" className="hover:text-[#334155] transition-colors">{t("landing.nav_faq", undefined, "FAQ")}</a>
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <LanguageSwitcher variant="compact" className="border border-gray-200 bg-white/80 text-[#12263A]" />
          <button
            onClick={() => (window.location.href = "/entrar?modo=login")}
            className="hidden sm:inline-flex px-3 md:px-4 py-2 text-sm font-semibold text-[#12263A]/80 hover:text-[#334155] transition-colors"
          >
            {t("auth.enter", undefined, "Entrar")}
          </button>
          <button
            onClick={() => goCta("/entrar")}
            className="px-3 sm:px-4 py-2 bg-primary text-primary-foreground rounded-full text-xs sm:text-sm font-bold hover:bg-primary/90 transition-colors whitespace-nowrap"
          >
            <span className="sm:hidden">{t("landing.try_free_short", undefined, "Probar gratis")}</span>
            <span className="hidden sm:inline">{t("landing.try_free_7d", undefined, "Prueba gratis 7 días")}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const { t } = useLanguage();
  return (
    <section className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 md:gap-12 items-center">
      {/* Subtle grid background */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -mx-4 md:-mx-8 -my-10"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(11,34,254,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,34,254,0.06) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage:
            "radial-gradient(ellipse at center, rgba(0,0,0,1) 40%, rgba(0,0,0,0) 85%)",
          WebkitMaskImage:
            "radial-gradient(ellipse at center, rgba(0,0,0,1) 40%, rgba(0,0,0,0) 85%)",
        }}
      />

      <div className="lg:col-span-7 z-10 text-center lg:text-left">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#334155]/20 bg-[#334155]/5 text-[#334155] text-xs sm:text-sm font-medium mb-5 md:mb-6">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#334155] opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#334155]"></span>
          </span>
          {t("landing.hero_badge", undefined, "Vende más, trabaja menos")}
        </div>
        <h1 className="font-display font-black mb-5 md:mb-8" style={{ fontSize: "clamp(1.9rem, 5vw, 5.25rem)", lineHeight: 1.05, letterSpacing: "-0.035em" }}>
          {t("landing.hero_title_1", undefined, "Toma el control de tu operación.")}{" "}
          <span className="text-[#334155]">{t("landing.hero_title_2", undefined, "Y convierte más oportunidades en ventas.")}</span>
        </h1>
        <p className="text-base sm:text-lg md:text-xl text-[#12263A]/70 max-w-xl mx-auto lg:mx-0 mb-4 leading-relaxed">
          {t("landing.hero_desc", undefined, "No pierdas más clientes por demoras en responder. Capiconversa captura tus leads, califica en segundos y organiza todo en un embudo visual perfecto.")}
        </p>

        <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 md:gap-6">
          <button
            onClick={() => goCta("/entrar")}
            className="px-6 sm:px-8 py-3.5 sm:py-4 bg-primary text-primary-foreground rounded-full font-bold text-sm sm:text-base md:text-lg hover:scale-[1.03] transition-transform cursor-pointer shadow-lg shadow-[#334155]/25"
          >
            {t("landing.try_free_7d", undefined, "Prueba gratis 7 días")}
          </button>
        </div>
      </div>

      <div className="lg:col-span-5 relative flex items-center justify-center min-h-[340px] sm:min-h-[420px] lg:min-h-[560px] w-full max-w-lg mx-auto lg:max-w-full">
        {/* Concentric dashed rings */}
        <div aria-hidden className="absolute inset-0 flex items-center justify-center">
          <div className="absolute w-[110%] aspect-square rounded-full border border-dashed border-[#334155]/15" />
          <div className="absolute w-[85%] aspect-square rounded-full border border-dashed border-[#334155]/25" />
          <div className="absolute w-[60%] aspect-square rounded-full border border-dashed border-[#334155]/30" />
          <div className="absolute w-[95%] aspect-square rounded-full bg-[#334155]/10 blur-3xl" />
        </div>

        <img
          src={mascoteNotebook.url}
          alt="Logo Capiconversa"
          className="relative w-[75%] sm:w-[70%] lg:w-full max-w-md lg:max-w-full rounded-3xl bg-white p-5 h-auto object-contain drop-shadow-2xl lg:scale-115"
          loading="eager"
          decoding="async"
        />

        {/* Floating notification cards */}
        <div className="absolute top-2 left-0 md:-left-4 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-2.5 sm:px-3 py-1.5 sm:py-2 border border-[#334155]/10 animate-[float_6s_ease-in-out_infinite]">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#334155] flex items-center justify-center text-white shrink-0">
            <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="text-left">
            <div className="text-[11px] sm:text-xs font-bold text-[#12263A]">{t("landing.card_new_chat", undefined, "Nueva conversación")}</div>
            <div className="text-[9px] sm:text-[10px] text-[#12263A]/60">{t("landing.card_new_chat_sub", undefined, "WhatsApp · hace 2s")}</div>
          </div>
        </div>

        <div className="hidden sm:flex absolute top-8 -right-2 md:-right-12 items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_7s_ease-in-out_infinite_0.8s]">
          <div className="w-8 h-8 rounded-lg bg-[#334155]/10 flex items-center justify-center text-[#334155] shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="text-left">
            <div className="text-xs font-bold text-[#12263A]">{t("landing.card_rev_val", undefined, "+$ 12,480 hoy")}</div>
            <div className="text-[10px] text-[#12263A]/60">{t("landing.card_rev_sub", undefined, "↑ 23% vs ayer")}</div>
          </div>
        </div>


        <div className="absolute bottom-6 sm:bottom-16 left-0 md:-left-6 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-2.5 sm:px-3 py-1.5 sm:py-2 border border-[#334155]/10 animate-[float_8s_ease-in-out_infinite_1.4s]">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#334155] flex items-center justify-center text-white shrink-0">
            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="text-left">
            <div className="text-[11px] sm:text-xs font-bold text-[#12263A]">{t("landing.card_ai_title", undefined, "La IA respondió")}</div>
            <div className="text-[9px] sm:text-[10px] text-[#12263A]/60">{t("landing.card_ai_sub", undefined, "Lead calificado")}</div>
          </div>
        </div>

        <div className="hidden sm:flex absolute top-[62%] right-0 md:-right-2 items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_6.5s_ease-in-out_infinite_0.4s]">
          <div className="w-8 h-8 rounded-lg bg-[#334155]/10 flex items-center justify-center text-[#334155] shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
          <div className="text-left">
            <div className="text-xs font-bold text-[#12263A]">{t("landing.card_meeting_title", undefined, "Reunión agendada")}</div>
            <div className="text-[10px] text-[#12263A]/60">{t("landing.card_meeting_sub", undefined, "Mañana, 14h")}</div>
          </div>
        </div>

      </div>
    </section>
  );
}


function Metrics() {
  const { t } = useLanguage();
  const items = [
    { v: "24/7", l: t("landing.metric_247", undefined, "Atención") },
    { v: "100%", l: t("landing.metric_crm", undefined, "Automatización CRM"), blue: true },
    { v: "2 min", l: t("landing.metric_setup", undefined, "Setup") },
    { v: "3x", l: t("landing.metric_conv", undefined, "Más conversión") },
  ];
  return (
    <section className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
      {items.map((it) => (
        <div
          key={it.l}
          className={`p-6 md:p-8 rounded-2xl ${
            it.blue
              ? "bg-primary text-primary-foreground shadow-xl shadow-[#334155]/20"
              : "bg-white border border-gray-200"
          }`}
        >
          <div
            className={`font-bold text-2xl md:text-3xl mb-1 font-display ${it.blue ? "" : "text-[#334155]"}`}
          >
            {it.v}
          </div>
          <div className={`text-xs md:text-sm uppercase tracking-wider font-bold ${it.blue ? "text-white/70" : "text-[#12263A]/60"}`}>
            {it.l}
          </div>
        </div>
      ))}
    </section>
  );
}

function HowItWorks() {
  const { t } = useLanguage();
  const steps = [
    { n: "01", t: t("landing.step_1_t", undefined, "Conecta tu WhatsApp"), d: t("landing.step_1_d", undefined, "En 30 segundos tu cuenta está lista por QR Code o API Oficial de Meta.") },
    { n: "02", t: t("landing.step_2_t", undefined, "Entrena la IA en 1 clic"), d: t("landing.step_2_d", undefined, "Sube tu PDF o describe tu negocio. Capiconversa aprende tus productos y tono al instante.") },
    { n: "03", t: t("landing.step_3_t", undefined, "Mira el resultado en el CRM"), d: t("landing.step_3_d", undefined, "Contactos guardados, leads calificados y citas agendadas sin mover un dedo.") },
  ];
  return (
    <section id="como-funciona" className="flex flex-col gap-10 md:gap-14">
      <div className="mx-auto max-w-3xl text-center">
        <div className="text-sm font-bold text-[#334155] uppercase tracking-widest mb-4">{t("landing.how_eyebrow", undefined, "Agente de IA")}</div>
        <h2 className="font-bold font-display leading-[1.05] tracking-tight" style={{ fontSize: "clamp(1.75rem, 3.6vw, 3.75rem)" }}>
          {t("landing.how_title_1", undefined, "Tu agente de IA trabaja por ti,")}{" "}
          <span className="text-[#334155]">{t("landing.how_title_2", undefined, "califica leads las 24 horas.")}</span>
        </h2>
        <p className="mt-5 text-base md:text-lg text-[#12263A]/60 mx-auto max-w-2xl">
          {t("landing.how_desc", undefined, "Mientras te enfocas en crecer, la IA atiende, entiende y avanza cada lead en el CRM — todos los días, sin descanso.")}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
        <div className="relative order-2 lg:order-1">
          <div className="absolute inset-0 bg-[#334155]/10 blur-3xl rounded-full" aria-hidden />
          <img
            src={mascoteNotebook.url}
            alt="Logo Capiconversa"
            className="relative w-full h-auto max-w-xl mx-auto rounded-3xl bg-white p-6 shadow-sm"
          />
        </div>

        <ol className="order-1 lg:order-2 flex flex-col gap-4 sm:gap-6">
          {steps.map((s) => (
            <li
              key={s.n}
              className="group flex gap-4 sm:gap-5 p-5 sm:p-6 rounded-2xl bg-white border border-gray-200 hover:border-[#334155]/40 hover:shadow-lg hover:shadow-[#334155]/10 transition-all"
            >
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#334155] grid place-items-center text-white font-bold shrink-0 font-display group-hover:rotate-6 transition-transform">
                {s.n}
              </div>
              <div className="min-w-0">
                <h3 className="text-lg sm:text-xl font-bold mb-1.5 sm:mb-2 font-display">{s.t}</h3>
                <p className="text-sm sm:text-base text-[#12263A]/60 leading-relaxed">{s.d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const FEATURES_LIST = [
  { key: "dashboard", icon: LayoutDashboard, tagKey: "landing.feat_dashboard_tag", tagDef: "Vista general", titleKey: "landing.feat_dashboard_t", titleDef: "Dashboard en tiempo real", descKey: "landing.feat_dashboard_d", descDef: "Todas las métricas clave de tu operación en un solo panel." },
  { key: "conversas", icon: MessageSquareText, tagKey: "landing.feat_conversas_tag", tagDef: "Inbox WhatsApp", titleKey: "landing.feat_conversas_t", titleDef: "Conversaciones unificadas", descKey: "landing.feat_conversas_d", descDef: "WhatsApp, Instagram, Facebook y Telegram con IA y equipo humano lado a lado." },
  { key: "crm", icon: KanbanSquare, tagKey: "landing.feat_crm_tag", tagDef: "Pipeline", titleKey: "landing.feat_crm_t", titleDef: "CRM Kanban por embudos", descKey: "landing.feat_crm_d", descDef: "Ventas, seguimiento y posventa en etapas visuales." },
  { key: "agente", icon: Bot, tagKey: "landing.feat_agente_tag", tagDef: "Inteligencia", titleKey: "landing.feat_agente_t", titleDef: "Agente de IA", descKey: "landing.feat_agente_d", descDef: "Califica, da seguimiento y vende con tu tono de marca." },
  { key: "respostas", icon: Zap, tagKey: "landing.feat_respostas_tag", tagDef: "Productividad", titleKey: "landing.feat_respostas_t", titleDef: "Respuestas rápidas", descKey: "landing.feat_respostas_d", descDef: "Plantillas con texto, audio, imagen, video y documentos." },
  { key: "agendamentos", icon: Calendar, tagKey: "landing.feat_agendamentos_tag", tagDef: "Agenda", titleKey: "landing.feat_agendamentos_t", titleDef: "Agendamientos con IA", descKey: "landing.feat_agendamentos_d", descDef: "Citas, servicios y reuniones en una agenda visual." },
  { key: "campanhas", icon: Megaphone, tagKey: "landing.feat_campanhas_tag", tagDef: "Marketing", titleKey: "landing.feat_campanhas_t", titleDef: "Campañas masivas", descKey: "landing.feat_campanhas_d", descDef: "Envíos segmentados por etapa o etiqueta con métricas de respuesta." },
  { key: "catalogo", icon: ShoppingBag, tagKey: "landing.feat_catalogo_tag", tagDef: "Catálogo", titleKey: "landing.feat_catalogo_t", titleDef: "Catálogo de productos", descKey: "landing.feat_catalogo_d", descDef: "Productos y servicios que la IA recomienda y vende en el chat." },
];


function Features() {
  const { t } = useLanguage();
  return (
    <section id="recursos" className="flex flex-col gap-12">
      <div className="mx-auto max-w-3xl text-center">
        <div className="text-sm font-bold text-[#334155] uppercase tracking-widest mb-4">{t("landing.feat_eyebrow", undefined, "Funciones")}</div>
        <h2 className="font-bold font-display leading-[1.05] tracking-tight" style={{ fontSize: "clamp(1.75rem, 3.6vw, 3.75rem)" }}>
          {t("landing.feat_title_1", undefined, "Una plataforma.")}{" "}
          <span className="text-[#334155]">{t("landing.feat_title_2", undefined, "Ocho módulos")}</span>{" "}
          {t("landing.feat_title_3", undefined, "que trabajan juntos.")}
        </h2>
        <p className="mt-5 text-base md:text-lg text-[#12263A]/60 mx-auto max-w-2xl">
          {t("landing.feat_desc", undefined, "Desde el primer 'hola' por WhatsApp hasta la posventa — todo conectado en un solo lugar.")}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {FEATURES_LIST.map((f, i) => {
          const FIcon = f.icon;
          const featured = i === 0;
          return (
            <div
              key={f.key}
              className={`group relative rounded-3xl p-6 md:p-7 border transition-all hover:-translate-y-1 hover:shadow-xl hover:shadow-[#334155]/10 flex flex-col gap-4 ${
                featured
                  ? "sm:col-span-2 lg:col-span-1 bg-primary border-primary text-primary-foreground"
                  : "bg-white border-gray-200 hover:border-[#334155]/40"
              }`}
            >
              <div className="flex items-center justify-between">
                <div
                  className={`w-12 h-12 rounded-2xl grid place-items-center shrink-0 ${
                    featured ? "bg-white/15" : "bg-[#334155]/10 group-hover:bg-[#334155] transition-colors"
                  }`}
                >
                  <FIcon
                    className={`w-6 h-6 ${featured ? "text-white" : "text-[#334155] group-hover:text-white transition-colors"}`}
                  />
                </div>
                <span
                  className={`text-[10px] font-bold uppercase tracking-widest ${
                    featured ? "text-white/70" : "text-[#334155]/70"
                  }`}
                >
                  {t(f.tagKey, undefined, f.tagDef)}
                </span>
              </div>
              <div>
                <h3 className={`text-xl font-bold font-display leading-tight ${featured ? "text-white" : "text-[#12263A]"}`}>
                  {t(f.titleKey, undefined, f.titleDef)}
                </h3>
                <p className={`mt-2 text-sm leading-relaxed ${featured ? "text-white/80" : "text-[#12263A]/60"}`}>
                  {t(f.descKey, undefined, f.descDef)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}



function formatCurrency(cents: number, currency: "BRL" | "USD") {
  if (currency === "USD") {
    return (Number(cents || 0) / 100).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: Number(cents || 0) % 100 === 0 ? 0 : 2,
    });
  }
  return (Number(cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function Pricing() {
  const { language, t } = useLanguage();
  const fetchPublicPlans = useServerFn(listPublicPlansFn);
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState<"BRL" | "USD">(language === "pt" ? "BRL" : "USD");
  const [cycle, setCycle] = useState<"month" | "annual">("month");

  useEffect(() => {
    setCurrency(language === "pt" ? "BRL" : "USD");
  }, [language]);

  useEffect(() => {
    let active = true;
    fetchPublicPlans()
      .then((res) => {
        if (active && Array.isArray(res)) setPlans(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const maxDiscount = plans.reduce(
    (max, p) => Math.max(max, Number(p.desconto_anual_pct ?? 20)),
    20,
  );

  return (
    <section id="planos" className="relative flex flex-col items-center gap-10">
      <div className="text-center max-w-3xl space-y-4">
        <div className="text-sm font-bold text-[#334155] uppercase tracking-widest">
          {t("landing.plans_eyebrow", undefined, "Planes transparentes")}
        </div>
        <h2
          className="font-bold font-display leading-[1.05]"
          style={{ fontSize: "clamp(1.75rem, 3.6vw, 3.75rem)" }}
        >
          {t("landing.plans_title_1", undefined, "Elige el plan ideal para tu")}{" "}
          <span className="text-[#334155]">{t("landing.plans_title_2", undefined, "operación.")}</span>
        </h2>
        <p className="text-[#12263A]/60">
          {t("landing.plans_desc", undefined, "Empieza gratis con créditos de IA incluidos y escala con WhatsApp API Oficial Meta ($0 por conexión), QR Code, Instagram, Facebook y Telegram.")}
        </p>

        {/* Controles Moeda (Internacional US$ / Brasil R$) + Ciclo */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <div className="inline-flex rounded-full border border-gray-200 bg-white p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setCurrency("USD")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                currency === "USD"
                  ? "bg-primary text-primary-foreground"
                  : "text-[#12263A]/70 hover:text-[#12263A]"
              }`}
            >
              {t("landing.currency_intl", undefined, "Internacional / LATAM (US$)")}
            </button>
            <button
              type="button"
              onClick={() => setCurrency("BRL")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                currency === "BRL"
                  ? "bg-primary text-primary-foreground"
                  : "text-[#12263A]/70 hover:text-[#12263A]"
              }`}
            >
              {t("landing.currency_brl", undefined, "Brasil (R$)")}
            </button>
          </div>

          <div className="inline-flex rounded-full border border-gray-200 bg-white p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setCycle("month")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                cycle === "month"
                  ? "bg-[#12263A] text-white"
                  : "text-[#12263A]/70 hover:text-[#12263A]"
              }`}
            >
              {t("landing.cycle_monthly", undefined, "Mensual")}
            </button>
            <button
              type="button"
              onClick={() => setCycle("annual")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                cycle === "annual"
                  ? "bg-[#12263A] text-white"
                  : "text-[#12263A]/70 hover:text-[#12263A]"
              }`}
            >
              {t("landing.cycle_annual", undefined, "Anual")}
              <span className="rounded-full bg-emerald-500 text-white text-[10px] px-2 py-0.5 font-bold">
                -{maxDiscount}%
              </span>
            </button>
          </div>
        </div>
      </div>

      {loading && plans.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[440px] rounded-3xl border border-gray-200 bg-white/70 animate-pulse p-8" />
          ))}
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 gap-6 w-full ${
            plans.length === 1
              ? "max-w-lg mx-auto"
              : plans.length === 2
              ? "md:grid-cols-2 max-w-4xl mx-auto"
              : "md:grid-cols-3"
          }`}
        >
          {plans.map((plan) => {
            const pct = Number(plan.desconto_anual_pct ?? 20);
            const monthlyCents =
              currency === "USD" ? Number(plan.preco_usd_cents || 0) : Number(plan.preco_cents || 0);
            const annualMonthlyCents =
              currency === "USD"
                ? Number(plan.preco_anual_usd_cents || Math.round(monthlyCents * (1 - pct / 100)))
                : Number(plan.preco_anual_brl_cents || Math.round(monthlyCents * (1 - pct / 100)));
            const displayCents = cycle === "annual" ? annualMonthlyCents : monthlyCents;
            const moduleItems = extractEnabledModuleKeys(plan.features, plan.slug);
            const isPopular = Boolean(plan.destaque);
            const qrCount = Number(plan.limite_instancias ?? 0);
            const qrWord = qrCount === 1
              ? t("landing.perk_qr_single", undefined, "conexión")
              : t("landing.perk_qr_plural", undefined, "conexiones");

            const perks = [
              t("landing.perk_users", { count: plan.limite_usuarios ?? 1 }, `Hasta ${plan.limite_usuarios ?? 1} usuarios con permisos`),
              t("landing.perk_meta_api", { count: plan.limite_conexoes_oficiais ?? 0 }, `${plan.limite_conexoes_oficiais ?? 0} conexiones WhatsApp API Oficial Meta ($0)`),
              `${qrCount} ${qrWord} WhatsApp QR Code`,
              t("landing.perk_ai_credits", {
                monthly: Number(plan.creditos_mensais ?? 0).toLocaleString(language === "pt" ? "pt-BR" : language === "en" ? "en-US" : "es-ES"),
                trial: Number(plan.creditos_trial ?? 300),
              }, `${Number(plan.creditos_mensais ?? 0).toLocaleString("es-ES")} créditos IA/mes (${Number(plan.creditos_trial ?? 300)} en prueba)`),
              t("landing.perk_unlimited", undefined, "Contactos y mensajes ilimitados"),
              ...moduleItems
                .filter((m) => !m.label.startsWith("WhatsApp "))
                .map((m) => t(`plan_modules.${m.key}`, undefined, m.label)),
            ];

            return (
              <div
                key={plan.id}
                className={`relative rounded-3xl p-7 sm:p-8 flex flex-col justify-between transition-all ${
                  isPopular
                    ? "bg-[#12263A] text-white border-2 border-[#334155] shadow-2xl shadow-[#12263A]/20"
                    : "bg-white text-[#12263A] border border-gray-200 shadow-lg shadow-[#334155]/5"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest ${
                        isPopular ? "bg-white/15 text-white" : "bg-[#334155]/10 text-[#334155]"
                      }`}
                    >
                      {plan.nome}
                    </div>
                    {isPopular && (
                      <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500 text-white">
                        {t("landing.most_popular", undefined, "Más popular")}
                      </span>
                    )}
                  </div>

                  {plan.descricao && (
                    <p
                      className={`text-sm mb-5 min-h-[40px] ${
                        isPopular ? "text-white/75" : "text-[#12263A]/65"
                      }`}
                    >
                      {plan.descricao}
                    </p>
                  )}

                  <div className="flex items-baseline gap-1.5 mb-1">
                    <span className="text-4xl sm:text-5xl font-bold font-display">
                      {formatCurrency(displayCents, currency)}
                    </span>
                    <span className={isPopular ? "text-white/60 text-sm" : "text-[#12263A]/50 text-sm"}>
                      {t("landing.per_month", undefined, "/mes")}
                    </span>
                  </div>

                  <div
                    className={`text-xs font-medium mb-6 ${
                      isPopular ? "text-emerald-300" : "text-emerald-700"
                    }`}
                  >
                    {cycle === "annual"
                      ? `${t("landing.annual_billing", undefined, "Cobro anual")} (${formatCurrency(displayCents * 12, currency)}/${t("landing.year_unit", undefined, "año")} · -${pct}%)`
                      : `${plan.trial_days ?? 7} ${t("landing.free_no_card", undefined, "días gratis · sin tarjeta")}`}
                  </div>

                  <ul className="space-y-2.5 mb-8 text-left">
                    {perks.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm">
                        <div
                          className={`w-5 h-5 rounded-full grid place-items-center shrink-0 mt-0.5 ${
                            isPopular ? "bg-white/15" : "bg-[#334155]/10"
                          }`}
                        >
                          <Check className={`w-3 h-3 ${isPopular ? "text-emerald-300" : "text-[#334155]"}`} />
                        </div>
                        <span className={isPopular ? "text-white/90" : "text-[#12263A]/80"}>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() =>
                      goCta(
                        `/entrar?modo=signup&plano=${encodeURIComponent(plan.slug)}&moeda=${currency}&ciclo=${cycle}`,
                        true,
                      )
                    }
                    className={`w-full py-3.5 rounded-full font-bold text-sm sm:text-base transition-colors flex items-center justify-center gap-2 ${
                      isPopular
                        ? "bg-white text-[#12263A] hover:bg-white/90"
                        : "bg-primary text-primary-foreground hover:bg-primary/90"
                    }`}
                  >
                    {t("landing.start_trial_days", undefined, "Comenzar prueba de")} {plan.trial_days ?? 7} {t("landing.days_unit", undefined, "días")}{" "}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div
                    className={`text-[11px] text-center mt-3 ${
                      isPopular ? "text-white/60" : "text-[#12263A]/50"
                    }`}
                  >
                    {t("landing.no_lockin", undefined, "Sin permanencia · Cancela cuando quieras")}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Faq() {
  const { t } = useLanguage();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="flex flex-col gap-12">
      <div className="mx-auto max-w-3xl text-center">
        <div className="text-sm font-bold text-[#334155] uppercase tracking-widest mb-4">{t("landing.faq_eyebrow", undefined, "FAQ")}</div>
        <h2 className="font-bold font-display leading-[1.05] tracking-tight" style={{ fontSize: "clamp(1.75rem, 3.6vw, 3.75rem)" }}>
          {t("landing.faq_title_1", undefined, "Dudas")} <span className="text-[#334155]">{t("landing.faq_title_2", undefined, "rápidas")}</span>{" "}
          {t("landing.faq_title_3", undefined, "sobre la plataforma.")}
        </h2>
        <p className="mt-5 text-base md:text-lg text-[#12263A]/60 mx-auto max-w-2xl">
          {t("landing.faq_desc", undefined, "Cómo trabaja cada módulo para ti — desde el primer contacto en WhatsApp hasta el cierre en el CRM.")}
        </p>
      </div>
      <div className="max-w-3xl w-full mx-auto flex flex-col gap-3">
        {FAQ_DEFAULT_KEYS.map((it, i) => {
          const isOpen = open === i;
          const q = t(it.qKey, undefined, it.qDef);
          const a = t(it.aKey, undefined, it.aDef);
          return (
            <button
              key={it.qKey}
              onClick={() => setOpen(isOpen ? null : i)}
              className={`text-left bg-white border rounded-2xl p-5 sm:p-6 transition-all ${
                isOpen ? "border-[#334155]/40 shadow-lg shadow-[#334155]/5" : "border-gray-200 hover:border-gray-300"
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="font-bold text-base md:text-lg font-display">{q}</div>
                <div className={`w-8 h-8 rounded-full grid place-items-center shrink-0 transition-colors ${isOpen ? "bg-primary text-primary-foreground" : "bg-gray-100 text-[#12263A]/60"}`}>
                  {isOpen ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </div>
              </div>
              {isOpen && <p className="text-[#12263A]/70 leading-relaxed mt-4">{a}</p>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function CtaImpacto() {
  const { t } = useLanguage();
  return (
    <section className="relative overflow-hidden rounded-[1.75rem] sm:rounded-[2rem] md:rounded-[2.5rem] bg-gradient-to-br from-[#334155] via-[#25364B] to-[#12263A] px-6 py-10 sm:p-10 md:p-16 text-white">
      <div className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)", backgroundSize: "48px 48px" }} />
      <div className="absolute -top-32 -right-32 w-96 h-96 rounded-full bg-white/10 blur-3xl" />
      <div className="absolute -bottom-32 -left-32 w-96 h-96 rounded-full bg-[#334155]/40 blur-3xl" />
      <div className="relative z-10 max-w-4xl mx-auto flex flex-col items-center text-center gap-6 sm:gap-8">
        <span className="inline-flex items-center gap-2 px-3 sm:px-4 py-1.5 rounded-full border border-white/20 bg-white/10 backdrop-blur text-[10px] sm:text-xs font-semibold uppercase tracking-[0.2em]">
          {t("landing.cta_badge", undefined, "Deja de perder ventas por WhatsApp")}
        </span>
        <h2 className="font-display font-black leading-[1.05]" style={{ fontSize: "clamp(1.75rem, 4.5vw, 4.5rem)" }}>
          {t("landing.cta_title_1", undefined, "Mientras lees esto, un lead tuyo está siendo")}{" "}
          <span className="text-white/60">{t("landing.cta_title_2", undefined, "ignorado")}</span>.
        </h2>
        <p className="text-base sm:text-lg md:text-xl text-white/80 max-w-2xl leading-relaxed">
          {t("landing.cta_desc", undefined, "Capiconversa responde, califica y agenda en automático 24/7. Tú entras a la conversación solo cuando el cliente está listo para comprar.")}
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4 pt-2 w-full sm:w-auto">
          <button onClick={() => goCta("#planos")} className="w-full sm:w-auto px-6 sm:px-8 py-3.5 sm:py-4 rounded-2xl bg-white text-[#334155] font-bold text-sm sm:text-base shadow-2xl shadow-black/30 hover:scale-[1.03] transition-transform">
            {t("landing.cta_btn", undefined, "Ver planos y empezar ahora →")}
          </button>
          <span className="text-xs sm:text-sm text-white/70">{t("landing.cta_sub", undefined, "Prueba gratis por 7 días · sin tarjeta")}</span>
        </div>
      </div>
    </section>
  );
}


function Footer() {
  const { t } = useLanguage();
  return (
    <footer className="border-t border-black/5 bg-white">
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <img src={capiversaLogo.url} alt="Capiconversa" className="h-7 w-auto" />
          <span className="text-sm text-[#12263A]/40">© {new Date().getFullYear()}</span>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#12263A]/60">
          <a href="/termos" className="hover:text-[#334155]">{t("landing.footer_terms", undefined, "Términos")}</a>
          <a href="/privacidade" className="hover:text-[#334155]">{t("landing.footer_privacy", undefined, "Privacidad")}</a>
          <a href="/reembolso" className="hover:text-[#334155]">{t("landing.footer_refund", undefined, "Reembolso")}</a>
          <a href="/entrar?modo=login" className="hover:text-[#334155]">{t("auth.enter", undefined, "Entrar")}</a>
        </div>
      </div>
    </footer>
  );
}
