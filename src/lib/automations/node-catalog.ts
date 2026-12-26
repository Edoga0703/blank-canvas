// src/lib/automations/node-catalog.ts
// Fuente única de verdad para la paleta, etiquetas i18n (PT/ES/EN) y configs por defecto.
// Excluye deliberadamente `crm.move_card_stage` (duplicado legado).

export type AutomationLang = "pt" | "es" | "en";

export type AutomationCatalogGroup =
  | "triggers_messaging"
  | "triggers_crm_external"
  | "logic_control"
  | "actions_messaging"
  | "actions_crm"
  | "actions_ai_integrations";

export interface AutomationNodeCatalogItem {
  type: string;
  category: "trigger" | "condition" | "control" | "action";
  group: AutomationCatalogGroup;
  icon: string;
  accentClass: string;
  label: { pt: string; es: string; en: string };
  description: { pt: string; es: string; en: string };
  outputPorts: string[];
  defaultConfig: (lang: AutomationLang) => Record<string, any>;
}

const pick = (lang: AutomationLang, pt: string, es: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

export const AUTOMATION_NODE_CATALOG: AutomationNodeCatalogItem[] = [
  // =========================================================================
  // 1. Triggers de Mensajería (5)
  // =========================================================================
  {
    type: "messaging.inbound_received",
    category: "trigger",
    group: "triggers_messaging",
    icon: "MessageSquare",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Mensagem recebida", es: "Mensaje recibido", en: "Inbound message" },
    description: {
      pt: "Dispara ao receber mensagem no WhatsApp, Instagram ou Messenger.",
      es: "Se dispara al recibir un mensaje por WhatsApp, Instagram o Messenger.",
      en: "Triggers on incoming WhatsApp, Instagram, or Messenger messages.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ channels: ["whatsapp"], connectionMode: "any" }),
  },
  {
    type: "meta.comment_received",
    category: "trigger",
    group: "triggers_messaging",
    icon: "MessageCircle",
    accentClass: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    label: { pt: "Comentário Meta", es: "Comentario Meta", en: "Meta comment" },
    description: {
      pt: "Dispara quando alguém comenta no Instagram ou Facebook.",
      es: "Se dispara cuando alguien comenta en Instagram o Facebook.",
      en: "Triggers when someone comments on Instagram or Facebook.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ platform: "any" }),
  },
  {
    type: "telegram.business_message_received",
    category: "trigger",
    group: "triggers_messaging",
    icon: "Send",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Mensagem Telegram Business", es: "Mensaje Telegram Business", en: "Telegram Business message" },
    description: {
      pt: "Dispara ao receber mensagem em uma conexão Telegram Business.",
      es: "Se dispara al recibir un mensaje en Telegram Business.",
      en: "Triggers on an incoming Telegram Business message.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ connectionMode: "any" }),
  },
  {
    type: "telegram.channel_post_published",
    category: "trigger",
    group: "triggers_messaging",
    icon: "Megaphone",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Post em canal Telegram", es: "Post en canal Telegram", en: "Telegram channel post" },
    description: {
      pt: "Dispara quando uma publicação é feita em um canal Telegram.",
      es: "Se dispara cuando se publica en un canal de Telegram.",
      en: "Triggers when a post is published to a Telegram channel.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "telegram.channel_comment_received",
    category: "trigger",
    group: "triggers_messaging",
    icon: "MessagesSquare",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Comentário em canal Telegram", es: "Comentario en canal Telegram", en: "Telegram channel comment" },
    description: {
      pt: "Dispara quando um usuário comenta em um post do canal.",
      es: "Se dispara cuando un usuario comenta un post del canal.",
      en: "Triggers when a user comments on a channel post.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },

  // =========================================================================
  // 2. Triggers CRM y Externos (9)
  // =========================================================================
  {
    type: "crm.card_created",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "UserPlus",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Lead criado", es: "Lead creado", en: "Lead created" },
    description: {
      pt: "Dispara quando um novo card/lead é criado no CRM.",
      es: "Se dispara cuando se crea un nuevo lead en el CRM.",
      en: "Triggers when a new lead card is created in the CRM.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "crm.card_stage_changed",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "ArrowRightLeft",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Etapa alterada", es: "Etapa cambiada", en: "Stage changed" },
    description: {
      pt: "Dispara quando um lead muda de etapa no funil.",
      es: "Se dispara cuando un lead cambia de etapa en el embudo.",
      en: "Triggers when a lead moves to a different pipeline stage.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "crm.card_owner_changed",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "UserCheck",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Responsável alterado", es: "Responsable cambiado", en: "Owner changed" },
    description: {
      pt: "Dispara quando um lead é atribuído a outro membro.",
      es: "Se dispara cuando un lead cambia de responsable.",
      en: "Triggers when a lead owner changes.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "crm.card_tags_changed",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "Tag",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Tags alteradas", es: "Etiquetas cambiadas", en: "Tags changed" },
    description: {
      pt: "Dispara quando uma tag é adicionada ou removida.",
      es: "Se dispara cuando se agrega o quita una etiqueta.",
      en: "Triggers when lead tags are updated.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "webhook.inbound",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "Webhook",
    accentClass: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    label: { pt: "Webhook de entrada", es: "Webhook de entrada", en: "Inbound webhook" },
    description: {
      pt: "Inicia o fluxo ao receber um POST externo em URL exclusiva.",
      es: "Inicia el flujo al recibir un POST externo en una URL única.",
      en: "Starts the flow when an external POST hits a unique URL.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({
      description: "",
      requireSecret: true,
      secretHeader: "x-webhook-secret",
      phoneFieldPath: "phone",
      nameFieldPath: "name",
      emailFieldPath: "email",
    }),
  },
  {
    type: "form.submitted",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "FileText",
    accentClass: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    label: { pt: "Formulário enviado", es: "Formulario enviado", en: "Form submitted" },
    description: {
      pt: "Dispara quando um formulário público de captura é enviado.",
      es: "Se dispara cuando se envía un formulario público.",
      en: "Triggers when a public capture form is submitted.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ formId: "" }),
  },
  {
    type: "meta.lead_ad_received",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "Target",
    accentClass: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    label: { pt: "Lead Ad (Meta)", es: "Lead Ad (Meta)", en: "Meta Lead Ad" },
    description: {
      pt: "Dispara ao receber lead de formulário nativo do Facebook/Instagram Ads.",
      es: "Se dispara al recibir un lead de anuncios de Meta.",
      en: "Triggers on a new Facebook/Instagram Lead Ad submission.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ formId: "", pageId: "" }),
  },
  {
    type: "appointment.created",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "CalendarPlus",
    accentClass: "border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300",
    label: { pt: "Agendamento criado", es: "Cita creada", en: "Appointment created" },
    description: {
      pt: "Dispara quando um novo agendamento é criado.",
      es: "Se dispara cuando se crea una nueva cita.",
      en: "Triggers when a new appointment is created.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ serviceFilter: "" }),
  },
  {
    type: "appointment.status_changed",
    category: "trigger",
    group: "triggers_crm_external",
    icon: "CalendarCheck",
    accentClass: "border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300",
    label: { pt: "Status de agendamento", es: "Estado de cita", en: "Appointment status" },
    description: {
      pt: "Dispara quando um agendamento muda de status.",
      es: "Se dispara cuando cambia el estado de una cita.",
      en: "Triggers when an appointment status changes.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ toStatus: "" }),
  },

  // =========================================================================
  // 3. Lógica y Control (6)
  // =========================================================================
  {
    type: "condition.if_else",
    category: "condition",
    group: "logic_control",
    icon: "GitBranch",
    accentClass: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    label: { pt: "Condição (Se / Senão)", es: "Condición (Si / Si no)", en: "Condition (If / Else)" },
    description: {
      pt: "Avalia regras e divide o fluxo em verdadeiro ou falso.",
      es: "Evalúa reglas y divide el flujo en verdadero o falso.",
      en: "Evaluates rules and branches into true or false.",
    },
    outputPorts: ["true", "false"],
    defaultConfig: () => ({ logic: "AND", rules: [{ variable: "trigger.text", operator: "contains", value: "" }] }),
  },
  {
    type: "condition.router",
    category: "condition",
    group: "logic_control",
    icon: "Split",
    accentClass: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    label: { pt: "Roteador (múltiplas rotas)", es: "Router (múltiples rutas)", en: "Router (multi-branch)" },
    description: {
      pt: "Avalia até 5 ramos em ordem e envia para a primeira rota correspondente.",
      es: "Evalúa hasta 5 ramas en orden y sigue la primera coincidencia.",
      en: "Evaluates up to 5 branches in order and takes the first match.",
    },
    outputPorts: ["branch_1", "else"],
    defaultConfig: (lang) => ({
      branches: [
        {
          id: "branch_1",
          label: pick(lang, "Rota 1", "Ruta 1", "Branch 1"),
          logic: "AND",
          rules: [{ variable: "trigger.text", operator: "contains", value: "" }],
        },
      ],
    }),
  },
  {
    type: "control.wait_duration",
    category: "control",
    group: "logic_control",
    icon: "Clock",
    accentClass: "border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    label: { pt: "Aguardar tempo", es: "Esperar tiempo", en: "Wait duration" },
    description: {
      pt: "Pausa a execução por segundos, minutos, horas ou dias.",
      es: "Pausa la ejecución durante segundos, minutos, horas o días.",
      en: "Pauses execution for seconds, minutes, hours, or days.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ amount: 5, unit: "minutes" }),
  },
  {
    type: "control.business_hours",
    category: "control",
    group: "logic_control",
    icon: "Clock3",
    accentClass: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    label: { pt: "Horário comercial", es: "Horario comercial", en: "Business hours" },
    description: {
      pt: "Bifurca entre aberto/fechado ou aguarda até o próximo horário útil.",
      es: "Bifurca entre abierto/cerrado o espera hasta la próxima apertura.",
      en: "Branches on open/closed or waits until the next open window.",
    },
    outputPorts: ["open", "closed"],
    defaultConfig: () => ({
      mode: "branch",
      useCompanyHours: true,
      timezone: "America/Sao_Paulo",
      days: [1, 2, 3, 4, 5],
      startHour: "09:00",
      endHour: "18:00",
    }),
  },
  {
    type: "control.split_ab",
    category: "condition",
    group: "logic_control",
    icon: "Shuffle",
    accentClass: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    label: { pt: "Teste A/B (Split)", es: "Test A/B (Split)", en: "A/B Split" },
    description: {
      pt: "Divide contatos deterministicamente entre variantes.",
      es: "Divide contactos de forma determinista entre variantes.",
      en: "Deterministically splits contacts across variants.",
    },
    outputPorts: ["variant_a", "variant_b"],
    defaultConfig: (lang) => ({
      variants: [
        { id: "variant_a", label: pick(lang, "Variante A", "Variante A", "Variant A"), weight: 50 },
        { id: "variant_b", label: pick(lang, "Variante B", "Variante B", "Variant B"), weight: 50 },
      ],
    }),
  },
  {
    type: "control.end",
    category: "control",
    group: "logic_control",
    icon: "Square",
    accentClass: "border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    label: { pt: "Encerrar fluxo", es: "Finalizar flujo", en: "End flow" },
    description: {
      pt: "Finaliza explicitamente a execução atual.",
      es: "Finaliza explícitamente la ejecución actual.",
      en: "Explicitly terminates the current execution.",
    },
    outputPorts: [],
    defaultConfig: () => ({}),
  },

  // =========================================================================
  // 4. Acciones de Mensajería (11)
  // =========================================================================
  {
    type: "messaging.send_text",
    category: "action",
    group: "actions_messaging",
    icon: "MessageSquarePlus",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar texto", es: "Enviar texto", en: "Send text" },
    description: {
      pt: "Envia uma mensagem de texto com suporte a variáveis.",
      es: "Envía un mensaje de texto con soporte de variables.",
      en: "Sends a text message with variable interpolation.",
    },
    outputPorts: ["next"],
    defaultConfig: (lang) => ({
      text: pick(
        lang,
        "Olá {{lead_name}}, tudo bem?",
        "Hola {{lead_name}}, ¿cómo estás?",
        "Hi {{lead_name}}, how are you?"
      ),
    }),
  },
  {
    type: "messaging.send_media",
    category: "action",
    group: "actions_messaging",
    icon: "Image",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar mídia", es: "Enviar multimedia", en: "Send media" },
    description: {
      pt: "Envia imagem, áudio, vídeo ou documento.",
      es: "Envía imagen, audio, video o documento.",
      en: "Sends an image, audio, video, or document.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ mediaType: "image", mediaUrl: "", caption: "" }),
  },
  {
    type: "messaging.send_interactive",
    category: "action",
    group: "actions_messaging",
    icon: "ListChecks",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar botões/lista", es: "Enviar botones/lista", en: "Send interactive" },
    description: {
      pt: "Envia botões ou menu interativo no WhatsApp.",
      es: "Envía botones o menú interactivo por WhatsApp.",
      en: "Sends WhatsApp interactive buttons or list.",
    },
    outputPorts: ["opt_1", "opt_2", "fallback", "timeout"],
    defaultConfig: (lang) => ({
      bodyText: pick(lang, "Escolha uma opção:", "Elige una opción:", "Choose an option:"),
      options: [
        { id: "opt_1", label: pick(lang, "Opção 1", "Opción 1", "Option 1"), type: "quick_reply" },
        { id: "opt_2", label: pick(lang, "Opção 2", "Opción 2", "Option 2"), type: "quick_reply" },
      ],
      timeoutMinutes: 60,
    }),
  },
  {
    type: "messaging.send_template",
    category: "action",
    group: "actions_messaging",
    icon: "FileCode2",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar template HSM", es: "Enviar plantilla HSM", en: "Send HSM template" },
    description: {
      pt: "Envia um template aprovado da Meta fora da janela de 24h.",
      es: "Envía una plantilla aprobada de Meta fuera de la ventana de 24h.",
      en: "Sends an approved Meta template outside the 24h window.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ templateName: "", languageCode: "es", parameters: [] }),
  },
  {
    type: "messaging.send_catalog_product",
    category: "action",
    group: "actions_messaging",
    icon: "ShoppingBag",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar produto do catálogo", es: "Enviar producto del catálogo", en: "Send catalog product" },
    description: {
      pt: "Envia foto, nome, preço e descrição de um item do catálogo.",
      es: "Envía imagen, nombre, precio y descripción de un producto del catálogo.",
      en: "Sends image, name, price, and description of a catalog product.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({
      productId: "",
      includePrice: true,
      includeDescription: true,
      includeImage: true,
      customFooter: "",
      connectionPolicy: "same_as_trigger",
    }),
  },
  {
    type: "messaging.send_quick_reply",
    category: "action",
    group: "actions_messaging",
    icon: "Zap",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Enviar resposta rápida", es: "Enviar respuesta rápida", en: "Send quick reply" },
    description: {
      pt: "Reutiliza uma resposta rápida salva (texto ou mídia) com variáveis.",
      es: "Reutiliza una respuesta rápida guardada (texto o archivo) con variables.",
      en: "Reuses a saved quick reply (text or media) with variables.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({
      quickReplyId: "",
      connectionPolicy: "same_as_trigger",
    }),
  },
  {
    type: "messaging.toggle_ai_agent",
    category: "action",
    group: "actions_messaging",
    icon: "Bot",
    accentClass: "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    label: { pt: "Pausar / Retomar Agente IA", es: "Pausar / Reanudar Agente IA", en: "Pause / Resume AI Agent" },
    description: {
      pt: "Pausa ou reativa o Agente IA para o contato sem interromper o fluxo.",
      es: "Pausa o reactiva el Agente IA para este contacto sin detener el flujo.",
      en: "Pauses or resumes the AI Agent for the contact without stopping the flow.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ mode: "pause", reason: "" }),
  },
  {
    type: "messaging.wait_for_reply",
    category: "action",
    group: "actions_messaging",
    icon: "MessageSquareDashed",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Aguardar resposta", es: "Esperar respuesta", en: "Wait for reply" },
    description: {
      pt: "Pausa até o contato responder ou expirar o tempo limite.",
      es: "Pausa hasta que el contacto responda o venza el tiempo límite.",
      en: "Pauses until the contact replies or the timeout expires.",
    },
    outputPorts: ["reply", "timeout"],
    defaultConfig: () => ({ timeoutMinutes: 60 }),
  },
  {
    type: "messaging.collect_input",
    category: "action",
    group: "actions_messaging",
    icon: "TextCursorInput",
    accentClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: { pt: "Coletar dado", es: "Capturar dato", en: "Collect input" },
    description: {
      pt: "Pergunta, valida e salva a resposta em uma variável.",
      es: "Pregunta, valida y guarda la respuesta en una variable.",
      en: "Asks, validates, and stores the reply in a variable.",
    },
    outputPorts: ["valid", "invalid", "timeout"],
    defaultConfig: (lang) => ({
      promptText: pick(lang, "Qual é o seu e-mail?", "¿Cuál es tu correo?", "What is your email?"),
      targetField: "email",
      validationType: "email",
      timeoutMinutes: 60,
    }),
  },
  {
    type: "messaging.route_to_human",
    category: "action",
    group: "actions_messaging",
    icon: "Headphones",
    accentClass: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    label: { pt: "Transferir para humano", es: "Transferir a equipo", en: "Route to human" },
    description: {
      pt: "Passa o atendimento para a fila humana e pausa automações.",
      es: "Pasa la conversación al equipo y pausa automatizaciones.",
      en: "Hands the conversation off to a human team.",
    },
    outputPorts: [],
    defaultConfig: () => ({ reason: "Cliente solicitó asesor humano" }),
  },
  {
    type: "messaging.handoff_to_ai",
    category: "action",
    group: "actions_messaging",
    icon: "Bot",
    accentClass: "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    label: { pt: "Entregar ao Agente IA", es: "Entregar al Agente IA", en: "Handoff to AI agent" },
    description: {
      pt: "Transfere a conversa para o agente de IA configurado.",
      es: "Transfiere la conversación al agente de IA configurado.",
      en: "Hands the conversation off to the configured AI agent.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "telegram.publish_to_channel",
    category: "action",
    group: "actions_messaging",
    icon: "Send",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Publicar no Telegram", es: "Publicar en Telegram", en: "Publish to Telegram" },
    description: {
      pt: "Publica texto ou mídia em um canal Telegram.",
      es: "Publica texto o multimedia en un canal de Telegram.",
      en: "Publishes text or media to a Telegram channel.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ text: "" }),
  },
  {
    type: "telegram.send_business_reply",
    category: "action",
    group: "actions_messaging",
    icon: "Reply",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Responder Telegram Business", es: "Responder Telegram Business", en: "Reply Telegram Business" },
    description: {
      pt: "Envia resposta pela conta Telegram Business conectada.",
      es: "Envía una respuesta por la cuenta Telegram Business.",
      en: "Sends a reply via the connected Telegram Business account.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ text: "" }),
  },
  {
    type: "telegram.route_to_human",
    category: "action",
    group: "actions_messaging",
    icon: "Headphones",
    accentClass: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    label: { pt: "Telegram → Humano", es: "Telegram → Equipo", en: "Telegram → Human" },
    description: {
      pt: "Encaminha a conversa do Telegram para atendimento humano.",
      es: "Deriva la conversación de Telegram al equipo.",
      en: "Routes the Telegram conversation to a human agent.",
    },
    outputPorts: [],
    defaultConfig: () => ({ reason: "Solicitação de atendimento humano via Telegram" }),
  },

  // =========================================================================
  // 5. Acciones CRM (7 — sin crm.move_card_stage)
  // =========================================================================
  {
    type: "crm.ensure_lead",
    category: "action",
    group: "actions_crm",
    icon: "UserCheck",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Garantir lead no CRM", es: "Asegurar lead en CRM", en: "Ensure CRM lead" },
    description: {
      pt: "Cria ou localiza o lead antes das ações seguintes.",
      es: "Crea o localiza el lead antes de las siguientes acciones.",
      en: "Finds or creates the CRM lead before subsequent actions.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({}),
  },
  {
    type: "crm.move_card_to_stage",
    category: "action",
    group: "actions_crm",
    icon: "MoveRight",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Mover etapa", es: "Mover de etapa", en: "Move stage" },
    description: {
      pt: "Move o lead para uma etapa específica do funil.",
      es: "Mueve el lead a una etapa específica del embudo.",
      en: "Moves the lead to a target pipeline stage.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ stageId: "" }),
  },
  {
    type: "crm.add_tag",
    category: "action",
    group: "actions_crm",
    icon: "Tag",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Adicionar tag", es: "Agregar etiqueta", en: "Add tag" },
    description: {
      pt: "Adiciona uma tag ao lead atual.",
      es: "Agrega una etiqueta al lead actual.",
      en: "Adds a tag to the current lead.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ tag: "" }),
  },
  {
    type: "crm.remove_tag",
    category: "action",
    group: "actions_crm",
    icon: "Tag",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Remover tag", es: "Quitar etiqueta", en: "Remove tag" },
    description: {
      pt: "Remove uma tag do lead atual.",
      es: "Quita una etiqueta del lead actual.",
      en: "Removes a tag from the current lead.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ tag: "" }),
  },
  {
    type: "crm.assign_card",
    category: "action",
    group: "actions_crm",
    icon: "UserCog",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Atribuir responsável", es: "Asignar responsable", en: "Assign owner" },
    description: {
      pt: "Atribui o lead a um usuário específico.",
      es: "Asigna el lead a un usuario específico.",
      en: "Assigns the lead to a specific user.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ ownerId: "" }),
  },
  {
    type: "crm.update_field",
    category: "action",
    group: "actions_crm",
    icon: "Edit",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Atualizar campo", es: "Actualizar campo", en: "Update field" },
    description: {
      pt: "Atualiza nome, e-mail, valor, origem ou campo personalizado.",
      es: "Actualiza nombre, correo, valor, origen o campo personalizado.",
      en: "Updates name, email, value, source, or a custom field.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ field: "custom", customKey: "", value: "" }),
  },
  {
    type: "crm.round_robin_assign",
    category: "action",
    group: "actions_crm",
    icon: "Users",
    accentClass: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: { pt: "Distribuição (Round-Robin)", es: "Asignación Round-Robin", en: "Round-robin assign" },
    description: {
      pt: "Distribui leads de forma equilibrada entre a equipe.",
      es: "Distribuye leads equitativamente entre el equipo.",
      en: "Distributes leads evenly across team members.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ departmentId: "", stageId: "", onlyIfUnassigned: true }),
  },

  // =========================================================================
  // 6. IA, Meta e Integraciones (7)
  // =========================================================================
  {
    type: "ai.classify_and_route",
    category: "action",
    group: "actions_ai_integrations",
    icon: "Sparkles",
    accentClass: "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    label: { pt: "Classificar com IA", es: "Clasificar con IA", en: "AI classify & route" },
    description: {
      pt: "Classifica a intenção da mensagem e escolhe a rota.",
      es: "Clasifica la intención del mensaje y elige la ruta.",
      en: "Classifies message intent and routes accordingly.",
    },
    outputPorts: ["intent_1", "intent_2", "fallback"],
    defaultConfig: (lang) => ({
      sourceText: "{{trigger.text}}",
      includeRecentHistory: true,
      intents: [
        {
          id: "intent_1",
          label: pick(lang, "Vendas", "Ventas", "Sales"),
          description: pick(lang, "Interesse em comprar ou preços", "Interés en comprar o precios", "Interest in buying or pricing"),
        },
        {
          id: "intent_2",
          label: pick(lang, "Suporte", "Soporte", "Support"),
          description: pick(lang, "Dúvidas técnicas ou problemas", "Dudas técnicas o problemas", "Technical questions or issues"),
        },
      ],
      minConfidence: 0.6,
    }),
  },
  {
    type: "ai.extract_fields",
    category: "action",
    group: "actions_ai_integrations",
    icon: "ScanText",
    accentClass: "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    label: { pt: "Extrair campos com IA", es: "Extraer campos con IA", en: "AI extract fields" },
    description: {
      pt: "Extrai dados estruturados da mensagem para variáveis.",
      es: "Extrae datos estructurados del mensaje hacia variables.",
      en: "Extracts structured fields from messages into variables.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ fields: [] }),
  },
  {
    type: "meta.reply_comment",
    category: "action",
    group: "actions_ai_integrations",
    icon: "Reply",
    accentClass: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    label: { pt: "Responder comentário Meta", es: "Responder comentario Meta", en: "Reply Meta comment" },
    description: {
      pt: "Publica uma resposta pública no comentário do Instagram/Facebook.",
      es: "Publica una respuesta en el comentario de Instagram/Facebook.",
      en: "Posts a public reply to an Instagram/Facebook comment.",
    },
    outputPorts: ["next"],
    defaultConfig: (lang) => ({
      message: pick(
        lang,
        "Obrigado pelo comentário! Te enviamos uma mensagem.",
        "¡Gracias por comentar! Te enviamos un mensaje.",
        "Thanks for commenting! We sent you a message."
      ),
    }),
  },
  {
    type: "meta.send_private_reply",
    category: "action",
    group: "actions_ai_integrations",
    icon: "Mail",
    accentClass: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    label: { pt: "DM privado (comentário)", es: "DM privado (comentario)", en: "Private reply DM" },
    description: {
      pt: "Envia uma mensagem privada a partir de um comentário Meta.",
      es: "Envía un mensaje privado a partir de un comentario Meta.",
      en: "Sends a private DM from a Meta comment.",
    },
    outputPorts: ["next"],
    defaultConfig: (lang) => ({
      message: pick(
        lang,
        "Olá {{lead_name}}, vi seu comentário! Como posso ajudar?",
        "Hola {{lead_name}}, vi tu comentario. ¿Cómo te ayudo?",
        "Hi {{lead_name}}, I saw your comment! How can I help?"
      ),
    }),
  },
  {
    type: "meta.capi_event",
    category: "action",
    group: "actions_ai_integrations",
    icon: "BarChart3",
    accentClass: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-300",
    label: { pt: "Evento Meta CAPI", es: "Evento Meta CAPI", en: "Meta CAPI event" },
    description: {
      pt: "Envia evento de conversão para a Conversions API da Meta.",
      es: "Envía un evento de conversión a la Conversions API de Meta.",
      en: "Sends a conversion event to Meta Conversions API.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({ eventName: "Lead" }),
  },
  {
    type: "internal.notify",
    category: "action",
    group: "actions_ai_integrations",
    icon: "Bell",
    accentClass: "border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-300",
    label: { pt: "Notificação interna", es: "Notificación interna", en: "Internal notify" },
    description: {
      pt: "Cria nota no lead, alerta no sino e/ou envia WhatsApp interno.",
      es: "Crea nota en el lead, alerta en campana y/o WhatsApp interno.",
      en: "Adds a lead note, bell alert, and/or internal WhatsApp.",
    },
    outputPorts: ["next"],
    defaultConfig: (lang) => ({
      addLeadNote: true,
      pushBellNotification: true,
      title: pick(lang, "Alerta de automação", "Alerta de automatización", "Automation alert"),
      message: pick(
        lang,
        "Atenção necessária para {{lead_name}}.",
        "Se requiere atención para {{lead_name}}.",
        "Attention needed for {{lead_name}}."
      ),
      whatsappNotifyPhone: "",
    }),
  },
  {
    type: "http.webhook",
    category: "action",
    group: "actions_ai_integrations",
    icon: "Globe",
    accentClass: "border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    label: { pt: "Webhook HTTP (Saída)", es: "Webhook HTTP (Salida)", en: "HTTP Webhook (Outbound)" },
    description: {
      pt: "Chama um endpoint HTTPS externo com proteção anti-SSRF e segredos.",
      es: "Llama a un endpoint HTTPS externo con anti-SSRF y secretos.",
      en: "Calls an external HTTPS endpoint with anti-SSRF and secrets.",
    },
    outputPorts: ["next"],
    defaultConfig: () => ({
      url: "https://",
      method: "POST",
      headers: [],
      bodyTemplate: '{"lead_name":"{{lead_name}}","phone":"{{card.numero}}","email":"{{card.email}}","text":"{{trigger.text}}"}',
      timeoutMs: 4500,
      continueOnError: false,
    }),
  },
];

const CATALOG_MAP = new Map<string, AutomationNodeCatalogItem>(
  AUTOMATION_NODE_CATALOG.map((item) => [item.type, item])
);

export function getCatalogItem(type: string): AutomationNodeCatalogItem | undefined {
  return CATALOG_MAP.get(type);
}

export function getLocalizedNodeLabel(type: string, lang: AutomationLang): string {
  const item = CATALOG_MAP.get(type);
  if (!item) return type;
  return item.label[lang] || item.label.es;
}

export function getDefaultNodeConfig(type: string, lang: AutomationLang): Record<string, any> {
  const item = CATALOG_MAP.get(type);
  if (!item) return {};
  return item.defaultConfig(lang);
}
