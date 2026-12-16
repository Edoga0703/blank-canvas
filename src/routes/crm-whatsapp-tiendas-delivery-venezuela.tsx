import { createFileRoute } from "@tanstack/react-router";
import {
  GeoArticlePage,
  buildGeoHead,
  type GeoFaqItem,
  type GeoComparisonRow,
} from "@/components/landing/geo-page-layout";

const PATH = "/crm-whatsapp-tiendas-delivery-venezuela";
const TITLE = "CRM de WhatsApp para Tiendas, Restaurantes y Delivery en Venezuela — CapiConversa";
const DESC =
  "Organiza pedidos por WhatsApp e Instagram en Venezuela con IA 24/7, ubicación GPS en Google Maps y Waze, catálogo en USD, multiagentes y planes pagables en Bs. (Pago Móvil).";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Cómo ayuda un CRM de WhatsApp a una tienda o negocio con delivery en Venezuela?",
    a: "Centraliza todos los chats de WhatsApp e Instagram en una sola bandeja compartida para varios vendedores, responde precios y disponibilidad en segundos con un Agente de IA conectado a tu catálogo en USD, abre las ubicaciones GPS del cliente directo en Google Maps o Waze y organiza cada pedido por etapas en el CRM Kanban.",
  },
  {
    q: "¿El cliente puede enviar su ubicación GPS por WhatsApp y el equipo abrirla para el motorizado?",
    a: "Sí. CapiConversa recibe ubicaciones GPS nativas de WhatsApp, muestra la dirección y coordenadas dentro del chat y permite abrir la ruta en Google Maps o Waze con un clic, además de reenviar la ubicación a otro chat o enviar la dirección exacta de tu tienda física.",
  },
  {
    q: "¿La IA puede responder preguntas sobre fotos, precios en dólares y combos?",
    a: "Sí. Puedes cargar tu catálogo con productos, variantes, precios en USD y políticas de envío por zona. El Agente de IA interpreta texto, audios e imágenes citadas para responder consultas y pasar el chat a un asesor humano cuando el cliente ya quiere confirmar el pago o coordinar la entrega.",
  },
  {
    q: "¿Varios asesores pueden tomar pedidos usando el mismo número de WhatsApp del local?",
    a: "Sí. Todo el equipo entra con su propio usuario al mismo número (ya sea en WhatsApp API Oficial con Coexistencia o conexión QR), toma chats con el botón Tomar chat, deja notas internas para cocina o despacho sin que las vea el cliente y queda registro de qué vendedor atendió cada pedido.",
  },
  {
    q: "¿Cómo se paga CapiConversa desde Venezuela si no tengo tarjeta internacional?",
    a: "Nuestros planes están expresados en dólares estadounidenses (USD), pero los comercios en Venezuela pueden pagar su suscripción en bolívares (Bs.) mediante Pago Móvil o transferencia nacional, además de opciones en divisas como Binance Pay (USDT) o Zelle.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Múltiples vendedores respondiendo en el mismo WhatsApp", left: true, right: "Celular compartido / caos" },
  { feature: "Agente de IA 24/7 conectado al catálogo en USD", left: true, right: false },
  { feature: "Ubicación GPS con botón directo a Google Maps y Waze", left: true, right: "Copiar y pegar manual" },
  { feature: "Reenvío de ubicación GPS para coordinar delivery", left: true, right: false },
  { feature: "Notas internas privadas (cocina, almacén, validación de pago)", left: true, right: false },
  { feature: "CRM Kanban de pedidos (Nuevo → Pagado → En camino → Entregado)", left: true, right: "Cuaderno o Excel" },
  { feature: "Planes en USD pagables en bolívares (Pago Móvil) en Venezuela", left: true, right: "Solo tarjeta internacional" },
];

export const Route = createFileRoute("/crm-whatsapp-tiendas-delivery-venezuela")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "CRM WhatsApp Tiendas y Delivery Venezuela",
      faqs: FAQS,
    }),
  component: CrmWhatsappTiendasDeliveryVenezuelaPage,
});

function CrmWhatsappTiendasDeliveryVenezuelaPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Vertical Venezuela · Comercio y Delivery"
      h1="CRM de WhatsApp con IA para tiendas, restaurantes y delivery en Venezuela"
      directAnswer="En Venezuela, la mayoría de las ventas de tiendas físicas, reposterías, restaurantes, bodegones y e-commerce ocurren por WhatsApp e Instagram. CapiConversa ordena ese flujo en una sola pantalla: un Agente de IA responde catálogo y precios en USD al instante, tus vendedores toman los pedidos sin pisarse entre sí, recibes y reenvías ubicaciones GPS para Google Maps o Waze y controlas cada entrega desde el CRM Kanban — con planes en USD pagables en bolívares (Pago Móvil)."
      updatedLabel="Guía Vertical Venezuela · Tiendas, Gastronomía y Delivery · Planes en USD / Bs."
      highlights={[
        {
          title: "GPS listo para el delivery",
          description: "Recibe pines de ubicación del cliente, ábrelos con un clic en Google Maps o Waze y reenvía la ubicación exacta al equipo de despacho.",
        },
        {
          title: "Catálogo en USD + respuestas rápidas",
          description: "Responde dudas de stock, tallas, sabores o combos 24/7 con IA entrenada con tus chats reales y envía fotos, precios o datos de pago en un clic.",
        },
        {
          title: "Orden entre ventas y despacho",
          description: "Usa notas internas invisibles para el cliente para confirmar pagos (Pago Móvil, Zelle, efectivo o Binance) y mover cada pedido en tu embudo Kanban.",
        },
      ]}
      tableTitle="CapiConversa vs. atender pedidos solo desde WhatsApp Business en el celular"
      leftColLabel="CapiConversa"
      rightColLabel="WhatsApp en celular / sin CRM"
      rows={ROWS}
      sections={[
        {
          title: "Qué problemas resuelve en operaciones de alto volumen por WhatsApp",
          body: "Cuando una tienda o restaurante en Caracas, Valencia, Maracaibo, Barquisimeto o Lechería activa pauta en Instagram y WhatsApp, el cuello de botella no es conseguir mensajes: es responder rápido sin perder pedidos ni confundir direcciones.",
          bullets: [
            "Evita chats olvidados en horas pico: la IA atiende el primer contacto, filtra consultas frecuentes y avisa al asesor humano cuando el cliente ya quiere cerrar.",
            "Citas de imágenes claras: si el cliente responde a la foto de un producto preguntando “¿cuánto cuesta este?”, el asesor ve de inmediato la imagen citada sin perder tiempo buscando arriba.",
            "Control de vendedores: sabes exactamente quién tomó cada chat, quién respondió y qué mensajes se enviaron desde el teléfono externo.",
            "Sin barrera bancaria: contrata tu plan en USD pagando en bolívares mediante Pago Móvil o transferencia local en Venezuela.",
          ],
        },
        {
          title: "Entrenamiento seguro con el estilo real de tu tienda",
          body: "Con el modo Borrador de CapiConversa puedes analizar conversaciones reales ya ganadas para que el Agente de IA aprenda cómo saluda tu equipo, qué zonas cubres con delivery y qué datos pide antes de confirmar una orden. Todo se prueba primero en el simulador antes de salir en vivo.",
        },
      ]}
      faqs={FAQS}
      ctaTitle="Vende más por WhatsApp y organiza tus entregas hoy"
      ctaDesc="Crea tu cuenta en CapiConversa, conecta tu WhatsApp e Instagram y activa tu plan en USD con opción de pago en bolívares (Pago Móvil)."
    />
  );
}
