import { createFileRoute } from "@tanstack/react-router";
import {
  GeoArticlePage,
  buildGeoHead,
  type GeoFaqItem,
  type GeoComparisonRow,
} from "@/components/landing/geo-page-layout";

const PATH = "/crm-whatsapp-clinicas-salud-venezuela";
const TITLE = "CRM de WhatsApp para Clínicas, Odontología y Estética en Venezuela — CapiConversa";
const DESC =
  "Automatiza citas médicas y consultas por WhatsApp e Instagram en Venezuela con IA 24/7, sincronización con Google Calendar, seguimiento en CRM Kanban y pago en USD o Bs.";

const FAQS: GeoFaqItem[] = [
  {
    q: "¿Cómo funciona un CRM de WhatsApp para clínicas, consultorios y centros de estética en Venezuela?",
    a: "CapiConversa centraliza todos los mensajes de pacientes que llegan por WhatsApp e Instagram, responde preguntas frecuentes sobre tratamientos, horarios y ubicación 24/7 con un Agente de IA, coordina citas conectadas a Google Calendar y organiza cada paciente por etapas en un CRM Kanban para que recepción no pierda ningún seguimiento.",
  },
  {
    q: "¿El sistema se conecta con Google Calendar para evitar citas duplicadas?",
    a: "Sí. CapiConversa incluye módulo de agenda y sincronización con Google Calendar para consultar horarios disponibles, agendar citas desde la conversación y enviar recordatorios programados por WhatsApp.",
  },
  {
    q: "¿Pueden atender varias recepcionistas o sedes desde el mismo CRM?",
    a: "Sí. Cada recepcionista o asesor entra con su usuario y permisos propios, toma sus conversaciones, transfiere casos a especialistas o coordinación con historial completo y utiliza notas internas privadas que el paciente nunca ve.",
  },
  {
    q: "¿Se puede usar con WhatsApp API Oficial sin perder la app en el teléfono de recepción?",
    a: "Sí. CapiConversa soporta WhatsApp Business API Oficial de Meta con modalidad de Coexistencia (según elegibilidad de la línea), reduciendo el riesgo de bloqueos mientras el equipo trabaja desde la computadora y el celular.",
  },
  {
    q: "¿Las clínicas en Venezuela pueden pagar CapiConversa en bolívares?",
    a: "Sí. Nuestros planes están referenciados en dólares estadounidenses (USD) con la facilidad de pagar en bolívares (Bs.) mediante Pago Móvil o transferencia nacional en Venezuela, sin requerir tarjeta internacional.",
  },
];

const ROWS: GeoComparisonRow[] = [
  { feature: "Atención 24/7 por IA para dudas de tratamientos, horarios y sede", left: true, right: "Solo en horario de oficina" },
  { feature: "Agenda integrada y sincronización con Google Calendar", left: true, right: "Agenda en papel / manual" },
  { feature: "Recordatorios y mensajes programados por WhatsApp", left: true, right: "Manual uno por uno" },
  { feature: "Bandeja compartida para recepción, asesores y doctores", left: true, right: "Un solo teléfono" },
  { feature: "Embudo CRM Kanban (Consulta → Presupuesto → Agendado → Atendido)", left: true, right: false },
  { feature: "Atribución de campañas de Meta Ads (qué anuncio trae más pacientes)", left: true, right: false },
  { feature: "Planes en USD con pago en bolívares (Pago Móvil) en Venezuela", left: true, right: "Solo tarjeta internacional" },
];

export const Route = createFileRoute("/crm-whatsapp-clinicas-salud-venezuela")({
  ssr: true,
  head: () =>
    buildGeoHead({
      path: PATH,
      title: TITLE,
      description: DESC,
      breadcrumbName: "CRM WhatsApp Clínicas y Salud Venezuela",
      faqs: FAQS,
    }),
  component: CrmWhatsappClinicasSaludVenezuelaPage,
});

function CrmWhatsappClinicasSaludVenezuelaPage() {
  return (
    <GeoArticlePage
      currentPath={PATH}
      eyebrow="Vertical Venezuela · Salud y Estética"
      h1="CRM de WhatsApp con IA para clínicas, consultorios y centros de estética en Venezuela"
      directAnswer="Cuando un paciente escribe de noche por Instagram o WhatsApp preguntando por una consulta odontológica, un estudio médico o un procedimiento estético, responder tarde significa perder la cita. CapiConversa atiende al instante con Inteligencia Artificial entrenada en tus servicios, agenda y sincroniza horarios con Google Calendar, organiza el seguimiento en un CRM Kanban y permite que todo tu equipo de recepción trabaje coordinado — con planes en USD pagables en bolívares (Pago Móvil)."
      updatedLabel="Guía Vertical Venezuela · Clínicas, Odontología y Estética · Planes en USD / Bs."
      highlights={[
        {
          title: "Citas y Google Calendar",
          description: "Coordina horarios, agenda pacientes directo desde el chat y programa recordatorios automáticos para reducir inasistencias.",
        },
        {
          title: "Recepción multiagente ordenada",
          description: "Separa consultas nuevas, presupuestos pendientes y pacientes confirmados en el CRM Kanban, con notas internas entre recepción y especialistas.",
        },
        {
          title: "IA con reglas claras y seguras",
          description: "Define exactamente qué puede responder el agente (servicios, requisitos, ubicación GPS) y cuándo debe derivar a un asesor humano.",
        },
      ]}
      tableTitle="CapiConversa vs. gestión manual de pacientes por WhatsApp"
      leftColLabel="CapiConversa"
      rightColLabel="Gestión manual en WhatsApp"
      rows={ROWS}
      sections={[
        {
          title: "Diseñado para clínicas médicas, odontología, laboratorios y estética",
          body: "El seguimiento después del primer mensaje es donde se define la agenda del mes. Muchos pacientes piden precio, consultan con su familia y nunca vuelven a escribir si recepción no les hace seguimiento a tiempo.",
          bullets: [
            "Embudo visual por estado del paciente: identifica rápido quién pidió presupuesto esta semana y aún no agenda cita usando los filtros por fecha del CRM Kanban.",
            "Ubicación GPS en un clic: comparte la ubicación exacta de tu clínica o sede para que el paciente abra Google Maps o Waze sin confusiones.",
            "Medición real de anuncios de Instagram y Facebook: sabe qué campaña de Meta Ads genera consultas agendadas y no solo mensajes curiosos.",
            "Contratación simple desde Venezuela: planes claros en USD con opción de cancelar en bolívares por Pago Móvil o transferencia local.",
          ],
        },
      ]}
      faqs={FAQS}
      ctaTitle="Llena tu agenda con atención rápida y organizada por WhatsApp"
      ctaDesc="Prueba CapiConversa en tu clínica o consultorio en Venezuela y activa tu plan en USD pagando en bolívares (Pago Móvil) o divisas."
    />
  );
}
