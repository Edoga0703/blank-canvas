import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/comparativo/capiconversa-vs-botconversa";
const TITLE = "CapiConversa vs BotConversa: ¿cuál conviene más para WhatsApp en 2026?";
const DESC =
  "Comparativa directa en español entre CapiConversa y BotConversa: Agente de IA nativo, CRM Kanban automático, multicanal, coexistencia Meta y planes en USD.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Cuál es la principal diferencia entre CapiConversa y BotConversa?",
    a: "CapiConversa integra Agente de IA nativo entrenable con tu catálogo y chats reales, CRM Kanban con movimiento automático por IA, bandeja multicanal y atribución de Meta Ads en un solo sistema. BotConversa está enfocado principalmente en construir flujos tradicionales de chatbot paso a paso.",
  },
  {
    q: "¿CapiConversa puede reemplazar a BotConversa en un equipo comercial?",
    a: "Sí. Si tu negocio busca reducir el mantenimiento manual de árboles de decisión y combinar atención 24/7 con IA, multiagentes humanos, CRM Kanban, agenda y campañas en un mismo lugar, CapiConversa cubre todo el ciclo comercial sin herramientas adicionales.",
  },
  {
    q: "¿Cuál funciona mejor para negocios en Venezuela y América Latina?",
    a: "CapiConversa ofrece interfaz, soporte y entrenamiento de IA en español (incluyendo español venezolano y LATAM), planes en dólares (USD), compatibilidad con WhatsApp API Oficial Meta y atribución directa de anuncios Click-to-WhatsApp.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Agente de IA nativo que responde, califica y consulta catálogo", left: true, right: "Requiere configuración externa" },
  { feature: "Entrenamiento por lotes desde chats reales + Modo Borrador", left: true, right: false },
  { feature: "CRM Kanban integrado con clasificación automática por IA", left: true, right: "Básico / externo" },
  { feature: "Bandeja multicanal (WhatsApp API Oficial, Instagram, Messenger, Telegram)", left: true, right: "Enfocado en WhatsApp" },
  { feature: "Control multiagente (Tomar chat, notas internas, autor por mensaje)", left: true, right: "Limitado" },
  { feature: "Agenda integrada con Google Calendar y recordatorios", left: true, right: "Mediante integraciones" },
  { feature: "Atribución de anuncios Meta Ads y Conversions API", left: true, right: "Mediante integraciones" },
  { feature: "Operación en español para Venezuela y LATAM con planes en USD", left: true, right: "Orientado principalmente a Brasil" },
  { feature: "Pago en bolívares (Pago Móvil) sin tarjeta internacional en Venezuela", left: true, right: false },
];

export const Route = createFileRoute("/comparativo/capiconversa-vs-botconversa")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "CapiConversa vs BotConversa",
      faqs: FAQS,
    }),
  component: CapiconversaVsBotconversaPage,
});

function CapiconversaVsBotconversaPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Comparativa"
      h1="CapiConversa vs BotConversa: ¿cuál es mejor para vender por WhatsApp?"
      directAnswer="CapiConversa está diseñado para equipos que buscan un CRM completo con Agente de IA nativo que conversa de forma natural, califica leads y actualiza el embudo Kanban automáticamente en WhatsApp, Instagram y Messenger. BotConversa es un constructor tradicional de flujos pensado sobre todo para secuencias guiadas en Brasil."
      updatedLabel="Comparación basada en información pública de cada proveedor · Diciembre de 2026"
      highlights={[
        {
          title: "IA conversacional real",
          description: "En lugar de mantener decenas de bloques rígidos, entrenas al agente con tu catálogo, documentos y conversaciones reales exitosas.",
        },
        {
          title: "CRM Kanban nativo incluido",
          description: "Tus chats y tu embudo de ventas viven en la misma plataforma, con filtros por fecha, responsable y canal de entrada.",
        },
        {
          title: "Hecho para equipos en español",
          description: "Interfaz completa en español, portugués e inglés, con planes en USD y enfoque directo en comercios de Venezuela y LATAM.",
        },
      ]}
      tableTitle="Comparativa punto por punto: CapiConversa vs BotConversa"
      leftColLabel="CapiConversa"
      rightColLabel="BotConversa"
      rows={ROWS}
      faqs={FAQS}
      ctaTitle="Compara CapiConversa con tu flujo actual"
      ctaDesc="Crea tu cuenta en CapiConversa, entrena tu agente en modo Borrador y prueba en el simulador cómo responde a tus clientes reales."
    />
  );
}
