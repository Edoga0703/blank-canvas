export interface McpPromptMeta {
  name: string;
  description: string;
  arguments?: Array<{ name: string; description: string; required?: boolean }>;
}

function sanitizePromptArg(value: unknown, maxLen = 120): string {
  return String(value ?? "")
    .replace(/[\r\n"\\]+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function clampPromptDays(value: unknown, fallback = 7): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(365, n);
}

const PROMPTS: Array<{
  meta: McpPromptMeta;
  render: (args: Record<string, any>) => string;
}> = [
  {
    meta: {
      name: "resumen_diario_negocio",
      description: "Genera un parte ejecutivo 360° del negocio (leads, ventas, citas, salud de canales y alertas).",
      arguments: [{ name: "days", description: "Ventana de días (default 7)", required: false }],
    },
    render: (args) => {
      const days = clampPromptDays(args.days, 7);
      return `Usa get_company_overview(days=${days}), get_sales_and_goals_summary(days=${days}) y list_appointments para entregarme un resumen ejecutivo claro con 3 prioridades accionables para hoy.`;
    },
  },
  {
    meta: {
      name: "auditar_bot_con_trazas",
      description: "Audita trazas reales y feedback de un agente IA y propone mejoras seguras en borrador.",
      arguments: [{ name: "agent_id", description: "UUID opcional del agente", required: false }],
    },
    render: (args) => {
      const agentId = sanitizePromptArg(args.agent_id, 64);
      return `Llama list_agents${agentId ? ` y get_agent_config(agent_id="${agentId}")` : ""}, revisa list_agent_traces_and_feedback(errors_or_handoffs_only=true) y 3 conversaciones reales con get_conversation_messages. Dame un diagnóstico y, si lo apruebo, prepara los ajustes en update_agent_draft + test_agent_reply sin publicar todavía.`;
    },
  },
  {
    meta: {
      name: "rescatar_chats_y_leads_frios",
      description: "Identifica conversaciones sin responder y clientes con CSAT bajo para armar un plan de rescate.",
    },
    render: () =>
      `Revisa list_conversations(unread_only=true), get_quality_and_csat_summary(days=14) y search_leads. Prioriza los 10 casos más urgentes y sugiere respuestas concretas para el equipo.`,
  },
  {
    meta: {
      name: "plan_contenido_desde_preguntas_reales",
      description: "Crea borradores de contenido social basados en las preguntas reales de clientes y el catálogo.",
      arguments: [{ name: "topic", description: "Tema o palabra clave a buscar en chats", required: false }],
    },
    render: (args) => {
      const topic = sanitizePromptArg(args.topic, 120);
      return `Consulta ${topic ? `search_messages(query="${topic}")` : "list_conversations"}, list_products, list_services y get_social_performance_summary. Propón 5 ideas de contenido y crea borradores en create_content_post_draft listos para aprobación humana.`;
    },
  },
  {
    meta: {
      name: "diagnostico_embudo_y_ads",
      description: "Cruza embudos CRM, ventas cerradas y rendimiento de Meta Ads para detectar fugas de conversión.",
    },
    render: () =>
      `Usa list_pipelines_and_stages, get_sales_and_goals_summary(days=30) y get_ads_performance_summary(days=30). Identifica en qué etapa se pierden más leads y recomienda 3 mejoras de seguimiento o automatización.`,
  },
  {
    meta: {
      name: "auditoria_optout_y_campana_segura",
      description: "Verifica opt-out, plantillas HSM aprobadas y estado del contacto antes de cualquier envío por WhatsApp.",
      arguments: [{ name: "numero", description: "Número destino a verificar (formato internacional)", required: false }],
    },
    render: (args) => {
      const numero = sanitizePromptArg(args.numero, 32);
      return `${numero ? `Ejecuta manage_optout(numero="${numero}", action="check") y get_conversation_messages(numero="${numero}"). ` : ""}Revisa list_quick_replies_and_templates para confirmar plantillas HSM aprobadas. Confirma si el contacto está libre de opt-out y si corresponde texto libre (<24h) o send_whatsapp_template antes de enviar nada.`;
    },
  },
];

export function listMcpPrompts(): McpPromptMeta[] {
  return PROMPTS.map((p) => p.meta);
}

export function getMcpPrompt(name: string, args: Record<string, any> = {}) {
  const found = PROMPTS.find((p) => p.meta.name === name);
  if (!found) return null;
  return {
    description: found.meta.description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: found.render(args),
        },
      },
    ],
  };
}
