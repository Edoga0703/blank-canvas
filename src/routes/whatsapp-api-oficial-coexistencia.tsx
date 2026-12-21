import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/whatsapp-api-oficial-coexistencia";
const TITLE = "WhatsApp API Oficial de Meta y Coexistencia — CapiConversa";
const DESC =
  "Conecta WhatsApp Business API Oficial de Meta (Cloud API) en CapiConversa con soporte de Coexistencia para atender con todo tu equipo desde un CRM multicanal.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Qué es la Coexistencia en WhatsApp API Oficial de Meta?",
    a: "La Coexistencia permite conectar un número elegible de WhatsApp Business a la API Oficial de Meta (Cloud API) dentro de CapiConversa sin perder el acceso a la aplicación de WhatsApp Business en el celular, sincronizando los mensajes enviados desde ambos lados.",
  },
  {
    q: "¿Por qué usar la API Oficial de Meta para mi número comercial principal?",
    a: "La API Oficial de Meta (WhatsApp Cloud API) es la vía autorizada por Meta para mensajería empresarial, plantillas aprobadas con consentimiento, integración con anuncios Click-to-WhatsApp y Conversions API. El cumplimiento de las políticas comerciales de Meta siempre depende del uso que haga cada empresa.",
  },
  {
    q: "¿Qué diferencia hay entre mensajes enviados desde CapiConversa y desde el celular?",
    a: "Cuando alguien de tu equipo responde directamente desde el teléfono con Coexistencia, CapiConversa sincroniza el mensaje en el historial y lo identifica como envío externo, diferenciándolo claramente de los mensajes enviados por cada asesor dentro del CRM o por la IA.",
  },
  {
    q: "¿La API Oficial garantiza que nunca habrá restricciones en mi cuenta?",
    a: "No. Ninguna herramienta puede garantizar la ausencia de restricciones: Meta evalúa continuamente la calidad de los mensajes, las tasas de bloqueo y el cumplimiento de sus políticas de mensajería y consentimiento.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Infraestructura autorizada WhatsApp Cloud API de Meta", left: true, right: false },
  { feature: "Coexistencia con la app WhatsApp Business (números elegibles)", left: true, right: true },
  { feature: "Bandeja compartida multiagente con permisos por rol", left: true, right: "Limitado" },
  { feature: "Atribución nativa de Meta Ads y Conversions API", left: true, right: false },
  { feature: "Plantillas HSM aprobadas para campañas con consentimiento", left: true, right: false },
  { feature: "Agente de IA 24/7 + CRM Kanban + Agenda", left: true, right: false },
];

export const Route = createFileRoute("/whatsapp-api-oficial-coexistencia")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "WhatsApp API Oficial y Coexistencia",
      faqs: FAQS,
    }),
  component: WhatsappApiCoexistenciaPage,
});

function WhatsappApiCoexistenciaPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="API Oficial y Coexistencia"
      h1="WhatsApp API Oficial de Meta con Coexistencia para equipos comerciales"
      directAnswer="CapiConversa se integra mediante la API Oficial de Meta (WhatsApp Cloud API) con soporte para Coexistencia en números elegibles. Así tu equipo y tu Agente de IA atienden desde una bandeja compartida, sincronizan mensajes con la app de WhatsApp Business y registran eventos de conversión de tus campañas de Meta Ads."
      updatedLabel="WhatsApp Cloud API · Actualizado en diciembre de 2026"
      highlights={[
        {
          title: "Arquitectura sobre WhatsApp Cloud API",
          description: "Opera tu número comercial sobre la API empresarial de Meta con webhooks oficiales, plantillas aprobadas y métricas de entrega.",
        },
        {
          title: "Sincronización con el celular",
          description: "En números elegibles para Coexistencia, los mensajes enviados desde WhatsApp Business aparecen sincronizados e identificados en el CRM.",
        },
        {
          title: "Citas, multimedia y GPS nativos",
          description: "Recibe imágenes, audios, respuestas citadas con salto al mensaje original y ubicaciones GPS listas para abrir en Google Maps o Waze.",
        },
      ]}
      tableTitle="WhatsApp API Oficial (Cloud API + Coexistencia) vs. App WhatsApp Business sola"
      leftColLabel="CapiConversa + Cloud API"
      rightColLabel="App WhatsApp Business sola"
      rows={ROWS}
      sections={[
        {
          title: "Buenas prácticas para equipos en crecimiento",
          body: "Para operaciones con alto volumen de consultas desde Instagram y Facebook Ads, recomendamos conectar el número principal mediante WhatsApp Cloud API con Coexistencia, usar plantillas aprobadas solo con contactos que otorgaron consentimiento previo y monitorear la calificación de calidad en Meta Business Manager.",
        },
      ]}
      faqs={FAQS}
      ctaTitle="Conecta tu número con WhatsApp Cloud API"
      ctaDesc="Crea tu cuenta en CapiConversa y centraliza WhatsApp API Oficial, Instagram, Messenger y CRM en un solo panel."
    />
  );
}
