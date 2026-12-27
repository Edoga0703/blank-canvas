import { useEffect, useState, useCallback, useMemo } from "react";
import { Joyride, STATUS, type EventData, type Step } from "react-joyride";
import confetti from "canvas-confetti";
import { useNavigate } from "@tanstack/react-router";
import noxWelcome from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";

const TOUR_KEY = (userId?: string | null) => `capiversa_tour_done_${userId || "anon"}`;

type TourStep = {
  target: string;
  placement?: Step["placement"];
  title: string;
  content: string;
  image?: { url: string };
};

function buildTourSteps(
  tr: (es: string, pt: string, en: string) => string,
): TourStep[] {
  return [
    {
      target: "body",
      placement: "center",
      title: tr(
        "¡Bienvenido a CapiConversa! 👋",
        "Bem-vindo ao Capiconversa 👋",
        "Welcome to CapiConversa 👋",
      ),
      image: noxWelcome,
      content: tr(
        "Te daré un recorrido rápido por los módulos principales. Toma menos de un minuto y puedes repetirlo cuando quieras desde tu menú de usuario.",
        "Vou te dar um tour rápido pelos módulos principais. É rapidinho — e você pode refazer sempre que quiser pelo menu do usuário.",
        "Here is a quick tour of the main modules. It takes under a minute and you can replay it anytime from your user menu.",
      ),
    },
    {
      target: 'a[href="/app/dashboard"]',
      title: tr("Dashboard", "Dashboard", "Dashboard"),
      image: noxWelcome,
      content: tr(
        "Aquí ves los indicadores clave de tu operación: conversaciones, leads, productividad e ingresos.",
        "Aqui você vê os indicadores da sua operação: conversas, leads, produtividade e receita.",
        "Track your core operational metrics here: conversations, leads, team productivity, and revenue.",
      ),
    },
    {
      target: 'a[href="/app/conversas"]',
      title: tr("Conversaciones", "Conversas", "Conversations"),
      image: noxWelcome,
      content: tr(
        "Tu bandeja compartida de WhatsApp y redes. Responde clientes, activa la IA para automatizar y toma el control humano cuando lo necesites.",
        "Central de atendimento do WhatsApp. Responda clientes, ative a IA para automatizar e faça handoff quando precisar de humano.",
        "Your shared WhatsApp and social inbox. Reply to customers, enable AI automation, and hand off to humans whenever needed.",
      ),
    },
    {
      target: 'a[href="/app/crm"]',
      title: "CRM Kanban",
      image: noxWelcome,
      content: tr(
        "Arrastra leads entre etapas del embudo, asigna responsables y haz seguimiento a tu pipeline en tiempo real.",
        "Arraste leads entre etapas do funil, atribua responsáveis e acompanhe o pipeline em tempo real.",
        "Drag leads across funnel stages, assign owners, and monitor your sales pipeline in real time.",
      ),
    },
    {
      target: 'a[href="/app/contatos"]',
      title: tr("Contactos", "Contatos", "Contacts"),
      image: noxWelcome,
      content: tr(
        "Tu base de clientes con historial, etiquetas y campos personalizados. La fuente de verdad de tu operación.",
        "Sua base de clientes com histórico, tags e campos personalizados. A fonte da verdade da operação.",
        "Your customer database with history, tags, and custom fields — the source of truth for your operation.",
      ),
    },
    {
      target: 'a[href="/app/agente"]',
      title: tr("Agente IA", "Agente IA", "AI Agent"),
      image: noxWelcome,
      content: tr(
        "Configura tu IA: personalidad, base de conocimiento, herramientas y simulador para probar antes de publicar.",
        "Configure sua IA: personalidade, base de conhecimento, ferramentas e playground para testar antes de subir ao ar.",
        "Configure your AI: personality, knowledge base, tools, and simulator to test safely before going live.",
      ),
    },
    {
      target: 'a[href="/app/respostas-rapidas"]',
      title: tr("Respuestas Rápidas", "Respostas Rápidas", "Quick Replies"),
      image: noxWelcome,
      content: tr(
        "Plantillas listas con atajos (/hola, /precio…) para responder en segundos.",
        "Modelos prontos com atalhos (/oi, /preco…) para responder em segundos.",
        "Ready-to-send templates with shortcuts (/hi, /price…) to reply in seconds.",
      ),
    },
    {
      target: 'a[href="/app/agendamentos"]',
      title: tr("Citas y Agenda", "Agendamentos", "Schedules"),
      image: noxWelcome,
      content: tr(
        "Agenda integrada por día, semana o mes. Ideal para clínicas, servicios y equipos comerciales.",
        "Agenda integrada — dia, semana, mês. Ideal pra clínicas, salões e prestadores de serviço.",
        "Integrated calendar by day, week, or month. Ideal for clinics, services, and sales teams.",
      ),
    },
    {
      target: 'a[href="/app/campanhas"]',
      title: tr("Campañas", "Campanhas", "Campaigns"),
      image: noxWelcome,
      content: tr(
        "Envía mensajes segmentados a tu base con control de entregas y seguimiento.",
        "Dispare mensagens em massa segmentadas pela sua base, com controle de entregas.",
        "Send targeted broadcast campaigns to your audience with delivery tracking.",
      ),
    },
    {
      target: 'a[href="/app/catalogo"]',
      title: tr("Catálogo", "Catálogo", "Catalog"),
      image: noxWelcome,
      content: tr(
        "Registra tus productos y servicios con fotos y precios, listos para enviar directo al chat.",
        "Cadastre produtos/serviços com imagens e preços — pronto pra enviar no chat.",
        "Add products and services with images and pricing, ready to share directly in chat.",
      ),
    },
    {
      target: 'a[href="/app/conexao"]',
      title: tr("Conexión WhatsApp", "Conexão WhatsApp", "WhatsApp Connection"),
      image: noxWelcome,
      content: tr(
        "Conecta tu número oficial de WhatsApp Business, Instagram o Messenger aquí. Si necesitas reconectar, este es el lugar.",
        "Conecte seu número oficial do WhatsApp Business, Instagram ou Messenger aqui. Se precisar reconectar, é aqui.",
        "Connect your official WhatsApp Business number, Instagram, or Messenger here. If you ever need to reconnect, come back here.",
      ),
    },
    {
      target: 'a[href="/app/configuracoes"]',
      title: tr("Configuración", "Configurações", "Settings"),
      image: noxWelcome,
      content: tr(
        "Equipo, permisos, horarios, integraciones y marca de tu empresa.",
        "Equipe, permissões, horários, integrações e branding da empresa.",
        "Team members, permissions, business hours, integrations, and company branding.",
      ),
    },
    {
      target: "body",
      placement: "center",
      title: tr("¡Todo listo! 🎉", "Prontinho! 🎉", "You're all set! 🎉"),
      image: noxWelcome,
      content: tr(
        'Ya conoces lo esencial. Explora a tu ritmo y, si quieres repetir el recorrido, haz clic en tu avatar (esquina superior derecha) → "Repetir tour".',
        'Você já sabe o essencial. Explora à vontade — e se precisar refazer o tour, clique no seu avatar (canto superior direito) → "Fazer tour novamente".',
        'You now know the essentials. Explore freely — and to replay this tour anytime, click your avatar (top-right corner) → "Replay tour".',
      ),
    },
  ];
}

function renderContent(s: TourStep) {
  return (
    <div className="flex flex-col sm:flex-row gap-2 items-center text-left">
      <img
        src={(s.image ?? noxWelcome).url}
        alt="Capiconversa"
        className="w-24 h-24 sm:w-40 sm:h-40 md:w-48 md:h-48 object-contain shrink-0"
        loading="eager"
      />

      <div className="flex-1 min-w-0">
        <div className="font-bold text-base mb-1">{s.title}</div>
        <div className="text-sm text-foreground/85 leading-relaxed">{s.content}</div>
      </div>
    </div>
  );
}

export function OnboardingTour({ userId, startImmediately }: { userId?: string | null; startImmediately?: boolean }) {
  const { tr } = useLanguage();
  const [run, setRun] = useState(false);
  const navigate = useNavigate();

  const start = useCallback(() => {
    navigate({ to: "/app/dashboard" }).catch(() => {});
    // pequena espera pra sidebar/rota estarem prontas
    setTimeout(() => setRun(true), 400);
  }, [navigate]);

  // Trigger diferido quando carregado sob demanda via "Fazer tour novamente"
  useEffect(() => {
    if (startImmediately) start();
  }, [startImmediately, start]);

  // Auto-start no primeiro login
  useEffect(() => {
    if (!userId) return;
    try {
      const done = localStorage.getItem(TOUR_KEY(userId));
      if (!done) {
        // marca imediatamente: o tour automático só acontece uma única vez.
        // Se o usuário fechar/atualizar no meio, não recomeça sozinho —
        // ele pode refazer pelo menu do avatar ("Fazer tour novamente").
        try { localStorage.setItem(TOUR_KEY(userId), "1"); } catch {}
        const t = setTimeout(start, 900);
        return () => clearTimeout(t);
      }
    } catch {}
  }, [userId, start]);

  // Trigger manual via evento global
  useEffect(() => {
    function onStart() { start(); }
    window.addEventListener("tour:start", onStart);
    return () => window.removeEventListener("tour:start", onStart);
  }, [start]);

  const fireConfetti = useCallback(() => {
    const duration = 2500;
    const end = Date.now() + duration;
    const colors = [brand.primary, "#ffffff", "#ffd166", "#06d6a0"];
    (function frame() {
      confetti({ particleCount: 4, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors });
      confetti({ particleCount: 4, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    confetti({ particleCount: 120, spread: 90, origin: { y: 0.6 }, colors });
  }, []);

  const handleEvent = useCallback(
    (data: EventData) => {
      const { status } = data;
      if (status === STATUS.FINISHED) {
        fireConfetti();
      }
      if (status === STATUS.FINISHED || status === STATUS.SKIPPED) {
        try { if (userId) localStorage.setItem(TOUR_KEY(userId), "1"); } catch {}
        setRun(false);
      }
    },
    [userId, fireConfetti]
  );

  const steps: Step[] = useMemo(
    () =>
      buildTourSteps(tr).map((s) => ({
        target: s.target,
        placement: s.placement ?? "bottom",
        content: renderContent(s),
        disableBeacon: true,
      })),
    [tr],
  );

  return (
    <Joyride
      steps={steps}
      run={run}
      scrollToFirstStep
      onEvent={handleEvent}
      options={{
        primaryColor: brand.primary,
        zIndex: 10000,
        arrowColor: "#fff",
        backgroundColor: "#fff",
        textColor: "#111",
        overlayColor: "rgba(11, 34, 254, 0.35)",
        showProgress: true,
        skipBeacon: true,
        overlayClickAction: false,
        buttons: ["back", "skip", "primary"],
        spotlightPadding: 8,
      }}
      locale={{
        back: tr("Volver", "Voltar", "Back"),
        close: tr("Cerrar", "Fechar", "Close"),
        last: tr("Finalizar", "Concluir", "Finish"),
        next: tr("Siguiente", "Próximo", "Next"),
        skip: tr("Omitir tour", "Pular tour", "Skip tour"),
      }}
      styles={{
        tooltip: { borderRadius: 14, padding: 16, width: 520, maxWidth: "94vw" },
        tooltipContainer: { width: "100%" },
        buttonPrimary: { borderRadius: 8, fontWeight: 600, padding: "8px 14px" },
        buttonBack: { color: "#666", fontWeight: 500 },
        buttonSkip: { color: "#999" },
      }}
    />
  );
}
