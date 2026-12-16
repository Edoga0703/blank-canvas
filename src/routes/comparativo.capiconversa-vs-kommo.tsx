import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/comparativo/capiconversa-vs-kommo";
const TITLE = "CapiConversa vs Kommo: ¿qué CRM de WhatsApp conviene en Venezuela y LATAM?";
const DESC =
  "Comparativa directa entre CapiConversa y Kommo para negocios en Venezuela y LATAM: IA nativa entrenable, WhatsApp API Oficial con Coexistencia, facilidad de uso y planes en USD.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Cuándo conviene elegir CapiConversa frente a Kommo?",
    a: "CapiConversa conviene cuando quieres un CRM enfocado en WhatsApp e Instagram que ya trae Agente de IA nativo entrenable con tu catálogo y tus propios chats, Analista de Kanban automático y una curva de configuración mucho más rápida sin depender de múltiples integraciones de pago de terceros.",
  },
  {
    q: "¿Cómo se comparan en WhatsApp API Oficial y Coexistencia?",
    a: "CapiConversa integra de forma nativa tanto la API Oficial de Meta (incluyendo Coexistencia con WhatsApp Business) como líneas por código QR, sin necesidad de contratar conectores externos por separado para operar tu bandeja comercial.",
  },
  {
    q: "¿Qué ofrece CapiConversa para equipos comerciales en Venezuela?",
    a: "Planes en USD con opción de pagar en bolívares (Pago Móvil / transferencia local sin tarjeta internacional), soporte en español, control de quién atiende cada chat (Tomar chat, notas internas y mensajes externos diferenciados), ubicaciones GPS con Google Maps y Waze, y rastreo de campañas de Meta Ads Click-to-WhatsApp.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Agente de IA nativo entrenable con catálogo, PDF y chats reales", left: true, right: "Limitado / requiere complementos" },
  { feature: "Borrador vs. En Vivo para probar el bot antes de publicar", left: true, right: false },
  { feature: "Analista IA que clasifica y mueve leads en el embudo Kanban", left: true, right: "Reglas manuales" },
  { feature: "WhatsApp API Oficial Meta + Coexistencia + QR integrados", left: true, right: "Suele requerir integradores externos" },
  { feature: "Bandeja compartida con control de toma de chat y auditoría", left: true, right: true },
  { feature: "Ubicaciones GPS con botones directos a Google Maps y Waze", left: true, right: false },
  { feature: "Curva de implementación rápida para pymes y comercios", left: "Lista en minutos", right: "Configuración más compleja" },
  { feature: "Facturación en dólares (USD)", left: true, right: true },
  { feature: "Pago en bolívares (Pago Móvil) en Venezuela sin tarjeta internacional", left: true, right: false },
];

export const Route = createFileRoute("/comparativo/capiconversa-vs-kommo")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "CapiConversa vs Kommo",
      faqs: FAQS,
    }),
  component: CapiconversaVsKommoPage,
});

function CapiconversaVsKommoPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Comparativa"
      h1="CapiConversa vs Kommo: ¿cuál CRM de WhatsApp elegir en Venezuela y LATAM?"
      directAnswer="CapiConversa destaca frente a Kommo por traer la Inteligencia Artificial, el Analista automático de Kanban y la conexión directa de WhatsApp API Oficial (con Coexistencia) y QR integrados en una sola plataforma lista en minutos. Kommo es un CRM amplio orientado a ecosistemas de integraciones que suele requerir más configuración técnica y conectores adicionales."
      updatedLabel="Comparativa 2026 · Enfoque Venezuela y América Latina · Planes en USD"
      highlights={[
        {
          title: "Todo incluido sin parches",
          description: "Bandeja multicanal, CRM Kanban, Agente de IA, catálogo, agenda y atribución Meta Ads funcionando juntos desde el primer día.",
        },
        {
          title: "IA diseñada para vender por WhatsApp",
          description: "Entrena el bot con tus chats ganados, pruébalo en modo Borrador y publícalo sin tocar integraciones externas ni flujos complejos.",
        },
        {
          title: "Velocidad con miles de leads",
          description: "Tablero Kanban optimizado para cuentas de alto volumen con filtros instantáneos por fecha, responsable y canal.",
        },
      ]}
      tableTitle="Comparativa directa: CapiConversa vs Kommo"
      leftColLabel="CapiConversa"
      rightColLabel="Kommo"
      rows={ROWS}
      faqs={FAQS}
      ctaTitle="Prueba una alternativa más ágil con IA nativa"
      ctaDesc="Crea tu cuenta en CapiConversa con planes en USD y pon a trabajar tu embudo de WhatsApp sin complicaciones técnicas."
    />
  );
}
