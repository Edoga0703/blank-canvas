import { createFileRoute } from "@tanstack/react-router";
import {
  GeoArticlePage,
  buildGeoHead,
  type GeoFaqItem,
  type GeoComparisonRow,
} from "@/components/landing/geo-page-layout";

const PATH = "/rastreo-anuncios-meta-ads-whatsapp";
const TITLE = "Rastreo de Anuncios Meta Ads a WhatsApp (Click-to-WhatsApp + CAPI) — CapiConversa";
const DESC =
  "Descubre qué campaña y anuncio de Instagram o Facebook genera ventas reales en WhatsApp. Atribución Click-to-WhatsApp, Meta Conversions API (CAPI) y CRM Kanban con IA.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Cómo saber de qué anuncio de Instagram o Facebook llegó un cliente a WhatsApp?",
    a: "CapiConversa captura los metadatos de origen de los anuncios Click-to-WhatsApp (CTWA), identifica automáticamente en la ficha del contacto qué campaña o anuncio generó la conversación y marca el lead en el CRM Kanban para que puedas medir resultados reales.",
  },
  {
    q: "¿Para qué sirve conectar Meta Conversions API (CAPI) con tu CRM de WhatsApp?",
    a: "Cuando un cliente que llegó desde un anuncio avanza en tu embudo o concreta una compra en el CRM, Conversions API envía esa señal de conversión de vuelta a Meta. Así el algoritmo de Meta Ads aprende a buscar compradores similares en lugar de optimizar solo por mensajes baratos que no compran.",
  },
  {
    q: "¿Funciona junto con WhatsApp API Oficial y el Agente de IA?",
    a: "Sí. Al recibir un lead desde un anuncio de Instagram o Facebook, el Agente de IA de CapiConversa responde en segundos (evitando que el prospecto se enfríe), califica su interés, actualiza la etapa en el Kanban y registra la atribución del anuncio.",
  },
  {
    q: "¿Puedo filtrar en el CRM Kanban solo los leads que llegaron por Meta Ads y por rango de fechas?",
    a: "Sí. El CRM Kanban permite filtrar leads por responsable, canal de entrada y rango de fechas (por último mensaje, entrada a la etapa o primer contacto), facilitando auditorías semanales o mensuales de tu inversión publicitaria.",
  },
  {
    q: "¿Sirve para agencias y anunciantes en Venezuela y LATAM?",
    a: "Sí. Es ideal para comercios, clínicas y agencias de marketing en Venezuela y América Latina que invierten en pauta de Meta hacia WhatsApp y necesitan demostrar retorno real en ventas, con planes en USD y opción de pago en bolívares (Pago Móvil) en Venezuela.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Identificación automática del anuncio Click-to-WhatsApp en el chat", left: true, right: "Preguntar al cliente" },
  { feature: "Envío de eventos reales de venta vía Meta Conversions API (CAPI)", left: true, right: false },
  { feature: "Respuesta instantánea con IA 24/7 para leads de pauta", left: true, right: "Demoras de horas" },
  { feature: "Etiqueta Meta Ads y valor de oportunidad en CRM Kanban", left: true, right: false },
  { feature: "Filtros por fecha, asesor y canal para auditar campañas", left: true, right: "Hojas de cálculo manuales" },
  { feature: "Compatible con WhatsApp API Oficial Meta y Coexistencia", left: true, right: "Limitado" },
  { feature: "Planes en USD con pago en Bs. (Pago Móvil) disponible en Venezuela", left: true, right: "Solo tarjeta internacional" },
];

export const Route = createFileRoute("/rastreo-anuncios-meta-ads-whatsapp")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "Rastreo de Anuncios Meta Ads a WhatsApp",
      faqs: FAQS,
    }),
  component: RastreoAnunciosMetaAdsWhatsappPage,
});

function RastreoAnunciosMetaAdsWhatsappPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Marketing y Atribución · Meta Ads"
      h1="Rastreo de anuncios Meta Ads a WhatsApp: sabe qué campaña genera ventas reales"
      directAnswer="Invertir en anuncios de Instagram y Facebook hacia WhatsApp sin rastreo te deja a ciegas: ves cuántos mensajes entraron, pero no qué anuncio produjo ventas reales. CapiConversa captura el origen Click-to-WhatsApp de cada conversación, responde al instante con Inteligencia Artificial, organiza el valor del pedido en el CRM Kanban y reporta conversiones a Meta mediante Conversions API (CAPI) para que tu pauta optimice por compradores."
      updatedLabel="Guía Meta Ads + WhatsApp · Click-to-WhatsApp y Conversions API · Planes en USD / Bs."
      highlights={[
        {
          title: "Origen visible en cada chat",
          description: "Identifica qué leads llegaron desde Meta Ads sin preguntarle al cliente “¿dónde nos viste?” y visualízalo directo en la bandeja y el Kanban.",
        },
        {
          title: "Meta Conversions API (CAPI)",
          description: "Devuelve señales de leads calificados y ventas ganadas al algoritmo de Meta para bajar tu costo por cliente real.",
        },
        {
          title: "Velocidad que multiplica el ROAS",
          description: "Cuando el anuncio trae 100 mensajes en una tarde, la IA responde al segundo, califica y deja listos los cierres para tu equipo comercial.",
        },
      ]}
      tableTitle="Pauta Click-to-WhatsApp con CapiConversa vs. sin CRM ni Conversions API"
      leftColLabel="Con CapiConversa"
      rightColLabel="Sin rastreo ni CRM"
      rows={ROWS}
      sections={[
        {
          title: "El ciclo completo de atribución en CapiConversa",
          body: "Un anuncio exitoso no termina en el clic: termina cuando el cliente paga. Al unir pauta, atención con IA y CRM Kanban en una misma plataforma, cierras el círculo de datos que Meta necesita.",
          bullets: [
            "1. El usuario toca tu anuncio de Instagram o Facebook (Click-to-WhatsApp) y entra a tu bandeja con etiqueta de origen Meta Ads.",
            "2. El Agente de IA responde al instante con catálogo, precios y preguntas de calificación, moviendo el lead por las columnas del CRM Kanban.",
            "3. Cuando el asesor cierra la venta y marca la etapa como Ganado con su monto en USD, CapiConversa registra la conversión para reportes y Meta Conversions API.",
            "4. Desde el Kanban puedes filtrar por fechas y analizar cuántas oportunidades reales dejó cada semana de inversión.",
          ],
        },
      ]}
      faqs={FAQS}
      ctaTitle="Convierte tus anuncios de Meta Ads en ventas medibles"
      ctaDesc="Conecta tu WhatsApp y Meta Ads en CapiConversa. Planes claros en USD con opción de pago en bolívares (Pago Móvil) para equipos y agencias en Venezuela."
    />
  );
}
