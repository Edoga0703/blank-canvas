import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/whatsapp-api-oficial-coexistencia";
const TITLE = "WhatsApp API Oficial de Meta y Coexistencia — CapiConversa";
const DESC =
  "Conecta WhatsApp Business API Oficial de Meta en CapiConversa usando Coexistencia para proteger tu número frente a restricciones mientras todo tu equipo atiende en el CRM.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Qué es la Coexistencia en WhatsApp API Oficial de Meta?",
    a: "La Coexistencia permite conectar un número elegible de WhatsApp Business a la API Oficial de Meta (Cloud API) dentro de un CRM como CapiConversa sin perder el acceso a la aplicación de WhatsApp Business en el celular, sincronizando los mensajes enviados desde ambos lados.",
  },
  {
    q: "¿Por qué conviene usar la API Oficial de Meta para mi número comercial principal?",
    a: "La API Oficial de Meta está autorizada por WhatsApp para uso comercial y automatizado, lo que reduce drásticamente el riesgo de bloqueos o restricciones comparado con automatizaciones no oficiales, además de ofrecer integración nativa con anuncios Click-to-WhatsApp y Conversions API.",
  },
  {
    q: "¿Qué diferencia hay entre mensajes enviados desde CapiConversa y desde el celular?",
    a: "Cuando alguien de tu equipo responde directamente desde el teléfono con Coexistencia, CapiConversa sincroniza el mensaje en el historial y lo identifica como envío externo, diferenciándolo claramente de los mensajes enviados por cada asesor dentro del CRM o por la IA.",
  },
  {
    q: "¿CapiConversa también admite conexión por código QR?",
    a: "Sí. Además de la API Oficial de Meta, CapiConversa permite conectar líneas por código QR cuando el negocio requiere funciones no disponibles en coexistencia, como gestión de grupos de WhatsApp. Recomendamos mantener líneas separadas para proteger el número principal oficial.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Canal oficial autorizado por Meta (menor riesgo de bloqueo)", left: true, right: false },
  { feature: "Coexistencia con la app de WhatsApp Business (números elegibles)", left: true, right: true },
  { feature: "Atribución nativa de Meta Ads y Conversions API", left: true, right: "Limitada" },
  { feature: "Recepción y envío de ubicaciones GPS y respuestas citadas", left: true, right: true },
  { feature: "Gestión y mensajería en Grupos de WhatsApp", left: "Limitado por Meta", right: true },
  { feature: "Multiagente + Agente de IA 24/7 + CRM Kanban", left: true, right: true },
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
      h1="WhatsApp API Oficial de Meta con Coexistencia: escala sin arriesgar tu número"
      directAnswer="CapiConversa se integra con la API Oficial de Meta (WhatsApp Cloud API) con soporte para Coexistencia. Esto permite que todo tu equipo y tu Agente de IA atiendan desde el CRM con máxima estabilidad y cumplimiento con Meta, mientras sincronizan mensajes con WhatsApp Business y envían señales de conversión a tus campañas de Meta Ads."
      updatedLabel="Cumplimiento Meta Cloud API · Planes en USD · Actualizado en diciembre de 2026"
      highlights={[
        {
          title: "Estabilidad en tu línea principal",
          description: "Opera tu número comercial más importante sobre la infraestructura oficial de Meta, reduciendo el riesgo de suspensiones.",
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
      tableTitle="WhatsApp API Oficial (Coexistencia) vs. Conexión por QR Code"
      leftColLabel="API Oficial Meta"
      rightColLabel="Conexión QR"
      rows={ROWS}
      sections={[
        {
          title: "Buena práctica recomendada para equipos en crecimiento",
          body: "En operaciones de alto volumen (como negocios que reciben cientos de chats diarios desde Instagram y Facebook Ads en Venezuela), la arquitectura más segura es mantener el número principal de ventas en la API Oficial de Meta con Coexistencia y, si tu equipo necesita atender grupos de WhatsApp, habilitar una línea dedicada independiente para grupos.",
        },
      ]}
      faqs={FAQS}
      ctaTitle="Conecta tu WhatsApp con respaldo oficial"
      ctaDesc="Activa tu cuenta en CapiConversa con planes en USD y elige la conexión ideal para cada línea de tu equipo."
    />
  );
}
