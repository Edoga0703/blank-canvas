import { createFileRoute } from "@tanstack/react-router";
import { GeoArticlePage, buildGeoHead, type GeoFaqItem, type GeoComparisonRow } from "@/components/landing/geo-page-layout";

const PATH = "/agente-ia-whatsapp";
const TITLE = "Agente de IA para WhatsApp 24/7 — Entrenamiento y Ventas | CapiConversa";
const DESC =
  "Crea un agente de IA para WhatsApp que responde con el tono real de tu negocio, consulta tu catálogo, se entrena con chats reales en modo borrador y agenda citas.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿En qué se diferencia un Agente de IA de un chatbot tradicional de menú numérico?",
    a: "Un chatbot tradicional obliga al cliente a escribir '1, 2 o 3' y falla cuando preguntan algo distinto. El Agente de IA de CapiConversa entiende mensajes naturales, notas de voz e imágenes, consulta tu catálogo real y responde con el estilo de tu equipo.",
  },
  {
    q: "¿Puedo probar los cambios de mi agente de IA antes de que responda a clientes reales?",
    a: "Sí. CapiConversa separa el Borrador de la versión En Vivo en WhatsApp. Puedes editar reglas, usar el Copilot o entrenar con conversaciones reales, probar el comportamiento en 'Probar agente' comparando Borrador vs. En Vivo y pulsar 'Publicar actualización' solo cuando quede listo.",
  },
  {
    q: "¿Cómo aprende el bot el tono y las respuestas de mis mejores vendedores?",
    a: "Puedes entrenar al agente cargando tu catálogo de productos/servicios, documentos PDF, preguntas frecuentes y usando el entrenador por lotes sobre conversaciones reales ganadas o atendidas por humanos para extraer saludos, objeciones y ejemplos reales.",
  },
  {
    q: "¿Qué pasa cuando un asesor humano decide responder un chat?",
    a: "Al presionar 'Tomar chat' o intervenir manualmente, la IA se pausa para ese contacto de forma automática, permitiendo que el asesor continúe la negociación sin interferencias.",
  },
  {
    q: "¿Los planes del Agente de IA se cobran en dólares (USD)?",
    a: "Sí. CapiConversa maneja planes en USD que incluyen la bandeja multicanal, CRM Kanban y agentes de IA configurables dentro de la plataforma.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Entiende lenguaje natural, modismos, audios e imágenes", left: true, right: false },
  { feature: "Consulta catálogo real de productos y servicios", left: true, right: "Manual / estático" },
  { feature: "Entrenamiento por lotes desde chats reales ganados", left: true, right: false },
  { feature: "Modo Borrador + Probar Agente (Borrador vs. En Vivo)", left: true, right: false },
  { feature: "Historial de versiones y rollback en 1 clic", left: true, right: false },
  { feature: "Pausa automática al tomar el chat un asesor humano", left: true, right: "Parcial" },
  { feature: "Clasificación automática del lead en CRM Kanban", left: true, right: false },
];

export const Route = createFileRoute("/agente-ia-whatsapp")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "Agente IA WhatsApp",
      faqs: FAQS,
    }),
  component: AgenteIaWhatsappPage,
});

function AgenteIaWhatsappPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Agente IA WhatsApp"
      h1="Agente de IA para WhatsApp que atiende, califica y vende 24/7"
      directAnswer="El Agente de IA de CapiConversa atiende a tus clientes por WhatsApp, Instagram, Messenger y Telegram en segundos sin sonar robótico. Aprende de tu catálogo, documentos y conversaciones reales exitosas, trabaja en un entorno seguro de Borrador para probar cambios sin afectar tu operación en vivo, y cede el chat a tu equipo humano en el momento exacto."
      updatedLabel="Entrenamiento seguro en Borrador + Simulador · Planes en USD · Diciembre de 2026"
      highlights={[
        {
          title: "Entrenamiento con chats reales",
          description: "Analiza lotes de tus mejores ventas o chats atendidos por humanos para detectar saludos, objeciones y ejemplos reales sin redactar prompts desde cero.",
        },
        {
          title: "Borrador vs. En Vivo",
          description: "Cualquier ajuste o regla nueva queda primero en Borrador. Compara respuestas en el simulador 'Probar agente' antes de publicar en WhatsApp.",
        },
        {
          title: "Clasificación automática en CRM",
          description: "Mientras el agente atiende, el Analista de Kanban evalúa el avance del lead y actualiza su etapa comercial con reglas que tú controlas.",
        },
      ]}
      tableTitle="Agente de IA de CapiConversa vs. Chatbot tradicional de menú"
      leftColLabel="Agente IA CapiConversa"
      rightColLabel="Chatbot tradicional"
      rows={ROWS}
      sections={[
        {
          title: "Cómo entrenar y publicar tu bot sin riesgo en producción",
          body: "Uno de los mayores miedos al automatizar WhatsApp es que un ajuste nuevo haga que el bot responda mal a clientes reales. Por eso CapiConversa incorpora control de versiones inspirado en herramientas modernas de desarrollo:",
          bullets: [
            "1. Entrena: carga tu catálogo, PDFs o ejecuta el análisis por lotes sobre tus chats reales ganados.",
            "2. Aprueba al Borrador: selecciona solo las reglas, FAQ y ejemplos que quieres conservar.",
            "3. Compara en 'Probar agente': alterna entre Borrador y En Vivo (vX) para validar respuestas con Rayos X.",
            "4. Publica cuando esté listo: un clic activa la nueva versión en WhatsApp y guarda respaldo automático por si necesitas volver atrás.",
          ],
        },
      ]}
      faqs={FAQS}
      ctaTitle="Prueba tu propio Agente de IA en minutos"
      ctaDesc="Crea tu cuenta en CapiConversa, entrena tu agente en modo Borrador y compruébalo en el simulador antes de conectarlo a tus clientes."
    />
  );
}
