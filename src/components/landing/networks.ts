import {
  WhatsAppGlyph,
  InstagramGlyph,
  MessengerGlyph,
  TelegramGlyph,
} from "@/components/ui/channel-icons";

export const networks = [
  { id: "whatsapp", name: "WhatsApp", Icon: WhatsAppGlyph },
  { id: "instagram", name: "Instagram", Icon: InstagramGlyph },
  { id: "messenger", name: "Messenger", Icon: MessengerGlyph },
  { id: "telegram", name: "Telegram", Icon: TelegramGlyph },
] as const;

export const networkText = {
  pt: {
    badge: "CRM multicanal com IA",
    scene: {
      product: "Sofá Lua",
      stock: "Em estoque",
      story: "Respondeu ao story",
      team: "Equipe de entregas",
      last: "Último pedido",
      command: "/pedido",
    },
    channels: "Canais de atendimento",
    slides: [
      [
        "Reúna os números de WhatsApp da sua equipe, responda com IA e descubra quais anúncios geram vendas.",
        "Vi o anúncio. Tem na cor areia?",
        "Sim! Temos em areia.",
        "API oficial do WhatsApp",
        "Coexistência WhatsApp",
      ],
      [
        "Automatize o Direct do Instagram. A IA responde às dúvidas e identifica quem já quer um orçamento.",
        "Quanto custa o sofá?",
        "Orçamento enviado",
        "Respostas no Direct",
        "Qualificação com IA",
      ],
      [
        "Atenda as mensagens da sua página do Facebook e passe a conversa para a pessoa certa com todo o histórico.",
        "Consigo receber até sexta?",
        "Sim, chega na quinta!",
        "Caixa compartilhada",
        "Histórico no CRM",
      ],
      [
        "Conecte seu bot do Telegram. Organize pedidos, responda a perguntas frequentes e acompanhe cada contato no CRM.",
        "Quero fazer outro pedido.",
        "Repetir pedido",
        "Bots do Telegram",
        "Respostas automáticas",
      ],
    ],
  },
  es: {
    badge: "CRM de WhatsApp con IA",
    scene: {
      product: "Sofá Lua",
      stock: "En stock",
      story: "Respondió a tu historia",
      team: "Equipo de entregas",
      last: "Último pedido",
      command: "/pedido",
    },
    channels: "Canales de atención",
    slides: [
      [
        "Reúne los números de WhatsApp de tu equipo, responde con IA y descubre qué anuncios generan ventas.",
        "Vi el anuncio. ¿Hay en color arena?",
        "¡Sí! Lo tenemos en arena.",
        "API oficial de WhatsApp",
        "Coexistencia WhatsApp",
      ],
      [
        "Automatiza los mensajes de Instagram Direct. La IA responde dudas e identifica quién quiere un presupuesto.",
        "¿Cuánto cuesta el sofá?",
        "Presupuesto enviado",
        "Respuestas por Direct",
        "Calificación con IA",
      ],
      [
        "Atiende los mensajes de tu página de Facebook y pasa la conversación a la persona indicada con todo el historial.",
        "¿Puede llegar antes del viernes?",
        "¡Sí, llega el jueves!",
        "Bandeja compartida",
        "Historial en el CRM",
      ],
      [
        "Conecta tu bot de Telegram. Organiza pedidos, responde preguntas frecuentes y sigue cada contacto en el CRM.",
        "Quiero hacer otro pedido.",
        "Repetir pedido",
        "Bots de Telegram",
        "Respuestas automáticas",
      ],
    ],
  },
  en: {
    badge: "Multichannel CRM with AI",
    scene: {
      product: "Lua sofa",
      stock: "In stock",
      story: "Replied to your story",
      team: "Delivery team",
      last: "Last order",
      command: "/order",
    },
    channels: "Messaging channels",
    slides: [
      [
        "Bring your team’s WhatsApp numbers together, reply with AI and see which ads lead to sales.",
        "I saw the ad. Do you have it in sand?",
        "Yes, it comes in sand!",
        "Official WhatsApp API",
        "WhatsApp Coexistence",
      ],
      [
        "Automate Instagram DMs. AI answers questions and identifies customers who are ready for a quote.",
        "How much is the sofa?",
        "Quote sent",
        "Direct messages",
        "AI qualification",
      ],
      [
        "Manage your Facebook Page messages and hand conversations to the right person with the full chat history.",
        "Can it arrive by Friday?",
        "Yes, it arrives Thursday!",
        "Shared inbox",
        "Chat history",
      ],
      [
        "Connect your Telegram bot. Organize orders, answer common questions and follow up with each contact in your CRM.",
        "I’d like to order again.",
        "Order again",
        "Telegram bots",
        "Automatic replies",
      ],
    ],
  },
};
