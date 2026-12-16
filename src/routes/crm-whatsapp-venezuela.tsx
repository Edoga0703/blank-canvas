import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/crm-whatsapp-venezuela";
const TITLE = "CRM de WhatsApp con IA en Venezuela (2026–2027) — Paga en USD o Bolívares | CapiConversa";
const DESC =
  "Organiza las ventas por WhatsApp e Instagram de tu negocio en Venezuela con agentes de IA 24/7, equipo multiagente, CRM Kanban y planes en USD pagables en bolívares (Pago Móvil).";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Qué CRM de WhatsApp con IA funciona bien para negocios en Venezuela?",
    a: "CapiConversa está diseñado para comercios y equipos en Venezuela que venden por WhatsApp e Instagram. Permite conectar múltiples asesores al mismo número, responder 24/7 en español venezolano con IA, organizar cada lead en un embudo Kanban y medir qué anuncios de Meta Ads generan ventas reales.",
  },
  {
    q: "¿Puedo conectar varios vendedores al mismo número de WhatsApp en Venezuela?",
    a: "Sí. En CapiConversa cada asesor entra con su propio usuario, toma las conversaciones asignadas (Tomar chat), deja notas internas privadas y el administrador supervisa en tiempo real qué asesor envió cada mensaje o qué se respondió desde el celular.",
  },
  {
    q: "¿En qué moneda están los planes de CapiConversa y se puede pagar en bolívares?",
    a: "Los planes de CapiConversa están expresados en dólares estadounidenses (USD), pero ofrecemos a clientes en Venezuela la facilidad de pagar su suscripción en bolívares (Bs.) por Pago Móvil o transferencia nacional, sin necesidad de tarjeta de crédito internacional.",
  },
  {
    q: "¿Funciona con WhatsApp API Oficial de Meta y también con código QR?",
    a: "Sí. Soportamos WhatsApp API Oficial de Meta (Cloud API, incluyendo modalidad de coexistencia para seguir usando WhatsApp Business en el teléfono cuando el número califica) y conexión por código QR para operaciones que necesitan funciones adicionales como grupos.",
  },
  {
    q: "¿Sirve para gestionar entregas y comprobantes de Pago Móvil, Zelle o Binance?",
    a: "CapiConversa no procesa cobros bancarios directamente, pero te permite entrenar al agente de IA con tus instrucciones de pago (Pago Móvil, Zelle, efectivo o Binance), recibir ubicaciones GPS listas para abrir en Google Maps o Waze y mover el lead automáticamente en el embudo cuando el cliente envía su comprobante.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Varios asesores respondiendo desde el mismo número", left: true, right: "Limitado / desordenado" },
  { feature: "Agente de IA 24/7 entrenado con tu catálogo en USD", left: true, right: false },
  { feature: "Control exacto de qué asesor respondió cada mensaje", left: true, right: false },
  { feature: "CRM Kanban con etapas y filtros por fecha y responsable", left: true, right: "Solo etiquetas básicas" },
  { feature: "Rastreo de anuncios Meta Ads (Click-to-WhatsApp y CAPI)", left: true, right: false },
  { feature: "Ubicaciones GPS listas para abrir en Google Maps y Waze", left: true, right: "Manual" },
  { feature: "Notas internas privadas entre vendedores y administradores", left: true, right: false },
  { feature: "WhatsApp API Oficial Meta + Coexistencia + Instagram y Messenger", left: true, right: "Solo WhatsApp local" },
  { feature: "Planes en USD con opción de pago en bolívares (Pago Móvil) en Venezuela", left: true, right: "No aplica" },
];

export const Route = createFileRoute("/crm-whatsapp-venezuela")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "CRM WhatsApp Venezuela",
      faqs: FAQS,
    }),
  component: CrmWhatsappVenezuelaPage,
});

function CrmWhatsappVenezuelaPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="CRM WhatsApp Venezuela"
      h1="CRM de WhatsApp con Inteligencia Artificial para empresas en Venezuela"
      directAnswer="CapiConversa es un CRM multicanal con IA pensado para negocios en Venezuela que atienden y cierran ventas por WhatsApp e Instagram. Reúne a todo tu equipo en una sola bandeja, responde clientes en segundos las 24 horas en español natural, organiza tus oportunidades en un embudo Kanban y te muestra qué anuncios de Meta realmente producen ventas."
      updatedLabel="Enfoque Venezuela 2026–2027 · Planes en USD con opción de pago en bolívares (Pago Móvil)"
      highlights={[
        {
          title: "Equipo multiagente sin caos",
          description: "Varios asesores atienden desde la misma línea con control de quién tomó cada chat, transferencias ordenadas y supervisión de administradores.",
        },
        {
          title: "IA que entiende tu negocio real",
          description: "Entrena al agente con tu catálogo en USD, políticas de delivery por zona y ejemplos reales de tus mejores conversaciones antes de publicar.",
        },
        {
          title: "Atribución de Meta Ads real",
          description: "Identifica el anuncio exacto del que llegó cada cliente por Click-to-WhatsApp y envía eventos de conversión para optimizar tu pauta.",
        },
      ]}
      tableTitle="WhatsApp tradicional vs. CapiConversa para ventas en Venezuela"
      leftColLabel="CapiConversa"
      rightColLabel="WhatsApp en celular"
      rows={ROWS}
      sections={[
        {
          title: "Pensado para la operativa comercial diaria en Venezuela",
          body: "Desde tiendas físicas con delivery en Caracas, Valencia, Maracaibo o Barquisimeto hasta clínicas, restaurantes, repuestos y servicios técnicos, la mayoría de las ventas se cierran directamente en WhatsApp. Cuando suben los mensajes de campañas en Instagram o Meta Ads, atender desde un solo teléfono hace perder ventas.",
          bullets: [
            "Atención 24/7 con IA para responder precios en dólares, disponibilidad, horarios y zonas de entrega al instante.",
            "Cierre humano sin fricción: cuando un asesor toma el chat, la IA se pausa automáticamente para no interrumpir la negociación.",
            "Soporte para ubicaciones GPS con apertura directa en Google Maps y Waze, además de reenvío rápido al equipo de entregas.",
            "Flujo adaptado a la realidad comercial local: el bot puede indicar tus datos o pasos para Pago Móvil, Zelle, efectivo o Binance y pasar el chat a validación humana al recibir el comprobante.",
          ],
        },
        {
          title: "Visibilidad total para dueños y administradores",
          body: "Con el CRM Kanban optimizado para cuentas de alto volumen, puedes filtrar oportunidades por responsable, canal de entrada y rango de fechas (última actividad, entrada a la etapa o primer contacto) para ver en segundos cuántas ventas entraron hoy o esta semana.",
        },
      ]}
      faqs={FAQS}
      ctaTitle="Organiza tu WhatsApp comercial en Venezuela hoy"
      ctaDesc="Crea tu cuenta con planes en USD, conecta tu número por API Oficial de Meta o QR y prueba tu agente de IA antes de activarlo con clientes."
    />
  );
}
