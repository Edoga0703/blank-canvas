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
    channels: "Canais de atendimento",
    slides: [
      [
        "Reúna os números de WhatsApp da sua equipe, responda com IA e descubra quais anúncios geram vendas.",
        "Vi o anúncio. Tem na cor areia?",
        "Cliente interessado",
        "API oficial do WhatsApp",
        "Conexão por QR",
      ],
      [
        "Automatize o Direct do Instagram. A IA responde às dúvidas e identifica quem já quer um orçamento.",
        "Vi nos Stories! Quanto custa?",
        "Orçamento solicitado",
        "Respostas no Direct",
        "Qualificação com IA",
      ],
      [
        "Atenda as mensagens da sua página do Facebook e passe a conversa para a pessoa certa com todo o histórico.",
        "Consigo receber até sexta?",
        "Enviado à equipe",
        "Caixa compartilhada",
        "Histórico no CRM",
      ],
      [
        "Conecte seu bot do Telegram. Organize pedidos, responda a perguntas frequentes e acompanhe cada contato no CRM.",
        "Quero fazer outro pedido.",
        "Pedido identificado",
        "Bots do Telegram",
        "Respostas automáticas",
      ],
    ],
  },
  es: {
    badge: "CRM multicanal con IA",
    channels: "Canales de atención",
    slides: [
      [
        "Reúne los números de WhatsApp de tu equipo, responde con IA y descubre qué anuncios generan ventas.",
        "Vi el anuncio. ¿Hay en color arena?",
        "Cliente interesado",
        "API oficial de WhatsApp",
        "Conexión por QR",
      ],
      [
        "Automatiza los mensajes de Instagram Direct. La IA responde dudas e identifica quién quiere un presupuesto.",
        "Lo vi en Stories. ¿Cuánto cuesta?",
        "Solicitó un presupuesto",
        "Respuestas por Direct",
        "Calificación con IA",
      ],
      [
        "Atiende los mensajes de tu página de Facebook y pasa la conversación a la persona indicada con todo el historial.",
        "¿Puede llegar antes del viernes?",
        "Asignado al equipo",
        "Bandeja compartida",
        "Historial en el CRM",
      ],
      [
        "Conecta tu bot de Telegram. Organiza pedidos, responde preguntas frecuentes y sigue cada contacto en el CRM.",
        "Quiero hacer otro pedido.",
        "Pedido identificado",
        "Bots de Telegram",
        "Respuestas automáticas",
      ],
    ],
  },
  en: {
    badge: "Multichannel CRM with AI",
    channels: "Messaging channels",
    slides: [
      [
        "Bring your team’s WhatsApp numbers together, reply with AI and see which ads lead to sales.",
        "I saw the ad. Do you have it in sand?",
        "Interested customer",
        "Official WhatsApp API",
        "QR code connection",
      ],
      [
        "Automate Instagram DMs. AI answers questions and identifies customers who are ready for a quote.",
        "I saw your Story. How much is it?",
        "Quote requested",
        "Direct messages",
        "AI qualification",
      ],
      [
        "Manage your Facebook Page messages and hand conversations to the right person with the full chat history.",
        "Can it arrive by Friday?",
        "Assigned to team",
        "Shared inbox",
        "Chat history",
      ],
      [
        "Connect your Telegram bot. Organize orders, answer common questions and follow up with each contact in your CRM.",
        "I’d like to order again.",
        "Order identified",
        "Telegram bots",
        "Automatic replies",
      ],
    ],
  },
};
