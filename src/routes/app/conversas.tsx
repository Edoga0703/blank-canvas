// Saneo de filas ya guardadas con "[object Object]" (ingesta Meta sin guarda
// de tipo, corregida en meta-sync/meta-webhook): se muestra "…" en vez del
// literal. La limpieza de la BD es SQL/datos y queda fuera de esta tanda.
function cleanDisplayText(text?: string | null): string {
  const value = (text ?? "").trim();
  return value === "[object Object]" ? "…" : (text ?? "");
}

function highlightMatchedTextInSnippet(text: string, query: string) {
  if (!text) return "";
  if (!query || query.trim().length < 2) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={i}
            className="bg-amber-300/90 dark:bg-amber-400/35 text-foreground dark:text-amber-100 rounded-[2px] px-0.5 font-semibold"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

import "@/components/chat/inbox.css";
import { normalizePhone } from "@/lib/br-phone";
import { createFileRoute, Link } from "@tanstack/react-router";
import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, stripAiMediaAnalysis } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { useLanguage, translateDefaultStageName, translateDefaultPipelineName, getSavedLanguage, getLocaleCode } from "@/lib/i18n/context";
import { AgentAvatar } from "@/components/agente/agent-avatar";
import {
  Hand, MessageSquareText, Send, Search, Bot,
  Star, ChevronDown, ChevronUp, X, Tag as TagIcon,
  Paperclip, Mic, Square, Trash2, FileText, Play, ThumbsUp, ThumbsDown, Plus, Trash, AlertCircle,
  Smile, PanelRightClose, PanelRightOpen, Pencil, Reply, Package, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Info, CheckCircle2,
  UserPlus, Users, Inbox, Wifi, WifiOff, Image as ImageIcon, Mic as MicIcon, Video as VideoIcon,
  Filter as FunnelIcon, Check, CheckCheck, Bell, BellOff, Contact as ContactIcon, Ban, RefreshCw,
  CalendarPlus, Sparkles, Gauge, Download, UserRound, UserCheck, Smartphone, ExternalLink, Phone, Loader2, MoreVertical, AlertTriangle, RotateCcw, Lock, MapPin, Settings2,
} from "lucide-react";
import { SendContactDialog } from "@/components/chat/send-contact-dialog";
import { SendLocationDialog } from "@/components/chat/send-location-dialog";
import { AiAssistButton } from "@/components/chat/ai-assist-button";
import { FormattedMessageText } from "@/components/chat/formatted-message-text";
import { searchMessagesGlobal, fetchMessagesForContact, searchContactsGlobal, fetchInboxCardsPage, type MessageSearchResult, type ContactSearchResult } from "@/lib/message-search.functions";
import { listChatInternalNotes, createChatInternalNote, deleteChatInternalNote, parseChatSystemEvent, takeChatWithAudit, recordCloseChatAudit, releaseChatWithAudit, type ChatInternalNote, type ChatSystemEventPayload } from "@/lib/chat-notes.functions";

const isExternalEchoName = (name?: string | null) =>
  name === "WhatsApp externo" || name === "WhatsApp (celular)" || name === "Telegram (app)";


import { 
  DropdownMenu, 
  DropdownMenuTrigger, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuSeparator 
} from "@/components/ui/dropdown-menu";
import { WhatsAppGlyph, MessengerGlyph, InstagramGlyph, TelegramGlyph } from "@/components/ui/channel-icons";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { useWhatsappStatus } from "@/hooks/use-whatsapp-status";
import { sendCsat, moveLeadToCsatDestino } from "@/lib/csat.functions";
import { resumirConversa } from "@/lib/resumo.functions";
import { analisarSentimento } from "@/lib/sentimento.functions";
import { Badge } from "@/components/ui/badge";
import { useCapacidadeAtiva } from "@/hooks/use-capacidades";
import { getCsatConfig } from "@/lib/csat-config.functions";
import { reactMessage, editMessage, deleteMessage } from "@/lib/message-actions.functions";
import { toast, isAbortLike } from "@/components/ui/sonner";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import { sendWhatsappText, sendWhatsappLocation, setContactIaActive, sendWhatsappMedia, sendWhatsappAudio, getWhatsappProfilePic, handleChatAction, syncWhatsappHistory, notifyDisconnectedInstance } from "@/lib/whatsapp.functions";
import { QuickScheduleDialog } from "@/components/agenda/quick-schedule-dialog";
import { LeadDrawer, LeadDetailsPanel, LeadTagsInline, type LeadCard, type Stage, type Member } from "@/components/crm/lead-drawer";
import { GrupoDetailsPanel } from "@/components/chat/grupo-details-panel";
import { listTemplates, type MessageTemplate } from "@/lib/templates.functions";
import { listQuickReplies, toggleQuickReplyFavorito, deleteQuickReply, type QuickReply } from "@/lib/quick-replies.functions";
import { QuickRepliesDialog } from "@/components/chat/quick-replies-dialog";
import { listProdutos, type Produto } from "@/lib/produtos.functions";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WhatsappAudio } from "@/components/chat/whatsapp-audio";
import { ChatMedia, QuotedMediaThumb } from "@/components/chat/chat-media";
import { ChatLocation, parseLocationText } from "@/components/chat/chat-location";
import { MediaLightbox, openMediaLightbox } from "@/components/chat/media-lightbox";
import { MediaPreviewDialog } from "@/components/chat/media-preview-dialog";
import { markConvRead, markConvUnread, getConvReadMap, CONV_FORCE_UNREAD } from "@/hooks/use-unread-conversations";
import { getInboxSectors, type SectorOption } from "@/lib/sectors.functions";
import { EncaminharDialog } from "@/components/chat/encaminhar-dialog";
import { ForwardMessageDialog } from "@/components/chat/forward-message-dialog";
import { listarGrupos, enviarMensagemGrupo, sincronizarGrupos, criarGrupoWhatsapp, getGruposStatus, detalhesGrupo, saveGlobalGroupPreferences } from "@/lib/grupos.functions";
import { setCachedGroupPreferences, shouldMuteGroupNotification, useGroupPreferences } from "@/lib/group-prefs";
import { responderTransferencia } from "@/lib/sectors.functions";
import { Forward } from "lucide-react";
import { useFeatureEnabled } from "@/hooks/use-feature-flags";
import { hasPermission } from "@/lib/permissions";
import { salvarRelatorioAtendimento, sugerirRelatorioAtendimento, type AtendimentoSituacao } from "@/lib/atendimento-relatorios.functions";
import { prepareR2Upload, uploadR2Direct } from "@/lib/storage/r2.functions";
import { syncMetaNow } from "@/lib/meta-content.functions";
import { backfillMetaProfiles } from "@/lib/meta.functions";


import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/conversas")({
  beforeLoad: ({ context }) => requirePermission(context, "conversas.view"),
  errorComponent: ({ error }) => {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("500") || msg.includes("Você ainda não possui uma empresa")) {
      window.location.href = "/entrar";
      return null;
    }
    return (
      <div className="flex h-screen items-center justify-center p-8 text-center">
        <div>
          <h1 className="text-2xl font-bold mb-4">Erro ao carregar conversas</h1>
          <p className="text-gray-600 mb-6">{msg}</p>
          <button 
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-[#0B22FE] text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Recarregar página
          </button>
        </div>
      </div>
    );
  },
  head: () => ({
    meta: [
      { title: `${brand.name} — Conversas` },
      { name: "description", content: "Central de conversas e grupos do WhatsApp no Capiconversa." },
      { property: "og:title", content: `${brand.name} — Conversas` },
      { property: "og:description", content: "Central de conversas e grupos do WhatsApp no Capiconversa." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    n: typeof search.n === "string" && search.n ? search.n : undefined,
  }),
  component: ConversasPage,
});

const CANAL_CHAT = {
  whatsapp: { label: "WhatsApp", color: "#25D366", Icon: WhatsAppGlyph },
  messenger: { label: "Messenger", color: "#0084FF", Icon: MessengerGlyph },
  instagram: {
    label: "Instagram Direct",
    color: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%,#d6249f 60%,#285AEB 90%)",
    Icon: InstagramGlyph,
  },
  telegram: { label: "Telegram", color: "#229ED9", Icon: TelegramGlyph },
} as const;
type CanalChat = keyof typeof CANAL_CHAT;
const INBOX_CHANNELS = [null, "whatsapp", "instagram", "messenger", "telegram"] as const;

function ChannelBadge({ canal, size = 20 }: { canal?: string | null; size?: number; parentSize?: number }) {
  const key = (canal && canal in CANAL_CHAT ? canal : "whatsapp") as CanalChat;
  const { label, color, Icon } = CANAL_CHAT[key];
  
  return (
    <span
      title={label}
      aria-label={label}
      className="absolute z-10 grid place-items-center overflow-hidden rounded-full"
      style={{ 
        background: color, 
        width: size, 
        height: size,
        bottom: size * -0.08,
        right: size * -0.08,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: "0 0 0 2px var(--panel)",
      }}
    >
      <Icon className="text-white" style={{ width: size * 0.68, height: size * 0.68 }} />
    </span>
  );
}

interface Msg {
  id: string; numero: string; contato_nome: string | null;
  direcao: "entrada" | "saida"; autor: "ia" | "humano" | "contato" | "automacao";
  texto: string; created_at: string; user_id: string | null;
  remetente_nome?: string | null;
  midia_url?: string | null; midia_tipo?: string | null; midia_mime?: string | null; midia_nome?: string | null;
  reacao?: string | null; editado_em?: string | null; deletado_em?: string | null;
  whatsapp_message_id?: string | null; reply_to_id?: string | null;
  status_envio?: string | null;
  provider?: string | null;
  instance_id?: string | null;
  raw_payload?: any;
}

interface ParsedTemplateData {
  isTemplate: boolean;
  title?: string | null;
  footer?: string | null;
  templateId?: string | null;
  buttons: Array<{
    id?: string;
    text: string;
    type?: string;
    url?: string;
    phone?: string;
  }>;
}

function parseTemplateData(m: Msg): ParsedTemplateData {
  const raw = (m as any).raw_payload;
  if (!raw) return { isTemplate: false, buttons: [] };

  const dataLevel = raw?.data?.data || raw?.data || raw;
  const isTpl =
    raw?.data?.type === "template" ||
    raw?.type === "template" ||
    raw?.data?.type === "interactive" ||
    raw?.type === "interactive" ||
    Boolean(dataLevel?.template_id) ||
    Boolean(dataLevel?.buttons?.length);

  if (!isTpl) return { isTemplate: false, buttons: [] };

  const title = dataLevel?.title || dataLevel?.header?.text || dataLevel?.header || null;
  const footer = dataLevel?.footer?.text || dataLevel?.footer || null;
  const templateId = dataLevel?.template_id || raw?.template_id || null;

  let rawButtons: any[] = [];
  if (Array.isArray(dataLevel?.buttons)) {
    rawButtons = dataLevel.buttons;
  } else if (Array.isArray(raw?.data?.buttons)) {
    rawButtons = raw.data.buttons;
  } else if (Array.isArray(raw?.buttons)) {
    rawButtons = raw.buttons;
  }

  const buttons = rawButtons.map((b: any) => ({
    id: b.id || b.index || "",
    text: b.text || b.title || b.display_text || b.id || "Botón",
    type: b.type || "quick_reply",
    url: b.url || b.phone_number,
    phone: b.phone_number || b.phone,
  }));

  return {
    isTemplate: true,
    title,
    footer,
    templateId,
    buttons,
  };
}

type InstanceItem = {
  id: string;
  instance_name: string;
  display_name: string | null;
  provider: string;
  status: string;
  paused?: boolean | null;
  phone_number_id: string | null;
  numero?: string | null;
};

function channelFromProvider(provider?: string | null): CanalChat | null {
  if (provider === "meta_instagram") return "instagram";
  if (provider === "meta_messenger") return "messenger";
  if (provider === "telegram") return "telegram";
  if (provider === "dapi" || provider === "dapi_official" || provider === "oficial_meta" || provider === "official") return "whatsapp";
  return null;
}

function instanceMatchesChannel(
  inst: { provider?: string | null; provider_type?: string | null } | null | undefined,
  channel: CanalChat
): boolean {
  if (!inst) return false;
  const prov = String(inst.provider || "").toLowerCase();
  if (channel === "instagram") return prov === "meta_instagram";
  if (channel === "messenger") return prov === "meta_messenger";
  if (channel === "telegram") return prov === "telegram";
  return !prov || prov === "dapi" || prov === "dapi_official" || prov === "oficial_meta" || prov === "official" || String(inst.provider_type || "").toLowerCase() === "dapi";
}

function getChannel(card?: any, lastMsg?: Msg | null, fallbackMsgs?: Msg[]): CanalChat {
  const c = String((card as any)?.canal_chat || (card as any)?.canal_entrada || "").toLowerCase();
  if (c === "instagram" || c === "messenger" || c === "telegram") return c as CanalChat;

  if (lastMsg && lastMsg.status_envio !== "falha") {
    const fromLast = channelFromProvider(lastMsg.provider);
    if (fromLast) return fromLast;
  }

  if (fallbackMsgs && fallbackMsgs.length > 0) {
    let bestIn: Msg | null = null;
    let bestAny: Msg | null = null;
    for (const m of fallbackMsgs) {
      if (!m || m.status_envio === "falha") continue;
      if (!channelFromProvider(m.provider)) continue;
      if (!bestAny || +new Date(m.created_at) >= +new Date(bestAny.created_at)) bestAny = m;
      if (m.direcao === "entrada" && (!bestIn || +new Date(m.created_at) >= +new Date(bestIn.created_at))) {
        bestIn = m;
      }
    }
    const chosen = bestIn ?? bestAny;
    if (chosen) {
      const fromChosen = channelFromProvider(chosen.provider);
      if (fromChosen) return fromChosen;
    }
  }

  return "whatsapp";
}
const INSTANCE_COLORS = [
  { border: "#10b981", bg: "#10b981", lightBg: "#ecfdf5", text: "#065f46", ring: "rgba(16,185,129,0.3)" }, // Emerald
  { border: "#0284c7", bg: "#0284c7", lightBg: "#f0f9ff", text: "#075985", ring: "rgba(2,132,199,0.3)" },  // Sky
  { border: "#8b5cf6", bg: "#8b5cf6", lightBg: "#f5f3ff", text: "#5b21b6", ring: "rgba(139,92,246,0.3)" }, // Violet
  { border: "#f59e0b", bg: "#f59e0b", lightBg: "#fffbeb", text: "#92400e", ring: "rgba(245,158,11,0.3)" }, // Amber
  { border: "#ec4899", bg: "#ec4899", lightBg: "#fdf2f8", text: "#9d174d", ring: "rgba(236,72,153,0.3)" }, // Pink
  { border: "#14b8a6", bg: "#14b8a6", lightBg: "#f0fdfa", text: "#115e59", ring: "rgba(20,184,166,0.3)" }, // Teal
];

function getInstanceVisualMeta(
  instanceId?: string | null,
  provider?: string | null,
  instancesList: Array<{ id: string; instance_name: string; display_name: string | null; provider: string; status: string; phone_number_id: string | null; numero?: string | null }> = []
) {
  if (provider === "meta_instagram") {
    return { name: "Instagram", color: "#E1306C", lightBg: "#fdf2f8", text: "#9d174d", ring: "rgba(225,48,108,0.3)" };
  }
  if (provider === "meta_messenger") {
    return { name: "Messenger", color: "#0084FF", lightBg: "#eff6ff", text: "#1d4ed8", ring: "rgba(0,132,255,0.3)" };
  }
  if (provider === "telegram") {
    return { name: "Telegram", color: "#229ED9", lightBg: "#f0f9ff", text: "#0369a1", ring: "rgba(34,158,217,0.3)" };
  }
  if (!instanceId) return null;
  const waOnly = instancesList.filter((i) => !i.provider || i.provider === "dapi" || i.provider === "dapi_official" || i.provider === "oficial_meta" || i.provider === "official" || (i as any).provider_type === "dapi");
  const idxInWa = waOnly.findIndex((i) => i.id === instanceId);
  const idx = idxInWa >= 0 ? idxInWa : instancesList.findIndex((i) => i.id === instanceId);
  const inst = idxInWa >= 0 ? waOnly[idxInWa] : (idx >= 0 ? instancesList[idx] : null);
  const colorDef = INSTANCE_COLORS[(idx >= 0 ? idx : 0) % INSTANCE_COLORS.length] || INSTANCE_COLORS[0];
  const name = inst?.display_name || (inst?.numero ? `+${inst.numero}` : inst?.instance_name) || `Línea ${(idx >= 0 ? idx : 0) + 1}`;
  return {
    name,
    color: colorDef.border,
    lightBg: colorDef.lightBg,
    text: colorDef.text,
    ring: colorDef.ring,
    numero: inst?.numero,
  };
}




type Filter = "todas" | "nao_lidas" | "minhas" | "equipe" | "grupos" | "sem_responsavel" | "ia_ativa" | "resolvidas";

const FILTER_LABELS: Record<Filter, string> = {
  todas: "Todas as Mensagens",
  nao_lidas: "Aguardando Resposta",
  minhas: "Meus Atendimentos",
  equipe: "Em Atendimento (Equipe)",
  grupos: "Grupos",
  sem_responsavel: "Sem Responsável",
  ia_ativa: "Atendimento IA",
  resolvidas: "Encerradas",
};

// Filtros rápidos exibidos como chips acima da lista (uso diário)
const QUICK_FILTERS: { key: Filter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "nao_lidas", label: "Não lidas" },
  { key: "minhas", label: "Minhas" },
  { key: "equipe", label: "Equipe" },
  { key: "grupos", label: "Grupos" },
];

// Atendente começa pelas conversas dele: Minhas, Não lidas, Grupos.
const QUICK_FILTERS_ATENDENTE: { key: Filter; label: string }[] = [
  { key: "minhas", label: "Minhas" },
  { key: "nao_lidas", label: "Não lidas" },
  { key: "grupos", label: "Grupos" },
];

type StageWithTipo = Stage & { tipo?: string; modo_atendimento?: string; pipeline_id?: string | null };
interface PipelineOption { id: string; nome: string; tipo: string | null; ordem?: number };

/** Conversa de grupo do WhatsApp (o número é o JID do grupo). */
const isGrupo = (numero: string) => numero.includes("@g.us");

const numeroComparable = (numero: string) => {
  const digits = numero.replace(/\D/g, "");
  return digits.slice(-8);
};


// Keep typing, selection and IME composition local. Only a settled query updates the inbox.
const InboxSearchInput = memo(function InboxSearchInput({
  onSearch,
}: {
  onSearch: (query: string) => void;
}) {
  const { t, language } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const label = t("chat.search_conversation", undefined, "Buscar conversas e mensagens...");
  const clearLabel = { pt: "Limpar busca", es: "Borrar búsqueda", en: "Clear search" }[language];

  useEffect(() => {
    if (composing) return;
    const query = draft.trim();
    if (!query) {
      startTransition(() => onSearch(""));
      return;
    }
    const timer = window.setTimeout(() => startTransition(() => onSearch(query)), 300);
    return () => window.clearTimeout(timer);
  }, [draft, composing, onSearch]);

  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
      <Input
        ref={input}
        placeholder={label}
        aria-label={label}
        value={draft}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={(event) => {
          setDraft(event.currentTarget.value);
          setComposing(false);
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        className="pl-9 pr-8 h-10 rounded-full bg-muted shadow-none border-transparent focus-visible:border-primary/50 text-base lg:text-[13px]"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setComposing(false);
            setDraft("");
            input.current?.focus({ preventScroll: true });
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 grid size-7 place-items-center text-muted-foreground hover:text-foreground"
          aria-label={clearLabel}
          title={clearLabel}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
});

function ConversasPage() {
  const { t, tr, language, formatDate, formatTime } = useLanguage();
  const getFilterLabel = (f: Filter) => {
    switch (f) {
      case "todas": return t("chat.filter_all", undefined, "Todas las Conversaciones");
      case "nao_lidas": return t("chat.filter_unread", undefined, "Esperando Respuesta");
      case "minhas": return t("chat.filter_mine", undefined, "Mis Atenciones");
      case "equipe": return t("chat.filter_team", undefined, "En Atención (Equipo)");
      case "grupos": return t("chat.filter_groups", undefined, "Grupos");
      case "sem_responsavel": return t("chat.filter_unassigned", undefined, "Sin Responsable");
      case "ia_ativa": return t("chat.filter_ai", undefined, "Atención IA");
      case "resolvidas": return t("chat.filter_closed", undefined, "Cerradas");
    }
  };
  const getQuickLabel = (key: Filter) => {
    switch (key) {
      case "todas": return t("chat.quick_all", undefined, "Todas");
      case "nao_lidas": return t("chat.quick_unread", undefined, "Esperando respuesta");
      case "minhas": return t("chat.quick_mine", undefined, "Mías");
      case "equipe": return t("chat.quick_team", undefined, "Equipo");
      case "grupos": return t("chat.filter_groups", undefined, "Grupos");
      default: return key;
    }
  };
  const ctx = Route.useRouteContext();
  const companyId = ctx.company?.id;
  const userId = ctx.user.id;
  const canTransfer = ctx.isSuperAdmin || hasPermission(ctx.permissions, "conversas.transfer");
  const canTakeAssigned = ctx.isSuperAdmin || hasPermission(ctx.permissions, "conversas.take_assigned");
  const canViewAllChats = ctx.isSuperAdmin || hasPermission(ctx.permissions, "conversas.view_all");
  const canDeleteChats = ctx.isSuperAdmin || hasPermission(ctx.permissions, "conversas.delete");
  const canManageConnection = hasPermission(ctx.permissions, "conexao.manage");
  const operationalMode = ctx.company?.atendimento_operacional === true;
  // Grupos do WhatsApp só ficam visíveis em contas com o recurso habilitado.
  const [gruposAtivos, setGruposAtivos] = useState<boolean>((ctx.company as any)?.grupos_ativos === true);
  const operationalManager = operationalMode && canViewAllChats;
  // No modo operacional sem 'conversas.view_all', oculta as abas globais ("Todas" / "Sem responsável").
  // Fora do modo operacional, todos podem ver "Todas" e "Sem responsável" para assumir conversas livres.
  const restrictChatsToMine = !canViewAllChats;
  const hideAllTab = restrictChatsToMine && operationalMode;
  const baseFilter: Filter = hideAllTab ? "minhas" : "todas";

  const sendFn = useServerFn(sendWhatsappText);
  const sendLocationFn = useServerFn(sendWhatsappLocation);
  const enviarGrupoFn = useServerFn(enviarMensagemGrupo);
  const listarGruposFn = useServerFn(listarGrupos);
  const getGruposStatusFn = useServerFn(getGruposStatus);
  const detalhesGrupoFn = useServerFn(detalhesGrupo);
  const syncGruposFn = useServerFn(sincronizarGrupos);
  const criarGrupoFn = useServerFn(criarGrupoWhatsapp);
  const saveGlobalGroupPrefsFn = useServerFn(saveGlobalGroupPreferences);
  const groupPrefs = useGroupPreferences(companyId);
  const [togglingGroupSilence, setTogglingGroupSilence] = useState(false);
  const [syncingGrupos, setSyncingGrupos] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupNumbers, setNewGroupNumbers] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const responderTransferenciaFn = useServerFn(responderTransferencia);
  const takeChatWithAuditFn = useServerFn(takeChatWithAudit);
  const recordCloseChatAuditFn = useServerFn(recordCloseChatAudit);
  const releaseChatWithAuditFn = useServerFn(releaseChatWithAudit);
  const [takeConfirmOpen, setTakeConfirmOpen] = useState(false);
  const [takeConfirmReason, setTakeConfirmReason] = useState("");
  const [takingChat, setTakingChat] = useState(false);
  const takingChatRef = useRef<Set<string>>(new Set());
  const sendCsatFn = useServerFn(sendCsat);
  const moveDestinoFn = useServerFn(moveLeadToCsatDestino);
  const getCsatCfgFn = useServerFn(getCsatConfig);
  const toggleIaFn = useServerFn(setContactIaActive);
  const fetchTemplates = useServerFn(listTemplates);
  const fetchQuickReplies = useServerFn(listQuickReplies);
  const fetchProfilePicFn = useServerFn(getWhatsappProfilePic);
  const chatActionFn = useServerFn(handleChatAction);
  const syncHistoryFn = useServerFn(syncWhatsappHistory);
  const notifyDisconnectedFn = useServerFn(notifyDisconnectedInstance);
  const resumirFn = useServerFn(resumirConversa);
  const sugerirRelatorioFn = useServerFn(sugerirRelatorioAtendimento);
  const salvarRelatorioFn = useServerFn(salvarRelatorioAtendimento);
  const resumoAtivo = useCapacidadeAtiva("ia-resumo");
  const [resumoOpen, setResumoOpen] = useState(false);
  const [resumoTexto, setResumoTexto] = useState("");
  const [resumoLoading, setResumoLoading] = useState(false);
  const sentimentoFn = useServerFn(analisarSentimento);
  const sentimentoAtivo = useCapacidadeAtiva("ia-sentimento");
  const [sentOpen, setSentOpen] = useState(false);
  const [sentLoading, setSentLoading] = useState(false);
  const [sentRes, setSentRes] = useState<any>(null);
  const [csatAtivo, setCsatAtivo] = useState(true);
  const [csatFormato, setCsatFormato] = useState<string>("link");
  const [csatAoFinalizar, setCsatAoFinalizar] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncMetaFn = useServerFn(syncMetaNow);
  const backfillMetaFn = useServerFn(backfillMetaProfiles);
  const [syncingMeta, setSyncingMeta] = useState(false);
  const [agentConfig, setAgentConfig] = useState<{ avatar_traits?: any, avatar_url?: string, nome_agente?: string } | null>(null);

  useEffect(() => {
    if (!companyId) return;
    const fetchAgent = async () => {
      const { data } = await supabase
        .from("agent_config")
        .select("avatar_traits, avatar_url, nome_agente")
        .eq("company_id", companyId)
        .eq("tipo", "qualificacao")
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (data) setAgentConfig(data as any);
    };
    void fetchAgent();
  }, [companyId]);

  useEffect(() => {
    getCsatCfgFn().then((c: any) => {
      setCsatAtivo(c?.ativo !== false);
      setCsatFormato(c?.formato === "chat" ? "chat" : "link");
      setCsatAoFinalizar(c?.enviarAoFinalizar === true);
    }).catch(() => {});
  }, [getCsatCfgFn]);

  const [instances, setInstances] = useState<InstanceItem[]>([]);
  const [overrideInstanceId, setOverrideInstanceId] = useState<string | null>(null);

  const loadInstancesForCompany = useCallback(async (cid: string) => {
    const { data } = await supabase
      .from("whatsapp_instances")
      .select("id,instance_name,display_name,provider,status,paused,phone_number_id,numero")
      .eq("company_id", cid);
    if (data) setInstances(data as any);
  }, []);

  useEffect(() => {
    if (!companyId) return;
    void loadInstancesForCompany(companyId);
  }, [companyId, loadInstancesForCompany]);

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const composerRef = useRef<HTMLInputElement>(null);

  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [cards, setCards] = useState<Record<string, LeadCard>>({});
  const [pauses, setPauses] = useState<Record<string, boolean>>({});
  const [pausesLoaded, setPausesLoaded] = useState(false);
  const [stages, setStages] = useState<StageWithTipo[]>([]);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [pipelineFilter, setPipelineFilter] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("conv:pipeline") || null;
  });
  const [stageFilter, setStageFilter] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("conv:stage") || null;
  });

  useEffect(() => {
    try {
      if (pipelineFilter) localStorage.setItem("conv:pipeline", pipelineFilter);
      else localStorage.removeItem("conv:pipeline");
    } catch {}
  }, [pipelineFilter]);

  useEffect(() => {
    try {
      if (stageFilter) localStorage.setItem("conv:stage", stageFilter);
      else localStorage.removeItem("conv:stage");
    } catch {}
  }, [stageFilter]);
  const [members, setMembers] = useState<Member[]>([]);
  const membersById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const mb of members) {
      if (mb.user_id && mb.nome) map[mb.user_id] = mb.nome;
    }
    return map;
  }, [members]);
  const currentUserName =
    (userId ? membersById[userId] : null) ??
    (ctx.user.email ? ctx.user.email.split("@")[0] : null);
  const [readMap, setReadMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>(() => {
    if (typeof window === "undefined") return baseFilter;
    // Sevcon (modo operacional): quem vê tudo abre por padrão em "Todas"; atendente restrito em "Minhas".
    if (operationalMode && canViewAllChats) return "todas";
    const saved = (localStorage.getItem("conv:filter") as Filter) || baseFilter;
    if (saved === "equipe" && !canViewAllChats) return baseFilter;
    return hideAllTab && (saved === "todas" || saved === "sem_responsavel") ? "minhas" : saved;
  });
  const [filterOpen, setFilterOpen] = useState(false);

  // ---- Setores (departamentos) ----
  const [sectors, setSectors] = useState<SectorOption[]>([]);
  const [mySectorIds, setMySectorIds] = useState<string[]>([]);
  const [sectorFilter, setSectorFilter] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("conv:setor") || null;
  });
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<CanalChat | null>(null);
  const loadSectorsFn = useServerFn(getInboxSectors);
  const setoresOn = useFeatureEnabled("feature.setores");
  useEffect(() => {
    if (!setoresOn) { setSectors([]); setMySectorIds([]); return; }
    loadSectorsFn()
      .then((r: any) => { setSectors(r?.sectors ?? []); setMySectorIds(r?.myIds ?? []); })
      .catch(() => {});
  }, [loadSectorsFn, setoresOn]);
  useEffect(() => {
    try {
      if (sectorFilter) localStorage.setItem("conv:setor", sectorFilter);
      else localStorage.removeItem("conv:setor");
    } catch {}
  }, [sectorFilter]);

  const { n: numeroParam } = Route.useSearch();
  const [active, setActive] = useState<string | null>(numeroParam ?? null);
  useEffect(() => { if (numeroParam) setActive(numeroParam); }, [numeroParam]);
  const activeRef = useRef<string | null>(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  const companyIdRef = useRef<string>(companyId);
  useEffect(() => { companyIdRef.current = companyId; }, [companyId]);
  const checkedProfilePicsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (companyId) setReadMap(getConvReadMap(companyId, userId));
  }, [companyId, userId]);

  // ---- Búsqueda Global (Mensajes y Contactos) ----
  const searchMessagesGlobalFn = useServerFn(searchMessagesGlobal);
  const searchContactsGlobalFn = useServerFn(searchContactsGlobal);
  const fetchMessagesForContactFn = useServerFn(fetchMessagesForContact);
  const fetchInboxCardsPageFn = useServerFn(fetchInboxCardsPage);
  const [globalResults, setGlobalResults] = useState<{
    query: string;
    messages: MessageSearchResult[];
    contacts: ContactSearchResult[];
    hasMoreMessages: boolean;
    hasMoreContacts: boolean;
  } | null>(null);
  const results = globalResults?.query === search ? globalResults : null;
  const globalMessageResults = results?.messages ?? [];
  const globalContactResults = results?.contacts ?? [];
  const hasMoreSearchMessages = results?.hasMoreMessages ?? false;
  const searching = search.length >= 2 && !results;
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);
  const loadingMoreSearchRef = useRef(false);
  const searchMoreSentinelRef = useRef<HTMLDivElement>(null);
  const [flashingMessageId, setFlashingMessageId] = useState<string | null>(null);

  // Paginação por scroll infinito da lista lateral de conversas (servidor + memória)
  const [conversationFeedLimit, setConversationFeedLimit] = useState(50);
  const [inboxCursor, setInboxCursor] = useState<{ beforeUltimaEm: string; beforeId: string } | null>(null);
  const [inboxHasMore, setInboxHasMore] = useState(false);
  const [loadingMoreInbox, setLoadingMoreInbox] = useState(false);
  const [serverWaitingCount, setServerWaitingCount] = useState<number | null>(null);
  const loadingMoreInboxRef = useRef(false);
  const inboxMoreSentinelRef = useRef<HTMLLIElement>(null);

  // Buscador interno en el chat activo (In-Thread)
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [inChatMatchIndex, setInChatMatchIndex] = useState(0);

  // The input already debounces. A slow response must never replace a newer search.
  useEffect(() => {
    if (search.length < 2) {
      setGlobalResults(null);
      return;
    }
    let cancelled = false;
    const data = { query: search, limit: 35, offset: 0 };
    void Promise.all([
      searchMessagesGlobalFn({ data }).catch(() => ({ results: [], hasMore: false })),
      searchContactsGlobalFn({ data }).catch(() => ({ contacts: [], hasMore: false })),
    ]).then(([messages, contacts]) => {
      if (cancelled) return;
      startTransition(() => {
        setGlobalResults({
          query: search,
          messages: messages?.results ?? [],
          contacts: contacts?.contacts ?? [],
          hasMoreMessages: Boolean((messages as any)?.hasMore),
          hasMoreContacts: Boolean((contacts as any)?.hasMore),
        });
      });
    });
    return () => {
      cancelled = true;
    };
  }, [search, searchMessagesGlobalFn, searchContactsGlobalFn]);

  const loadMoreSearchMessages = useCallback(async () => {
    if (search.length < 2 || !hasMoreSearchMessages || loadingMoreSearchRef.current) return;
    loadingMoreSearchRef.current = true;
    setLoadingMoreSearch(true);
    const activeQuery = search;
    const nextOffset = globalMessageResults.length;
    try {
      const res: any = await searchMessagesGlobalFn({
        data: { query: activeQuery, limit: 35, offset: nextOffset },
      });
      const incoming = (res?.results ?? []) as MessageSearchResult[];
      setGlobalResults((prev) => {
        if (!prev || prev.query !== activeQuery) return prev;
        const existingIds = new Set(prev.messages.map((m) => m.id));
        const merged = [...prev.messages, ...incoming.filter((m) => !existingIds.has(m.id))];
        return {
          ...prev,
          messages: merged,
          hasMoreMessages: Boolean(res?.hasMore) && incoming.length > 0,
        };
      });
    } catch {
      // silent
    } finally {
      loadingMoreSearchRef.current = false;
      setLoadingMoreSearch(false);
    }
  }, [search, hasMoreSearchMessages, globalMessageResults.length, searchMessagesGlobalFn]);

  useEffect(() => {
    if (search.length < 2 || !hasMoreSearchMessages) return;
    const el = searchMoreSentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreSearchMessages();
        }
      },
      { rootMargin: "200px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [search, hasMoreSearchMessages, loadMoreSearchMessages]);

  const [searchLimit, setSearchLimit] = useState(50);
  const applySearch = useCallback((query: string) => {
    setSearch(query);
    setSearchLimit(50);
  }, []);

  async function handleSelectContactResult(c: ContactSearchResult) {
    setActive(c.numero);
    setCards((prev) => {
      if (prev[c.numero]) return prev;
      return {
        ...prev,
        [c.numero]: {
          id: c.id,
          company_id: companyId ?? "",
          numero: c.numero,
          nome: c.nome,
          foto_url: c.foto_url,
          email: c.email,
          owner_id: c.owner_id,
          stage_id: c.stage_id,
          department_id: c.department_id,
          canal_chat: c.canal_chat,
          tags: c.tags,
          ultima_mensagem: c.ultima_mensagem,
          ultima_direcao: c.ultima_direcao,
          ultima_em: c.ultima_em,
        } as any,
      };
    });
    if (c.numero) {
      await loadThreadForContact(c.numero, true);
    }
  }

  async function handleSelectMessageResult(res: MessageSearchResult) {
    setActive(res.numero);
    const isLoaded = msgs.some((m) => m.id === res.id);
    if (!isLoaded) {
      try {
        const resp = await fetchMessagesForContactFn({ data: { numero: res.numero, limit: 150 } });
        if (resp?.messages && resp.messages.length > 0) {
          setMsgs((prev) => {
            const byId = new Map<string, Msg>();
            for (const item of prev) byId.set(item.id, item);
            for (const item of resp.messages as Msg[]) byId.set(item.id, item);
            return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
          });
        }
      } catch (e) {
        console.warn("[handleSelectMessageResult] fetch contact thread error:", e);
      }
    }
    const targetId = res.id;
    setTimeout(() => {
      const el = document.getElementById(`msg-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFlashingMessageId(targetId);
        setTimeout(() => setFlashingMessageId((p) => (p === targetId ? null : p)), 2500);
      }
    }, 280);
  }

  const markRead = useCallback((numero: string) => {
    if (!companyId || !numero) return;
    const when = new Date().toISOString();
    markConvRead(companyId, numero, when, userId);
    setReadMap((p) => ({ ...p, [numero]: when }));
  }, [companyId, userId]);

  const markUnread = useCallback((numero: string) => {
    if (!companyId || !numero) return;
    markConvUnread(companyId, numero, userId);
    setReadMap((p) => ({ ...p, [numero]: CONV_FORCE_UNREAD }));
    toast.success(t("chat.marked_unread", undefined, "Conversación marcada como no leída"));
  }, [companyId, userId, t]);

  // Não lidas no padrão WhatsApp: mensagens de entrada posteriores à última
  // leitura OU à última resposta enviada pela equipe naquela conversa.
  const unreadBase = useMemo(() => {
    const lastOut: Record<string, number> = {};
    for (const m of msgs) {
      if (m.direcao === "entrada") continue;
      const t = +new Date(m.created_at);
      if (!lastOut[m.numero] || t > lastOut[m.numero]) lastOut[m.numero] = t;
    }
    const counts: Record<string, number> = {};
    for (const m of msgs) {
      if (m.direcao !== "entrada") continue;
      const raw = readMap[m.numero];
      if (raw === CONV_FORCE_UNREAD) {
        // Marcada manualmente como não lida: conta entradas sem resposta (mín. 1)
        if (+new Date(m.created_at) > (lastOut[m.numero] ?? 0)) {
          counts[m.numero] = (counts[m.numero] ?? 0) + 1;
        }
        continue;
      }
      const readAt = raw ? +new Date(raw) : 0;
      const cutoff = Math.max(readAt, lastOut[m.numero] ?? 0);
      if (+new Date(m.created_at) <= cutoff) continue;
      counts[m.numero] = (counts[m.numero] ?? 0) + 1;
    }
    for (const [numero, raw] of Object.entries(readMap)) {
      if (raw === CONV_FORCE_UNREAD && !counts[numero]) counts[numero] = 1;
    }
    // Incluye conversaciones cargadas por paginación en servidor (más allá de los últimos 3000 mensajes)
    for (const card of Object.values(cards)) {
      if (!card?.numero || counts[card.numero]) continue;
      if ((card as any).ultima_direcao !== "entrada" || !card.ultima_em) continue;
      const raw = readMap[card.numero];
      if (raw === CONV_FORCE_UNREAD) {
        counts[card.numero] = 1;
        continue;
      }
      const readAt = raw ? +new Date(raw) : 0;
      const cutoff = Math.max(readAt, lastOut[card.numero] ?? 0);
      if (+new Date(card.ultima_em) > cutoff) {
        counts[card.numero] = 1;
      }
    }
    return counts;
  }, [msgs, readMap, cards]);

  const unread = useMemo(() => {
    if (!active || !unreadBase[active]) return unreadBase;
    const next = { ...unreadBase };
    delete next[active];
    return next;
  }, [unreadBase, active]);

  const [composer, setComposer] = useState("");
  useEffect(() => { setOverrideInstanceId(null); }, [active]);
  const [drawerCard, setDrawerCard] = useState<LeadCard | null>(null);
  const [sending, setSending] = useState(false);
  const [loadingActiveCard, setLoadingActiveCard] = useState(false);
  const [finalizarDialogOpen, setFinalizarDialogOpen] = useState(false);
  const [relatorio, setRelatorio] = useState({ solicitacao: "", resolucao: "", situacao: "pendente" as AtendimentoSituacao, pendenteCom: "", aiSugerido: false });
  const [relatorioLoading, setRelatorioLoading] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia("(min-width: 1024px)").matches) return;
    const saved = localStorage.getItem("conv:showDetails");
    if (saved !== null) setShowDetails(saved === "1");
    // Sevcon (modo operacional): painel de detalhes inicia recolhido por padrão.
    else setShowDetails(!operationalMode);
  }, []);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      try { localStorage.setItem("conv:showDetails", showDetails ? "1" : "0"); } catch {}
    }
  }, [showDetails]);
  // arrastar para baixo (mobile) para fechar o painel de detalhes
  const [sheetDrag, setSheetDrag] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const onSheetPointerDown = (e: React.PointerEvent) => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) return;
    dragStartY.current = e.clientY;
    setSheetDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onSheetPointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    setSheetDrag(Math.max(0, e.clientY - dragStartY.current));
  };
  const onSheetPointerUp = () => {
    if (dragStartY.current === null) return;
    dragStartY.current = null;
    setSheetDragging(false);
    setSheetDrag((d) => {
      if (d > 110) setShowDetails(false);
      return 0;
    });
  };
  const INBOX_MIN = operationalMode ? 380 : 320;
  const INBOX_MAX = 520;
  const [inboxWidth, setInboxWidth] = useState<number>(() => {
    if (typeof window === "undefined") return operationalMode ? 410 : 340;
    const saved = Number(localStorage.getItem("conv:inboxWidth"));
    if (saved && saved >= INBOX_MIN && saved <= INBOX_MAX) return saved;
    return operationalMode ? 410 : 340;
  });
  useEffect(() => {
    try { localStorage.setItem("conv:inboxWidth", String(inboxWidth)); } catch {}
  }, [inboxWidth]);
  const [foldersCollapsed, setFoldersCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try { return localStorage.getItem("conv:foldersCollapsed") === "1"; } catch { return false; }
  });
  const foldersCollapsedRef = useRef(foldersCollapsed);
  useEffect(() => {
    foldersCollapsedRef.current = foldersCollapsed;
    try { localStorage.setItem("conv:foldersCollapsed", foldersCollapsed ? "1" : "0"); } catch {}
  }, [foldersCollapsed]);
  const gridRootRef = useRef<HTMLDivElement>(null);
  const resizingRef = useRef(false);
  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!resizingRef.current || !gridRootRef.current) return;
      const left = gridRootRef.current.getBoundingClientRect().left;
      const filterWidth = window.innerWidth >= 1280 ? (foldersCollapsedRef.current ? 64 : 196) : 0;
      const w = Math.min(INBOX_MAX, Math.max(INBOX_MIN, e.clientX - left - filterWidth));
      setInboxWidth(w);
    }
    function onUp() {
      if (resizingRef.current) {
        resizingRef.current = false;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      }
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, []);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const effectiveReplyTo = useMemo(() => {
    if (!replyTo || !active) return null;
    const isSameChat =
      replyTo.numero === active ||
      (!isGrupo(active) &&
        !isGrupo(replyTo.numero) &&
        Boolean(numeroComparable(replyTo.numero)) &&
        numeroComparable(replyTo.numero) === numeroComparable(active));
    if (!isSameChat) return null;
    if (!replyTo.id.startsWith("tmp-")) return replyTo;
    const replyTs = +new Date(replyTo.created_at);
    const activeComp = isGrupo(active) ? active : numeroComparable(active);
    const resolved = msgs.find(
      (m) =>
        !m.id.startsWith("tmp-") &&
        m.direcao === replyTo.direcao &&
        (m.numero === active || (!isGrupo(m.numero) && activeComp && numeroComparable(m.numero) === activeComp)) &&
        ((m.texto ?? "") === (replyTo.texto ?? "") || (m.midia_tipo && m.midia_tipo === replyTo.midia_tipo)) &&
        Math.abs(+new Date(m.created_at) - replyTs) < 90_000,
    );
    return resolved ?? replyTo;
  }, [replyTo, active, msgs]);
  const [newConvOpen, setNewConvOpen] = useState(false);
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [notifMuted, setNotifMuted] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("conv:muted") === "1";
  });
  useEffect(() => {
    try { localStorage.setItem("conv:muted", notifMuted ? "1" : "0"); } catch {}
  }, [notifMuted]);
  const notifMutedRef = useRef(notifMuted);
  useEffect(() => { notifMutedRef.current = notifMuted; }, [notifMuted]);
  const [encaminharOpen, setEncaminharOpen] = useState(false);
  const [grupos, setGrupos] = useState<{ jid: string; nome: string | null; foto_url: string | null; participantes: number | null; ultima_em: string | null; instance_id?: string | null; instance_ids?: string[] }[]>([]);
  const wppStatus = useWhatsappStatus(30000); // Frequência aumentada para 30s
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!companyId) return;
    let activeSub = true;
    void load(companyId);
    const ch = supabase
      .channel(`tenant:${companyId}:inbox`)
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "agent_config", filter: `company_id=eq.${companyId}` },
        (payload) => {
          if (payload.new?.tipo === "qualificacao") {
            setAgentConfig({
              avatar_traits: payload.new.avatar_traits,
              avatar_url: payload.new.avatar_url,
              nome_agente: payload.new.nome_agente,
            });
          }
        },
      )
      .on("postgres_changes",
        { event: "*", schema: "public", table: "whatsapp_instances", filter: `company_id=eq.${companyId}` },
        () => {
          void loadInstancesForCompany(companyId);
        },
      )
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "mensagens", filter: `company_id=eq.${companyId}` },
        (payload) => {
          const m = payload.new as Msg;
          setMsgs((p) => {
            // dedupe (evita duplicar o otimista quando o realtime chegar)
            if (p.some((x) => x.id === m.id)) return p;
            
            // Remove otimistas correspondentes (texto ou mídia) e libera blob: URLs
            const filtered = p.filter((x) => {
              if (!x.id.startsWith("tmp-")) return true;
              if (x.numero !== m.numero || x.direcao !== m.direcao) return true;
              const drop =
                (x.texto && m.texto && x.texto === m.texto) ||
                (x.midia_tipo && m.midia_tipo && x.midia_tipo === m.midia_tipo) ||
                (!x.texto && !m.texto) ||
                true;
              if (drop && x.midia_url?.startsWith("blob:")) {
                try { URL.revokeObjectURL(x.midia_url); } catch {}
              }
              return !drop;
            });
            
            // Adiciona a nova mensagem e re-ordena por created_at descendente para garantir o topo
            const updated = [m, ...filtered];
            return updated.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
          });
          if (m.direcao === "entrada" && m.numero !== activeRef.current) {
            try {
              if (
                !notifMutedRef.current &&
                !shouldMuteGroupNotification(companyId, m.numero) &&
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted" &&
                document.visibilityState !== "visible"
              ) {
                new Notification(m.contato_nome ?? m.numero, { body: m.texto?.slice(0, 140) ?? "Nova mensagem", tag: m.numero });
              }
            } catch {}
          }
        },
      )
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "mensagens", filter: `company_id=eq.${companyId}` },
        (payload) => {
          const m = payload.new as Msg;
          setMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        },
      )
      .on("postgres_changes",
        { event: "*", schema: "public", table: "contact_pause", filter: `company_id=eq.${companyId}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            const oldNum = (payload.old as any)?.numero;
            if (!oldNum) { void loadPauses(companyId); return; }
            const comp = numeroComparable(oldNum);
            setPauses((prev) => {
              const next = { ...prev };
              delete next[oldNum];
              if (comp) delete next[comp];
              return next;
            });
            return;
          }
          const row = payload.new as any;
          if (!row?.numero) { void loadPauses(companyId); return; }
          const comp = numeroComparable(row.numero);
          setPauses((prev) => ({
            ...prev,
            [row.numero]: !!row.pausado,
            ...(comp ? { [comp]: !!row.pausado } : {}),
          }));
        },
      )
      .on("postgres_changes",
        { event: "*", schema: "public", table: "crm_cards", filter: `company_id=eq.${companyId}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            const oldId = (payload.old as any)?.id;
            const oldNum = (payload.old as any)?.numero;
            setCards((prev) => {
              const next = { ...prev };
              if (oldNum && next[oldNum]) delete next[oldNum];
              else if (oldId) {
                for (const [k, v] of Object.entries(next)) {
                  if (v.id === oldId) delete next[k];
                }
              }
              return next;
            });
            return;
          }
          const row = payload.new as LeadCard | undefined;
          if (!row?.numero) { void loadCards(companyId); return; }
          setCards((prev) => ({
            ...prev,
            [row.numero]: { ...(prev[row.numero] ?? {}), ...row },
          }));
        },
      )
      .subscribe();


    // Polling de fallback (caso realtime falhe / esteja atrasado) - intervalo otimizado para evitar saturação de CPU/rede
    const poll = setInterval(() => {
      if (!activeSub) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void refreshRecent(companyId);
    }, 25000);

    return () => { activeSub = false; supabase.removeChannel(ch); clearInterval(poll); };
  }, [companyId]);

  const checkedMissingCardsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    checkedMissingCardsRef.current.clear();
    loadedThreads.current.clear();
  }, [companyId]);

  // Busca sob demanda do card CRM caso o chat ativo ainda não esteja no cache em memória
  useEffect(() => {
    if (!active || !companyId || isGrupo(active)) {
      setLoadingActiveCard(false);
      return;
    }
    const comp = numeroComparable(active);
    const hasLoadedCard = Boolean(
      cards[active]?.id ||
      (comp && Object.values(cards).some((c) => c.id && numeroComparable(c.numero) === comp)),
    );
    if (hasLoadedCard) {
      setLoadingActiveCard(false);
      return;
    }

    const checkKey = `${companyId}:${comp || active}`;
    if (checkedMissingCardsRef.current.has(checkKey)) {
      setLoadingActiveCard(false);
      return;
    }
    checkedMissingCardsRef.current.add(checkKey);

    let cancelled = false;
    setLoadingActiveCard(true);
    void (async () => {
      try {
        const candidates = Array.from(new Set([active, comp, comp ? `+${comp}` : ""].filter(Boolean)));
        let { data } = await supabase
          .from("crm_cards")
          .select(CARD_COLS)
          .eq("company_id", companyId)
          .in("numero", candidates)
          .limit(1);

        if ((!data || data.length === 0) && comp && comp.length >= 8) {
          const res = await supabase
            .from("crm_cards")
            .select(CARD_COLS)
            .eq("company_id", companyId)
            .ilike("numero", `%${comp.slice(-8)}`)
            .limit(10);
          data = (res.data ?? []).filter((r: any) => numeroComparable(r.numero) === comp).slice(0, 1);
        }

        if (!cancelled && data?.[0]) {
          const row = data[0] as unknown as LeadCard;
          setCards((prev) => ({ ...prev, [row.numero]: { ...(prev[row.numero] ?? {}), ...row } }));
        }
      } finally {
        if (!cancelled) setLoadingActiveCard(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, companyId]);


  useEffect(() => {
    if (active) markRead(active);
    setReplyTo(null);
    setInChatSearchOpen(false);
    setInChatQuery("");
    // Busca foto de perfil do WhatsApp se ainda não temos (evita repetição se o contato não tiver foto)
    if (active && !cards[active]?.foto_url && !checkedProfilePicsRef.current.has(active)) {
      checkedProfilePicsRef.current.add(active);
      void (async () => {
        try {
          const { ensureSession } = await import("@/lib/ensure-session");
          await ensureSession();
          const r = await fetchProfilePicFn({ data: { numero: active } });
          if (r?.url) {
            setCards((p) => ({ ...p, [active]: { ...(p[active] ?? {} as any), foto_url: r.url } }));
          }
        } catch {}
      })();
    }
  }, [active]);

  useEffect(() => {
    const el = threadRef.current;
    if (!active || !el) return;

    // Stop following late media loads as soon as the reader moves through history.
    let followOpening = true;
    const stopFollowing = () => {
      followOpening = false;
    };
    const scrollToBottom = () => {
      if (followOpening) el.scrollTop = el.scrollHeight;
    };
    el.addEventListener("touchmove", stopFollowing, { passive: true });
    el.addEventListener("wheel", stopFollowing, { passive: true });
    const frame = requestAnimationFrame(scrollToBottom);
    const timers = [60, 200, 500, 900].map((delay) => window.setTimeout(scrollToBottom, delay));
    const media = el.querySelectorAll("img, video, audio");
    media.forEach((item) => {
      item.addEventListener("load", scrollToBottom, { once: true });
      item.addEventListener("loadedmetadata", scrollToBottom, { once: true });
    });

    // Keep the last message above the keyboard only if it was already visible.
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const wasAtBottom = el.scrollHeight - el.scrollTop - height <= 4;
      if (
        el.clientHeight < height &&
        wasAtBottom &&
        (window.matchMedia("(max-width: 1023.98px)").matches || el.closest("[data-inbox-resized]"))
      ) {
        el.scrollTop = el.scrollHeight;
      }
      height = el.clientHeight;
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.removeEventListener("touchmove", stopFollowing);
      el.removeEventListener("wheel", stopFollowing);
      cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      media.forEach((item) => {
        item.removeEventListener("load", scrollToBottom);
        item.removeEventListener("loadedmetadata", scrollToBottom);
      });
    };
  }, [active]);

  // Histórico progressivo do chat ativo (50 mensagens recentes + scroll inverso)
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState<Record<string, boolean>>({});
  const loadedThreads = useRef<Set<string>>(new Set());

  const loadThreadForContact = useCallback(async (numero: string, force = false) => {
    if (!numero) return;
    const cid = companyIdRef.current;
    if (!force && loadedThreads.current.has(numero)) return;
    loadedThreads.current.add(numero);
    try {
      const resp = await fetchMessagesForContactFn({ data: { numero, limit: 50 } });
      if (companyIdRef.current !== cid) return;
      if (resp?.messages && resp.messages.length > 0) {
        setMsgs((prev) => {
          const byId = new Map<string, Msg>();
          for (const m of prev) byId.set(m.id, m);
          for (const m of resp.messages as Msg[]) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
        });
      }
      setHasMoreOlder((prev) => ({ ...prev, [numero]: !!resp?.hasMore }));
    } catch (err) {
      loadedThreads.current.delete(numero);
      console.warn("[loadThreadForContact] Error:", err);
    }
  }, [fetchMessagesForContactFn]);

  useEffect(() => {
    if (active) {
      void loadThreadForContact(active);
    }
  }, [active, loadThreadForContact]);

  const loadOlderMessages = useCallback(async () => {
    if (!active || loadingOlder || !hasMoreOlder[active]) return;
    const activeComp = isGrupo(active) ? active : numeroComparable(active);
    const contactMsgs = msgs
      .filter((m) => m.numero === active || (!isGrupo(m.numero) && activeComp && numeroComparable(m.numero) === activeComp))
      .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
    if (!contactMsgs.length) return;
    const oldest = contactMsgs[0];
    if (!oldest?.created_at) return;

    const targetNumero = active;
    const cid = companyIdRef.current;
    setLoadingOlder(true);
    const container = threadRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;

    try {
      const resp = await fetchMessagesForContactFn({
        data: { numero: targetNumero, limit: 50, before: oldest.created_at },
      });
      if (companyIdRef.current !== cid) return;
      if (resp?.messages && resp.messages.length > 0) {
        setMsgs((prev) => {
          const byId = new Map<string, Msg>();
          for (const m of prev) byId.set(m.id, m);
          for (const m of resp.messages as Msg[]) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
        });
        setHasMoreOlder((prev) => ({ ...prev, [targetNumero]: !!resp.hasMore }));

        requestAnimationFrame(() => {
          if (container && activeRef.current === targetNumero && companyIdRef.current === cid) {
            const newScrollHeight = container.scrollHeight;
            container.scrollTop = newScrollHeight - prevScrollHeight;
          }
        });
      } else {
        setHasMoreOlder((prev) => ({ ...prev, [targetNumero]: false }));
      }
    } catch (err) {
      console.warn("[loadOlderMessages] Error:", err);
    } finally {
      setLoadingOlder(false);
    }
  }, [active, loadingOlder, hasMoreOlder, msgs, fetchMessagesForContactFn]);





  useEffect(() => {
    try { localStorage.setItem("conv:filter", filter); } catch {}
  }, [filter]);

  const reloadQuickReplies = useCallback(async () => {
    try { setQuickReplies(await fetchQuickReplies()); } catch {}
  }, [fetchQuickReplies]);

  useEffect(() => {
    void (async () => {
      try { setTemplates(await fetchTemplates()); } catch {}
      try { setQuickReplies(await fetchQuickReplies()); } catch {}
    })();
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && active && !e.defaultPrevented) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) return;
        setActive(null);
        (document.activeElement as HTMLElement | null)?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // Hide mobile bottom nav while a chat is open on mobile/tablet
  useEffect(() => {
    const apply = () => {
      const isMobileTablet = window.matchMedia("(max-width: 1023.98px)").matches;
      document.body.classList.toggle("chat-immersive", !!active && isMobileTablet);
    };
    apply();
    window.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      document.body.classList.remove("chat-immersive");
    };
  }, [active]);

  async function loadPauses(cid: string) {
    const { fetchPausedContactMap } = await import("@/lib/contact-pause-client");
    const map = await fetchPausedContactMap(cid, numeroComparable);
    setPauses(map);
    setPausesLoaded(true);
  }

  // PostgREST limita 1000 linhas por request. Buscamos em páginas para manter
  // TODO o histórico da conta disponível (sem cortar conversas antigas).
  const MSG_COLS =
    "id,numero,contato_nome,direcao,autor,texto,created_at,user_id,remetente_nome,midia_url,midia_tipo,midia_mime,midia_nome,reacao,editado_em,deletado_em,whatsapp_message_id,reply_to_id,status_envio,provider,instance_id";

  const CARD_COLS =
    "id,company_id,numero,nome,foto_url,owner_id,pipeline_id,stage_id,canal_chat,department_id,transfer_para_user_id,transfer_de_user_id,transfer_status,tags,valor,email,campos_extras,ctwa_clid,fbclid,gclid,utm_source,utm_medium,utm_campaign,utm_content,utm_term,origem,referrer,first_page,status,ultima_em,ultima_direcao,ultima_mensagem,created_at";

  // Paginação por cursor (keyset): OFFSET profundo fazia o banco reler tudo a
  // cada página e era a principal causa da lentidão ao abrir Conversas.
  async function fetchAllMensagens(cid: string, max = 3000) {
    const PAGE = 1000;
    const all: any[] = [];
    let cursor: string | null = null;
    while (all.length < max) {
      let q = supabase
        .from("mensagens").select(MSG_COLS).eq("company_id", cid)
        .order("created_at", { ascending: false })
        .limit(Math.min(PAGE, max - all.length));
      if (cursor) q = q.lt("created_at", cursor);
      const { data, error } = await q;
      if (error || !data || data.length === 0) break;
      all.push(...data);
      cursor = (data[data.length - 1] as any).created_at;
      if (data.length < PAGE) break;
    }
    return all;
  }



  async function fetchCardsPage(cid: string, from: number, to: number) {
    const { data } = await supabase
      .from("crm_cards")
      .select(CARD_COLS)
      .eq("company_id", cid)
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .range(from, to);
    return (data ?? []) as unknown as LeadCard[];
  }

  async function loadCards(cid: string) {
    const firstBatch = await fetchCardsPage(cid, 0, 299);
    if (firstBatch.length > 0) {
      setCards((prev) => {
        const map: Record<string, LeadCard> = { ...prev };
        firstBatch.forEach((r) => { map[r.numero] = r; });
        return map;
      });
    }
  }

  /**
   * Atualização leve dos dados do lead (cards e pausas de IA)
   * sem recarregar o histórico de mensagens nem causar flickering no chat ativo.
   */
  async function refreshLeadData(cid: string) {
    await Promise.all([
      loadCards(cid),
      loadPauses(cid),
    ]);
  }

  async function load(cid: string) {
    // Tags (cards/etapas/pausas) precisam chegar JUNTO com a primeira pintura
    // da lista — por isso disparam em paralelo com o recorte rápido, ordenando
    // os cards pelas conversas mais recentes (top 1000).
    const { fetchPausedContactMap } = await import("@/lib/contact-pause-client");
    const metaPromise = Promise.all([
      fetchCardsPage(cid, 0, 299),
      supabase.from("crm_stage").select("id,nome,cor,ordem,tipo,modo_atendimento,pipeline_id").eq("company_id", cid).order("ordem", { ascending: true }),
      fetchPausedContactMap(cid, numeroComparable),
      supabase.from("company_user").select("user_id").eq("company_id", cid).eq("ativo", true),
      supabase.from("agent_config").select("company_id, avatar_traits, avatar_url, nome_agente").eq("company_id", cid).eq("tipo", "qualificacao"),
      supabase.from("crm_pipeline").select("id,nome,tipo,ordem").eq("company_id", cid).order("ordem", { ascending: true }),
    ]);

    const [quick, [c, { data: st }, pmap, { data: cu }, { data: agents }, { data: pips }]] = await Promise.all([
      fetchAllMensagens(cid, 300).catch(() => [] as any[]),
      metaPromise,
    ]);
    if (companyIdRef.current !== cid) return;

    setCards((prev) => {
      const map: Record<string, LeadCard> = { ...prev };
      (c ?? []).forEach((r) => { map[r.numero] = r; });
      return map;
    });
    setStages((st ?? []) as any);
    if (pips) setPipelines(pips as any);
    setPauses(pmap);
    setPausesLoaded(true);
    if (quick?.length) setMsgs(quick as Msg[]);
    if (agents?.[0]) setAgentConfig({ avatar_traits: agents[0].avatar_traits, avatar_url: agents[0].avatar_url || undefined, nome_agente: agents[0].nome_agente });

    const ids = ((cu ?? []) as any[]).map((r) => r.user_id).filter(Boolean);
    let perfis: any[] = [];
    if (ids.length) {
      const { data: pf } = await supabase.from("team_profiles" as any).select("user_id,nome").in("user_id", ids);
      perfis = pf ?? [];
      const missingIds = ids.filter((uid: string) => !perfis.find((x) => x.user_id === uid)?.nome);
      if (missingIds.length) {
        const { data: fullPf } = await supabase.from("profiles").select("user_id,nome,email").in("user_id", missingIds);
        if (fullPf?.length) {
          for (const fp of fullPf as any[]) {
            const idx = perfis.findIndex((x) => x.user_id === fp.user_id);
            if (idx >= 0) perfis[idx] = { ...perfis[idx], ...fp };
            else perfis.push(fp);
          }
        }
      }
    }
    setMembers(ids.map((uid: string) => {
      const p = perfis.find((x) => x.user_id === uid);
      const fallbackEmail = p?.email ?? (uid === userId ? ctx.user.email ?? null : null);
      const cleanName = String(p?.nome ?? "").trim() || (fallbackEmail ? String(fallbackEmail).split("@")[0] : null);
      return { user_id: uid, nome: cleanName, email: fallbackEmail };
    }));

    if (companyIdRef.current !== cid) return;
    // Histórico recente entra em segundo plano, sem varrer 10.000 cards em memória.
    const m = await fetchAllMensagens(cid);
    if (companyIdRef.current !== cid) return;
    if (m?.length) {
      setMsgs((prev) => {
        const byId = new Map<string, Msg>();
        for (const item of prev) byId.set(item.id, item);
        for (const item of m as Msg[]) {
          if (!byId.has(item.id)) byId.set(item.id, item);
        }
        return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      });
    }

  }


  async function runAction(numero: string, action: any) {
    try {
      await chatActionFn({ data: { numero, action } });
      toast.success("Ação concluída com sucesso");
      if (action === "excluir" || action === "excluir_local") {
        setMsgs(prev => prev.filter(m => m.numero !== numero));
        if (active === numero) setActive(null);
      }
    } catch (e: any) {
      toast.error(e.message || "Erro ao executar ação");
    }
  }

  async function refreshRecent(cid: string) {
    const [{ data }, { data: cds }] = await Promise.all([
      supabase
        .from("mensagens").select(MSG_COLS).eq("company_id", cid)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("crm_cards").select(CARD_COLS).eq("company_id", cid).order("ultima_em", { ascending: false, nullsFirst: false }).limit(400),
    ]);
    if (companyIdRef.current !== cid) return;

    if (cds && cds.length > 0) {
      // MERGE inteligente: só altera o estado se houver alguma modificação real nos dados
      setCards((prev) => {
        let changed = false;
        for (const r of cds as any[]) {
          const old = prev[r.numero];
          if (
            !old ||
            old.ultima_em !== r.ultima_em ||
            old.stage_id !== r.stage_id ||
            old.nome !== r.nome ||
            old.owner_id !== r.owner_id ||
            old.transfer_status !== r.transfer_status ||
            old.transfer_para_user_id !== r.transfer_para_user_id
          ) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
        const map: Record<string, LeadCard> = { ...prev };
        (cds as any[]).forEach((r: any) => {
          if (takingChatRef.current.has(r.numero)) return;
          map[r.numero] = r;
        });
        return map;
      });
    }
    if (!data) return;
    setMsgs((prev) => {
      const prevIds = new Set(prev.map((m) => m.id));
      const hasNew = (data as unknown as Msg[]).some((m) => !prevIds.has(m.id));
      const hasTmp = prev.some((m) => m.id.startsWith("tmp-"));
      if (!hasNew && !hasTmp) return prev; // Sem novas mensagens: preserva a referência original e pula re-renders

      const prevById = new Map<string, Msg>();
      for (const m of prev) prevById.set(m.id, m);

      const byId = new Map<string, Msg>();
      // mantém otimistas (tmp-)
      for (const m of prev) if (m.id.startsWith("tmp-")) byId.set(m.id, m);
      for (const m of data as unknown as Msg[]) {
        const existing = prevById.get(m.id);
        byId.set(
          m.id,
          existing?.raw_payload && !(m as any).raw_payload
            ? { ...m, raw_payload: existing.raw_payload }
            : m,
        );
      }
      // remove otimistas que já tem versão real
      for (const m of data as unknown as Msg[]) {
        for (const [k, v] of byId) {
          if (k.startsWith("tmp-") && v.numero === m.numero && v.direcao === m.direcao) {
            if (
              (v.texto && m.texto && v.texto === m.texto) ||
              (v.midia_tipo && m.midia_tipo && v.midia_tipo === m.midia_tipo) ||
              (!v.texto && !m.texto)
            ) {
              if (v.midia_url?.startsWith("blob:")) {
                try { URL.revokeObjectURL(v.midia_url); } catch {}
              }
              byId.delete(k);
            }
          }
        }
      }
      // mescla com o resto que não estava nos recentes
      for (const m of prev) if (!m.id.startsWith("tmp-") && !byId.has(m.id)) byId.set(m.id, m);
      return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    });
    // atualiza unread para mensagens de entrada em conversas não ativas
    for (const m of data as unknown as Msg[]) {
      if (m.direcao === "entrada" && m.numero !== active) {
        // noop; unread já é somado por realtime; polling não incrementa para não duplicar
      }
    }
  }


  const conversationIndex = useMemo(() => {
    const map = new Map<string, {
      numero: string;
      nome: string | null;
      last: Msg;
      fallbackMsgs: Msg[];
      lastNonFailedInstanceId: string | null;
      lastNonFailedInstanceAt: number;
    }>();
    const cardByComparableNumber = new Map<string, LeadCard>();
    for (const card of Object.values(cards)) {
      const key = numeroComparable(card.numero);
      if (key) cardByComparableNumber.set(key, card);
    }
    for (const m of msgs) {
      const cur = map.get(m.numero);
      const ts = +new Date(m.created_at);
      const fallbackMsgs = cur ? cur.fallbackMsgs : [];
      if (m.status_envio !== "falha") {
        fallbackMsgs.push(m);
      }
      const updatesInst =
        m.status_envio !== "falha" &&
        Boolean(m.instance_id) &&
        (!cur || ts >= cur.lastNonFailedInstanceAt);
      const nextInstId = updatesInst ? (m.instance_id ?? null) : (cur?.lastNonFailedInstanceId ?? null);
      const nextInstAt = updatesInst ? ts : (cur?.lastNonFailedInstanceAt ?? -1);

      // sempre mantém a mensagem mais recente como "last" (independe da ordem do array)
      if (!cur || ts > +new Date(cur.last.created_at)) {
        // O nome salvo no cadastro (inclusive pela planilha) prevalece sobre o
        // nome público recebido do WhatsApp.
        const grupo = isGrupo(m.numero) ? grupos.find((g) => g.jid === m.numero) : null;
        const savedCard = cards[m.numero] ?? cardByComparableNumber.get(numeroComparable(m.numero));
        map.set(m.numero, {
          numero: m.numero,
          nome: grupo?.nome ?? savedCard?.nome ?? m.contato_nome ?? cur?.nome ?? null,
          last: m,
          fallbackMsgs,
          lastNonFailedInstanceId: nextInstId,
          lastNonFailedInstanceAt: nextInstAt,
        });
      } else if (updatesInst) {
        cur.lastNonFailedInstanceId = nextInstId;
        cur.lastNonFailedInstanceAt = nextInstAt;
      }
    }
    // Inclui contatos de crm_cards que possuem histórico de mensagens (ultima_em)
    for (const card of Object.values(cards)) {
      if (!card.numero || map.has(card.numero) || !card.ultima_em) continue;
      map.set(card.numero, {
        numero: card.numero,
        nome: card.nome ?? card.numero,
        fallbackMsgs: [],
        lastNonFailedInstanceId: null,
        lastNonFailedInstanceAt: -1,
        last: {
          id: `card-${card.id}`,
          numero: card.numero,
          contato_nome: card.nome,
          direcao: (card as any).ultima_direcao || "entrada",
          autor: (card as any).ultima_direcao === "saida" ? "humano" : "contato",
          texto: (card as any).ultima_mensagem || "",
          created_at: card.ultima_em,
        } as Msg,
      });
    }
    // Grupos sem histórico local ainda aparecem na aba Grupos.
    if (filter === "grupos") {
      for (const g of grupos) {
        if (map.has(g.jid)) continue;
        map.set(g.jid, {
          numero: g.jid,
          nome: g.nome,
          fallbackMsgs: [],
          lastNonFailedInstanceId: null,
          lastNonFailedInstanceAt: -1,
          last: {
            id: `grupo-${g.jid}`,
            numero: g.jid,
            contato_nome: g.nome,
            direcao: "entrada",
            autor: "contato",
            texto: "",
            created_at: g.ultima_em ?? new Date(0).toISOString(),
          } as Msg,
        });
      }
    }

    return Array.from(map.values());
  }, [msgs, cards, grupos, filter]);

  const conversations = useMemo(() => {
    let list = conversationIndex;
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((c) => (c.nome ?? "").toLowerCase().includes(q) || c.numero.includes(q));
    }
    list = list.filter((c) => {
      const card = cards[c.numero];

      // Grupos ficam numa aba própria e são liberados para toda a equipe (ocultos ficam restritos a Conexões).
      if (isGrupo(c.numero)) {
        if (filter !== "grupos") return false;
        return !groupPrefs.groups[c.numero]?.hidden;
      }
      if (filter === "grupos") return false;

      // Visibilidade baseada na permissão 'conversas.view_all':
      // - Com 'conversas.view_all': vê todas em "Todas", apenas as suas em "Minhas", livres em "Sem responsável".
      // - Sem 'conversas.view_all': vê suas próprias + livres (sem responsável) fora do modo operacional para poder assumir.
      const convitePraMim =
        (card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId;
      if (restrictChatsToMine && !convitePraMim) {
        const ownerId = (card as any)?.owner_id;
        // No modo operacional o atendente sem 'view_all' só enxerga o que foi designado a ele.
        if (operationalMode ? ownerId !== userId : ownerId && ownerId !== userId) return false;
        // Se o atendente pertence a setores, não vê conversas de outros setores.
        const dep = (card as any)?.department_id as string | null | undefined;
        if (mySectorIds.length && dep && !mySectorIds.includes(dep)) return false;
      }

      if (sectorFilter && (card as any)?.department_id !== sectorFilter) return false;
      if (agentFilter && card?.owner_id !== agentFilter) return false;
      if (channelFilter) {
        const canal = getChannel(card, c.last, c.fallbackMsgs);
        if (canal !== channelFilter) return false;
      }

      if (pipelineFilter) {
        const cardPipelineId = card?.pipeline_id ?? (card?.stage_id ? stages.find((s) => s.id === card.stage_id)?.pipeline_id : null);
        if (cardPipelineId !== pipelineFilter) return false;
      }

      if (stageFilter) {
        if (stageFilter === "_none") {
          if (card?.stage_id) return false;
        } else {
          if (card?.stage_id !== stageFilter) return false;
        }
      }


      const iaAtiva = !(pauses[c.numero] ?? false);
      const tipo = card?.stage_id ? stages.find((s) => s.id === card.stage_id)?.tipo : null;
      const resolvida = tipo === "ganho" || tipo === "perda";
      switch (filter) {
        case "nao_lidas": return (unread[c.numero] ?? 0) > 0 || (card as any)?.ultima_direcao === "entrada";
        case "minhas": return card?.owner_id === userId || ((card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId);
        case "equipe": return Boolean(card?.owner_id && card.owner_id !== userId);
        case "sem_responsavel": return !card?.owner_id;
        case "ia_ativa": return iaAtiva && !resolvida;
        case "resolvidas": return resolvida;
        default: return true;
      }
    });
    // ordena SEMPRE pela última mensagem (mais recente no topo)
    return list.sort((a, b) => +new Date(b.last.created_at) - +new Date(a.last.created_at));
  }, [
    conversationIndex,
    search,
    filter,
    sectorFilter,
    agentFilter,
    channelFilter,
    pipelineFilter,
    stageFilter,
    mySectorIds,
    unread,
    cards,
    pauses,
    stages,
    userId,
    groupPrefs.groups,
    operationalMode,
    restrictChatsToMine,
  ]);

  const feedLimit = search ? searchLimit : conversationFeedLimit;
  const visibleConversations = conversations.slice(0, feedLimit);

  // Carga inicial paginada desde Postgres al cambiar de filtro (incluyendo "Esperando Respuesta" histórica)
  useEffect(() => {
    if (!companyId || search || filter === "grupos") return;
    let cancelled = false;
    setConversationFeedLimit(50);
    setInboxCursor(null);
    setInboxHasMore(false);
    loadingMoreInboxRef.current = false;

    void fetchInboxCardsPageFn({
      data: {
        filter,
        agentFilter,
        sectorFilter,
        channelFilter,
        pipelineFilter,
        stageFilter,
        offset: 0,
        limit: 50,
      },
    })
      .then((res: any) => {
        if (cancelled) return;
        const pageCards = (res?.cards ?? []) as LeadCard[];
        if (pageCards.length > 0) {
          setCards((prev) => {
            const next = { ...prev };
            for (const c of pageCards) {
              next[c.numero] = { ...(next[c.numero] ?? {}), ...c };
            }
            return next;
          });
        }
        setInboxCursor(res?.nextCursor ?? null);
        setInboxHasMore(Boolean(res?.hasMore && res?.nextCursor));
        if (typeof res?.totalWaiting === "number") {
          setServerWaitingCount(res.totalWaiting);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    companyId,
    search,
    filter,
    agentFilter,
    sectorFilter,
    channelFilter,
    pipelineFilter,
    stageFilter,
    fetchInboxCardsPageFn,
  ]);

  const loadMoreInboxConversations = useCallback(async () => {
    if (search) {
      setSearchLimit((prev) => prev + 50);
      return;
    }
    // 1. Si todavía hay conversaciones en memoria sin mostrar, revela 50 al instante
    if (conversations.length > visibleConversations.length) {
      setConversationFeedLimit((prev) => prev + 50);
      if (conversations.length - visibleConversations.length > 60) return;
    }
    // 2. Traer siguiente página desde Postgres si aún hay más en el servidor
    if (!companyId || filter === "grupos" || !inboxHasMore || !inboxCursor || loadingMoreInboxRef.current) return;
    loadingMoreInboxRef.current = true;
    setLoadingMoreInbox(true);
    try {
      const res: any = await fetchInboxCardsPageFn({
        data: {
          filter,
          agentFilter,
          sectorFilter,
          channelFilter,
          pipelineFilter,
          stageFilter,
          beforeUltimaEm: inboxCursor.beforeUltimaEm,
          beforeId: inboxCursor.beforeId,
          limit: 50,
        },
      });
      const pageCards = (res?.cards ?? []) as LeadCard[];
      if (pageCards.length > 0) {
        setCards((prev) => {
          const next = { ...prev };
          for (const c of pageCards) {
            next[c.numero] = { ...(next[c.numero] ?? {}), ...c };
          }
          return next;
        });
        setConversationFeedLimit((prev) => prev + 50);
      }
      setInboxCursor(res?.nextCursor ?? null);
      setInboxHasMore(Boolean(res?.hasMore && res?.nextCursor) && pageCards.length > 0);
    } catch {
      // silent
    } finally {
      loadingMoreInboxRef.current = false;
      setLoadingMoreInbox(false);
    }
  }, [
    search,
    conversations.length,
    visibleConversations.length,
    companyId,
    filter,
    agentFilter,
    sectorFilter,
    channelFilter,
    pipelineFilter,
    stageFilter,
    inboxHasMore,
    inboxCursor,
    fetchInboxCardsPageFn,
  ]);

  useEffect(() => {
    if (search) return;
    const hasMoreLocal = conversations.length > visibleConversations.length;
    if (!hasMoreLocal && !inboxHasMore) return;
    const el = inboxMoreSentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreInboxConversations();
        }
      },
      { rootMargin: "240px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [search, conversations.length, visibleConversations.length, inboxHasMore, loadMoreInboxConversations]);


  const thread = useMemo(() => {
    if (!active) return [];
    const activeComp = isGrupo(active) ? active : numeroComparable(active);
    return [...msgs]
      .filter((m) => m.numero === active || (!isGrupo(m.numero) && activeComp && numeroComparable(m.numero) === activeComp))
      .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  }, [msgs, active]);

  const lastThreadHeadRef = useRef<{ active: string | null; msgId: string | null }>({ active: null, msgId: null });
  const newestActiveMsg = thread.length > 0 ? thread[thread.length - 1] : null;
  useEffect(() => {
    if (!active) {
      lastThreadHeadRef.current = { active: null, msgId: null };
      return;
    }
    const newestId = newestActiveMsg?.id ?? null;
    const prev = lastThreadHeadRef.current;
    lastThreadHeadRef.current = { active, msgId: newestId };
    if (prev.active !== active) return; // Troca de chat já rola via effect de [active]
    if (!newestId || newestId === prev.msgId) return;
    const el = threadRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 260;
    if (newestActiveMsg?.direcao === "saida" || nearBottom) {
      requestAnimationFrame(() => {
        if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
      });
    }
  }, [active, newestActiveMsg?.id, newestActiveMsg?.direcao]);

  // ---- Presença em vivo por chat (100% efêmera, apenas conversa aberta) ----
  const [chatViewers, setChatViewers] = useState<Array<{ user_id: string; name: string; typing?: boolean }>>([]);
  const presenceChRef = useRef<any>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setChatViewers([]);
    if (!companyId || !active || !userId) return;
    const ch = supabase.channel(`presence:chat:${companyId}:${active}`, {
      config: { presence: { key: userId } },
    });
    presenceChRef.current = ch;
    const syncViewers = () => {
      const state = ch.presenceState() as Record<string, Array<{ user_id?: string; name?: string; typing?: boolean }>>;
      const list: Array<{ user_id: string; name: string; typing?: boolean }> = [];
      for (const [key, metas] of Object.entries(state)) {
        if (key === userId) continue;
        const m = metas?.[0];
        if (m) list.push({ user_id: m.user_id || key, name: m.name || t("chat.agentFallback", "Agente"), typing: Boolean(m.typing) });
      }
      setChatViewers(list);
    };
    ch.on("presence", { event: "sync" }, syncViewers)
      .on("presence", { event: "join" }, syncViewers)
      .on("presence", { event: "leave" }, syncViewers)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await ch.track({ user_id: userId, name: currentUserName || t("chat.agentFallback", "Agente"), typing: false });
        }
      });
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      presenceChRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [companyId, active, userId, currentUserName]);

  const signalComposerTyping = useCallback((isTyping: boolean) => {
    const ch = presenceChRef.current;
    if (!ch || !userId) return;
    void ch.track({ user_id: userId, name: currentUserName || t("chat.agentFallback", "Agente"), typing: isTyping });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (isTyping) {
      typingTimeoutRef.current = setTimeout(() => {
        void ch.track({ user_id: userId, name: currentUserName || t("chat.agentFallback", "Agente"), typing: false });
      }, 3000);
    }
  }, [userId, currentUserName]);

  // ---- Notas internas aisladas (chat_internal_notes) ----
  const [internalNotes, setInternalNotes] = useState<ChatInternalNote[]>([]);

  useEffect(() => {
    setInternalNotes([]);
    if (!companyId || !active) return;
    let cancelled = false;
    void listChatInternalNotes({ data: { numero: active } })
      .then((rows) => {
        if (!cancelled) setInternalNotes(rows || []);
      })
      .catch(() => {});
    const ch = supabase
      .channel(`internal-notes:${companyId}:${active}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_internal_notes", filter: `company_id=eq.${companyId}` },
        (payload: any) => {
          const row = payload?.new as ChatInternalNote | undefined;
          if (!row || row.numero !== active) return;
          setInternalNotes((prev) => (prev.some((n) => n.id === row.id) ? prev : [...prev, row]));
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "chat_internal_notes", filter: `company_id=eq.${companyId}` },
        (payload: any) => {
          const oldId = payload?.old?.id as string | undefined;
          if (!oldId) return;
          setInternalNotes((prev) => prev.filter((n) => n.id !== oldId));
        }
      )
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(ch);
    };
  }, [companyId, active]);

  const handleSendInternalNote = useCallback(async (body: string, mentionedUserIds: string[]) => {
    if (!companyId || !active || !userId) return;
    const created = await createChatInternalNote({
      data: {
        numero: active,
        body,
        mentionedUserIds,
      },
    });
    if (created) {
      setInternalNotes((prev) => (prev.some((n) => n.id === created.id) ? prev : [...prev, created]));
    }
  }, [companyId, active, userId, currentUserName]);

  const handleDeleteInternalNote = useCallback(async (noteId: string) => {
    if (!companyId || !userId) return;
    await deleteChatInternalNote({ data: { noteId } });
    setInternalNotes((prev) => prev.filter((n) => n.id !== noteId));
  }, [companyId, userId]);

  const timelineItems = useMemo(() => {
    const items: Array<
      | { kind: "msg"; ts: number; msg: Msg; msgIdx: number }
      | { kind: "note"; ts: number; note: ChatInternalNote }
    > = thread.map((msg, msgIdx) => ({
      kind: "msg" as const,
      ts: new Date(msg.created_at).getTime() || 0,
      msg,
      msgIdx,
    }));
    for (const note of internalNotes) {
      items.push({
        kind: "note" as const,
        ts: new Date(note.created_at).getTime() || 0,
        note,
      });
    }
    items.sort((a, b) => a.ts - b.ts);
    // Colapsar eventos consecutivos idénticos de "taken" del mismo actor sin mensajes entre medio
    const deduped: typeof items = [];
    for (const item of items) {
      if (item.kind === "note") {
        const curSys = parseChatSystemEvent(item.note.body);
        const prevItem = deduped[deduped.length - 1];
        if (curSys?.kind === "taken" && prevItem?.kind === "note") {
          const prevSys = parseChatSystemEvent(prevItem.note.body);
          if (prevSys?.kind === "taken" && prevSys.actor === curSys.actor && !curSys.reason) {
            continue;
          }
        }
      }
      deduped.push(item);
    }
    return deduped;
  }, [thread, internalNotes]);

  const [quotedCache, setQuotedCache] = useState<Record<string, Msg>>({});
  const fetchedQuotedIdsRef = useRef<Set<string>>(new Set());

  const msgsByIdMap = useMemo(() => {
    const map = new Map<string, Msg>();
    for (const qm of Object.values(quotedCache)) {
      map.set(qm.id, qm);
      if (qm.whatsapp_message_id) map.set(qm.whatsapp_message_id, qm);
    }
    for (const m of msgs) {
      map.set(m.id, m);
      if (m.whatsapp_message_id) map.set(m.whatsapp_message_id, m);
    }
    return map;
  }, [msgs, quotedCache]);

  // Si un mensaje responde a uno muy antiguo fuera de los 3000 cargados, lo recuperamos bajo demanda para mostrar texto y miniatura
  useEffect(() => {
    if (!companyId || !thread.length) return;
    const missingIds = Array.from(
      new Set(
        thread
          .map((m) => m.reply_to_id)
          .filter((id): id is string => Boolean(id) && !msgsByIdMap.has(id!) && !fetchedQuotedIdsRef.current.has(id!)),
      ),
    );
    if (!missingIds.length) return;
    missingIds.forEach((id) => fetchedQuotedIdsRef.current.add(id));
    let cancelled = false;
    void supabase
      .from("mensagens")
      .select(MSG_COLS)
      .eq("company_id", companyId)
      .in("id", missingIds)
      .then(({ data }) => {
        if (cancelled || !data?.length) return;
        setQuotedCache((prev) => {
          const next = { ...prev };
          for (const row of data as unknown as Msg[]) {
            next[row.id] = row;
          }
          return next;
        });
      });
    return () => { cancelled = true; };
  }, [companyId, thread, msgsByIdMap]);

  const handleReplyMsg = useCallback((msg: Msg) => setReplyTo(msg), []);

  const flashAndScrollToDomMsg = useCallback((targetId: string): boolean => {
    const el = document.getElementById(`msg-${targetId}`);
    if (!el) return false;
    const container = threadRef.current;
    if (container && container.scrollHeight > container.clientHeight + 4) {
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const targetTop = container.scrollTop + (eRect.top - cRect.top) - (cRect.height / 2) + (eRect.height / 2);
      container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    } else {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setFlashingMessageId(targetId);
    setTimeout(() => setFlashingMessageId((p) => (p === targetId ? null : p)), 2400);
    return true;
  }, []);

  const jumpToQuotedMessage = useCallback(async (targetId?: string | null, fallbackWamid?: string | null) => {
    const byMap =
      (targetId ? msgsByIdMap.get(targetId) : undefined) ??
      (fallbackWamid ? msgsByIdMap.get(fallbackWamid) : undefined) ??
      null;
    const resolvedId = byMap?.id ?? targetId ?? null;

    if (resolvedId && flashAndScrollToDomMsg(resolvedId)) {
      return;
    }
    if (!companyId || !active || (!resolvedId && !fallbackWamid)) return;

    try {
      let targetRow: Msg | null = byMap;
      if (!targetRow) {
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        let q = supabase.from("mensagens").select(MSG_COLS).eq("company_id", companyId);
        if (resolvedId && uuidRe.test(resolvedId)) {
          q = q.eq("id", resolvedId);
        } else if (fallbackWamid) {
          q = q.eq("whatsapp_message_id", fallbackWamid);
        } else {
          return;
        }
        const { data } = await q.limit(1).maybeSingle();
        if (data) targetRow = data as unknown as Msg;
      }

      if (!targetRow) {
        toast.info(t("chat.quoted_not_found", undefined, "La mensaje citada ya no está disponible en el historial."));
        return;
      }

      const activeComp = isGrupo(active) ? active : numeroComparable(active);
      const belongsHere =
        targetRow.numero === active ||
        (!isGrupo(targetRow.numero) && activeComp && numeroComparable(targetRow.numero) === activeComp);
      if (!belongsHere) {
        toast.info(t("chat.quoted_not_found", undefined, "La mensaje citada pertenece a otra conversación."));
        return;
      }

      const candidateNumeros = Array.from(new Set([active, targetRow.numero].filter(Boolean)));
      const { data: sliceRows } = await supabase
        .from("mensagens")
        .select(MSG_COLS)
        .eq("company_id", companyId)
        .in("numero", candidateNumeros)
        .gte("created_at", targetRow.created_at)
        .order("created_at", { ascending: true })
        .limit(300);

      const loadedRows = [targetRow, ...((sliceRows as unknown as Msg[]) ?? [])];
      setMsgs((prev) => {
        const byId = new Map<string, Msg>();
        for (const item of prev) byId.set(item.id, item);
        for (const item of loadedRows) byId.set(item.id, item);
        return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      });

      const finalId = targetRow.id;
      let attempts = 0;
      const tryScrollWhenMounted = () => {
        if (flashAndScrollToDomMsg(finalId) || attempts >= 12) return;
        attempts += 1;
        setTimeout(tryScrollWhenMounted, 50);
      };
      requestAnimationFrame(tryScrollWhenMounted);
    } catch (err) {
      console.warn("[jumpToQuotedMessage] error:", err);
    }
  }, [active, companyId, flashAndScrollToDomMsg, msgsByIdMap, t]);

  const inChatMatches = useMemo(() => {
    if (!inChatSearchOpen || !inChatQuery.trim() || inChatQuery.trim().length < 2) return [];
    const q = inChatQuery.toLowerCase();
    return thread.filter((m) => (m.texto || "").toLowerCase().includes(q));
  }, [thread, inChatSearchOpen, inChatQuery]);

  const scrollToInChatMatch = useCallback((targetIdx: number) => {
    if (!inChatMatches.length) return;
    const clamped = (targetIdx + inChatMatches.length) % inChatMatches.length;
    setInChatMatchIndex(clamped);
    const targetMsg = inChatMatches[clamped];
    if (targetMsg) {
      const el = document.getElementById(`msg-${targetMsg.id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashingMessageId(targetMsg.id);
      setTimeout(() => setFlashingMessageId((p) => (p === targetMsg.id ? null : p)), 2000);
    }
  }, [inChatMatches]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (active) {
          e.preventDefault();
          setInChatSearchOpen(true);
        }
      } else if (e.key === "Escape" && inChatSearchOpen) {
        setInChatSearchOpen(false);
        setInChatQuery("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, inChatSearchOpen]);

  
  const activeGroup = active ? grupos.find((g) => g.jid === active) : undefined;
  const activeConv = conversations.find((c) => c.numero === active) ?? (active ? { numero: active, nome: activeGroup?.nome ?? cards[active]?.nome ?? null, last: thread[thread.length - 1], fallbackMsgs: thread, lastNonFailedInstanceId: null, lastNonFailedInstanceAt: -1 } : null);
  const activeCard = useMemo(() => {
    if (!active) return undefined;
    if (cards[active]) return cards[active];
    if (isGrupo(active)) return undefined;
    const comp = numeroComparable(active);
    if (!comp) return undefined;
    return Object.values(cards).find((c) => numeroComparable(c.numero) === comp);
  }, [active, cards]);
  // Grupos são abertos para toda a equipe: ninguém precisa assumir para responder.
  const activeIsGrupo = !!active && isGrupo(active);

  const allowedGroupInstanceIds = useMemo(() => {
    if (!activeIsGrupo) return undefined;
    const set = new Set<string>();
    if ((activeGroup as any)?.instance_id) set.add((activeGroup as any).instance_id);
    for (const id of ((activeGroup as any)?.instance_ids ?? []) as string[]) {
      if (id) set.add(id);
    }
    for (const m of thread) {
      if (m.status_envio === "falha" || !m.instance_id) continue;
      const inst = instances.find((i) => i.id === m.instance_id);
      if (inst && (inst.provider === "dapi" || (!inst.provider && (inst as any).provider_type !== "dapi_official"))) {
        set.add(m.instance_id);
      }
    }
    return Array.from(set);
  }, [activeIsGrupo, activeGroup, thread, instances]);

  useEffect(() => {
    if (!activeIsGrupo || !active) return;
    let alive = true;
    void detalhesGrupoFn({ data: { jid: active } })
      .then((det) => {
        if (!alive || !det) return;
        setGrupos((prev) =>
          prev.map((g) =>
            g.jid === active
              ? {
                  ...g,
                  nome: det.nome ?? g.nome,
                  foto_url: det.foto_url ?? g.foto_url,
                  participantes: det.participantes ?? g.participantes,
                  instance_id: det.instance_id ?? g.instance_id,
                  instance_ids: det.instance_ids ?? g.instance_ids,
                }
              : g,
          ),
        );
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [activeIsGrupo, active, detalhesGrupoFn]);

  const activeChannel = useMemo<CanalChat>(() => {
    return getChannel(activeCard, activeConv?.last, thread);
  }, [activeCard, activeConv?.last, thread]);

  const threadOriginInstance = useMemo(() => {
    if (!active || thread.length === 0) return null;
    for (let i = thread.length - 1; i >= 0; i--) {
      const m = thread[i];
      if (m.status_envio === "falha") continue;
      if (!m.instance_id) continue;
      const match = instances.find((inst) => inst.id === m.instance_id && instanceMatchesChannel(inst, activeChannel));
      if (match) return match;
    }
    return null;
  }, [active, thread, instances, activeChannel]);

  const stickyInstance = useMemo(() => {
    if (!threadOriginInstance) return null;
    const isUp = threadOriginInstance.status === "connected" || threadOriginInstance.status === "open";
    return isUp && !threadOriginInstance.paused ? threadOriginInstance : null;
  }, [threadOriginInstance]);

  const activeSendInstance = useMemo(() => {
    const validForThread = (i: (typeof instances)[number]) => {
      if (activeIsGrupo) {
        const isDapiQr = i.provider === "dapi" || (!i.provider && (i as any).provider_type !== "dapi_official");
        if (!isDapiQr) return false;
        if (allowedGroupInstanceIds && allowedGroupInstanceIds.length > 0) {
          return allowedGroupInstanceIds.includes(i.id);
        }
        return true;
      }
      return instanceMatchesChannel(i, activeChannel);
    };
    if (overrideInstanceId) {
      const match = instances.find(
        (i) =>
          i.id === overrideInstanceId &&
          validForThread(i) &&
          (i.status === "connected" || i.status === "open") &&
          !i.paused
      );
      return match ?? null;
    }
    if (stickyInstance && (!activeIsGrupo || validForThread(stickyInstance))) return stickyInstance;
    if (threadOriginInstance && (!activeIsGrupo || validForThread(threadOriginInstance))) return null;
    return (
      instances.find(
        (i) =>
          validForThread(i) &&
          (i.status === "connected" || i.status === "open") &&
          !i.paused
      ) || null
    );
  }, [overrideInstanceId, stickyInstance, threadOriginInstance, instances, activeChannel, activeIsGrupo, allowedGroupInstanceIds]);

  const otherConnectedWa = useMemo(() => {
    return instances.filter(
      (i) =>
        (activeIsGrupo
          ? (i.provider === "dapi" || (!i.provider && (i as any).provider_type !== "dapi_official")) &&
            (!allowedGroupInstanceIds?.length || allowedGroupInstanceIds.includes(i.id))
          : instanceMatchesChannel(i, "whatsapp")) &&
        (i.status === "connected" || i.status === "open") &&
        !i.paused &&
        i.id !== threadOriginInstance?.id
    );
  }, [instances, threadOriginInstance?.id, activeIsGrupo, allowedGroupInstanceIds]);

  const isLineDisconnected = useMemo(() => {
    if (!active || overrideInstanceId) return false;
    if (activeIsGrupo) {
      const validGroupConnected = instances.some((i) => {
        const isDapiQr = i.provider === "dapi" || (!i.provider && (i as any).provider_type !== "dapi_official");
        if (!isDapiQr) return false;
        if (allowedGroupInstanceIds && allowedGroupInstanceIds.length > 0 && !allowedGroupInstanceIds.includes(i.id)) {
          return false;
        }
        return (i.status === "connected" || i.status === "open") && !i.paused;
      });
      return !validGroupConnected;
    }
    if (threadOriginInstance) {
      const isUp = threadOriginInstance.status === "connected" || threadOriginInstance.status === "open";
      if (!isUp || Boolean(threadOriginInstance.paused)) return true;
    }
    if (activeChannel === "whatsapp") {
      const hasAnyConnectedWa = instances.some(
        (i) => instanceMatchesChannel(i, "whatsapp") && (i.status === "connected" || i.status === "open") && !i.paused
      );
      if (!hasAnyConnectedWa) return true;
    }
    return false;
  }, [active, activeIsGrupo, overrideInstanceId, threadOriginInstance, activeChannel, instances, allowedGroupInstanceIds]);
  const activeStage = activeCard?.stage_id ? stages.find((s) => s.id === activeCard.stage_id) : null;
  // Empresa usa agente de IA? (alguma etapa em modo IA/auto com IA)
  const usaIa = useMemo(() => stages.some((s) => s.modo_atendimento === "ia"), [stages]);
  const activeTipo = activeStage?.tipo;
  const iaAtivaAqui = active
    ? !(pauses[active] ?? (numeroComparable(active) ? pauses[numeroComparable(active)] : undefined) ?? false)
    : true;
  // A etapa do lead define se o agente de IA realmente responde.
  const iaDaEtapa = activeStage ? activeStage.modo_atendimento === "ia" : usaIa;
  const iaRespondeAqui = iaAtivaAqui && iaDaEtapa;
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);

  // Contadores por aba e por responsável (sobre TODAS as conversas, sem aplicar o filtro atual)
  const inboxCounts = useMemo(() => {
    const q = search.toLowerCase();
    const all = conversationIndex.filter((c) => {
      const card = cards[c.numero];
      
      // Restrição de visibilidade no contador quando NÃO possui 'conversas.view_all':
      const convitePraMim =
        (card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId;
      if (restrictChatsToMine && !convitePraMim && !isGrupo(c.numero)) {
        const ownerId = (card as any)?.owner_id;
        if (operationalMode ? ownerId !== userId : ownerId && ownerId !== userId) return false;
        const dep = (card as any)?.department_id as string | null | undefined;
        if (mySectorIds.length && dep && !mySectorIds.includes(dep)) return false;
      }

      if (sectorFilter && (card as any)?.department_id !== sectorFilter) return false;


      if (!q) return true;
      const nome = cards[c.numero]?.nome ?? c.last.contato_nome ?? "";
      return nome.toLowerCase().includes(q) || c.numero.includes(q);
    });
    const groupJids = new Set([...grupos.map((g) => g.jid), ...all.filter((x) => isGrupo(x.numero)).map((x) => x.numero)]);
    const c: Record<Filter, number> = { todas: all.filter((x) => !isGrupo(x.numero)).length, nao_lidas: 0, minhas: 0, equipe: 0, grupos: groupJids.size, sem_responsavel: 0, ia_ativa: 0, resolvidas: 0 };
    const byOwner: Record<string, number> = {};
    for (const it of all) {
      const card = cards[it.numero];
      const iaAtiva = !(pauses[it.numero] ?? false);
      const tipo = card?.stage_id ? stages.find((s) => s.id === card.stage_id)?.tipo : null;
      const resolvida = tipo === "ganho" || tipo === "perda";
      // Grupos têm aba própria: não entram no contador de "Não lidas".
      if (isGrupo(it.numero)) continue;
      if ((unread[it.numero] ?? 0) > 0 || (card as any)?.ultima_direcao === "entrada") c.nao_lidas++;
      if (card?.owner_id === userId || ((card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId)) c.minhas++;
      if (card?.owner_id && card.owner_id !== userId) c.equipe++;
      if (card?.owner_id) byOwner[card.owner_id] = (byOwner[card.owner_id] ?? 0) + 1;
      if (!card?.owner_id) c.sem_responsavel++;
      if (iaAtiva && !resolvida) c.ia_ativa++;
      if (resolvida) c.resolvidas++;
    }
    if (!search && !sectorFilter && serverWaitingCount != null) {
      c.nao_lidas = Math.max(c.nao_lidas, serverWaitingCount);
    }
    return { tabs: c, byOwner };
  }, [
    conversationIndex,
    search,
    sectorFilter,
    mySectorIds,
    unread,
    cards,
    pauses,
    stages,
    userId,
    serverWaitingCount,
    grupos,
    operationalMode,
    restrictChatsToMine,
  ]);

  const tabCounts = inboxCounts.tabs;
  const memberChatCounts = inboxCounts.byOwner;

  const channelCounts = useMemo(() => {
    const map = new Map<string, { numero: string; last: Msg; fallbackMsgs: Msg[] }>();
    for (const m of msgs) {
      const cur = map.get(m.numero);
      const fallbackMsgs = cur ? cur.fallbackMsgs : [];
      if (m.status_envio !== "falha") fallbackMsgs.push(m);
      if (!cur || +new Date(m.created_at) > +new Date(cur.last.created_at)) {
        map.set(m.numero, { numero: m.numero, last: m, fallbackMsgs });
      }
    }
    const counts = { todos: 0, whatsapp: 0, instagram: 0, messenger: 0, telegram: 0 };
    for (const c of map.values()) {
      if (isGrupo(c.numero)) continue;
      const card = cards[c.numero];
      const canal = getChannel(card, c.last, c.fallbackMsgs);
      counts.todos++;
      counts[canal]++;
    }
    return counts;
  }, [msgs, cards]);

  const channelOptions = INBOX_CHANNELS.map((channel) => ({
    channel,
    Icon: channel ? CANAL_CHAT[channel].Icon : Inbox,
    label:
      channel === "instagram"
        ? "Instagram"
        : channel
          ? CANAL_CHAT[channel].label
          : t("chat.quick_all", undefined, "Todas"),
    count: channelCounts[channel ?? "todos"],
  }));

  const filteredStages = useMemo(() => {
    if (!pipelineFilter) return stages;
    return stages.filter((s) => (s as any).pipeline_id === pipelineFilter);
  }, [stages, pipelineFilter]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let noStage = 0;
    const map = new Map<string, Msg>();
    for (const m of msgs) if (!map.has(m.numero)) map.set(m.numero, m);
    for (const numero of map.keys()) {
      if (isGrupo(numero)) continue;
      const card = cards[numero];
      if (pipelineFilter) {
        const cardPipelineId = card?.pipeline_id ?? (card?.stage_id ? stages.find((s) => s.id === card.stage_id)?.pipeline_id : null);
        if (cardPipelineId !== pipelineFilter) continue;
      }
      if (card?.stage_id) {
        counts[card.stage_id] = (counts[card.stage_id] ?? 0) + 1;
      } else {
        noStage++;
      }
    }
    return { counts, noStage };
  }, [msgs, cards, stages, pipelineFilter]);

  const pipelineCounts = useMemo(() => {
    const pcounts: Record<string, number> = {};
    const map = new Map<string, Msg>();
    for (const m of msgs) if (!map.has(m.numero)) map.set(m.numero, m);
    for (const numero of map.keys()) {
      if (isGrupo(numero)) continue;
      const card = cards[numero];
      const pId = card?.pipeline_id ?? (card?.stage_id ? stages.find((s) => s.id === card.stage_id)?.pipeline_id : null);
      if (pId) {
        pcounts[pId] = (pcounts[pId] ?? 0) + 1;
      }
    }
    return pcounts;
  }, [msgs, cards, stages]);

  const currentStageObj = stageFilter && stageFilter !== "_none" ? stages.find((s) => s.id === stageFilter) : null;
  const currentPipelineObj = pipelineFilter ? pipelines.find((p) => p.id === pipelineFilter) : null;

  const activeFilterSubtitle = useMemo(() => {
    const parts: string[] = [getFilterLabel(filter)];
    if (currentPipelineObj) {
      parts.push(translateDefaultPipelineName(currentPipelineObj.nome, t));
    }
    if (stageFilter === "_none") {
      parts.push("Sin etapa");
    } else if (currentStageObj) {
      parts.push(translateDefaultStageName(currentStageObj.nome, t));
    }
    if (channelFilter) {
      parts.push(CANAL_CHAT[channelFilter].label);
    }
    return parts.join(" • ");
  }, [filter, currentPipelineObj, stageFilter, currentStageObj, channelFilter, t]);


  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      const t = ev.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || (t as any).isContentEditable);
      if (ev.key === "/" && t === composerRef.current && (composerRef.current?.value ?? "") === "") {
        ev.preventDefault();
        setShowTemplatePicker(true);
        return;
      }
      if (ev.key === "Escape") setShowTemplatePicker(false);
      if (typing) return;
      if (ev.key === "j" || ev.key === "k") {
        ev.preventDefault();
        const idx = conversations.findIndex((c) => c.numero === active);
        const next = ev.key === "j" ? Math.min(conversations.length - 1, idx + 1) : Math.max(0, idx - 1);
        const target = conversations[next];
        if (target) setActive(target.numero);
      } else if (ev.key === "r" && active) {
        ev.preventDefault();
        composerRef.current?.focus();
      } else if (ev.key === "e" && active) {
        ev.preventDefault();
        void toggleIa(false);
      } else if (ev.key === "/") {
        ev.preventDefault();
        composerRef.current?.focus();
        setShowTemplatePicker(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line
  }, [active, conversations.length]);

  // Sincroniza flag live de grupos desde backend (evita caché stale al activar en Conexiones)
  useEffect(() => {
    void getGruposStatusFn()
      .then((st) => {
        if (typeof st?.gruposAtivos === "boolean") setGruposAtivos(st.gruposAtivos);
      })
      .catch(() => {});
  }, [getGruposStatusFn]);

  // Carrega a lista completa desde o início para manter o contador correto.
  useEffect(() => {
    if (!gruposAtivos) { setGrupos([]); return; }
    void listarGruposFn()
      .then((g: any) => setGrupos(Array.isArray(g) ? g : []))
      .catch(() => {});
  }, [listarGruposFn, gruposAtivos]);

  const convitePendente =
    activeCard && (activeCard as any).transfer_status === "pendente" && (activeCard as any).transfer_para_user_id === userId;

  async function responderConvite(aceitar: boolean) {
    if (!active) return;
    const numero = active;
    const currentCard = activeCard;
    const cardKey = currentCard?.numero ?? numero;
    const prevCard = cards[cardKey];

    // Atualização otimista imediata para liberar o chat na hora
    setCards((c) =>
      c[cardKey]
        ? {
            ...c,
            [cardKey]: {
              ...c[cardKey],
              transfer_status: null,
              transfer_para_user_id: null,
              ...(aceitar ? { owner_id: userId } : {}),
            } as any,
          }
        : c,
    );

    try {
      await responderTransferenciaFn({ data: { numero, aceitar } });
      toast.success(aceitar ? "Você assumiu este atendimento." : "Atendimento recusado.");
    } catch (e: any) {
      setCards((c) => (prevCard ? { ...c, [cardKey]: prevCard } : c));
      toast.error(e?.message ?? "Não foi possível responder ao convite.");
    }
  }

  async function toggleIa(v: boolean, numeroTarget = active): Promise<boolean> {
    if (!numeroTarget || isGrupo(numeroTarget)) return true;
    const comp = numeroComparable(numeroTarget);
    const prevActive = pauses[numeroTarget];
    const prevComp = comp ? pauses[comp] : undefined;
    setPauses((p) => ({ ...p, [numeroTarget]: !v, ...(comp ? { [comp]: !v } : {}) }));
    try {
      await toggleIaFn({ data: { numero: numeroTarget, ativa: v } });
      return true;
    } catch (e: any) {
      if (isAbortLike(e)) return true;
      toast.error(e?.message || "Erro ao atualizar estado da IA.");
      setPauses((p) => {
        const next = { ...p };
        if (prevActive === undefined) delete next[numeroTarget];
        else next[numeroTarget] = prevActive;
        if (comp) {
          if (prevComp === undefined) delete next[comp];
          else next[comp] = prevComp;
        }
        return next;
      });
      return false;
    }
  }

  async function assumir(opts?: { reason?: string; skipConfirm?: boolean }) {
    if (!active) return;
    const numero = active;
    if (takingChatRef.current.has(numero)) return;
    const currentCard = activeCard;
    const cardKey = currentCard?.numero ?? numero;
    const prevCard = cards[cardKey];
    const prevOwnerId = currentCard?.owner_id ?? null;
    const hasPendingTransfer = (currentCard as any)?.transfer_status === "pendente";

    // Si ya es dueño y no hay transferencia pendiente, solo asegurar pausa de IA sin generar otro evento "tomó este chat"
    if (userId && prevOwnerId === userId && !hasPendingTransfer) {
      await toggleIa(false, numero);
      return;
    }

    const isFromColleague = Boolean(prevOwnerId && prevOwnerId !== userId);
    const prevOwnerName = isFromColleague
      ? (members.find((m) => m.user_id === prevOwnerId)?.nome ?? null)
      : null;

    if (isFromColleague && !opts?.skipConfirm) {
      if (!canTakeAssigned) {
        toast.error(t("chat.noTakeAssignedPermission", "No tienes permiso para tomar chats asignados a otro compañero."));
        return;
      }
      setTakeConfirmReason("");
      setTakeConfirmOpen(true);
      return;
    }

    takingChatRef.current.add(numero);
    setTakingChat(true);

    try {
      const targetComp = numeroComparable(numero);
      // 1. UI Otimista Imediata (0 ms): libera o campo de texto, pausa IA local e o botão Finalizar na hora
      if (userId) {
        setPauses((p) => ({ ...p, [numero]: true, ...(targetComp ? { [targetComp]: true } : {}) }));
        setCards((c) => {
          const next = { ...c };
          const existing = next[cardKey] ?? currentCard;
          const nextCard: LeadCard = existing
            ? ({ ...existing, owner_id: userId, transfer_status: null, transfer_para_user_id: null, transfer_de_user_id: null } as LeadCard)
            : ({
                id: "",
                company_id: companyId ?? "",
                numero,
                nome: activeConv?.nome ?? numero,
                owner_id: userId,
                ultima_em: activeConv?.last?.created_at ?? new Date().toISOString(),
              } as unknown as LeadCard);
          next[cardKey] = nextCard;
          if (numero !== cardKey) next[numero] = nextCard;
          if (targetComp) {
            for (const [k, v] of Object.entries(next)) {
              if (k !== cardKey && k !== numero && (numeroComparable(k) === targetComp || (nextCard.id && v.id === nextCard.id))) {
                next[k] = nextCard;
              }
            }
          }
          return next;
        });
      }

      // 2. Atualização autoritativa no servidor (takeChatWithAudit já grava owner_id + pausa IA no banco)
      let cardRes: { ok: boolean; error?: string; row?: LeadCard | null; note?: ChatInternalNote | null } = {
        ok: true,
        row: null,
        note: null,
      };
      if (companyId && userId) {
        try {
          const res: any = await takeChatWithAuditFn({
            data: {
              numero,
              cardId: currentCard?.id ?? null,
              contatoNome: activeConv?.nome ?? currentCard?.nome ?? null,
              prevOwnerId,
              prevOwnerName,
              reason: opts?.reason ?? null,
            },
          });
          cardRes = {
            ok: true,
            row: (res?.card as LeadCard | null) ?? null,
            note: (res?.note as ChatInternalNote | null) ?? null,
          };
        } catch (e: any) {
          cardRes = { ok: false, error: e?.message ?? "No se pudo tomar este chat.", row: null, note: null };
        }
      }

      if (!cardRes.ok) {
        if (cardRes.error) {
          console.warn("assumir owner update:", cardRes.error);
          toast.error(cardRes.error);
        }
        // Reverte pausa e dono otimistas quando takeChatWithAudit falha ou há colisão de concorrência
        setPauses((p) => {
          const next = { ...p };
          delete next[numero];
          if (targetComp) delete next[targetComp];
          return next;
        });
        setCards((c) => {
          const next = { ...c };
          if (prevCard) next[cardKey] = prevCard;
          else delete next[cardKey];
          return next;
        });
        if (companyId) {
          void loadCards(companyId);
          void loadPauses(companyId);
        }
        return;
      }

      if (cardRes.row) {
        const updatedRow = cardRes.row;
        const rowComp = numeroComparable(updatedRow.numero);
        setCards((c) => {
          const next = { ...c };
          if (cardKey !== updatedRow.numero && !next[cardKey]?.id) {
            delete next[cardKey];
          }
          const merged = { ...(next[updatedRow.numero] ?? {}), ...updatedRow, owner_id: updatedRow.owner_id ?? userId };
          next[updatedRow.numero] = merged;
          if (numero && numero !== updatedRow.numero && next[numero]) {
            next[numero] = merged;
          }
          if (rowComp) {
            for (const [k, v] of Object.entries(next)) {
              if (k !== updatedRow.numero && (numeroComparable(k) === rowComp || v.id === updatedRow.id)) {
                next[k] = merged;
              }
            }
          }
          return next;
        });
      }

      if (cardRes.note) {
        const createdNote = cardRes.note;
        setInternalNotes((prev) => (prev.some((n) => n.id === createdNote.id) ? prev : [...prev, createdNote]));
      }

      toast.success(
        isFromColleague
          ? t("chat.tookFromColleagueSuccess", "Tomaste este chat y se notificó al responsable anterior.")
          : t("chat.ticketTakenSuccess", "Ticket abierto. Asumiste esta atención."),
      );
    } finally {
      takingChatRef.current.delete(numero);
      setTakingChat(false);
    }
  }


  async function finalizar(manterDono = true) {
    if (!active || !companyId) return;
    const numero = active;
    const currentCard = activeCard;
    const cardKey = currentCard?.numero ?? numero;
    const prevCard = cards[cardKey];
    const nome = activeConv?.nome ?? null;

    setFinalizarDialogOpen(false);

    if (!manterDono) {
      setCards((c) => (c[cardKey] ? { ...c, [cardKey]: { ...c[cardKey], owner_id: null } as any } : c));
      try {
        await releaseChatWithAuditFn({ data: { numero: cardKey, cardId: currentCard?.id ?? null } });
      } catch (e: any) {
        setCards((c) => (prevCard ? { ...c, [cardKey]: prevCard } : c));
        toast.error(e?.message || "No se pudo liberar este chat.");
        return;
      }
      // Encerrar o ticket NÃO reativa a IA — ela só volta pela etapa (modo IA) ou pelo botão.
    }

    // Move o lead conforme a configuração (independe da pesquisa estar ativa)
    try { await moveDestinoFn({ data: { numero } }); } catch (e: any) { console.warn("move destino failed:", e?.message); }

    void recordCloseChatAuditFn({ data: { numero, keepOwner: manterDono } })
      .then((res: any) => {
        if (res?.note) {
          setInternalNotes((prev) => (prev.some((n) => n.id === res.note.id) ? prev : [...prev, res.note]));
        }
      })
      .catch(() => {});

    if (csatAtivo && (operationalMode ? csatAoFinalizar : (csatFormato !== "chat" || csatAoFinalizar))) {
      try {
        const result: any = await sendCsatFn({ data: { numero, contatoNome: nome } });
        if (result?.ok === false) {
          toast.warning(result.message || t("chat.finishNoSurvey", "Ticket finalizado, pero no se pudo enviar la encuesta."));
        } else {
          toast.success(t("chat.finishWithSurvey", "Ticket finalizado. Encuesta de satisfacción enviada."));
        }
      } catch (e: any) {
        toast.success(t("chat.finishSuccess", "Ticket finalizado."));
        console.warn("csat send failed:", e?.message);
      }
    } else {
      toast.success(t("chat.finishSuccess", "Ticket finalizado."));
    }
  }

  async function finalizarComRelatorio(manterDono: boolean) {
    if (!active || !relatorio.solicitacao.trim()) return toast.error(t("chat.reportMissingReq", "Indica la solicitud del cliente."));
    setRelatorioLoading(true);
    try {
      await salvarRelatorioFn({ data: {
        numero: active, contatoNome: activeConv?.nome, solicitacao: relatorio.solicitacao,
        resolucao: relatorio.resolucao, situacao: relatorio.situacao,
        pendenteCom: relatorio.pendenteCom || null, aiSugerido: relatorio.aiSugerido,
      } });
      await finalizar(manterDono);
      setRelatorio({ solicitacao: "", resolucao: "", situacao: "pendente", pendenteCom: "", aiSugerido: false });
    } catch (e: any) { toast.error(e?.message ?? t("chat.reportSaveError", "No se pudo guardar el registro.")); }
    finally { setRelatorioLoading(false); }
  }

  async function sendMsg(text?: string) {
    const txt = (text ?? composer).trim();
    if (!txt || !active || !companyId) return;
    if (!activeIsGrupo && isLineDisconnected && !activeSendInstance) {
      toast.error(tr(
        "La línea de este contacto está desconectada. Reconéctala en Conexiones o selecciona otra línea de WhatsApp.",
        "A linha deste contato está desconectada. Reconecte em Conexões ou selecione outra linha de WhatsApp.",
        "This contact's line is disconnected. Reconnect it in Connections or select another WhatsApp line.",
      ));
      return;
    }
    const targetNumero = active;
    const cid = companyId;
    const currentReply = effectiveReplyTo;
    setSending(true);
    const targetInstId = activeSendInstance?.id ?? null;
    const tmpId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic: Msg = {
      id: tmpId, numero: targetNumero, contato_nome: activeConv?.nome ?? null,
      direcao: "saida", autor: "humano", texto: txt,
      created_at: new Date().toISOString(), user_id: userId,
      remetente_nome: currentUserName,
      reply_to_id: currentReply?.id ?? null,
      instance_id: targetInstId,
    };
    setMsgs((p) => [optimistic, ...p].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)));
    setComposer("");
    setReplyTo(null);
    try {
      if (isGrupo(targetNumero)) {
        await enviarGrupoFn({
          data: {
            jid: targetNumero,
            texto: txt,
            replyToMessageId: currentReply?.id ?? null,
            instanceId: targetInstId,
          },
        });
        if (cid) void refreshRecent(cid);
      } else {
        const result = await sendFn({ data: { numero: targetNumero, texto: txt, contatoNome: activeConv?.nome ?? null, replyToMessageId: currentReply?.id ?? null, instanceId: targetInstId } });
        if (!result.ok) {
          setMsgs((p) => p.filter((m) => m.id !== tmpId));
          if (activeRef.current === targetNumero) {
            setComposer((cur) => (cur ? cur : txt));
            setReplyTo(currentReply);
          }
          toast.error(result.error ?? tr("No se pudo enviar el mensaje.", "A mensagem não foi enviada.", "Message could not be sent."));
        }
        if (cid) void refreshRecent(cid);
      }
    } catch (e: any) {
      setMsgs((p) => p.filter((m) => m.id !== tmpId));
      if (activeRef.current === targetNumero) {
        setComposer((cur) => (cur ? cur : txt));
        setReplyTo(currentReply);
      }
      toast.error(e?.message ?? tr("Error al enviar el mensaje.", "Falha ao enviar", "Failed to send message."));
    } finally {
      setSending(false);
    }
  }

  async function retryFailedMessage(failedMsg: Msg) {
    if (!active || !companyId || !failedMsg.texto) return;
    if (!activeIsGrupo && isLineDisconnected && !activeSendInstance) {
      toast.error(tr(
        "La línea está desconectada. Reconéctala o selecciona otra línea para reenviar.",
        "A linha está desconectada. Reconecte ou selecione outra linha para reenviar.",
        "The line is disconnected. Reconnect it or select another line to retry.",
      ));
      return;
    }
    const targetNumero = active;
    const cid = companyId;
    try {
      const parsedLoc = parseLocationText(failedMsg.texto);
      if (parsedLoc) {
        await sendLocationFn({
          data: {
            numero: targetNumero,
            latitude: parsedLoc.lat,
            longitude: parsedLoc.lng,
            name: parsedLoc.label ?? null,
            contatoNome: activeConv?.nome ?? null,
            replyToMessageId: failedMsg.reply_to_id ?? null,
            instanceId: activeSendInstance?.id ?? null,
          },
        });
      } else {
        const result = await sendFn({
          data: {
            numero: targetNumero,
            texto: failedMsg.texto,
            contatoNome: activeConv?.nome ?? null,
            replyToMessageId: failedMsg.reply_to_id ?? null,
            instanceId: activeSendInstance?.id ?? null,
          },
        });
        if (!result.ok) {
          toast.error(result.error ?? tr("No se pudo enviar el mensaje.", "A mensagem não foi enviada.", "Message could not be sent."));
          return;
        }
      }
      try {
        await supabase.from("mensagens").delete().eq("id", failedMsg.id);
      } catch {}
      setMsgs((p) => p.filter((item) => item.id !== failedMsg.id));
      void refreshRecent(cid);
      toast.success(tr("Mensaje reenviado.", "Mensagem reenviada.", "Message resent."));
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al reenviar el mensaje.", "Falha ao reenviar", "Failed to resend message."));
    }
  }

  async function handleNotifyDisconnectedAdmin() {
    if (!companyId) return;
    const target = threadOriginInstance ?? instances.find((i) => instanceMatchesChannel(i, activeChannel)) ?? null;
    if (!target) {
      toast.error(tr("No se encontró ninguna línea para notificar.", "Nenhuma linha encontrada para notificar.", "No line found to notify."));
      return;
    }
    try {
      const res: any = await notifyDisconnectedFn({
        data: {
          instanceName: target.instance_name,
          displayName: target.display_name,
        },
      });
      if (res?.alreadyNotified) {
        toast.info(tr(
          "Ya se avisó al administrador recientemente sobre esta línea.",
          "O administrador já foi avisado recentemente sobre esta linha.",
          "The administrator was already notified recently about this line.",
        ));
      } else {
        toast.success(tr(
          "Administrador avisado sobre la línea desconectada.",
          "Administrador avisado sobre a linha desconectada.",
          "Administrator notified about the disconnected line.",
        ));
      }
    } catch (e: any) {
      toast.error(e?.message ?? tr(
        "No se pudo avisar al administrador.",
        "Não foi possível avisar o administrador.",
        "Could not notify the administrator.",
      ));
    }
  }

  /** Mostra a mídia na conversa imediatamente (antes do upload terminar). */
  function addLocalMedia(url: string, tipo: string, mime?: string | null) {
    const tmpId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic = {
      id: tmpId, numero: active, contato_nome: activeConv?.nome ?? null,
      direcao: "saida", autor: "humano", texto: null,
      created_at: new Date().toISOString(), user_id: userId,
      remetente_nome: currentUserName,
      midia_url: url, midia_tipo: tipo, midia_mime: mime ?? null,
      instance_id: activeSendInstance?.id ?? null,
    } as unknown as Msg;
    setMsgs((p) => [optimistic, ...p].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)));
    return tmpId;
  }

  function removeLocalMsg(id: string) {
    setMsgs((p) => {
      const target = p.find((m) => m.id === id);
      if (target?.midia_url?.startsWith("blob:")) {
        try { URL.revokeObjectURL(target.midia_url); } catch {}
      }
      return p.filter((m) => m.id !== id);
    });
  }

  async function syncHistory() {
    if (!active) return;
    const cid = companyId;
    setSyncing(true);
    try {
      const res = await syncHistoryFn({ data: { numero: active } });
      if (res.ok) {
        toast.success(tr(
          `${res.synced} mensajes recuperados con éxito.`,
          `${res.synced} mensagens recuperadas com sucesso.`,
          `${res.synced} messages recovered successfully.`,
        ));
        if (cid && companyIdRef.current === cid) {
          await load(cid);
          await refreshRecent(cid);
        }
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al sincronizar el historial.", "Erro ao sincronizar histórico", "Failed to sync history."));
    } finally {
      setSyncing(false);
    }
  }

  async function handleSyncMeta() {
    const metaInsts = instances.filter(
      (instance) => instance.provider === "meta_messenger" || instance.provider === "meta_instagram",
    );
    if (metaInsts.length === 0) {
      toast.error("Nenhuma conta Meta conectada.");
      return;
    }
    setSyncingMeta(true);
    try {
      let totalMsgs = 0;
      const failures: string[] = [];
      for (const instance of metaInsts) {
        try {
          const response = await syncMetaFn({
            data: { instanceName: instance.instance_name, full: false },
          });
          totalMsgs += Number(response?.result?.messages ?? 0);
          const errors = Array.isArray(response?.result?.errors) ? response.result.errors : [];
          if (errors.length > 0) {
            failures.push(
              `${instance.display_name || instance.instance_name}: ${errors.join(" | ")}`,
            );
          }
        } catch (error) {
          failures.push(
            `${instance.display_name || instance.instance_name}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      // Atualiza nomes e fotos de perfis genéricos (Instagram XXXX, Messenger XXXX)
      let backfilled = 0;
      try {
        const bf = await backfillMetaFn();
        backfilled = Number(bf?.updated ?? 0);
      } catch (bfErr) {
        console.warn("[handleSyncMeta] Erro no backfill de perfis:", bfErr);
      }

      if (companyId) {
        await load(companyId);
        await refreshRecent(companyId);
        await loadCards(companyId);
      }
      if (failures.length > 0) {
        toast.error(`Falhas na sincronização:\n${failures.join("\n")}`, {
          duration: 15_000,
        });
      } else {
        const details: string[] = [];
        if (totalMsgs > 0) details.push(`${totalMsgs} mensagens`);
        if (backfilled > 0) details.push(`${backfilled} perfis atualizados`);
        toast.success(
          details.length > 0
            ? `Sincronização concluída: ${details.join(" e ")}.`
            : "Sincronização concluída. Nenhuma nova alteração encontrada.",
        );
      }
    } finally {
      setSyncingMeta(false);
    }
  }



  return (
    <div className="inbox-workspace cc-inbox w-full h-full">
      <div
        ref={gridRootRef}
        data-inbox-root
        data-details={Boolean(showDetails && active)}
        className="grid h-full min-h-0 relative"
        style={
          {
            "--inbox-w": `${inboxWidth}px`,
            "--folders-w": foldersCollapsed ? "64px" : "196px",
          } as React.CSSProperties
        }
      >
        <nav
          aria-label="Pastas de conversas"
          className={cn(
            "inbox-panel cc-folders hidden xl:flex flex-col min-h-0",
            foldersCollapsed ? "p-2 items-center" : "p-3",
          )}
        >
          <div className={cn("w-full border-b border-border flex items-center", foldersCollapsed ? "justify-center py-3" : "justify-between gap-2 px-2 pt-3 pb-4")}>
            {!foldersCollapsed && (
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-foreground truncate">{t("chat.messages", undefined, "Mensajes")}</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{t("chat.inboxes", undefined, "Bandejas de entrada")}</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setFoldersCollapsed((v) => !v)}
              title={foldersCollapsed ? t("chat.expand_folders", undefined, "Expandir bandejas") : t("chat.collapse_folders", undefined, "Recoger bandejas")}
              aria-label={foldersCollapsed ? t("chat.expand_folders", undefined, "Expandir bandejas") : t("chat.collapse_folders", undefined, "Recoger bandejas")}
              className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground hover:bg-accent transition-colors"
            >
              {foldersCollapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            </button>
          </div>
          <div className={cn("flex-1 w-full overflow-y-auto py-3 space-y-1", foldersCollapsed && "flex flex-col items-center")}>
            {(Object.keys(FILTER_LABELS) as Filter[])
              .filter((key) =>
                !(hideAllTab && (key === "todas" || key === "sem_responsavel")) &&
                !(key === "equipe" && !canViewAllChats) &&
                !(key === "grupos" && !gruposAtivos),
              )
              .map((key) => {
                const activeFilter = filter === key && !agentFilter;
                const FilterIcon = key === "nao_lidas" ? Bell : key === "minhas" ? UserRound : key === "equipe" ? UserCheck : key === "grupos" ? Users : key === "ia_ativa" ? Bot : key === "resolvidas" ? CheckCircle2 : key === "sem_responsavel" ? UserPlus : Inbox;
                const count = tabCounts[key] ?? 0;
                return (
                  <div key={key} className={foldersCollapsed ? "w-full flex justify-center" : "w-full"}>
                    <Button
                      variant="ghost"
                      onClick={() => { setFilter(key); setAgentFilter(null); }}
                      aria-current={activeFilter ? "page" : undefined}
                      title={foldersCollapsed ? `${getFilterLabel(key)}${count > 0 ? ` (${count})` : ""}` : undefined}
                      className={cn(
                        foldersCollapsed
                          ? "relative size-10 p-0 justify-center rounded-xl"
                          : "w-full h-auto min-h-10 justify-start gap-2 rounded-xl px-2.5 py-2 text-left text-[11px] font-semibold whitespace-normal leading-tight",
                        activeFilter ? "bg-accent text-primary hover:bg-accent" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <FilterIcon className="size-4 shrink-0" strokeWidth={1.8} />
                      {!foldersCollapsed && <span className="min-w-0 flex-1">{getFilterLabel(key)}</span>}
                      {!foldersCollapsed && count > 0 && (
                        <span className={`min-w-5 rounded-full px-1 text-center text-[10px] ${activeFilter ? "bg-card text-primary" : "bg-muted text-muted-foreground"}`}>{count}</span>
                      )}
                      {foldersCollapsed && count > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-bold grid place-items-center leading-none">
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </Button>

                    {key === "equipe" && canViewAllChats && !foldersCollapsed && members.length > 0 && (
                      <div className="mt-1 ml-2 pl-2 border-l border-border/80 space-y-0.5">
                        {[...members]
                          .sort((a, b) => (memberChatCounts[b.user_id] ?? 0) - (memberChatCounts[a.user_id] ?? 0) || (a.nome || "").localeCompare(b.nome || ""))
                          .map((m) => {
                            const selectedAgent = agentFilter === m.user_id;
                            const mCount = memberChatCounts[m.user_id] ?? 0;
                            const label = m.nome || m.email || t("chat.attendant", undefined, "Atendente");
                            return (
                              <button
                                key={m.user_id}
                                type="button"
                                onClick={() => {
                                  if (selectedAgent) {
                                    setAgentFilter(null);
                                  } else {
                                    setFilter("todas");
                                    setAgentFilter(m.user_id);
                                  }
                                }}
                                className={cn(
                                  "w-full flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors",
                                  selectedAgent
                                    ? "bg-primary/12 text-primary font-semibold"
                                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                                )}
                                title={`${label}${m.user_id === userId ? ` (${t("chat.you_badge", undefined, "Tú")})` : ""} (${mCount})`}
                              >
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full shrink-0",
                                    selectedAgent ? "bg-primary" : mCount > 0 ? "bg-emerald-500" : "bg-muted-foreground/40",
                                  )}
                                />
                                <span className="min-w-0 flex-1 truncate">
                                  {label}
                                  {m.user_id === userId ? ` (${t("chat.you_badge", undefined, "Tú")})` : ""}
                                </span>
                                <span className={cn("text-[10px] tabular-nums px-1.5 rounded-full", selectedAgent ? "bg-primary/15 text-primary font-bold" : "text-muted-foreground/80")}>
                                  {mCount}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
          {!foldersCollapsed ? (
            <div className="w-full border-t border-border px-2 py-3 text-[11px] text-muted-foreground">{conversations.length} {t("chat.conversations_count", undefined, "conversaciones")}</div>
          ) : (
            <div className="w-full border-t border-border pt-2.5 pb-1 text-center text-[10px] font-bold text-muted-foreground tabular-nums" title={`${conversations.length} ${t("chat.conversations_count", undefined, "conversaciones")}`}>
              {conversations.length}
            </div>
          )}
        </nav>

        {/* ============ LEFT — INBOX ============ */}
        <aside
          data-inbox-list
          className={`inbox-panel ${active ? "hidden lg:flex" : "flex"} relative flex-col min-h-0`}
        >
          <div
            onMouseDown={(e) => { e.preventDefault(); resizingRef.current = true; document.body.style.cursor = "col-resize"; document.body.style.userSelect = "none"; }}
            onDoubleClick={() => setInboxWidth(operationalMode ? 410 : 340)}
            title={t("chat.drag_resize", undefined, "Arrastra para redimensionar (doble clic para restablecer)")}
            className="hidden lg:block absolute top-0 right-0 h-full w-1.5 -mr-[3px] cursor-col-resize z-20 hover:bg-[color:var(--brand)]/30 active:bg-[color:var(--brand)]/50 transition-colors"
          />
          <div className="cc-list-title px-4 pt-4 pb-3 flex items-center justify-between gap-2">
            <div className="min-w-0 max-w-full">
              <h2 className="font-display text-[21px] font-bold tracking-tight text-foreground">
                {t("chat.title", undefined, "Conversaciones")}
              </h2>
              <p className="text-xs text-muted-foreground truncate" title={activeFilterSubtitle}>
                {activeFilterSubtitle}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNewConvOpen(true)}
                title={t("chat.new_conversation", undefined, "Nueva conversación")}
                aria-label={t("chat.new_conversation", undefined, "Nueva conversación")}
                className="inline-flex items-center justify-center size-8 rounded-xl bg-[color:var(--brand)] text-primary-foreground shadow-sm hover:opacity-90 transition"
              >
                <Plus className="size-4" />
              </button>

              <button
                type="button"
                onClick={() => setContactPickerOpen(true)}
                title={t("chat.start_saved_contact", undefined, "Iniciar conversación con contacto guardado")}
                aria-label={t("chat.start_saved_contact", undefined, "Iniciar conversación con contacto guardado")}
                className="inline-flex items-center justify-center size-8 rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <ContactIcon className="size-4" />
              </button>



              <Popover open={filterOpen} onOpenChange={setFilterOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    title="Filtrar conversas por embudo e etapa"
                    aria-label="Filtrar conversas por embudo e etapa"
                    className={`relative inline-flex items-center justify-center size-8 rounded-xl transition-colors ${
                      (pipelineFilter || stageFilter || channelFilter || sectorFilter || agentFilter)
                        ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <FunnelIcon className="size-4" />
                    {(pipelineFilter || stageFilter || channelFilter || sectorFilter || agentFilter) && (
                      <span className="absolute top-1 right-1 size-2 rounded-full bg-[color:var(--brand)] ring-2 ring-[var(--panel)]" />
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 p-0 rounded-2xl shadow-xl border border-[color:var(--hairline)] overflow-hidden bg-[var(--panel)]">
                  {/* Cabeçalho do Popover */}
                  <div className="px-3.5 py-3 border-b border-[color:var(--hairline)] flex items-center justify-between gap-2 bg-muted/20">
                    <div className="flex items-center gap-2 min-w-0">
                      <FunnelIcon className="size-3.5 text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground truncate">
                        Filtro de CRM & Etapas
                      </span>
                    </div>
                    {(pipelineFilter || stageFilter || channelFilter || sectorFilter || agentFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPipelineFilter(null);
                          setStageFilter(null);
                          setChannelFilter(null);
                          setSectorFilter(null);
                          setAgentFilter(null);
                        }}
                        className="text-[11px] font-semibold text-muted-foreground hover:text-red-500 transition-colors"
                      >
                        Limpiar todo
                      </button>
                    )}
                  </div>

                  <div className="p-3 space-y-3.5 max-h-[75vh] overflow-y-auto">
                    {/* Seção 1: Flujo / Embudo */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                        <span>Flujo / Embudo</span>
                        {pipelineFilter && (
                          <button
                            type="button"
                            onClick={() => { setPipelineFilter(null); setStageFilter(null); }}
                            className="text-[10px] lowercase text-primary hover:underline font-normal"
                          >
                            todos
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <select
                          value={pipelineFilter ?? ""}
                          onChange={(e) => {
                            const val = e.target.value || null;
                            setPipelineFilter(val);
                            if (stageFilter && stageFilter !== "_none") {
                              const s = stages.find((st) => st.id === stageFilter);
                              if (val && s && (s as any).pipeline_id !== val) {
                                setStageFilter(null);
                              }
                            }
                          }}
                          className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                        >
                          <option value="">Todos los flujos ({channelCounts.todos})</option>
                          {pipelines.map((p) => {
                            const c = pipelineCounts[p.id] ?? 0;
                            return (
                              <option key={p.id} value={p.id}>
                                {translateDefaultPipelineName(p.nome, t)} {c > 0 ? `(${c})` : ""}
                              </option>
                            );
                          })}
                        </select>
                        <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
                      </div>
                    </div>

                    {/* Seção 2: Etapas */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5 pb-0.5">
                        <span>Etapa del lead</span>
                        {stageFilter && (
                          <button
                            type="button"
                            onClick={() => setStageFilter(null)}
                            className="text-[10px] lowercase text-primary hover:underline font-normal"
                          >
                            todas
                          </button>
                        )}
                      </div>

                      <div className="max-h-48 overflow-y-auto pr-1 space-y-0.5 -mr-1">
                        {/* Opção Todas as Etapas */}
                        <button
                          type="button"
                          onClick={() => setStageFilter(null)}
                          className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            !stageFilter
                              ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                              : "hover:bg-muted text-foreground"
                          }`}
                        >
                          <Check className={`size-3.5 shrink-0 ${!stageFilter ? "opacity-100" : "opacity-0"}`} />
                          <span className="flex-1 text-left truncate">Todas las etapas</span>
                          <span className="text-[10.5px] tabular-nums text-muted-foreground font-semibold">
                            {pipelineFilter && pipelineCounts[pipelineFilter] !== undefined ? pipelineCounts[pipelineFilter] : channelCounts.todos}
                          </span>
                        </button>

                        {/* Lista de etapas do fluxo selecionado */}
                        {filteredStages.map((st) => {
                          const on = stageFilter === st.id;
                          const count = stageCounts.counts[st.id] ?? 0;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setStageFilter(on ? null : st.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                                on
                                  ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                                  : "hover:bg-muted text-foreground"
                              }`}
                            >
                              <Check className={`size-3.5 shrink-0 ${on ? "opacity-100" : "opacity-0"}`} />
                              <span
                                className="size-2.5 rounded-full shrink-0 shadow-sm"
                                style={{ backgroundColor: st.cor || "#94a3b8" }}
                              />
                              <span className="flex-1 text-left truncate">
                                {translateDefaultStageName(st.nome, t)}
                              </span>
                              {count > 0 && (
                                <span
                                  className={`inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums ${
                                    on
                                      ? "bg-[color:var(--brand)] text-primary-foreground"
                                      : "bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {count}
                                </span>
                              )}
                            </button>
                          );
                        })}

                        {/* Opção Sin etapa */}
                        {stageCounts.noStage > 0 && (
                          <button
                            type="button"
                            onClick={() => setStageFilter(stageFilter === "_none" ? null : "_none")}
                            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              stageFilter === "_none"
                                ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                                : "hover:bg-muted text-foreground"
                            }`}
                          >
                            <Check className={`size-3.5 shrink-0 ${stageFilter === "_none" ? "opacity-100" : "opacity-0"}`} />
                            <span className="size-2.5 rounded-full shrink-0 border border-dashed border-muted-foreground/60" />
                            <span className="flex-1 text-left truncate text-muted-foreground">Sin etapa asignada</span>
                            <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums bg-muted text-muted-foreground">
                              {stageCounts.noStage}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Seção 3: Canal / Aplicativo */}
                    <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                        <span>{t("dashboard.channels", undefined, "Canais")}</span>
                        {channelFilter && (
                          <button
                            type="button"
                            onClick={() => setChannelFilter(null)}
                            className="text-[10px] lowercase text-primary hover:underline font-normal"
                          >
                            {t("chat.quick_all", undefined, "Todas")}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {channelOptions.map(({ channel, Icon, label, count }) => (
                          <button
                            key={channel ?? "todos"}
                            type="button"
                            aria-pressed={channelFilter === channel}
                            onClick={() => setChannelFilter(channel)}
                            className={cn(
                              "flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors",
                              !channel && "col-span-2",
                              channelFilter === channel
                                ? "bg-primary text-primary-foreground border-transparent font-semibold shadow-sm"
                                : "bg-muted/40 border-[color:var(--hairline)] text-foreground hover:bg-muted",
                            )}
                          >
                            <Icon className="size-3.5 shrink-0" />
                            <span>{label}</span>
                            <span className="text-[10px] opacity-75 font-bold">({count})</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Seção 4: Setor (se houver) */}
                    {sectors.length > 0 && (
                      <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                          Departamento / Setor
                        </p>
                        <div className="relative">
                          <select
                            value={sectorFilter ?? ""}
                            onChange={(e) => setSectorFilter(e.target.value || null)}
                            className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                          >
                            <option value="">Todos os setores</option>
                            {sectors.map((s) => (
                              <option key={s.id} value={s.id}>{s.nome}</option>
                            ))}
                          </select>
                          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
                        </div>
                      </div>
                    )}

                    {/* Seção 5: Atendente (quem vê toda a equipe pode filtrar por responsável) */}
                    {canViewAllChats && members.length > 0 && (
                      <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                          Atendente
                        </p>
                        <div className="relative">
                          <select
                            value={agentFilter ?? ""}
                            onChange={(e) => {
                              const val = e.target.value || null;
                              if (val) setFilter("todas");
                              setAgentFilter(val);
                            }}
                            className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                          >
                            <option value="">Todos os atendentes</option>
                            {members.map((m) => (
                              <option key={m.user_id} value={m.user_id}>{m.nome || m.email || "Usuário"}</option>
                            ))}
                          </select>
                          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
                        </div>
                      </div>
                    )}
                  </div>
                </PopoverContent>

              </Popover>

              <button
                type="button"
                onClick={() => {
                  const next = !notifMuted;
                  setNotifMuted(next);
                  toast.success(next ? "Notificações silenciadas" : "Notificações ativadas");
                  if (!next && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
                    void Notification.requestPermission();
                  }
                }}
                title={notifMuted ? "Notificações silenciadas" : "Silenciar notificações"}
                aria-label={notifMuted ? "Ativar notificações" : "Silenciar notificações"}
                className={`inline-flex items-center justify-center size-8 rounded-xl transition-colors ${
                  notifMuted ? "text-red-500 bg-red-50" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {notifMuted ? <BellOff className="size-4" /> : <Bell className="size-4" />}
              </button>
            </div>

          </div>

          {/* Status dos Canais — dinâmico multicanal */}
          <div className="cc-status px-4 pb-2">
            <div className="flex items-center gap-2.5 text-[11px] font-medium text-muted-foreground">
              {/* WhatsApp */}
              {(() => {
                const waList = instances.filter((i) => instanceMatchesChannel(i, "whatsapp"));
                const isUp = (i: InstanceItem) => (i.status === "connected" || i.status === "open") && !i.paused;
                const upCount = waList.filter(isUp).length;
                const downCount = waList.length - upCount;
                const tooltip = waList.length > 0
                  ? waList.map((i) => {
                      const label = i.display_name || (i.numero ? `+${i.numero}` : i.instance_name);
                      if (i.paused) return `${label}: Pausada`;
                      return isUp(i) ? `${label}: Conectada` : `${label}: Desconectada`;
                    }).join("\n")
                  : "Status do WhatsApp";

                if (waList.length === 0) {
                  return (
                    <div className="inline-flex items-center gap-1.5" title={tooltip}>
                      {wppStatus === "connected" ? (
                        <><span className="size-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" /> <WhatsAppGlyph className="size-3 text-[#25D366]" /> <span className="text-foreground">WhatsApp</span></>
                      ) : wppStatus === "connecting" ? (
                        <><span className="size-2 rounded-full bg-amber-500 animate-pulse" /> <WhatsAppGlyph className="size-3 text-[#25D366]" /> <span>Conectando…</span></>
                      ) : (
                        <><span className="size-2 rounded-full bg-amber-500/70" /> <WhatsAppGlyph className="size-3 text-muted-foreground" /> <span>WhatsApp pendente</span></>
                      )}
                    </div>
                  );
                }

                if (upCount === 0) {
                  return (
                    <div className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400" title={tooltip}>
                      <span className="size-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]" />
                      <WhatsAppGlyph className="size-3" />
                      <span className="font-semibold">
                        {wppStatus === "connecting" ? "Conectando…" : "WhatsApp desconectado"}
                      </span>
                    </div>
                  );
                }

                if (downCount > 0) {
                  return (
                    <div className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400" title={tooltip}>
                      <span className="size-2 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]" />
                      <WhatsAppGlyph className="size-3 text-[#25D366]" />
                      <span className="font-semibold">
                        WhatsApp · {downCount} {downCount === 1 ? "desconectada" : "desconectadas"}
                      </span>
                    </div>
                  );
                }

                return (
                  <div className="inline-flex items-center gap-1.5" title={tooltip}>
                    <span className="size-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                    <WhatsAppGlyph className="size-3 text-[#25D366]" />
                    <span className="text-foreground">WhatsApp</span>
                  </div>
                );
              })()}

              {/* Instagram */}
              {instances.filter(i => i.provider === "meta_instagram").map(inst => (
                <div key={inst.id} className="inline-flex items-center gap-1.5 pl-2.5 border-l border-[color:var(--hairline)]" title={`Instagram: ${inst.display_name || inst.instance_name}`}>
                  <span className={`size-2 rounded-full ${inst.status === "connected" ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-amber-500"}`} />
                  <InstagramGlyph className="size-3 text-[#E4405F]" />
                  <span className="text-foreground">{inst.display_name || "Instagram"}</span>
                </div>
              ))}

              {/* Messenger */}
              {instances.filter(i => i.provider === "meta_messenger").map(inst => (
                <div key={inst.id} className="inline-flex items-center gap-1.5 pl-2.5 border-l border-[color:var(--hairline)]" title={`Facebook Messenger: ${inst.display_name || inst.instance_name}`}>
                  <span className={`size-2 rounded-full ${inst.status === "connected" ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-amber-500"}`} />
                  <MessengerGlyph className="size-3 text-[#0084FF]" />
                  <span className="text-foreground">{inst.display_name || "Messenger"}</span>
                </div>
              ))}

              {/* Botão Sincronizar Meta */}
              {instances.some(i => i.provider?.startsWith("meta_")) && (
                <button
                  type="button"
                  onClick={handleSyncMeta}
                  disabled={syncingMeta}
                  className="inline-flex items-center gap-1 ml-auto px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-md border border-[color:var(--hairline)] transition-colors disabled:opacity-50"
                  title="Sincronizar conversas recentes do Messenger e Instagram"
                >
                  <RefreshCw className={`size-2.5 ${syncingMeta ? "animate-spin text-primary" : ""}`} />
                  <span>{syncingMeta ? "Sincronizando…" : "Sincronizar Meta"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="cc-list-filters px-4 pb-3">
            <InboxSearchInput onSearch={applySearch} />

            <div
              className="cc-channel-filters mt-2.5"
              role="group"
              aria-label={t("dashboard.channels", undefined, "Canais")}
            >
              {channelOptions.map(({ channel, Icon, label, count }) => (
                <button
                  key={channel ?? "todos"}
                  type="button"
                  data-channel={channel ?? "todos"}
                  onClick={() => setChannelFilter(channel)}
                  aria-label={`${label} (${count})`}
                  title={`${label} (${count})`}
                  aria-pressed={channelFilter === channel}
                >
                  <Icon />
                  <span className="cc-channel-label">{label}</span>
                  {(count > 0 || channelFilter === channel) && (
                    <span className="cc-channel-count">
                      {channelFilter !== channel && count > 99 ? "99+" : count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Filtros rápidos do dia a dia */}
            <div className="cc-quick-filters mt-2 flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 xl:hidden">
              {(hideAllTab ? QUICK_FILTERS_ATENDENTE : QUICK_FILTERS)
                .filter((qf) => !(qf.key === "equipe" && !canViewAllChats) && !(qf.key === "grupos" && !gruposAtivos))
                .map((qf) => {
                const active = filter === qf.key;
                const count = tabCounts[qf.key] ?? 0;
                return (
                  <button
                    key={qf.key}
                      aria-pressed={active}
                    type="button"
                    onClick={() => setFilter(qf.key)}
                    className={`inline-flex h-7 shrink-0 items-center gap-1 px-2.5 text-[10.5px] font-semibold whitespace-nowrap rounded-full transition-colors ${
                      active
                        ? "bg-[color:var(--brand)] text-primary-foreground shadow-sm"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {getQuickLabel(qf.key)}
                    <span className={`text-[10px] font-bold tabular-nums ${active ? "opacity-90" : "opacity-60"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {pipelineFilter && (
              <button
                type="button"
                onClick={() => { setPipelineFilter(null); setStageFilter(null); }}
                className="mt-2 mr-2 inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-semibold hover:bg-primary/20 transition-colors"
                title="Remover filtro de embudo"
              >
                <span className="truncate max-w-[130px]">
                  {translateDefaultPipelineName(currentPipelineObj?.nome || "Embudo", t)}
                </span>
                <X className="size-3" />
              </button>
            )}
            {stageFilter && (
              <button
                type="button"
                onClick={() => setStageFilter(null)}
                className="mt-2 mr-2 inline-flex items-center gap-1.5 h-6 pl-2 pr-1.5 rounded-full bg-muted text-foreground border border-[color:var(--hairline)] text-[11px] font-semibold hover:bg-muted/80 transition-colors"
                title="Remover filtro de etapa"
              >
                {currentStageObj ? (
                  <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: currentStageObj.cor }} />
                ) : (
                  <span className="size-2 rounded-full shrink-0 bg-muted-foreground/50" />
                )}
                <span className="truncate max-w-[140px]">
                  {stageFilter === "_none" ? "Sin etapa" : translateDefaultStageName(currentStageObj?.nome || "Etapa", t)}
                </span>
                <X className="size-3" />
              </button>
            )}
            {sectorFilter && (
              <button
                type="button"
                onClick={() => setSectorFilter(null)}
                className="mt-2 mr-2 inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1.5 rounded-full bg-muted text-foreground text-[11px] font-semibold"
              >
                {sectors.find((s) => s.id === sectorFilter)?.nome ?? "Setor"}
                <X className="size-3" />
              </button>
            )}
            {agentFilter && (
              <button type="button" onClick={() => setAgentFilter(null)} className="mt-2 inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1.5 rounded-full bg-muted text-foreground text-[11px] font-semibold">
                {members.find((m) => m.user_id === agentFilter)?.nome ?? "Atendente"}<X className="size-3" />
              </button>
            )}

            {filter !== baseFilter && !QUICK_FILTERS.some((qf) => qf.key === filter) && (
              <button
                type="button"
                onClick={() => setFilter(baseFilter)}
                className="mt-2 inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1.5 rounded-full bg-[color:var(--brand)]/10 text-[color:var(--brand)] text-[11px] font-semibold"
              >
                {getFilterLabel(filter)}
                <X className="size-3" />
              </button>
            )}
          </div>

          {filter === "grupos" && gruposAtivos && (
            <div className="px-3 py-2 border-b border-border/70 bg-muted/20 flex items-center justify-between gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px] gap-1.5 flex-1"
                disabled={syncingGrupos}
                onClick={async () => {
                  setSyncingGrupos(true);
                  try {
                    const res = await syncGruposFn();
                    setGrupos(res.groups ?? []);
                    toast.success(
                      t("connection.groups_synced", { count: String(res.synced) }, `${res.synced} grupo(s) sincronizado(s).`),
                    );
                  } catch (e: any) {
                    toast.error(e?.message ?? t("connection.groups_sync_error", undefined, "Erro ao sincronizar grupos"));
                  } finally {
                    setSyncingGrupos(false);
                  }
                }}
              >
                <RefreshCw className={`size-3 ${syncingGrupos ? "animate-spin" : ""}`} />
                {t("chat.groups_sync_btn", undefined, "Sincronizar")}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 text-[11px] gap-1 flex-1"
                onClick={() => setCreateGroupOpen(true)}
              >
                <Plus className="size-3" />
                {t("chat.groups_new_btn", undefined, "Nuevo grupo")}
              </Button>
              {canManageConnection && (
                <>
                  <Button
                    type="button"
                    variant={groupPrefs.silenceGroupNotifications ? "secondary" : "outline"}
                    size="icon"
                    className={`size-7 shrink-0 ${groupPrefs.silenceGroupNotifications ? "text-amber-600 border-amber-400/60" : ""}`}
                    disabled={togglingGroupSilence}
                    title={
                      groupPrefs.silenceGroupNotifications
                        ? "Notificaciones de grupos silenciadas (clic para reactivar)"
                        : "Silenciar sonidos y alertas de todos los grupos"
                    }
                    onClick={async () => {
                      setTogglingGroupSilence(true);
                      try {
                        const next = await saveGlobalGroupPrefsFn({
                          data: { silenceGroupNotifications: !groupPrefs.silenceGroupNotifications },
                        });
                        setCachedGroupPreferences(companyId, next);
                        toast.success(
                          next.silenceGroupNotifications
                            ? "Notificaciones de grupos silenciadas."
                            : "Notificaciones de grupos activadas.",
                        );
                      } catch (e: any) {
                        toast.error(e?.message ?? "No se pudo guardar.");
                      } finally {
                        setTogglingGroupSilence(false);
                      }
                    }}
                  >
                    {groupPrefs.silenceGroupNotifications ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
                  </Button>
                  <Link
                    to="/app/conexao"
                    className="size-7 shrink-0 inline-flex items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    title="Configurar grupos y líneas en Conexiones"
                  >
                    <Settings2 className="size-3.5" />
                  </Link>
                </>
              )}
            </div>
          )}

          <Dialog open={createGroupOpen} onOpenChange={setCreateGroupOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t("chat.groups_create_title", undefined, "Crear grupo de WhatsApp")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 pt-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("chat.groups_create_name", undefined, "Nombre del grupo")}</label>
                  <Input
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder={t("chat.groups_create_name_ph", undefined, "Ej: Soporte VIP Clientes")}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("chat.groups_create_participants", undefined, "Participantes (números separados por coma o línea)")}</label>
                  <textarea
                    value={newGroupNumbers}
                    onChange={(e) => setNewGroupNumbers(e.target.value)}
                    rows={3}
                    placeholder={"573001234567\n584121234567"}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("chat.group_description", undefined, "Descripción")} ({t("common.optional", undefined, "opcional")})</label>
                  <Input
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    placeholder={t("chat.groups_create_desc_ph", undefined, "Reglas o bienvenida del grupo")}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setCreateGroupOpen(false)}>
                    {t("common.cancel", undefined, "Cancelar")}
                  </Button>
                  <Button
                    type="button"
                    disabled={creatingGroup || !newGroupName.trim() || !newGroupNumbers.trim()}
                    onClick={async () => {
                      const nums = newGroupNumbers
                        .split(/[\s,;]+/)
                        .map((s) => s.replace(/\D/g, ""))
                        .filter((s) => s.length >= 7);
                      if (nums.length === 0) {
                        toast.error(t("chat.group_invalid_phone", undefined, "Ingresa al menos un número válido con código de país."));
                        return;
                      }
                      setCreatingGroup(true);
                      try {
                        const created = await criarGrupoFn({
                          data: {
                            nome: newGroupName.trim(),
                            participantes: nums,
                            descricao: newGroupDesc.trim() || undefined,
                          },
                        });
                        toast.success(t("chat.groups_created", undefined, "Grupo creado correctamente."));
                        setCreateGroupOpen(false);
                        setNewGroupName("");
                        setNewGroupNumbers("");
                        setNewGroupDesc("");
                        const list = await listarGruposFn().catch(() => []);
                        setGrupos(Array.isArray(list) ? list : []);
                        if (created?.jid) setActive(created.jid);
                      } catch (e: any) {
                        toast.error(e?.message ?? t("chat.group_action_error", undefined, "No se pudo crear el grupo."));
                      } finally {
                        setCreatingGroup(false);
                      }
                    }}
                  >
                    {creatingGroup && <Loader2 className="size-3.5 animate-spin mr-1" />}
                    {t("chat.groups_create_submit", undefined, "Crear grupo")}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>





          {(() => {
            const renderConversationRow = (c: (typeof conversations)[number]) => {

              const conversaEhGrupo = isGrupo(c.numero);
              const grupo = conversaEhGrupo ? grupos.find((g) => g.jid === c.numero) : undefined;
              const on = c.numero === active;
              const u = unread[c.numero] ?? 0;
              const iaAtiva = !(pauses[c.numero] ?? false);
              const card = cards[c.numero];
              const conversationSector = operationalManager && card?.department_id
                ? sectors.find((sector) => sector.id === card.department_id)
                : undefined;
              const stage = card?.stage_id ? stages.find((s) => s.id === card.stage_id) : null;
              const isMine = card?.owner_id === userId;
              // Precisa de atendimento humano:
              // - última mensagem é do contato (não respondida), ou
              // - há mensagens não lidas, ou
              // - a IA foi desligada/transferiu e ninguém assumiu o ticket
              // Só faz sentido falar em "qualificado pela IA" se a empresa
              // realmente usa IA em alguma etapa. Operações 100% manuais
              // (ex.: atendimento por setores) nunca veem essa tag.
              const transferidaPelaIa = usaIa && !iaAtiva && !card?.owner_id;
              const precisaAtender = !on && u > 0;
              const rowInst = c.lastNonFailedInstanceId
                ? instances.find((inst) => inst.id === c.lastNonFailedInstanceId)
                : undefined;
              const rowInstOffline = Boolean(
                rowInst && ((rowInst.status !== "connected" && rowInst.status !== "open") || rowInst.paused)
              );
              return (
                <li key={c.numero}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setActive(c.numero)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActive(c.numero);
                      }
                    }}
                    aria-current={on ? "true" : undefined}
                    className={`cc-contact relative w-full text-left flex gap-3 px-4 py-3 border-b border-border/70 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50 ${
                      on
                         ? "bg-accent/80"
                        : precisaAtender
                           ? "bg-card hover:bg-muted"
                          : "hover:bg-[color:var(--panel-2)]"
                    }`}
                  >
                    {on && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[color:var(--brand)]" />}
                    <div className="cc-avatar relative size-[42px] shrink-0 self-start group">
                      <InitialsAvatar name={grupo?.nome || c.nome || c.numero} size={42} src={grupo?.foto_url ?? card?.foto_url ?? undefined} />
                      {!conversaEhGrupo && iaAtiva && (
                        <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full border-2 border-background bg-[color:var(--brand)] text-white">
                          <Bot className="size-2.5" />
                        </span>
                      )}
                      <ChannelBadge canal={getChannel(card, c.last, c.fallbackMsgs)} parentSize={42} />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col gap-1 relative group/item">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={`flex min-w-0 items-center gap-1.5 truncate text-[14.5px] ${precisaAtender ? "font-bold text-foreground" : "font-semibold"}`}
                        >
                          {conversationSector && (
                            <span className="size-2 shrink-0 rounded-full ring-2 ring-background" style={{ backgroundColor: conversationSector.cor || "var(--brand)" }} title={conversationSector.nome} />
                          )}
                          <span className="truncate">
                            {grupo?.nome ||
                              c.nome ||
                              (conversaEhGrupo ? "Grupo do WhatsApp" : c.numero)}
                          </span>
                          {conversaEhGrupo && shouldMuteGroupNotification(companyId, c.numero) && (
                            <span title="Notificaciones silenciadas" className="shrink-0">
                              <BellOff className="size-3 text-amber-600" />
                            </span>
                          )}
                          {conversaEhGrupo && groupPrefs.groups[c.numero]?.readOnly && (
                            <span title="Solo lectura" className="shrink-0">
                              <Lock className="size-3 text-muted-foreground" />
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0 justify-end">
                          {u > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-primary text-primary-foreground text-[10.5px] font-bold grid place-items-center shrink-0">
                              {u > 99 ? "99+" : u}
                            </span>
                          )}
                          <span className={`text-[10.5px] whitespace-nowrap ${precisaAtender ? "text-[color:var(--brand-strong)] font-semibold" : "text-muted-foreground"}`}>
                            {formatListTimestamp(c.last.created_at)}
                          </span>
                          <div className="flex items-center opacity-60 lg:opacity-0 lg:group-hover/item:opacity-100 transition-opacity">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  onClick={(e) => e.stopPropagation()}
                                  className="size-5 flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground transition-colors"
                                  aria-label={t("chat.options", undefined, "Opciones")}
                                >
                                  <ChevronDown className="size-3.5" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" sideOffset={8} className="w-40 rounded-xl shadow-lg border-[color:var(--hairline)]">
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); markUnread(c.numero); }}>
                                  <MessageSquareText className="size-3.5 mr-2" /> {t("chat.mark_unread", undefined, "Marcar como no leída")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); runAction(c.numero, "arquivar"); }}>
                                  <Package className="size-3.5 mr-2" /> {t("chat.archive", undefined, "Archivar")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); runAction(c.numero, pauses[c.numero] === false ? "bloquear" : "desbloquear"); }}>
                                  <Ban className="size-3.5 mr-2" /> {pauses[c.numero] === false ? t("chat.block", undefined, "Bloquear") : t("chat.unblock", undefined, "Desbloquear")}
                                </DropdownMenuItem>
                                {canDeleteChats && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem 
                                      className="text-red-500 focus:text-red-500 focus:bg-red-50"
                                      onClick={(e) => { 
                                        e.stopPropagation(); 
                                        if(confirm(t("chat.confirm_remove_local", { name: c.nome || c.numero }, `¿Quitar la conversación de "${c.nome || c.numero}" solo en el sistema Capiconversa?`))) {
                                          runAction(c.numero, "excluir_local"); 
                                        }
                                      }}
                                    >
                                      <Trash2 className="size-3.5 mr-2" /> {t("chat.remove_from_system", undefined, "Quitar del sistema")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem 
                                      className="text-red-500 focus:text-red-500 focus:bg-red-50 font-semibold"
                                      onClick={(e) => { 
                                        e.stopPropagation(); 
                                        if(confirm(t("chat.confirm_delete_wa", { name: c.nome || c.numero }, `ATENCIÓN: Acción IRREVERSIBLE.\n\n¿Eliminar la conversación de "${c.nome || c.numero}" en WhatsApp (teléfono) y en el sistema?`))) {
                                          runAction(c.numero, "excluir"); 
                                        }
                                      }}
                                    >
                                      <Trash className="size-3.5 mr-2" /> {t("chat.delete_on_whatsapp", undefined, "Eliminar en WhatsApp")}
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                      </div>
                      <p
                        className={`text-[13px] truncate flex items-center gap-1 ${precisaAtender ? "text-foreground/90 font-medium" : "text-muted-foreground"}`}
                      >
                        {c.last.direcao === "saida" && <span className="font-semibold">{t("chat.you", undefined, "Tú:")} </span>}
                        {c.last.midia_tipo === "image" ? <><ImageIcon className="size-3 shrink-0" /><span>{t("chat.media_image", undefined, "Imagen")}</span></>
                          : c.last.midia_tipo === "audio" ? <><MicIcon className="size-3 shrink-0" /><span>{t("chat.media_audio", undefined, "Audio")}</span></>
                          : c.last.midia_tipo === "video" ? <><VideoIcon className="size-3 shrink-0" /><span>{t("chat.media_video", undefined, "Video")}</span></>
                          : c.last.midia_tipo === "document" ? <><FileText className="size-3 shrink-0" /><span>{t("chat.media_document", undefined, "Documento")}</span></>
                          : <span className="truncate">{cleanDisplayText(c.last.texto) || "…"}</span>}
                      </p>
                      <div className="flex items-center flex-wrap gap-1 mt-0.5">
                        {!conversaEhGrupo && transferidaPelaIa && !on && (
                          <span className="inline-flex items-center gap-1 h-[18px] px-1.5 rounded-md bg-[color:var(--brand)] text-white text-[10.5px] font-bold">
                            ⚡ {t("chat.ai_qualified_action", undefined, "Calificado por IA · atender")}
                          </span>
                        )}
                        {!conversaEhGrupo && isMine && (
                          <MiniChip tone="brand">
                            <UserRound className="size-3" />
                            {t("chat.you_badge", undefined, "Tú")}
                          </MiniChip>
                        )}
                        {conversaEhGrupo ? null : !pausesLoaded ? null : iaAtiva ? (
                          <MiniChip tone="ai">
                            <Bot className="size-3" /> IA
                          </MiniChip>
                        ) : card?.owner_id ? (
                          <MiniChip tone="human">
                            {members.find((m) => m.user_id === card.owner_id)?.nome || t("chat.attendant", undefined, "Atendente")}
                          </MiniChip>
                        ) : (
                          <MiniChip tone="human">{t("chat.human", undefined, "Humano")}</MiniChip>
                        )}
                        {!conversaEhGrupo && stage && <StageChip nome={stage.nome} cor={stage.cor} />}
                        {!conversaEhGrupo && rowInstOffline && <MiniChip tone="warn">Offline</MiniChip>}
                      </div>
                    </div>
                  </div>
                </li>
              );
     
            };

            const hasMoreInboxList = search
              ? conversations.length > visibleConversations.length
              : conversations.length > visibleConversations.length || inboxHasMore;

            const conversationRows = (
              <>
                {visibleConversations.map(renderConversationRow)}
                {hasMoreInboxList && (
                  <li ref={inboxMoreSentinelRef} className="p-3 text-center">
                    <div className="inline-flex items-center justify-center gap-2 text-xs text-muted-foreground py-1">
                      <Loader2 className="size-3.5 animate-spin text-[color:var(--brand)]" />
                      <span>
                        {loadingMoreInbox
                          ? t("chat.loading_more_conversations", undefined, "Cargando más conversaciones...")
                          : t("chat.scroll_for_more", undefined, "Cargando...")}
                      </span>
                    </div>
                  </li>
                )}
              </>
            );

            return search ? (
              <div className="cc-list-results flex-1 overflow-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
                {/* 1. Coincidencias de Contactos / Leads en la base completa */}
                <div className="border-b border-[color:var(--hairline)]">
                  <div className="px-4 py-2 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider bg-card/95 backdrop-blur-sm sticky top-0 z-20 border-b border-[color:var(--hairline)] flex items-center justify-between">
                    <span>{t("chat.contacts_label", undefined, "Contactos")} ({globalContactResults.length})</span>
                    {searching && (
                      <span className="inline-flex items-center gap-1 text-[10px] lowercase font-normal text-muted-foreground">
                        <Loader2 className="size-3 animate-spin text-[color:var(--brand)]" />
                        buscando...
                      </span>
                    )}
                  </div>
                  {searching && globalContactResults.length === 0 ? (
                    <div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                      <Loader2 className="size-4 animate-spin text-[color:var(--brand)]" />
                      <span>Buscando contactos en la base...</span>
                    </div>
                  ) : globalContactResults.length > 0 ? (
                    <ul className="divide-y divide-border/50">
                      {globalContactResults.map((contact) => (
                        <li key={`contact-${contact.id}`}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => void handleSelectContactResult(contact)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                void handleSelectContactResult(contact);
                              }
                            }}
                            className={`w-full text-left flex gap-3 px-3.5 py-2.5 hover:bg-[color:var(--panel-2)] transition-colors cursor-pointer outline-none ${
                              active === contact.numero ? "bg-accent/40" : ""
                            }`}
                          >
                            <div className="relative size-10 shrink-0 self-start">
                              <InitialsAvatar
                                name={contact.nome || contact.numero}
                                size={40}
                                src={contact.foto_url ?? undefined}
                              />
                            </div>
                            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-[13px] truncate text-foreground">
                                  {contact.nome
                                    ? highlightMatchedTextInSnippet(contact.nome, search)
                                    : contact.numero}
                                </span>
                                {contact.ultima_em && (
                                  <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                                    {formatListTimestamp(contact.ultima_em)}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-muted-foreground truncate">
                                {contact.numero}
                              </span>
                              {contact.ultima_mensagem && (
                                <p className="text-[11.5px] text-muted-foreground/80 line-clamp-1 italic">
                                  {cleanDisplayText(contact.ultima_mensagem)}
                                </p>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : !searching && conversations.length === 0 && globalMessageResults.length === 0 ? (
                    null
                  ) : (
                    <div className="px-4 py-3 text-xs text-muted-foreground italic text-center">
                      Ningún contacto encontrado
                    </div>
                  )}
                </div>

                {conversations.length > 0 && (
                  <div className="border-b border-[color:var(--hairline)]">
                    <div className="px-4 py-2 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider bg-card/95 backdrop-blur-sm sticky top-0 z-20 border-b border-[color:var(--hairline)]">
                      Conversaciones activas ({conversations.length})
                    </div>
                    <ul>
                      {conversationRows}
                    </ul>
                  </div>
                )}

                <div>
                  <div className="px-4 py-2 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider bg-card/95 backdrop-blur-sm sticky top-0 z-20 border-b border-[color:var(--hairline)] flex items-center justify-between">
                    <span>{t("chat.messages_label", undefined, "Mensajes")} ({globalMessageResults.length}{hasMoreSearchMessages ? "+" : ""})</span>
                    {(searching || loadingMoreSearch) && (
                      <span className="inline-flex items-center gap-1 text-[10px] lowercase font-normal text-muted-foreground">
                        <Loader2 className="size-3 animate-spin text-[color:var(--brand)]" />
                        buscando...
                      </span>
                    )}
                  </div>

                  {searching && globalMessageResults.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-2">
                      <Loader2 className="size-5 animate-spin text-[color:var(--brand)]" />
                      <span>Buscando en todo el historial de mensajes...</span>
                    </div>
                  ) : globalMessageResults.length === 0 && conversations.length === 0 ? (
                    <div className="p-8 text-center text-sm text-muted-foreground">
                      Ninguna conversación o mensaje encontrado para &ldquo;{search}&rdquo;.
                    </div>
                  ) : globalMessageResults.length === 0 ? (
                    <div className="px-4 py-6 text-xs text-muted-foreground italic text-center">
                      Ningún mensaje con &ldquo;{search}&rdquo;
                    </div>
                  ) : (
                    <ul className="divide-y divide-border/50">
                      {globalMessageResults.map((msg) => (
                        <li key={msg.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSelectMessageResult(msg)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleSelectMessageResult(msg);
                              }
                            }}
                            className={`w-full text-left flex gap-3 px-3.5 py-3 hover:bg-[color:var(--panel-2)] transition-colors cursor-pointer outline-none focus-visible:bg-accent/50 ${
                              active === msg.numero ? "bg-accent/40" : ""
                            }`}
                          >
                            <div className="relative size-10 shrink-0 self-start">
                              <InitialsAvatar
                                name={msg.lead_nome || msg.contato_nome || msg.numero}
                                size={40}
                                src={msg.lead_foto_url ?? undefined}
                              />
                            </div>
                            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-[13px] truncate text-foreground">
                                  {msg.lead_nome || msg.contato_nome || msg.numero}
                                </span>
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                                  {formatListTimestamp(msg.created_at)}
                                </span>
                              </div>
                              <p className="text-[12px] text-muted-foreground line-clamp-2 leading-relaxed">
                                {msg.direcao === "saida" && (
                                  <span className="font-semibold text-foreground/80 mr-1">{t("chat.you", undefined, "Tú:")}</span>
                                )}
                                {highlightMatchedTextInSnippet(msg.texto, search)}
                              </p>
                            </div>
                          </div>
                        </li>
                      ))}
                      {hasMoreSearchMessages && (
                        <li>
                          <div ref={searchMoreSentinelRef} className="p-3 text-center">
                            <div className="inline-flex items-center justify-center gap-2 text-xs text-muted-foreground py-1">
                              <Loader2 className="size-3.5 animate-spin text-[color:var(--brand)]" />
                              <span>Cargando más mensajes...</span>
                            </div>
                          </div>
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <ul className="cc-list-results flex-1 overflow-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
                {conversations.length === 0 && (
                  <li className="p-8 text-sm text-muted-foreground text-center">{t("chat.no_conversations_in_filter", undefined, "Ninguna conversación en este filtro.")}</li>
                )}
                {conversationRows}
              </ul>
            );
          })()}
        </aside>

        {/* ============ CENTER — THREAD ============ */}
        <section
          className={`inbox-panel cc-thread ${active ? "flex" : "hidden lg:flex"} flex-col min-h-0 min-w-0 h-full relative`}
        >
          {!active ? (
            <div className="cc-empty flex-1 w-full h-full grid place-items-center px-6">
              <div className="flex flex-col items-center gap-5 text-center">
                <div className="cc-empty-icon" aria-hidden="true">
                  <MessageSquareText strokeWidth={1.5} />
                  <CheckCheck strokeWidth={1.8} />
                </div>
                <div><h3 className="text-lg font-extrabold text-foreground">{t("chat.your_inbox", undefined, "Tu bandeja de entrada")}</h3><p className="mt-1 text-sm text-muted-foreground">{t("chat.your_inbox_subtitle", undefined, "Selecciona una conversación para comenzar.")}</p></div>
              </div>
            </div>
          ) : (
            <>
              {/* Header */}
              <header className="cc-thread-head flex items-center gap-2 px-4 py-3 border-b border-border bg-card">
                <div className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActive(null)}
                    className="lg:hidden size-9 grid place-items-center rounded-full hover:bg-[color:var(--panel-2)] shrink-0"
                    aria-label="Voltar"
                  >
                    <ChevronLeft className="size-5" />
                  </button>
                  <div className="cc-avatar relative size-10 shrink-0">
                    <AvatarViewer name={activeGroup?.nome || activeConv?.nome || (activeIsGrupo ? "Grupo do WhatsApp" : active)} size={40} src={activeGroup?.foto_url ?? activeCard?.foto_url ?? undefined} />
                    {!activeIsGrupo && iaRespondeAqui && (
                      <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full border-2 border-background bg-[color:var(--brand)] text-white">
                        <Bot className="size-2.5" />
                      </span>
                    )}
                    <ChannelBadge canal={activeChannel} size={18} parentSize={40} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[15px] truncate">
                      {activeGroup?.nome || activeConv?.nome || (activeIsGrupo ? tr("Grupo de WhatsApp", "Grupo do WhatsApp", "WhatsApp Group") : active)}
                    </div>
                    <div className="text-[11.5px] text-muted-foreground truncate">
                      {activeIsGrupo
                        ? (activeGroup?.participantes != null
                            ? `${activeGroup.participantes} ${tr("participantes", "participantes", "participants")}`
                            : tr("Grupo de WhatsApp", "Grupo do WhatsApp", "WhatsApp Group"))
                        : iaRespondeAqui
                          ? tr("⚡ Atención automatizada", "⚡ Atendimento automatizado", "⚡ Automated support")
                          : activeCard?.owner_id === userId
                            ? t("chat.ticketYours", tr("En atención contigo", "Em atendimento com você", "Assigned to you"))
                            : activeCard?.owner_id
                              ? `${t("chat.chatBelongsTo", tr("Este chat es de", "Este chat é de", "This chat belongs to"))} ${members.find((m) => m.user_id === activeCard.owner_id)?.nome ?? t("chat.anotherAgent", tr("otro agente", "outro atendente", "another agent"))}`
                              : t("chat.noTicketOpen", tr("Sin responsable asignado", "Sem responsável", "Unassigned"))}
                    </div>
                  </div>
                  {/* Painel toggle — visível ao lado do nome no mobile/tablet */}
                  <button
                    type="button"
                    onClick={() => setShowDetails((v) => !v)}
                    title={showDetails ? tr("Ocultar panel", "Ocultar painel", "Hide panel") : tr("Mostrar panel", "Mostrar painel", "Show panel")}
                    aria-label={showDetails ? tr("Ocultar panel", "Ocultar painel", "Hide panel") : tr("Mostrar panel", "Mostrar painel", "Show panel")}
                    className="lg:hidden shrink-0 grid size-9 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)]"
                  >
                    {showDetails ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
                  </button>
                </div>

                <div className="cc-thread-tools flex items-center gap-1.5 ml-auto shrink-0">
                  {/* IA pill */}
                  {!activeIsGrupo && !operationalMode && (
                    <label
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-[color:var(--hairline)] text-[11.5px] sm:text-[12px] font-semibold cursor-pointer bg-[color:var(--panel)] shadow-xs hover:bg-[color:var(--panel-2)] transition-colors"
                      title={!iaDaEtapa ? "Esta etapa do funil está em atendimento manual — o agente de IA não responde aqui." : undefined}
                    >
                      <Bot className={`size-3.5 ${iaRespondeAqui ? "text-[color:var(--brand-text)]" : "text-muted-foreground"}`} />
                      <span className={`hidden sm:inline ${iaRespondeAqui ? "text-[color:var(--brand-text)]" : "text-muted-foreground"}`}>
                        {!iaDaEtapa ? "IA off" : iaAtivaAqui ? "IA ativa" : "IA pausada"}
                      </span>
                      <Switch checked={iaAtivaAqui} onCheckedChange={(v) => void toggleIa(v)} className="scale-75 sm:scale-90" />
                    </label>
                  )}

                  {/* Assumir / Finalizar ticket */}
                  {activeIsGrupo ? null : activeCard?.owner_id === userId ? (
                    <Button
                      size="sm"
                      className="h-9 px-3 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-1.5 transition"
                      onClick={() => setFinalizarDialogOpen(true)}
                      title={t("chat.finishTooltip", "Finalizar atención")}
                    >
                      <CheckCircle2 className="size-4" />
                      <span className="hidden sm:inline">{t("chat.finishBtn", "Finalizar")}</span>
                    </Button>
                  ) : (
                    <Button 
                      size="sm" 
                      variant="outline" 
                      className="h-9 px-3 rounded-full text-xs font-semibold shadow-xs flex items-center gap-1.5 hover:bg-[color:var(--panel-2)] transition" 
                      disabled={takingChat}
                      onClick={() => void assumir()}
                      title={t("chat.takeTooltip", "Aceptar / Tomar atención")}
                    >
                      <Hand className="size-4 text-[color:var(--brand)]" />
                      <span className="hidden sm:inline">{t("chat.takeBtn", "Tomar")}</span>
                    </Button>
                  )}

                  {/* Botão Buscar nesta conversa */}
                  <Button
                    size="sm"
                    variant="outline"
                    className={cn(
                      "size-9 p-0 rounded-full text-[12.5px] shadow-xs transition-colors",
                      inChatSearchOpen
                        ? "bg-[color:var(--brand)] text-white hover:bg-[color:var(--brand-strong)] hover:text-white"
                        : "hover:bg-[color:var(--panel-2)] text-muted-foreground hover:text-foreground"
                    )}
                    onClick={() => {
                      setInChatSearchOpen((prev) => !prev);
                      if (!inChatSearchOpen) setInChatMatchIndex(0);
                      else setInChatQuery("");
                    }}
                    title="Buscar nesta conversa (Ctrl+F)"
                    aria-label="Buscar nesta conversa"
                  >
                    <Search className="size-4" />
                  </Button>

                  {/* Menu Mais Ações (Agrupa Encaminhar, CSAT, Resumo IA, Sentimento, Agendar) */}
                  {!activeIsGrupo && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          className="size-9 p-0 rounded-full shadow-xs text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition-colors"
                          title={t("chat.more_actions", undefined, "Más ações")}
                          aria-label={t("chat.more_actions", undefined, "Más ações")}
                        >
                          <MoreVertical className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56 rounded-xl shadow-lg border-[color:var(--hairline)] p-1.5 z-50">
                        {canTransfer && (
                          <DropdownMenuItem onClick={() => setEncaminharOpen(true)} className="flex items-center gap-2 cursor-pointer py-2">
                            <Forward className="size-4 text-primary" />
                            <span>{t("chat.forward_conversation", undefined, "Transferir conversación")}</span>
                          </DropdownMenuItem>
                        )}
                        {resumoAtivo && (
                          <DropdownMenuItem
                            disabled={resumoLoading}
                            onClick={async () => {
                              if (!active) return;
                              const targetNumero = active;
                              setResumoOpen(true);
                              setResumoLoading(true);
                              setResumoTexto("");
                              try {
                                const r: any = await resumirFn({ data: { numero: targetNumero, language } });
                                if (activeRef.current !== targetNumero) return;
                                if (r?.ok) setResumoTexto(r.resumo);
                                else toast.warning(r?.erro ?? tr("No se pudo generar el resumen.", "Não foi possível resumir.", "Could not summarize."));
                                if (r?.ok === false) setResumoOpen(false);
                              } catch (e: any) {
                                if (activeRef.current !== targetNumero) return;
                                toast.error(e?.message ?? tr("Error al resumir", "Erro ao resumir", "Error summarizing"));
                                setResumoOpen(false);
                              } finally {
                                setResumoLoading(false);
                              }
                            }}
                            className="flex items-center gap-2 cursor-pointer py-2"
                          >
                            <Sparkles className="size-4 text-blue-500" />
                            <span>{resumoLoading ? tr("Generando resumen...", "Gerando resumo...", "Generating summary...") : tr("Resumir con IA", "Resumir com IA", "Summarize with AI")}</span>
                          </DropdownMenuItem>
                        )}
                        {sentimentoAtivo && (
                          <DropdownMenuItem
                            disabled={sentLoading}
                            onClick={async () => {
                              if (!active) return;
                              const targetNumero = active;
                              setSentOpen(true);
                              setSentLoading(true);
                              setSentRes(null);
                              try {
                                const r: any = await sentimentoFn({ data: { numero: targetNumero, language } });
                                if (activeRef.current !== targetNumero) return;
                                if (r?.ok) setSentRes(r);
                                else {
                                  toast.warning(r?.erro ?? tr("No se pudo analizar el sentimiento.", "Não foi possível analisar.", "Could not analyze."));
                                  setSentOpen(false);
                                }
                              } catch (e: any) {
                                if (activeRef.current !== targetNumero) return;
                                toast.error(e?.message ?? tr("Error al analizar", "Erro ao analisar", "Error analyzing"));
                                setSentOpen(false);
                              } finally {
                                setSentLoading(false);
                              }
                            }}
                            className="flex items-center gap-2 cursor-pointer py-2"
                          >
                            <Gauge className="size-4 text-violet-500" />
                            <span>{sentLoading ? tr("Analizando...", "Analisando...", "Analyzing...") : tr("Analizar sentimiento", "Analisar sentimento", "Analyze sentiment")}</span>
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {!activeIsGrupo && <EncaminharDialog
                    open={encaminharOpen}
                    onOpenChange={setEncaminharOpen}
                    numero={active}
                    onDone={(r) => {
                      if (!active) return;
                      setCards((prev) => ({
                        ...prev,
                        [active]: {
                          ...(prev[active] as any),
                          department_id: r.department_id,
                          stage_id: r.stage_id ?? (prev[active] as any)?.stage_id,
                          owner_id: r.owner_id,
                        },
                      }));
                      if (r.owner_id) setPauses((p) => ({ ...p, [active]: true }));
                    }}
                  />}




                  {/* Painel toggle — desktop apenas (fica no canto direito) */}
                  <button
                    type="button"
                    onClick={() => setShowDetails((v) => !v)}
                    title={showDetails ? "Ocultar painel" : "Mostrar painel"}
                    aria-label={showDetails ? "Ocultar painel" : "Mostrar painel"}
                    className="hidden lg:grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)]"
                  >
                    {showDetails ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
                  </button>
                  {activeCard?.provider?.startsWith("meta") && activeCard?.status === "expired" && (
                    <div className="flex-1 flex items-center justify-center">
                      <div className="bg-red-50 text-red-600 px-4 py-1.5 rounded-full border border-red-100 flex items-center gap-2 text-xs font-medium animate-in fade-in slide-in-from-top-1">
                        <AlertCircle className="size-3.5" />
                        {activeCard?.provider === "meta_instagram" ? "Instagram" : "Messenger"} não conectado. Reconecte o canal em Conexões.
                      </div>
                    </div>
                  )}
                </div>
              </header>

              {convitePendente && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3">
                  <div className="text-[13px] text-amber-900">
                    <span className="font-semibold">Atendimento encaminhado para você.</span>{" "}
                    Aceite para assumir a conversa.
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" className="h-8 rounded-full" onClick={() => void responderConvite(true)}>
                      Assumir
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-full"
                      onClick={() => void responderConvite(false)}
                    >
                      Recusar
                    </Button>
                  </div>
                </div>
              )}

              {/* Barra Flutuante de Busca no Chat */}
              {inChatSearchOpen && (
                <div className="flex items-center gap-2 px-4 py-2 bg-[color:var(--panel)]/95 backdrop-blur-md border-b border-[color:var(--hairline)] shadow-xs z-10 animate-in slide-in-from-top-2 duration-150">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                    <Input
                      autoFocus
                      value={inChatQuery}
                      onChange={(e) => {
                        setInChatQuery(e.target.value);
                        setInChatMatchIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (e.shiftKey) scrollToInChatMatch(inChatMatchIndex - 1);
                          else scrollToInChatMatch(inChatMatchIndex + 1);
                        } else if (e.key === "Escape") {
                          setInChatSearchOpen(false);
                          setInChatQuery("");
                        }
                      }}
                      placeholder="Buscar nesta conversa... (Enter para navegar)"
                      className="pl-8 pr-7 h-8 rounded-lg bg-muted/60 border-transparent text-[12.5px]"
                    />
                    {inChatQuery && (
                      <button
                        type="button"
                        onClick={() => { setInChatQuery(""); setInChatMatchIndex(0); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-medium text-muted-foreground px-1 tabular-nums whitespace-nowrap">
                      {inChatQuery.trim().length < 2
                        ? "Digite 2+ letras"
                        : inChatMatches.length === 0
                        ? "Sem resultados"
                        : `${inChatMatchIndex + 1} de ${inChatMatches.length}`}
                    </span>

                    <button
                      type="button"
                      disabled={inChatMatches.length === 0}
                      onClick={() => scrollToInChatMatch(inChatMatchIndex - 1)}
                      className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                      title="Anterior (Shift+Enter)"
                    >
                      <ChevronUp className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={inChatMatches.length === 0}
                      onClick={() => scrollToInChatMatch(inChatMatchIndex + 1)}
                      className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                      title="Próximo (Enter)"
                    >
                      <ChevronDown className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setInChatSearchOpen(false); setInChatQuery(""); }}
                      className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors ml-1"
                      title="Fechar busca (Esc)"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Thread body */}
              <div
                ref={threadRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (el.scrollTop < 80 && hasMoreOlder[active ?? ""] && !loadingOlder) {
                    void loadOlderMessages();
                  }
                }}
                className="cc-timeline flex-1 overflow-auto flex flex-col"
              >
                {loadingOlder && (
                  <div className="flex items-center justify-center py-2 text-xs text-muted-foreground gap-1.5">
                    <Loader2 className="size-3.5 animate-spin text-[color:var(--brand)]" />
                    <span>Carregando mensagens anteriores...</span>
                  </div>
                )}
                {!loadingOlder && hasMoreOlder[active ?? ""] === false && thread.length > 0 && (
                  <div className="text-center py-2 text-[11px] text-muted-foreground italic">
                    {t("chat.conversation_start", undefined, "Inicio de la conversación")}
                  </div>
                )}
                {chatViewers.length > 0 && (
                  <div className="sticky top-0 z-10 flex justify-center pointer-events-none">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-background/90 border border-border/70 shadow-sm text-[11px] text-muted-foreground backdrop-blur">
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>
                        {chatViewers.map((v) => v.typing ? `${v.name} (${t("chat.presenceTyping", "escribiendo...")})` : v.name).join(", ")}
                        {" · "}
                        {t("chat.presenceViewing", "viendo este chat")}
                      </span>
                    </div>
                  </div>
                )}
                {timelineItems.map((item) => {
                  if (item.kind === "note") {
                    const sysEvt = parseChatSystemEvent(item.note.body);
                    if (sysEvt) {
                      return (
                        <SystemEventPill
                          key={`note-${item.note.id}`}
                          event={sysEvt}
                          createdAt={item.note.created_at}
                        />
                      );
                    }
                    if (typeof item.note.body === "string" && item.note.body.trimStart().startsWith("__SYS_EVENT__:")) {
                      return null;
                    }
                    return (
                      <InternalNoteBubble
                        key={`note-${item.note.id}`}
                        note={item.note}
                        canDelete={item.note.author_id === userId}
                        onDelete={(id) => void handleDeleteInternalNote(id)}
                      />
                    );
                  }
                  const m = item.msg;
                  const i = item.msgIdx;
                  const rp = (m as any).raw_payload?.data;
                  const ctxRaw = rp?.context || rp?.contextInfo || rp?.message?.extendedTextMessage?.contextInfo || rp?.message?.contextInfo;
                  const rawQuotedWamid: string | null =
                    ctxRaw?.id || ctxRaw?.stanzaId || ctxRaw?.stanza_id || ctxRaw?.quoted_message_id || null;
                  const quotedMsg =
                    (m.reply_to_id ? msgsByIdMap.get(m.reply_to_id) : undefined) ??
                    (rawQuotedWamid ? msgsByIdMap.get(rawQuotedWamid) : undefined) ??
                    null;
                  const quotedSnippet = quotedMsg
                    ? {
                        sender:
                          quotedMsg.direcao === "saida"
                            ? quotedMsg.autor === "ia"
                              ? t("chat.agent_ai", undefined, "Agente IA")
                              : (quotedMsg.remetente_nome || (quotedMsg.user_id ? membersById[quotedMsg.user_id] : null) || t("chat.you_badge", undefined, "Tú"))
                            : isGrupo(active)
                              ? (quotedMsg.contato_nome ?? t("chat.contact", undefined, "Contacto"))
                              : (activeCard?.nome || activeConv?.nome || quotedMsg.contato_nome || t("chat.contact", undefined, "Contacto")),
                        text: stripAiMediaAnalysis(quotedMsg.texto) || (quotedMsg.midia_tipo ? `[${quotedMsg.midia_tipo}]` : ""),
                        id: quotedMsg.id,
                        wamid: quotedMsg.whatsapp_message_id ?? rawQuotedWamid,
                        mediaUrl: quotedMsg.midia_url ?? null,
                        mediaType: quotedMsg.midia_tipo ?? null,
                      }
                    : (() => {
                        const quotedTxt =
                          ctxRaw?.quotedMessage?.conversation ||
                          ctxRaw?.quotedMessage?.extendedTextMessage?.text ||
                          ctxRaw?.quoted_content ||
                          ctxRaw?.body ||
                          null;
                        if (quotedTxt || rawQuotedWamid) {
                          return {
                            sender: t("chat.quoted_message", undefined, "Mensagem citada"),
                            text: quotedTxt ? stripAiMediaAnalysis(quotedTxt) : t("chat.quoted_message", undefined, "Mensagem citada"),
                            id: null,
                            wamid: rawQuotedWamid,
                          };
                        }
                        return null;
                      })();
                  const prev = thread[i - 1];
                  const showSep = !prev || !isSameDay(prev.created_at, m.created_at);
                  return (
                    <div key={m.id} className="contents">
                      {showSep && (
                        <div key={`sep-${m.id}`} className="flex items-center justify-center my-2">
                          <span className="text-[11.5px] font-medium px-3 py-1 rounded-lg shadow-sm bg-card text-muted-foreground">
                            {formatDaySeparator(m.created_at)}
                          </span>
                        </div>
                      )}
                      <Bubble
                        m={m}
                        senderName={
                          m.remetente_nome ||
                          (m.user_id ? (membersById[m.user_id] ?? (m.user_id === userId && ctx.user.email ? ctx.user.email.split("@")[0] : null)) : null)
                        }
                        isMine={
                          Boolean(m.user_id && m.user_id === userId) &&
                          !isExternalEchoName(m.remetente_nome)
                        }
                        quotedSnippet={quotedSnippet}
                        companyId={companyId ?? ""}
                        onReply={handleReplyMsg}
                        onJumpToMessage={jumpToQuotedMessage}
                        onRetry={retryFailedMessage}
                        retryDisabled={!activeIsGrupo && isLineDisconnected && !activeSendInstance}
                        hasUnofficialInstance={instances.some(i => (i.provider === "dapi" || (i as any).provider_type === "dapi") && (i.status === "connected" || i.status === "open") && !i.paused)}
                        agentTraits={agentConfig?.avatar_traits}
                        agentAvatarUrl={agentConfig?.avatar_url}
                        instances={instances}
                        highlightText={inChatSearchOpen ? inChatQuery : undefined}
                        isFlashing={flashingMessageId === m.id}
                        canDeleteMessage={canDeleteChats}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Composer estilo WhatsApp */}
              <Composer
                key={active}
                active={active}
                activeName={activeGroup?.nome ?? activeCard?.nome ?? activeConv?.nome ?? null}
                isGroup={activeIsGrupo}
                allowedGroupInstanceIds={allowedGroupInstanceIds}
                channel={activeChannel}
                templates={templates}
                quickReplies={quickReplies}
                onQuickRepliesChanged={() => void reloadQuickReplies()}
                sending={sending}
                onSendText={(t) => void sendMsg(t)}
                members={members}
                onSendInternalNote={handleSendInternalNote}
                onTypingChange={signalComposerTyping}
                onRefreshRecent={companyId ? () => void refreshRecent(companyId) : undefined}
                companyId={companyId ?? ""}
                iaAtiva={activeIsGrupo ? false : iaRespondeAqui}
                groupReadOnly={activeIsGrupo && Boolean(groupPrefs.groups[active]?.readOnly)}
                onOpenGroupSettings={activeIsGrupo ? () => setShowDetails(true) : undefined}
                canTakeAssigned={canTakeAssigned}
                takingChat={takingChat}
                loadingCard={loadingActiveCard}
                onAssumir={() => void assumir()}
                onPauseIa={() => void toggleIa(false)}
                onEncaminhar={activeIsGrupo ? undefined : canTransfer ? () => setEncaminharOpen(true) : undefined}
                ownerId={activeIsGrupo ? (userId ?? null) : activeCard?.owner_id ?? null}
                currentUserId={userId ?? null}
                ownerNome={members.find((m) => m.user_id === activeCard?.owner_id)?.nome || "Humano"}
                replyTo={effectiveReplyTo}
                onCancelReply={() => setReplyTo(null)}
                agentTraits={agentConfig?.avatar_traits}
                agentAvatarUrl={agentConfig?.avatar_url}
                scheduleTarget={{ numero: active, nome: activeCard?.nome ?? activeConv?.nome ?? null, cardId: activeCard?.id }}
                onLocalMedia={addLocalMedia}
                onLocalMediaFail={removeLocalMsg}
                instances={instances}
                activeSendInstance={activeSendInstance}
                stickyInstance={stickyInstance}
                threadOriginInstance={threadOriginInstance}
                isLineDisconnected={isLineDisconnected}
                otherConnectedWa={otherConnectedWa}
                canManageConnection={canManageConnection}
                onNotifyAdmin={handleNotifyDisconnectedAdmin}
                onSelectInstance={(id) => setOverrideInstanceId(id)}
                lastIncomingAt={(() => {
                  const activeInstId = activeSendInstance?.id ?? null;
                  for (let i = msgs.length - 1; i >= 0; i--) {
                    const m = msgs[i];
                    if (m.direcao === "entrada" && (!activeInstId || !m.instance_id || m.instance_id === activeInstId)) {
                      return m.created_at;
                    }
                  }
                  return null;
                })()}
              />


            </>
          )}

        </section>

        {/* ============ RIGHT — DETAILS ============ */}
        {showDetails && active && (
          <>
            {/* backdrop só no mobile/tablet */}
            <button
              type="button"
              aria-label="Fechar detalhes"
              onClick={() => setShowDetails(false)}
              className="cc-details-backdrop fixed inset-0 z-40 bg-black/30 lg:hidden animate-sheet-fade"
            />
            <aside
              style={{ transform: sheetDrag ? `translateY(${sheetDrag}px)` : undefined, transition: sheetDragging ? "none" : "transform .22s ease" }}
              className="cc-details animate-sheet-up fixed inset-x-0 bottom-0 z-50 h-[78dvh] rounded-t-2xl shadow-lg flex flex-col bg-card lg:inbox-panel lg:static lg:z-auto lg:h-auto lg:w-full lg:shadow-none overflow-hidden min-w-0 lg:!transform-none"
            >
            <div
              onPointerDown={onSheetPointerDown}
              onPointerMove={onSheetPointerMove}
              onPointerUp={onSheetPointerUp}
              onPointerCancel={onSheetPointerUp}
              className="lg:hidden pt-3 pb-2 grid place-items-center touch-none cursor-grab active:cursor-grabbing"
            >
              <span className="h-1.5 w-12 rounded-full bg-[color:var(--hairline-strong)]" />
            </div>
            <header className="flex items-center justify-between px-5 py-3 lg:py-4 border-b border-[color:var(--hairline)]">
              <h3
                onPointerDown={onSheetPointerDown}
                onPointerMove={onSheetPointerMove}
                onPointerUp={onSheetPointerUp}
                onPointerCancel={onSheetPointerUp}
                className="flex-1 py-2 text-base font-bold text-foreground touch-none lg:touch-auto"
              >{activeIsGrupo ? tr("Detalles del grupo", "Detalhes do grupo", "Group details") : t("chat.lead_details", undefined, tr("Detalles del lead", "Detalhes do lead", "Lead details"))}</h3>
              <button
                type="button"
                onClick={() => setShowDetails(false)}
                aria-label={t("common.close")}
                className="size-9 grid place-items-center rounded-full text-muted-foreground hover:bg-[color:var(--panel-2)]"
              >
                <X className="size-4" />
              </button>
            </header>


            {active && activeIsGrupo ? (
              <GrupoDetailsPanel
                jid={active}
                companyId={companyId ?? undefined}
                nomeFallback={activeGroup?.nome ?? activeConv?.nome ?? activeCard?.nome ?? null}
                onGroupUpdated={() => {
                  void listarGruposFn()
                    .then((g: any) => setGrupos(Array.isArray(g) ? g : []))
                    .catch(() => {});
                }}
                onLeftGroup={(leftJid) => {
                  setGrupos((prev) => prev.filter((x) => x.jid !== leftJid));
                  if (active === leftJid) setActive(null);
                  setShowDetails(false);
                }}
                onOpenPrivate={(numero, nome) => {
                  setActive(numero);
                  setCards((current) => current[numero] ? current : ({ ...current, [numero]: { numero, nome, company_id: companyId } as any }));
                  setShowDetails(false);
                }}
              />
            ) : !active || !activeCard ? (
              <p className="text-xs text-muted-foreground text-center mt-6 px-4">
                {active ? "Sem card CRM para este contato." : "Selecione uma conversa para ver os detalhes."}
              </p>
            ) : (
              <div className="cc-lead-scroll flex-1 overflow-y-auto overflow-x-hidden min-w-0">
                <div className="cc-profile cc-avatar">
                  <AvatarViewer name={activeCard.nome || activeCard.numero} size={52} src={activeCard.foto_url ?? undefined} />
                  <div className="min-w-0">
                    <h4>{activeCard.nome || activeCard.numero}</h4>
                    <div className="cc-number">{activeCard.numero}</div>
                  </div>
                  <div className="cc-tags">
                    <LeadTagsInline
                      cardId={activeCard.id}
                      tags={activeCard.tags ?? []}
                      onChanged={() => { if (companyId) void refreshLeadData(companyId); }}
                    />
                  </div>
                </div>
                {companyId && (
                  <div className="min-w-0 [&_*]:min-w-0">
                    <LeadDetailsPanel
                      card={activeCard}
                      stages={stages}
                      members={members}
                      companyId={companyId}
                      onChanged={() => { if (companyId) void refreshLeadData(companyId); }}
                      onDeleted={() => {
                        setActive(null);
                        if (companyId) void refreshLeadData(companyId);
                      }}
                      hideConversation
                      operationalMode={operationalMode}
                    />
                  </div>
                )}
              </div>

            )}
            </aside>
          </>
        )}
      </div>

      <MediaLightbox />

      {companyId && (
        <LeadDrawer
          card={drawerCard} stages={stages} members={members} companyId={companyId}
          operationalMode={operationalMode}
          onClose={() => setDrawerCard(null)}
          onChanged={() => { if (companyId) void refreshLeadData(companyId); }}
        />
      )}

      <NewConversationDialog
        open={newConvOpen}
        onOpenChange={setNewConvOpen}
        onStart={(numero, nome) => {
          setNewConvOpen(false);
          setActive(numero);
          // Cria card placeholder na UI para aparecer na lista assim que enviar a 1ª msg
          if (nome) {
            setCards((c) => c[numero] ? c : ({ ...c, [numero]: { numero, nome, company_id: companyId } as any }));
          }
        }}
      />

      <ContactPickerDialog
        open={contactPickerOpen}
        onOpenChange={setContactPickerOpen}
        companyId={companyId}
        onPick={(numero, nome) => {
          setContactPickerOpen(false);
          setActive(numero);
          setCards((c) => c[numero] ? c : ({ ...c, [numero]: { numero, nome, company_id: companyId } as any }));
        }}
      />

      <Dialog open={finalizarDialogOpen} onOpenChange={setFinalizarDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("chat.finishModalTitle", "Finalizar Atención")}</DialogTitle>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              {operationalMode
                ? t("chat.finishOperationalDesc", "Revisa el registro de esta atención antes de finalizar.")
                : t("chat.finishStandardDesc", "¿Cómo deseas finalizar esta atención? Elige si quieres seguir siendo el responsable de este lead para próximos contactos.")}
            </p>
            {operationalMode && (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t("chat.dailyReportTitle", "Registro diario")}</span>
                  <Button type="button" variant="outline" size="sm" disabled={relatorioLoading} onClick={async () => {
                    if (!active) return;
                    setRelatorioLoading(true);
                    try {
                      const s = await sugerirRelatorioFn({ data: { numero: active, language } });
                      setRelatorio((r) => ({ ...r, ...s, aiSugerido: true }));
                    } catch (e: any) { toast.error(e?.message ?? t("chat.aiAnalyzeError", "No se pudo analizar.")); }
                    finally { setRelatorioLoading(false); }
                  }}><Sparkles className="mr-1.5 size-3.5" />{t("chat.suggestWithAi", "Sugerir con IA")}</Button>
                </div>
                <div><label className="text-xs font-medium">{t("chat.reportClientRequest", "Solicitud del cliente")}</label><textarea className="mt-1 min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm" value={relatorio.solicitacao} onChange={(e) => setRelatorio({ ...relatorio, solicitacao: e.target.value })} /></div>
                <div><label className="text-xs font-medium">{t("chat.reportResolution", "Solución o seguimiento")}</label><textarea className="mt-1 min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm" value={relatorio.resolucao} onChange={(e) => setRelatorio({ ...relatorio, resolucao: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={relatorio.situacao} onChange={(e) => setRelatorio({ ...relatorio, situacao: e.target.value as AtendimentoSituacao })}><option value="resolvido">{t("chat.reportResolved", "Resuelto")}</option><option value="pendente">{t("chat.reportPending", "Pendiente")}</option></select>
                  {relatorio.situacao === "pendente" && <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={relatorio.pendenteCom} onChange={(e) => setRelatorio({ ...relatorio, pendenteCom: e.target.value })}><option value="">{t("chat.reportCurrentOwner", "Responsable actual")}</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.nome || m.email || t("common.user", "Usuario")}</option>)}</select>}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3">
              <Button 
                variant="outline" 
                className="justify-start h-auto py-3 px-4 border-emerald-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200"
                disabled={relatorioLoading}
                onClick={() => void (operationalMode ? finalizarComRelatorio(true) : finalizar(true))}
              >
                <div className="text-left">
                  <div className="font-semibold text-sm">{t("chat.finishKeepOwnerTitle", "Finalizar y mantener como responsable")}</div>
                  <div className="text-[11px] opacity-80">{t("chat.finishKeepOwnerDesc", "El próximo contacto de este lead llegará directo a ti.")}</div>
                </div>
              </Button>
              <Button 
                variant="outline" 
                className="justify-start h-auto py-3 px-4 border-blue-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                disabled={relatorioLoading}
                onClick={() => void (operationalMode ? finalizarComRelatorio(false) : finalizar(false))}
              >
                <div className="text-left">
                  <div className="font-semibold text-sm">{t("chat.finishReleaseOwnerTitle", "Finalizar y liberar responsable")}</div>
                  <div className="text-[11px] opacity-80">{t("chat.finishReleaseOwnerDesc", "El lead volverá a triaje (IA o cola) en el próximo contacto.")}</div>
                </div>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resumoOpen} onOpenChange={setResumoOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles className="size-4" /> Resumo da conversa</DialogTitle>
          </DialogHeader>
          {resumoLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" /> Analisando a conversa…
            </div>
          ) : (
            <div className="text-sm whitespace-pre-wrap leading-relaxed">{resumoTexto}</div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={sentOpen} onOpenChange={setSentOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Gauge className="size-4" /> Sentimento do cliente</DialogTitle>
          </DialogHeader>
          {sentLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" /> Analisando a conversa…
            </div>
          ) : sentRes ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge
                  className={
                    sentRes.humor === "positivo"
                      ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/30"
                      : sentRes.humor === "negativo"
                        ? "bg-red-500/15 text-red-600 border-red-500/30"
                        : "bg-amber-500/15 text-amber-600 border-amber-500/30"
                  }
                >
                  {sentRes.humor === "positivo" ? "Satisfeito" : sentRes.humor === "negativo" ? "Insatisfeito" : "Neutro"}
                </Badge>
                <span className="text-xs text-muted-foreground">Nota {sentRes.nota}/10</span>
                {sentRes.risco && (
                  <Badge variant="destructive" className="text-[11px]">Risco de perda</Badge>
                )}
              </div>
              {sentRes.motivo && <p className="text-sm leading-relaxed">{sentRes.motivo}</p>}
              {!!sentRes.sinais?.length && (
                <ul className="space-y-1">
                  {sentRes.sinais.map((s: string, i: number) => (
                    <li key={i} className="text-xs text-muted-foreground border-l-2 border-border pl-2 italic">“{s}”</li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={takeConfirmOpen} onOpenChange={(o) => { if (!takingChat) setTakeConfirmOpen(o); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Hand className="size-4 text-[color:var(--brand)]" />
              {t("chat.takeConfirmTitle", "Tomar chat asignado")}
            </DialogTitle>
            <DialogDescription>
              {`${t("chat.chatBelongsTo", "Este chat es de")} ${members.find((m) => m.user_id === activeCard?.owner_id)?.nome || t("chat.anotherAgent", "otro atendente")}. ${t("chat.takeConfirmDesc", "Si lo tomas, pasará a tu bandeja, se registrará en el chat y se notificará al responsable anterior.")}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label className="text-xs font-medium text-foreground">
              {t("chat.takeReasonLabel", "Motivo (opcional)")}
            </label>
            <Input
              value={takeConfirmReason}
              onChange={(e) => setTakeConfirmReason(e.target.value)}
              placeholder={t("chat.takeReasonPlaceholder", "Ej.: Cliente pidió seguimiento urgente / compañero en pausa")}
              maxLength={400}
              disabled={takingChat}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={takingChat} onClick={() => setTakeConfirmOpen(false)}>
              {t("common.cancel", "Cancelar")}
            </Button>
            <Button
              type="button"
              disabled={takingChat}
              className="bg-[color:var(--brand)] text-primary-foreground hover:bg-[color:var(--brand-strong)]"
              onClick={async () => {
                setTakingChat(true);
                try {
                  setTakeConfirmOpen(false);
                  await assumir({ reason: takeConfirmReason.trim() || undefined, skipConfirm: true });
                } finally {
                  setTakingChat(false);
                }
              }}
            >
              {takingChat ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Hand className="size-3.5 mr-1.5" />}
              {t("chat.takeConfirmAction", "Sí, tomar chat")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>

  );
}

function DataRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[color:var(--panel)]">
      <span className="text-[11.5px] text-muted-foreground">{label}</span>
      <span className={`text-[12.5px] font-medium text-right ${mono ? "font-mono" : ""}`}>{value}</span>
    </div>
  );
}

function MiniChip({ children, tone }: { children: React.ReactNode; tone: "brand" | "ai" | "human" | "done" | "warn" }) {
  const style: Record<string, string> = {
    brand: "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]",
    ai: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    human: "bg-muted text-muted-foreground",
    done: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold max-w-full truncate px-1.5 py-0.5 rounded-md ${style[tone]}`}
    >
      {children}
    </span>
  );
}

function StageChip({ nome, cor }: { nome: string; cor: string | null }) {
  const c = cor || "#8AA89A";
  return (
    <span
      className="inline-flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-md text-foreground"
      style={{ backgroundColor: `${c}1a` }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: c }} />
      {nome}
    </span>
  );
}

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const MORE_REACTIONS = ["👏", "🎉", "🔥", "✅", "🤔", "😍", "😡", "💯", "🙌", "🤝", "✨", "😅"];

const Bubble = memo(function Bubble({
  m,
  quotedSnippet,
  companyId,
  onReply,
  onJumpToMessage,
  onRetry,
  retryDisabled,
  agentTraits,
  agentAvatarUrl,
  hasUnofficialInstance,
  instances = [],
  highlightText,
  isFlashing,
  senderName,
  isMine = false,
  canDeleteMessage = true,
}: {
  m: Msg;
  quotedSnippet?: { sender: string; text: string; id?: string | null; wamid?: string | null; mediaUrl?: string | null; mediaType?: string | null } | null;
  companyId: string;
  onReply?: (m: Msg) => void;
  onJumpToMessage?: (targetId?: string | null, fallbackWamid?: string | null) => void;
  onRetry?: (m: Msg) => Promise<void> | void;
  retryDisabled?: boolean;
  agentTraits?: any;
  agentAvatarUrl?: string;
  hasUnofficialInstance?: boolean;
  instances?: InstanceItem[];
  highlightText?: string;
  isFlashing?: boolean;
  senderName?: string | null;
  isMine?: boolean;
  canDeleteMessage?: boolean;
}) {
  const instanceMeta = getInstanceVisualMeta(m.instance_id, m.provider, instances);
  const { t, tr, language } = useLanguage();
  const isOut = m.direcao === "saida";
  const ia = m.autor === "ia";
  const automacao = m.autor === "automacao";
  const templateData = parseTemplateData(m);
  const media = m.midia_tipo && m.midia_url ? { tipo: m.midia_tipo, url: m.midia_url, nome: m.midia_nome, mime: m.midia_mime } : null;
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const reactAfterMenu = useRef(false);
  const [showAllReactions, setShowAllReactions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(m.texto);

  const reactFn = useServerFn(reactMessage);
  const editFn = useServerFn(editMessage);
  const deleteFn = useServerFn(deleteMessage);

  async function removeMessage() {
    if (busy) return;
    const ok = window.confirm(
      isOut
        ? t("chat.confirm_delete_message_wa", undefined, "Apagar esta mensagem no WhatsApp e no sistema?")
        : t("chat.confirm_delete_message_sys", undefined, "Remover esta mensagem do histórico do sistema?"),
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res: any = await deleteFn({ data: { messageId: m.id } });
      toast.success(res?.syncedToWhatsapp ? t("chat.message_deleted_wa", undefined, "Mensagem apagada no WhatsApp") : t("chat.message_deleted_sys", undefined, "Mensagem removida do histórico"));
    } catch (e: any) {
      toast.error(e?.message ?? t("common.delete_error", undefined, "Não foi possível apagar"));
    } finally {
      setBusy(false);
    }
  }

  async function rate(rating: "up" | "down") {
    if (busy || feedback || !companyId) return;
    setBusy(true);
    try {
      let nota: string | null = null;
      if (rating === "down") {
        const r = window.prompt(tr("¿Qué estuvo mal? (opcional)", "O que estava errado? (opcional)", "What was wrong? (optional)"));
        nota = r?.trim() || null;
      }
      const { error } = await supabase.from("agent_feedback").insert({
        company_id: companyId, rating, nota,
        mensagem_texto: m.texto || "", mensagem_id: m.id, numero: m.numero,
      });
      if (error) {
        toast.error(tr("No se pudo guardar el feedback", "Não foi possível salvar o feedback", "Could not save feedback"));
        return;
      }
      setFeedback(rating);
      toast.success(
        rating === "up"
          ? tr("¡Gracias! La IA mantendrá este estándar.", "Obrigado! A IA vai manter esse padrão.", "Thanks! The AI will keep this pattern.")
          : tr("Anotado. La IA evitará este tipo de respuesta.", "Anotado. A IA vai evitar esse tipo de respuesta.", "Noted. The AI will avoid this type of response."),
      );
    } catch {
      toast.error(tr("No se pudo guardar el feedback", "Não foi possível salvar o feedback", "Could not save feedback"));
    } finally {
      setBusy(false);
    }
  }

  async function react(emoji: string) {
    setShowReactions(false);
    setShowAllReactions(false);
    const next = m.reacao === emoji ? null : emoji;
    try {
      await reactFn({ data: { messageId: m.id, emoji: next } });
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al reaccionar", "Falha ao reagir", "Failed to react"));
    }
  }

  async function saveEdit() {
    const tVal = editText.trim();
    if (!tVal || tVal === m.texto) { setEditing(false); return; }
    try {
      const res: any = await editFn({ data: { messageId: m.id, texto: tVal } });
      if (res?.ok === false) { toast.error(res.error ?? t("chat.message_edit_failed", undefined, "Falha ao editar")); return; }
      setEditing(false);
      toast.success(t("chat.message_edited", undefined, "Mensagem editada"));
    } catch (e: any) { toast.error(e?.message ?? t("chat.message_edit_failed", undefined, "Falha ao editar")); }
  }

  const ageMs = Date.now() - new Date(m.created_at).getTime();
  const isOfficialMessage = m.provider === "dapi_official" || m.provider === "oficial_meta";
  const isDeleted = Boolean(m.deletado_em || m.texto === "🚫 Mensagem apagada");
  // Borrar y editar solo están disponibles si se tiene conectada la API No Oficial (Meta Oficial no lo soporta)
  const canEdit = !isDeleted && isOut && !isOfficialMessage && !!hasUnofficialInstance && m.autor !== "ia" && m.autor !== "automacao" && !!m.texto && !media && ageMs < 15 * 60 * 1000 && (m as any).status_envio !== "erro" && (m as any).status_envio !== "falha";
  const canDelete = canDeleteMessage && !isDeleted && (isOut ? (!isOfficialMessage && !!hasUnofficialInstance) : true);

  return (
    <div
      id={`msg-${m.id}`}
      data-side={isOut ? "out" : "in"}
      className={`cc-message flex ${isOut ? "justify-end" : "justify-start"} group relative scroll-my-16`}
      onDoubleClick={() => onReply?.(m)}
    >
      <ForwardMessageDialog open={forwardOpen} onOpenChange={setForwardOpen} messageId={m.id} />
      <div className={cn("cc-message-body relative min-w-0", m.reacao && "mb-2")}>
        <div
          className={cn(
            "cc-bubble relative",
            isFlashing && "ring-4 ring-amber-400 dark:ring-amber-300 ring-offset-2 scale-[1.01] shadow-lg animate-pulse"
          )}
        >
          {!editing && (
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={t("common.more", undefined, "Mais ações")} className={cn(
                  "cc-more absolute top-0 right-0 grid size-7 place-items-center rounded-lg transition-opacity text-muted-foreground",
                  menuOpen ? "opacity-100" : "opacity-60 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 hover:opacity-100",
                )}>
                  <ChevronDown className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align={isOut ? "end" : "start"}
                className="z-50"
                onCloseAutoFocus={(event) => {
                  // Hand focus to the picker after the menu releases its focus trap.
                  if (!reactAfterMenu.current) return;
                  event.preventDefault();
                  reactAfterMenu.current = false;
                  setShowReactions(true);
                }}
              >
                <DropdownMenuItem onClick={() => onReply?.(m)}><Reply className="mr-2 size-4" />{t("chat.reply", undefined, "Responder")}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setForwardOpen(true)}><Forward className="mr-2 size-4" />{t("chat.forward", undefined, "Encaminhar")}</DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    reactAfterMenu.current = true;
                  }}
                >
                  <Smile className="mr-2 size-4" />
                  {t("chat.react", undefined, "Reagir")}
                </DropdownMenuItem>
                {media?.url && <DropdownMenuItem onClick={() => { const a = document.createElement("a"); a.href = media.url; a.download = media.nome || "arquivo"; a.target = "_blank"; a.click(); }}><Download className="mr-2 size-4" />{t("chat.download", undefined, "Baixar")}</DropdownMenuItem>}
                {canEdit && <DropdownMenuItem onClick={() => { setEditText(m.texto); setEditing(true); }}><Pencil className="mr-2 size-4" />{t("common.edit", undefined, "Editar")}</DropdownMenuItem>}
                {canDelete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive" onClick={() => void removeMessage()}><Trash2 className="mr-2 size-4" />{t("common.delete", undefined, "Apagar")}</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {!isOut && (instanceMeta || (m.numero?.includes("@g.us") && m.contato_nome)) && (
            <div className="flex items-center flex-wrap gap-1.5 mb-1.5">
              {m.numero?.includes("@g.us") && m.contato_nome && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[color:var(--brand-text)]">
                  <UserRound className="size-2.5 shrink-0" />
                  <span>{m.contato_nome}</span>
                </span>
              )}
              {instanceMeta && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground"
                >
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: instanceMeta.color }} />
                  <span>{instanceMeta.name}</span>
                </span>
              )}
            </div>
          )}
          {quotedSnippet && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                if (quotedSnippet.id || quotedSnippet.wamid) {
                  onJumpToMessage?.(quotedSnippet.id ?? null, quotedSnippet.wamid ?? null);
                }
              }}
              className="cc-quote cursor-pointer text-left flex items-center gap-2"
              title={t("chat.go_to_quoted", undefined, "Ir para a mensagem citada")}
            >
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{quotedSnippet.sender}</strong>
                <span className="block truncate">{quotedSnippet.text}</span>
              </span>
              {quotedSnippet.mediaType && (
                <QuotedMediaThumb
                  messageId={quotedSnippet.id}
                  tipo={quotedSnippet.mediaType}
                  url={quotedSnippet.mediaUrl}
                />
              )}
            </div>
          )}
          {isOut && (() => {
            const isPhoneEcho = isExternalEchoName(senderName);
            const displayEchoLabel =
              senderName === "WhatsApp (celular)" || senderName === "WhatsApp externo"
                ? t("chat.externalWhatsapp", "WhatsApp externo")
                : senderName;
            const humanAuthorLabel = isPhoneEcho
              ? displayEchoLabel
              : isMine
                ? (senderName ? `${senderName} (${t("chat.you_badge", undefined, "Tú")})` : t("chat.you_badge", undefined, "Tú"))
                : (senderName || t("chat.attendant", undefined, "Atendente"));
            return (
              <div className="cc-author flex items-center flex-wrap gap-1.5 mb-1">
                {ia && (agentTraits || agentAvatarUrl) ? (
                  <div className="size-5 rounded-md overflow-hidden bg-blue-100 flex items-center justify-center shrink-0">
                    <AgentAvatar traits={agentTraits} avatarUrl={agentAvatarUrl} size={20} />
                  </div>
                ) : null}
                {ia ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-blue-400/20 text-blue-100 border border-blue-300/30">
                    {t("chat.agent_ai", undefined, "⚡ Agente IA")}
                  </span>
                ) : automacao ? (
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-purple-400/20 text-purple-100 border border-purple-300/30">
                    {t("chat.automation_step", undefined, "🤖 Automação da etapa")}
                  </span>
                ) : templateData.isTemplate ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider opacity-85">
                      {t("chat.template_badge", undefined, "📑 Plantilla")}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[8.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-white/20 text-white border border-white/25">
                      Interactivo
                    </span>
                    {humanAuthorLabel && (
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full bg-white/15 text-white/95">
                        <UserRound className="size-2.5 shrink-0" />
                        {humanAuthorLabel}
                      </span>
                    )}
                  </>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-semibold"
                    title={
                      isPhoneEcho
                        ? t("chat.externalWhatsappTooltip", "Enviado desde el teléfono o WhatsApp Web externo")
                        : (humanAuthorLabel ?? undefined)
                    }
                  >
                    {isPhoneEcho ? (
                      <Smartphone className="size-2.5 shrink-0" />
                    ) : isMine ? (
                      <UserRound className="size-2.5 shrink-0" />
                    ) : (
                      <UserCheck className="size-2.5 shrink-0" />
                    )}
                    <span>{humanAuthorLabel}</span>
                  </span>
                )}
                {instanceMeta && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground ml-auto"
                    title={`Enviado por: ${instanceMeta.name}`}
                  >
                    <span className="size-1.5 rounded-full" style={{ backgroundColor: instanceMeta.color }} />
                    <span>{instanceMeta.name}</span>
                  </span>
                )}
              </div>
            );
          })()}
          {media && (
            <ChatMedia messageId={m.id} tipo={media.tipo} url={media.url} nome={media.nome} outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && m.midia_tipo && (
            <ChatMedia messageId={m.id} tipo={m.midia_tipo} url={m.midia_url || null} nome={m.midia_nome} outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && !m.midia_tipo && (m.texto === "Sticker" || (m as any).raw_payload?.data?.type === "sticker") && (
            <ChatMedia messageId={m.id} tipo="sticker" url={(m as any).raw_payload?.data?.media_url || null} nome="Sticker" outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && !m.midia_tipo && !m.texto && (() => {
            const rawData = (m as any).raw_payload?.data || {};
            const rawType = String(rawData?.type || rawData?.raw_type || "").toLowerCase();
            const rawReferral = rawData?.referral;
            const hasMediaHints = Boolean(
              rawData?.media_url ||
              rawData?.media_data ||
              rawData?.mimetype ||
              rawData?.filename,
            );
            if (rawReferral) {
              const refText = rawReferral?.welcome_message?.text || rawReferral?.body || rawReferral?.headline || "Anuncio Meta Ads";
              return (
                <div className="mb-1 rounded-md bg-black/5 px-2.5 py-1.5 text-[12.5px]">
                  {rawReferral?.headline && (
                    <div className="text-[11px] font-semibold opacity-75 mb-0.5">{rawReferral.headline}</div>
                  )}
                  <div className="opacity-90">{refText}</div>
                </div>
              );
            }
            if (rawType === "unsupported" || ((rawType === "text" || !m.whatsapp_message_id) && !hasMediaHints)) {
              return (
                <div className="mb-1 flex items-center gap-1.5 rounded-md bg-black/5 px-2.5 py-1.5 text-[12px] italic opacity-75">
                  <span>{t("chat.unsupported_message", undefined, "Mensaje no soportado")}</span>
                </div>
              );
            }
            if (m.whatsapp_message_id) {
              return (
                <ChatMedia messageId={m.id} tipo="unknown" url={null} nome={null} outbound={isOut} onOpen={openMediaLightbox} />
              );
            }
            return null;
          })()}
          {isDeleted ? (
            <div className="italic opacity-60 flex items-center gap-1.5 text-[12.5px] py-0.5">
              <span className="text-[12px] opacity-70">🚫</span>
              <span>{t("chat.deleted_message", undefined, "Esta mensagem foi apagada")}</span>
            </div>
          ) : editing ? (
            <div className="flex flex-col gap-2 min-w-[240px]">
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                autoFocus
                rows={3}
                className="w-full text-[13px] rounded-md p-2 bg-white/10 text-inherit border border-white/20 outline-none resize-none"
              />
              <div className="flex justify-end gap-1.5">
                <button onClick={() => { setEditing(false); setEditText(m.texto); }} className="text-[11px] px-2 py-1 rounded bg-white/10 hover:bg-white/20">{t("common.cancel", undefined, "Cancelar")}</button>
                <button onClick={() => void saveEdit()} className="text-[11px] px-2 py-1 rounded bg-white/25 hover:bg-white/35 font-semibold">{t("common.save", undefined, "Salvar")}</button>
              </div>
            </div>
          ) : (
            <>
              {templateData.title && (
                <div className="text-[12.5px] font-bold opacity-95 pb-1 mb-1.5 border-b border-white/20">
                  {templateData.title}
                </div>
              )}
              {m.texto && !(m.midia_tipo === "sticker" || media?.tipo === "sticker" || (m.texto === "Sticker" && ((m as any).raw_payload?.data?.media_url || (m as any).raw_payload?.data?.type === "sticker"))) && !(media && (media.tipo === "audio" || (media.tipo === "document" && m.texto.startsWith("📎")))) && (
                parseLocationText(m.texto)
                  ? <ChatLocation loc={parseLocationText(m.texto)!} outbound={isOut} onForward={() => setForwardOpen(true)} />
                  : (
                    m.texto === "[ÁUDIO]" ? null : (
                      <FormattedMessageText text={cleanDisplayText(m.texto)} className="text-[14px] sm:text-[14px]" highlightText={highlightText} />
                    )
                  )
              )}
              {templateData.footer && (
                <div className="text-[11px] opacity-75 pt-1 mt-1 italic">
                  {templateData.footer}
                </div>
              )}
              {templateData.buttons.length > 0 && (
                <div className="mt-2.5 pt-2 border-t border-white/20 flex flex-col gap-1.5">
                  {templateData.buttons.map((btn, bIdx) => (
                    <div
                      key={bIdx}
                      className={cn(
                        "w-full py-1.5 px-3 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5 select-none transition-colors",
                        isOut
                          ? "bg-card/50 text-foreground border border-border/50"
                          : "bg-muted text-foreground border border-border"
                      )}
                    >
                      {btn.type === "url" ? (
                        <ExternalLink className="size-3 opacity-80" />
                      ) : btn.type === "call" || btn.type === "phone_number" ? (
                        <Phone className="size-3 opacity-80" />
                      ) : (
                        <Reply className="size-3 opacity-80" />
                      )}
                      <span>{btn.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="cc-time mt-0.5 flex items-center justify-end gap-2 text-[10.5px] tabular-nums text-muted-foreground">
            <div className="flex items-center gap-1.5">
              {ia && (
                <span className="flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-tight bg-blue-100/50 text-blue-700 px-1 rounded">
                  <Bot className="size-2" /> IA
                </span>
              )}
              <span className="flex items-center gap-1">
                {new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                {m.deletado_em ? <span className="italic">· apagada</span> : m.editado_em ? <span className="italic">· editada</span> : null}
                {isOut && m.status_envio === "pendente" && <span className="italic">· enviando</span>}
                {isOut && m.status_envio === "falha" && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-300">
                    <span>· falhou</span>
                    {!isDeleted && !media && m.texto && onRetry && (
                      <button
                        type="button"
                        disabled={retryDisabled || retrying}
                        title={retryDisabled ? "Linha desconectada — reconecte ou selecione outra linha" : "Reintentar envio"}
                        onClick={async () => {
                          if (retrying || retryDisabled) return;
                          setRetrying(true);
                          try {
                            await onRetry(m);
                          } finally {
                            setRetrying(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/10 hover:bg-red-500/20 text-[11px] font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <RotateCcw className={`size-2.5 ${retrying ? "animate-spin" : ""}`} />
                        <span>{retrying ? "Reenviando…" : "Reintentar"}</span>
                      </button>
                    )}
                  </span>
                )}
                {isOut && m.status_envio === "enviado" && <Check className="size-4" />}
                {isOut && ["recebido", "entregue", "delivered"].includes(m.status_envio || "") && (
                  <CheckCheck className="size-4" />
                )}
                {isOut && ["visto", "lido", "read"].includes(m.status_envio || "") && (
                  <CheckCheck className="size-4 text-sky-600 dark:text-sky-300" />
                )}
              </span>
            </div>
            {isOut && ia && (
              <span className="flex items-center gap-1">
                <button type="button" onClick={() => rate("up")} disabled={busy || !!feedback}
                  className={`hover:opacity-100 transition ${feedback === "up" ? "opacity-100" : "opacity-60"}`} title="Boa resposta">
                  <ThumbsUp className="size-3" />
                </button>
                <button type="button" onClick={() => rate("down")} disabled={busy || !!feedback}
                  className={`hover:opacity-100 transition ${feedback === "down" ? "opacity-100" : "opacity-60"}`} title="Resposta ruim">
                  <ThumbsDown className="size-3" />
                </button>
              </span>
            )}
          </div>
        </div>

        {/* Reação existente */}
        {m.reacao && (
          <button
            onClick={() => void react(m.reacao!)}
            className={`absolute -bottom-2 ${isOut ? "right-2" : "left-2"} px-1.5 py-0.5 rounded-full bg-[color:var(--panel)] border border-[color:var(--hairline)] text-[13px] shadow-sm`}
            title="Remover reação"
          >
            {m.reacao}
          </button>
        )}
      </div>
      {!editing && (
        <div className="cc-message-actions" onDoubleClick={(event) => event.stopPropagation()}>
          <Popover
            open={showReactions}
            onOpenChange={(open) => {
              setShowReactions(open);
              if (!open) setShowAllReactions(false);
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                title={t("chat.react", undefined, "Reagir")}
                aria-label={t("chat.react", undefined, "Reagir")}
              >
                <Smile className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              collisionPadding={8}
              aria-label={t("chat.react", undefined, "Reagir")}
              className="cc-reactions w-fit max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-2xl p-1.5"
            >
              <div className="flex gap-1">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-pressed={m.reacao === emoji}
                    onClick={() => void react(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={showAllReactions}
                  onClick={() => setShowAllReactions((v) => !v)}
                  aria-label={{ pt: "Mais emojis", es: "Más emojis", en: "More emojis" }[language]}
                >
                  <Plus className="size-4" />
                </button>
              </div>
              {showAllReactions && (
                <div className="mt-1 grid grid-cols-6 justify-items-center gap-1">
                  {MORE_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-pressed={m.reacao === emoji}
                      onClick={() => void react(emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
          {!isDeleted && onReply && (
            <button
              type="button"
              onClick={() => onReply(m)}
              title={t("chat.reply", undefined, "Responder")}
              aria-label={t("chat.reply", undefined, "Responder")}
            >
              <Reply className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});


/* =============== Composer estilo WhatsApp =============== */
function SystemEventPill({ event, createdAt }: { event: ChatSystemEventPayload; createdAt: string }) {
  const { t } = useLanguage();
  const timeStr = new Date(createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const targetChain = [event.setorNome, event.etapaNome, event.targetName].filter(Boolean).join(" / ");
  let summary = "";
  if (event.kind === "taken") {
    summary = event.prevOwnerName
      ? `${event.actor} ${t("chat.sysTakenFrom", "tomó este chat")} (${t("chat.sysPrevOwner", "antes de")} ${event.prevOwnerName})`
      : `${event.actor} ${t("chat.sysTaken", "tomó este chat")}`;
  } else if (event.kind === "transferred") {
    summary = `${event.actor} ${
      event.reason === "invite"
        ? t("chat.sysInvited", "envió invitación a")
        : t("chat.sysTransferred", "transfirió a")
    } ${targetChain || t("chat.anotherAgent", "otro responsable")}`;
  } else if (event.kind === "invite_accepted") {
    summary = `${event.actor} ${t("chat.sysInviteAccepted", "aceptó la transferencia")}`;
  } else if (event.kind === "invite_declined") {
    summary = `${event.actor} ${t("chat.sysInviteDeclined", "rechazó la transferencia")}`;
  } else if (event.kind === "closed") {
    summary = `${event.actor} ${t("chat.sysClosed", "finalizó la atención")}${event.keepOwner === false ? ` · ${t("chat.sysReleased", "liberó responsable")}` : ""}`;
  }

  return (
    <div className="flex justify-center my-1.5">
      <div className="inline-flex flex-wrap items-center justify-center gap-1.5 max-w-[90%] rounded-full border border-[color:var(--hairline)] bg-[color:var(--panel)]/90 px-3 py-1 text-[11px] text-muted-foreground shadow-2xs">
        {event.kind === "transferred" || event.kind === "invite_accepted" || event.kind === "invite_declined" ? (
          <Forward className="size-3 shrink-0 text-[color:var(--brand)]" />
        ) : event.kind === "closed" ? (
          <CheckCircle2 className="size-3 shrink-0 text-emerald-500" />
        ) : (
          <UserCheck className="size-3 shrink-0 text-[color:var(--brand)]" />
        )}
        <span className="font-medium text-foreground/85">{summary}</span>
        {event.kind === "taken" && event.reason && (
          <span className="text-[10.5px] opacity-85">· “{event.reason}”</span>
        )}
        <span className="text-[10px] opacity-65 tabular-nums">· {timeStr}</span>
      </div>
    </div>
  );
}

function MentionSuggestionList({
  members,
  currentUserId,
  mentionQuery,
  onPick,
}: {
  members: Member[];
  currentUserId: string | null;
  mentionQuery: string | null;
  onPick: (mb: Member) => void;
}) {
  if (mentionQuery === null) return null;
  const q = mentionQuery.toLowerCase();
  const filtered = (members || [])
    .filter((mb) => mb.user_id && mb.user_id !== currentUserId && (mb.nome || "").toLowerCase().includes(q))
    .slice(0, 6);
  if (filtered.length === 0) return null;
  return (
    <div className="absolute bottom-full left-3 mb-1 w-64 rounded-lg border border-border bg-popover shadow-lg z-30 py-1 max-h-48 overflow-auto">
      {filtered.map((mb) => (
        <button
          key={mb.user_id}
          type="button"
          onClick={() => onPick(mb)}
          className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted flex items-center justify-between gap-2"
        >
          <span className="font-medium truncate">{mb.nome || mb.email}</span>
        </button>
      ))}
    </div>
  );
}

const InternalNoteBubble = memo(function InternalNoteBubble({
  note,
  canDelete,
  onDelete,
}: {
  note: ChatInternalNote;
  canDelete: boolean;
  onDelete: (id: string) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="flex justify-center my-1">
      <div className="max-w-[85%] sm:max-w-[75%] rounded-xl border border-amber-300/80 bg-amber-50/90 dark:bg-amber-950/35 dark:border-amber-700/60 px-3.5 py-2 shadow-xs text-xs">
        <div className="flex items-center justify-between gap-3 mb-1">
          <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
            <Lock className="size-3 shrink-0" />
            <span>{t("chat.internalNoteBadge", "Nota interna")}</span>
            <span className="font-normal opacity-75">· {note.author_name}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-amber-700/80 dark:text-amber-400/80">
            <span>{new Date(note.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            {canDelete && (
              <button
                type="button"
                onClick={() => onDelete(note.id)}
                className="hover:text-destructive transition-colors"
                title={t("chat.deleteNote", "Eliminar nota")}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>
        <div className="whitespace-pre-wrap break-words text-amber-950 dark:text-amber-100 leading-relaxed">
          {note.body}
        </div>
      </div>
    </div>
  );
});

function Composer({
  active, activeName, isGroup = false, groupReadOnly = false, onOpenGroupSettings, allowedGroupInstanceIds, channel = "whatsapp", templates, quickReplies, onQuickRepliesChanged, sending, onSendText, companyId, iaAtiva, canTakeAssigned = true, takingChat = false, loadingCard = false, onAssumir, onPauseIa, onEncaminhar, replyTo, onCancelReply,
  ownerId, currentUserId, ownerNome, agentTraits, agentAvatarUrl, scheduleTarget, onLocalMedia, onLocalMediaFail,
  instances = [], activeSendInstance, stickyInstance, threadOriginInstance, isLineDisconnected = false, otherConnectedWa = [], canManageConnection = false, onNotifyAdmin, onSelectInstance,
  members = [], onSendInternalNote, onTypingChange, onRefreshRecent, lastIncomingAt = null,
}: {
  active: string;
  activeName: string | null;
  isGroup?: boolean;
  groupReadOnly?: boolean;
  onOpenGroupSettings?: () => void;
  allowedGroupInstanceIds?: string[];
  channel?: CanalChat;
  templates: MessageTemplate[];
  quickReplies: QuickReply[];
  onQuickRepliesChanged?: () => void;
  sending: boolean;
  onSendText: (t: string) => void;
  companyId: string;
  iaAtiva: boolean;
  canTakeAssigned?: boolean;
  takingChat?: boolean;
  loadingCard?: boolean;
  onAssumir: () => void;
  onPauseIa?: () => void;
  onEncaminhar?: () => void;
  replyTo?: Msg | null;
  onCancelReply?: () => void;
  ownerId: string | null;
  currentUserId: string | null;
  ownerNome?: string | null;
  agentTraits?: any;
  agentAvatarUrl?: string;
  scheduleTarget: { numero: string; nome: string | null; cardId?: string };
  onLocalMedia?: (url: string, tipo: string, mime?: string | null) => string;
  onLocalMediaFail?: (id: string) => void;
  instances?: InstanceItem[];
  activeSendInstance?: InstanceItem | null;
  stickyInstance?: InstanceItem | null;
  threadOriginInstance?: InstanceItem | null;
  isLineDisconnected?: boolean;
  otherConnectedWa?: InstanceItem[];
  canManageConnection?: boolean;
  onNotifyAdmin?: () => Promise<void> | void;
  onSelectInstance?: (id: string | null) => void;
  members?: Member[];
  onSendInternalNote?: (body: string, mentionedUserIds: string[]) => Promise<void>;
  onTypingChange?: (isTyping: boolean) => void;
  onRefreshRecent?: () => void;
  lastIncomingAt?: string | null;
}) {
  const connectedInstances = (instances || []).filter((i) => (i.status === "connected" || i.status === "open" || i.provider?.startsWith("meta_") || i.provider === "telegram") && !i.paused);
  const waInstances = (instances || []).filter((i) => {
    const up = (i.status === "connected" || i.status === "open") && !i.paused;
    if (!up) return false;
    if (isGroup) {
      const isDapiQr = i.provider === "dapi" || (!i.provider && (i as any).provider_type !== "dapi_official");
      if (!isDapiQr) return false;
      if (allowedGroupInstanceIds && allowedGroupInstanceIds.length > 0) {
        return allowedGroupInstanceIds.includes(i.id);
      }
      return true;
    }
    return instanceMatchesChannel(i, "whatsapp");
  });
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const activeMeta = activeSendInstance ? getInstanceVisualMeta(activeSendInstance.id, activeSendInstance.provider, instances || []) : null;
  const lineBlocked = Boolean(isLineDisconnected && !activeSendInstance);
  const { t: tr, tr: trLang, formatCurrency: fmtCurr, localeCode } = useLanguage();
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [sendingNote, setSendingNote] = useState(false);
  const [lockedNoteOpen, setLockedNoteOpen] = useState(false);

  useEffect(() => {
    setComposerMode("reply");
    setLockedNoteOpen(false);
    setMentionedIds([]);
    setMentionQuery(null);
  }, [active]);


  const sendMediaFn = useServerFn(sendWhatsappMedia);
  const sendAudioFn = useServerFn(sendWhatsappAudio);
  const prepareUploadFn = useServerFn(prepareR2Upload);
  const uploadDirectFn = useServerFn(uploadR2Direct);
  const fetchProdutos = useServerFn(listProdutos);
  const toggleFavFn = useServerFn(toggleQuickReplyFavorito);
  const deleteQrFn = useServerFn(deleteQuickReply);
  const [showQuickPanel, setShowQuickPanel] = useState(false);
  const [agendarOpen, setAgendarOpen] = useState(false);
  const [text, setText] = useState("");
  const [showTpl, setShowTpl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recLocked, setRecLocked] = useState(false);
  const [holdDy, setHoldDy] = useState(0);
  const [recSecs, setRecSecs] = useState(0);
  const [recLevels, setRecLevels] = useState<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [stagedProduto, setStagedProduto] = useState<Produto | null>(null);
  const [showProdutos, setShowProdutos] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);

  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produtosLoaded, setProdutosLoaded] = useState(false);
  const [prodSearch, setProdSearch] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const stagedUrls = useMemo(() => {
    return stagedFiles.map((f) => {
      const isImg = f.type.startsWith("image/");
      const isVid = f.type.startsWith("video/");
      return {
        file: f,
        url: URL.createObjectURL(f),
        isImg,
        isVid,
      };
    });
  }, [stagedFiles]);

  useEffect(() => {
    return () => {
      stagedUrls.forEach((u) => URL.revokeObjectURL(u.url));
    };
  }, [stagedUrls]);

  function removeStagedFile(idx: number) {
    setStagedFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  // Campo no estilo WhatsApp: altura cresce conforme digita (com limite) e acompanha
  // qualquer mudança de texto — inclusive quando a IA preenche ou ao enviar mensagem.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);
  const favoritesRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lockedRef = useRef(false);

  async function openProdutos() {
    setShowProdutos(true);
    if (!produtosLoaded) {
      try {
        const list = await fetchProdutos();
        setProdutos((list as Produto[]).filter((p) => p.ativo));
        setProdutosLoaded(true);
      } catch (e: any) {
        toast.error(e?.message ?? trLang("Error al cargar el catálogo", "Falha ao carregar catálogo", "Failed to load catalog"));
      }
    }
  }

  function selectProdutoToStage(p: Produto) {
    setStagedProduto(p);
    setShowProdutos(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setShowQuickPanel((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [isMobileWidth, setIsMobileWidth] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const upd = () => setIsMobileWidth(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);

  type PickerItem =
    | { kind: "template"; id: string; atalho: string; preview: string }
    | { kind: "quick"; id: string; atalho: string; preview: string; tipo: QuickReply["tipo"]; qr: QuickReply };

  const filtered = useMemo<PickerItem[]>(() => {
    if (!text.startsWith("/")) return [];
    const q = text.slice(1).toLowerCase();
    const qrItems: PickerItem[] = quickReplies
      .filter((r) =>
        r.atalho.toLowerCase().includes(q) ||
        (r.titulo || "").toLowerCase().includes(q) ||
        (r.texto || "").toLowerCase().includes(q)
      )
      .map((r) => ({
        kind: "quick" as const, id: r.id, atalho: r.atalho,
        preview: r.titulo || r.texto || `[${r.tipo}]`, tipo: r.tipo, qr: r,
      }));
    const tplItems: PickerItem[] = templates
      .filter((t) => t.atalho.toLowerCase().includes(q) || t.texto.toLowerCase().includes(q))
      .map((t) => ({ kind: "template" as const, id: t.id, atalho: t.atalho, preview: t.texto }));
    // Deduplicate quick vs template by atalho
    const seen = new Set(qrItems.map((i) => i.atalho));
    return [...qrItems, ...tplItems.filter((t) => !seen.has(t.atalho))].slice(0, 10);
  }, [text, templates, quickReplies]);

  const favoritos = useMemo(() => quickReplies.filter((r) => r.favorito), [quickReplies]);
  const [favoriteScroll, setFavoriteScroll] = useState({ left: false, right: false });

  const updateFavoriteScroll = useCallback(() => {
    const el = favoritesRef.current;
    if (!el) return;
    setFavoriteScroll({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    const el = favoritesRef.current;
    if (!el) return;
    updateFavoriteScroll();
    const observer = new ResizeObserver(updateFavoriteScroll);
    observer.observe(el);
    el.addEventListener("scroll", updateFavoriteScroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", updateFavoriteScroll);
    };
  }, [favoritos.length, updateFavoriteScroll]);

  async function toggleFavorito(qr: QuickReply) {
    if (!qr.favorito && favoritos.length >= 5) {
      toast.error(trLang("Puedes marcar hasta 5 respuestas rápidas como favoritas", "Você pode favoritar no máximo 5 mensagens rápidas", "You can favorite up to 5 quick replies"));
      return;
    }
    try {
      await toggleFavFn({ data: { id: qr.id, favorito: !qr.favorito } });
      onQuickRepliesChanged?.();
    } catch (e: any) { toast.error(e?.message ?? trLang("Error al marcar como favorito", "Falha ao favoritar", "Failed to favorite")); }
  }

  async function removeQuickReply(qr: QuickReply) {
    const label = qr.titulo || qr.atalho;
    if (!confirm(trLang(`¿Eliminar la respuesta rápida "${label}"?`, `Excluir a mensagem rápida "${label}"?`, `Delete quick reply "${label}"?`))) return;
    try {
      await deleteQrFn({ data: { id: qr.id } });
      toast.success(trLang("Respuesta rápida eliminada", "Mensagem rápida excluída", "Quick reply deleted"));
      onQuickRepliesChanged?.();
    } catch (e: any) { toast.error(e?.message ?? trLang("Error al eliminar", "Falha ao excluir", "Failed to delete")); }
  }

  function insertQuickReply(qr: QuickReply) {
    if (qr.tipo === "texto") {
      setText(qr.texto || "");
      setShowQuickPanel(false);
      setShowTpl(false);
      inputRef.current?.focus();
      return;
    }
    // Mídia não é inserida no campo: exige confirmação explícita antes de enviar
    const nome = qr.titulo || qr.media_nome || qr.atalho;
    if (!confirm(trLang(`¿Enviar el archivo "${nome}" ahora a este contacto?`, `Enviar o arquivo "${nome}" agora para este contato?`, `Send file "${nome}" to this contact now?`))) return;
    setShowQuickPanel(false);
    void pickQuickReply(qr);
  }

  async function sendQuickReply(qr: QuickReply) {
    if (qr.tipo === "texto") {
      const t = (qr.texto || "").trim();
      if (!t) return;
      onSendText(t);
      setShowTpl(false);
      return;
    }
    await pickQuickReply(qr);
  }

  async function pickQuickReply(qr: QuickReply) {
    if (lineBlocked) {
      toast.error(trLang("La línea está desconectada. Reconéctala o elige otra línea de WhatsApp.", "A linha está desconectada. Reconecte ou selecione outra linha WhatsApp.", "The line is disconnected. Reconnect or select another WhatsApp line."));
      return;
    }
    if (qr.tipo === "texto") {
      setText(qr.texto || "");
      setShowTpl(false);
      inputRef.current?.focus();
      return;
    }
    if (!qr.media_url) { toast.error(trLang("Archivo multimedia sin URL", "Mídia sem URL", "Media missing URL")); return; }
    setBusy(true);
    setShowTpl(false);
    setText("");
    try {
      if (qr.tipo === "audio") {
        await sendAudioFn({
          data: {
            numero: active,
            contatoNome: activeName,
            audio: qr.media_url,
            midiaUrl: qr.media_url,
            mimetype: qr.media_mime ? qr.media_mime.split(";")[0] : undefined,
            instanceId: activeSendInstance?.id ?? undefined,
          },
        });
      } else {
        const mediatype = qr.tipo === "imagem" ? "image" : qr.tipo === "video" ? "video" : "document";
        await sendMediaFn({ data: {
          numero: active, contatoNome: activeName,
          mediatype, media: qr.media_url,
          mimetype: qr.media_mime || "application/octet-stream",
          fileName: qr.media_nome || undefined,
          caption: qr.texto || undefined,
          midiaUrl: qr.media_url,
          instanceId: activeSendInstance?.id ?? undefined,
        } });
      }
    } catch (e: any) {
      toast.error(e?.message ?? trLang("Error al enviar la respuesta rápida", "Falha ao enviar resposta rápida", "Failed to send quick reply"));
    } finally {
      setBusy(false);
    }
  }

  function handleTextChange(v: string) {
    setText(v);
    setShowTpl(v.startsWith("/"));
  }

  async function submit() {
    if (busy || lineBlocked) return;
    const t = text.trim();
    const hasFiles = stagedFiles.length > 0;
    const hasProd = !!stagedProduto;

    if (!t && !hasFiles && !hasProd) return;

    setShowTpl(false);

    // 1. Envio de produto de catálogo anexado
    if (stagedProduto) {
      const prod = stagedProduto;
      setStagedProduto(null);
      setText("");

      const precoFmt = fmtCurr(Number(prod.preco || 0));
      const parts = [
        `🛍️ *${prod.nome}*`,
        prod.preco ? `💰 ${tr("catalog.price", undefined, "Preço")}: ${precoFmt}` : null,
        prod.categoria ? `📂 ${tr("catalog.category", undefined, "Categoria")}: ${prod.categoria}` : null,
        prod.descricao ? `\n${prod.descricao}` : null,
        t ? `\n💬 ${t}` : null,
      ].filter(Boolean).join("\n");

      const fotoPrincipal = prod.foto_url || (prod.fotos && prod.fotos[0]) || null;
      if (fotoPrincipal) {
        setBusy(true);
        const tmpId = onLocalMedia?.(fotoPrincipal, "image", "image/jpeg") ?? null;
        try {
          await sendMediaFn({
            data: {
              numero: active,
              contatoNome: activeName,
              mediatype: "image",
              media: fotoPrincipal,
              mimetype: "image/jpeg",
              fileName: `${prod.nome.replace(/[^a-zA-Z0-9_\u00C0-\u017F]/g, "_")}.jpg`,
              caption: parts,
              midiaUrl: fotoPrincipal,
              instanceId: activeSendInstance?.id ?? undefined,
            },
          });
          if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 500);

          // Se tiver fotos adicionais no catálogo, envia sequencialmente
          if (prod.fotos && prod.fotos.length > 1) {
            for (let i = 1; i < prod.fotos.length; i++) {
              const extraFoto = prod.fotos[i];
              if (!extraFoto) continue;
              try {
                await sendMediaFn({
                  data: {
                    numero: active,
                    contatoNome: activeName,
                    mediatype: "image",
                    media: extraFoto,
                    mimetype: "image/jpeg",
                    fileName: `${prod.nome.replace(/[^a-zA-Z0-9_\u00C0-\u017F]/g, "_")}_${i + 1}.jpg`,
                    midiaUrl: extraFoto,
                    instanceId: activeSendInstance?.id ?? undefined,
                  },
                });
              } catch (extraErr) {
                console.warn("[submit] Falha ao enviar foto adicional do produto:", extraErr);
              }
            }
          }
        } catch (e: any) {
          if (tmpId) onLocalMediaFail?.(tmpId);
          toast.error(e?.message ?? trLang("Error al enviar el producto", "Falha ao enviar produto", "Failed to send product"));
        } finally {
          setBusy(false);
        }
      } else {
        // Enviar como mensagem de texto formatada
        onSendText(parts);
      }
    }

    // 2. Envio de arquivos/mídias anexados
    if (stagedFiles.length > 0) {
      const filesToSend = [...stagedFiles];
      setStagedFiles([]);
      setText("");
      for (let i = 0; i < filesToSend.length; i++) {
        const file = filesToSend[i]!;
        const captionToSend = (!stagedProduto && i === 0) ? t : "";
        await handleFile(file, captionToSend);
      }
    } else if (!stagedProduto && t) {
      if (composerMode === "note" && onSendInternalNote) {
        setSendingNote(true);
        try {
          await onSendInternalNote(t, mentionedIds);
          setText("");
          setMentionedIds([]);
          setMentionQuery(null);
        } finally {
          setSendingNote(false);
        }
      } else {
        // 3. Apenas texto comum
        onSendText(t);
        setText("");
        onTypingChange?.(false);
      }
    }

    // Mantém o foco no campo, como no WhatsApp: digita → Enter → digita de novo.
    inputRef.current?.focus();
    requestAnimationFrame(() => inputRef.current?.focus());
    setTimeout(() => inputRef.current?.focus(), 80);
  }

  async function uploadToStorage(file: Blob, ext: string, originalName?: string, mimeOverride?: string): Promise<{ url: string; storageKey: string }> {
    const mimeType = mimeOverride || file.type || "application/octet-stream";
    try {
      const target = await prepareUploadFn({ data: {
        fileName: originalName || `archivo.${ext}`,
        mimeType,
        sizeBytes: file.size,
      } });
      const response = await fetch(target.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": target.mimeType },
        body: file,
      });
      if (!response.ok) throw new Error(`R2 rechazó el archivo (${response.status}).`);
      return { url: target.downloadUrl, storageKey: target.storageKey };
    } catch (directErr: any) {
      console.warn("[uploadToStorage] Direct PUT failed, attempting server upload fallback:", directErr?.message);
      const reader = new FileReader();
      const base64Data = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const fallbackTarget = await uploadDirectFn({ data: {
        fileName: originalName || `archivo.${ext}`,
        mimeType,
        base64: base64Data,
      } });
      return { url: fallbackTarget.downloadUrl, storageKey: fallbackTarget.storageKey };
    }
  }

  /** Reduz fotos grandes (câmera de celular) antes de subir. */
  async function compressImage(file: File): Promise<Blob> {
    try {
      const bmp = await createImageBitmap(file);
      const max = 1600;
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size <= 1_200_000) return file;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      const cctx = canvas.getContext("2d");
      if (!cctx) return file;
      cctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
      return blob && blob.size < file.size ? blob : file;
    } catch {
      return file;
    }
  }

  async function handleFile(file: File, caption?: string) {
    if (!active) return;
    setBusy(true);
    const isImg = file.type.startsWith("image/");
    const isVid = file.type.startsWith("video/");
    const mediatype: "image" | "video" | "document" = isImg ? "image" : isVid ? "video" : "document";
    const localUrl = URL.createObjectURL(file);
    const tmpId = onLocalMedia?.(localUrl, mediatype, file.type) ?? null;

    try {
      const payload: Blob = isImg ? await compressImage(file) : file;
      const extMime: Record<string, string> = {
        pfx: "application/x-pkcs12", p12: "application/x-pkcs12", cer: "application/pkix-cert",
        crt: "application/x-x509-ca-cert", pem: "application/x-pem-file", xml: "application/xml",
        ofx: "application/x-ofx", zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
      };
      const fileExt = (file.name.split(".").pop() || "").toLowerCase();
      const mimetype = isImg ? (payload.type || file.type || "image/jpeg") : (file.type || extMime[fileExt] || "application/octet-stream");
      const ext = isImg
        ? (mimetype === "image/jpeg" ? "jpg" : (file.name.split(".").pop() || "jpg"))
        : (file.name.split(".").pop() || (isVid ? "mp4" : "bin"));

      const uploaded = await uploadToStorage(payload, ext, file.name, mimetype);
      // El proveedor descarga una URL corta; Capiversa conserva storageKey para
      // renovar el acceso desde R2 en la bandeja y en cada reintento.
      const media = uploaded.url;

      await sendMediaFn({
        data: {
          numero: active, contatoNome: activeName,
          mediatype, media, mimetype,
          fileName: file.name, caption: (caption ?? text).trim() || undefined,
          midiaUrl: null,
          storageKey: uploaded.storageKey,
          instanceId: activeSendInstance?.id ?? undefined,
        },
      });
      if (caption === undefined) setText("");
      if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 500);
      else URL.revokeObjectURL(localUrl);
    } catch (e: any) {
      if (tmpId) onLocalMediaFail?.(tmpId);
      else URL.revokeObjectURL(localUrl);
      toast.error(e?.message ?? trLang("Error al enviar el archivo", "Falha ao enviar mídia", "Failed to send media"));
    } finally {
      setBusy(false);
    }
  }


  /** Mede o volume do microfone em tempo real para desenhar o gráfico da gravação. */
  function startLevelMeter(stream: MediaStream) {
    stopLevelMeter();
    try {
      const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctxAudio = new AC();
      const source = ctxAudio.createMediaStreamSource(stream);
      const analyser = ctxAudio.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      audioCtxRef.current = ctxAudio;
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i]! - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / buf.length);
        const level = Math.min(1, rms * 3.2);
        setRecLevels((prev) => {
          const next = prev.concat(level);
          return next.length > 48 ? next.slice(next.length - 48) : next;
        });
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* sem medidor de nível */
    }
  }

  function stopLevelMeter() {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    try { void audioCtxRef.current?.close(); } catch {}
    audioCtxRef.current = null;
    setRecLevels([]);
  }

  useEffect(() => {
    return () => {
      try {
        if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
          mediaRecRef.current.stop();
        }
      } catch {}
      mediaRecRef.current = null;
      if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      try { void audioCtxRef.current?.close(); } catch {}
      audioCtxRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
      document.body.classList.remove("rec-noselect");
    };
  }, []);

  async function startRecording() {
    stopStream();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
        .find((t) => MediaRecorder.isTypeSupported(t)) || "audio/webm";
      const mr = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.start();
      mediaRecRef.current = mr;
      setRecording(true);
      setRecSecs(0);
      setRecLevels([]);
      startLevelMeter(stream);
      recTimerRef.current = setInterval(() => setRecSecs((s) => s + 1), 1000);
    } catch (e: any) {
      stopStream();
      toast.error(trLang("No se pudo acceder al micrófono: ", "Não foi possível acessar o microfone: ", "Could not access microphone: ") + (e?.message ?? ""));
    }
  }

  function stopStream() {
    stopLevelMeter();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    setRecording(false);
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
  }

  async function stopAndSendAudio() {
    const mr = mediaRecRef.current;
    if (!mr) return;
    mediaRecRef.current = null;
    const targetNumero = active;
    const targetName = activeName;
    const targetInstanceId = activeSendInstance?.id ?? undefined;
    const blob: Blob = await new Promise((resolve) => {
      mr.onstop = () => resolve(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
      mr.stop();
    });
    stopStream();

    let sendBlob = blob;
    let type = blob.type || "audio/webm";
    let ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";

    // Convertir WebM a Ogg Opus nativo con mediabunny en el navegador para que WhatsApp lo acepte como nota de voz nativa PTT
    if (!type.includes("ogg")) {
      try {
        const { convertWebmToOggBlob } = await import("@/lib/audio-remux-browser");
        const oggBlob = await convertWebmToOggBlob(blob);
        if (oggBlob && oggBlob.size > 0) {
          sendBlob = oggBlob;
          type = "audio/ogg; codecs=opus";
          ext = "ogg";
        }
      } catch (convErr) {
        console.warn("[stopAndSendAudio] Remux warning:", convErr);
      }
    }

    // Mostra o áudio na conversa na hora; upload e envio seguem em segundo plano.
    const localUrl = URL.createObjectURL(sendBlob);
    const tmpId = onLocalMedia?.(localUrl, "audio", type.split(";")[0]) ?? null;
    void (async () => {
      try {
        const uploaded = await uploadToStorage(sendBlob, ext, `audio.${ext}`, type.split(";")[0]);
        await sendAudioFn({ data: { numero: targetNumero, contatoNome: targetName, audio: uploaded.url, midiaUrl: null, storageKey: uploaded.storageKey, mimetype: type.split(";")[0], instanceId: targetInstanceId } });
        // O áudio real já foi gravado no servidor: remove a prévia local
        // para não ficar duplicado (a cópia local não tem duração).
        if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 400);
        else URL.revokeObjectURL(localUrl);
      } catch (e: any) {
        if (tmpId) onLocalMediaFail?.(tmpId);
        else URL.revokeObjectURL(localUrl);
        toast.error(e?.message ?? trLang("Error al enviar el audio", "Falha ao enviar áudio", "Failed to send audio"));
      }
    })();

  }

  function cancelRecording() {
    try { mediaRecRef.current?.stop(); } catch {}
    mediaRecRef.current = null;
    stopStream();
    chunksRef.current = [];
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
  }

  // --- Segurar para gravar / arrastar pra cima para travar / tocar para travar (estilo WhatsApp) ---
  function onMicPointerDown(e: React.PointerEvent) {
    if (disabled || recording) return;
    if (e.pointerType === "mouse") return; // desktop segue com clique
    e.preventDefault();
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    try { window.getSelection()?.removeAllRanges(); } catch {}
    document.body.classList.add("rec-noselect");
    holdStartRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
    void startRecording();

    let moved = 0;
    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const s = holdStartRef.current;
      if (!s || lockedRef.current) return;
      const dy = s.y - ev.clientY;
      const dx = ev.clientX - s.x;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      setHoldDy(Math.max(0, Math.min(dy, 90)));
      if (dx < -90) {
        cleanup();
        cancelRecording();
        return;
      }
      if (dy > 70) {
        lockedRef.current = true;
        setRecLocked(true);
        setHoldDy(90);
        cleanup();
      }
    };
    const onUp = () => {
      cleanup();
      if (lockedRef.current) return;
      const held = Date.now() - (holdStartRef.current?.t ?? 0);
      setHoldDy(0);
      if (held < 500 && moved < 12) {
        // Toque curto: trava a gravação (aperta e solta, continua gravando)
        lockedRef.current = true;
        setRecLocked(true);
        toast.info(trLang("Grabando… toca enviar cuando termines", "Gravando… toque em enviar quando terminar", "Recording… tap send when finished"));
      } else {
        void stopAndSendAudio();
      }
    };
    const cleanup = () => {
      document.body.classList.remove("rec-noselect");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }



  const disabled = sending || busy || lineBlocked;
  const originLineName =
    threadOriginInstance?.display_name ||
    (threadOriginInstance?.numero ? `+${threadOriginInstance.numero}` : threadOriginInstance?.instance_name) ||
    (channel === "whatsapp" ? "WhatsApp" : CANAL_CHAT[channel]?.label || "WhatsApp");
  const isAlternativeLine = Boolean(
    activeSendInstance &&
      threadOriginInstance &&
      activeSendInstance.id !== threadOriginInstance.id
  );
  const altLineName =
    activeSendInstance?.display_name ||
    (activeSendInstance?.numero ? `+${activeSendInstance.numero}` : activeSendInstance?.instance_name) ||
    "WhatsApp";

  if (loadingCard && !ownerId) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-4">
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] text-[12.5px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-[color:var(--brand)]" />
          <span>{tr("chat.loadingOwnership", "Verificando responsable del chat…")}</span>
        </div>
      </div>
    );
  }

  if (ownerId !== currentUserId) {
    const deOutro = !!ownerId;
    const pickLockedMention = (mb: Member) => {
      setText((prev) => prev.replace(/@([^\s@]*)$/, `@${mb.nome || mb.email || "agente"} `));
      setMentionedIds((prev) => (mb.user_id && !prev.includes(mb.user_id) ? [...prev, mb.user_id] : prev));
      setMentionQuery(null);
    };
    const submitLockedNote = async (e?: React.FormEvent) => {
      e?.preventDefault();
      const body = text.trim();
      if (!body || !onSendInternalNote || sendingNote) return;
      setSendingNote(true);
      try {
        await onSendInternalNote(body, mentionedIds);
        setText("");
        setMentionedIds([]);
        setMentionQuery(null);
        setLockedNoteOpen(false);
      } catch (err: any) {
        toast.error(err?.message ?? tr("chat.noteSaveError", "No se pudo guardar la nota interna"));
      } finally {
        setSendingNote(false);
      }
    };

    return (
      <div className="cc-ownership border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4 space-y-2.5">
        <div className="cc-ownership-card flex flex-wrap items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] shadow-xs">
          <div className="size-9 shrink-0 rounded-full grid place-items-center bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
            <Hand className="size-4" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-[13px] font-semibold text-foreground">
              {deOutro
                ? `${tr("chat.chatBelongsTo", "Este chat es de")} ${ownerNome || tr("chat.anotherAgent", "otro atendente")}`
                : tr("chat.noResponsibleTitle", "Conversación sin responsable")}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {deOutro
                ? canTakeAssigned
                  ? tr("chat.belongsCanTakeHint", "Puedes dejar una nota interna para el equipo o tomar el chat con confirmación.")
                  : tr("chat.belongsReadOnlyHint", "Solo lectura: puedes dejar una nota interna con @mención o pedir transferencia al responsable.")
                : tr("chat.unassignedHint", "Toma esta conversación para empezar a responder directamente al cliente.")}
            </div>
          </div>
          <div className="cc-ownership-actions flex flex-wrap items-center gap-2 shrink-0">
            {(!deOutro || canTakeAssigned) ? (
              <Button size="sm" disabled={takingChat} className="h-8 rounded-full bg-[color:var(--brand)] text-primary-foreground hover:bg-[color:var(--brand-strong)]" onClick={onAssumir}>
                <Hand className="size-3.5 mr-1" /> {deOutro ? tr("chat.takeChatBtn", "Tomar chat") : tr("chat.acceptChatBtn", "Aceptar")}
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <Lock className="size-3" /> {tr("chat.ownerOnlyBadge", "Solo el responsable")}
              </span>
            )}
            {onEncaminhar && (
              <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={onEncaminhar}>
                <Forward className="size-3.5 mr-1" /> {tr("chat.transferBtn", "Transferir")}
              </Button>
            )}
            {!isGroup && onSendInternalNote && (
              <Button
                size="sm"
                variant={lockedNoteOpen ? "secondary" : "outline"}
                className="h-8 rounded-full border-amber-300/80 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                aria-expanded={lockedNoteOpen}
                onClick={() => setLockedNoteOpen((v) => !v)}
              >
                <Lock className="size-3.5 mr-1" /> {tr("chat.internalNoteMode", "Nota interna")}
              </Button>
            )}
          </div>
        </div>

        {lockedNoteOpen && !isGroup && onSendInternalNote && (
          <form
            onSubmit={(e) => void submitLockedNote(e)}
            className="relative flex flex-col gap-2 rounded-xl border border-amber-300/80 bg-amber-50/75 dark:bg-amber-950/25 dark:border-amber-800/60 p-2.5"
          >
            <MentionSuggestionList
              members={members}
              currentUserId={currentUserId}
              mentionQuery={mentionQuery}
              onPick={pickLockedMention}
            />
            <div className="flex items-center justify-between text-[11px] text-amber-800 dark:text-amber-300 px-1">
              <span className="inline-flex items-center gap-1 font-medium">
                <Lock className="size-3" />
                {tr("chat.internalNoteHint", "Solo visible para tu equipo · usa @ para mencionar")}
              </span>
              <button
                type="button"
                onClick={() => { setLockedNoteOpen(false); setMentionQuery(null); }}
                className="hover:text-foreground"
                aria-label="Cerrar nota interna"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div className="flex items-end gap-2">
              <textarea
                autoFocus
                rows={2}
                value={text}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  const m = val.match(/@([^\s@]*)$/);
                  setMentionQuery(m ? m[1] : null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitLockedNote();
                  }
                }}
                placeholder={tr("chat.lockedNotePlaceholder", "Escribe una nota interna para el equipo (usa @ para mencionar)...")}
                className="min-w-0 flex-1 resize-none rounded-lg border border-amber-300/70 dark:border-amber-800 bg-background px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <Button
                type="submit"
                size="sm"
                disabled={sendingNote || !text.trim()}
                className="h-8 rounded-full bg-amber-600 text-white hover:bg-amber-700 shrink-0"
              >
                {sendingNote ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5 mr-1" />}
                {tr("chat.saveNoteBtn", "Enviar nota")}
              </Button>
            </div>
          </form>
        )}
      </div>
    );
  }

  if (isGroup && groupReadOnly) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4">
        <div className="flex flex-wrap items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-amber-300/60 bg-amber-50/70 dark:bg-amber-950/25 dark:border-amber-800/50">
          <div className="size-9 shrink-0 rounded-full grid place-items-center bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Lock className="size-4" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-[13px] font-semibold text-foreground">
              {tr("chat.group_readonly_title", "Grupo en modo solo lectura")}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {tr("chat.group_readonly_desc", "Las respuestas desde el CRM están desactivadas para este grupo.")}
            </div>
          </div>
          {onOpenGroupSettings && (
            <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={onOpenGroupSettings}>
              <Settings2 className="size-3.5 mr-1" /> {tr("chat.group_configure_btn", "Configurar")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (iaAtiva) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4">
        <div className="flex items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] shadow-xs">
          <div className="size-9 rounded-full grid place-items-center bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] overflow-hidden shrink-0">
            {agentTraits || agentAvatarUrl ? (
              <AgentAvatar traits={agentTraits} avatarUrl={agentAvatarUrl} size={36} />
            ) : (
              <Bot className="size-4.5" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-foreground">
              {ownerId ? `Atención automatizada con ${ownerNome}` : "IA en atención activa"}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {ownerId ? `El agente está respondiendo automáticamente. Pausa la IA para responder.` : "La IA está atendiendo a este cliente. Pausa la IA para responder manualmente."}
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={takingChat}
            className="h-8 rounded-full shrink-0 border-[color:var(--hairline-strong)] hover:bg-[color:var(--panel)] font-medium"
            onClick={() => {
              if (ownerId === currentUserId && onPauseIa) {
                onPauseIa();
              } else {
                onAssumir();
              }
            }}
          >
            <Hand className="size-3.5 mr-1 text-[color:var(--brand)]" /> Pausar IA
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="cc-composer">
      {isLineDisconnected && (
        <div className="mx-3 sm:mx-4 mt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <WifiOff className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-[12.5px] leading-snug">
              A linha <strong>{originLineName}</strong> está desconectada.{" "}
              <span className="text-amber-800/80 dark:text-amber-200/80">
                Envio bloqueado até reconectar ou escolher outra linha.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {otherConnectedWa.length === 1 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onSelectInstance?.(otherConnectedWa[0]!.id)}
                className="h-7 px-2.5 text-[11.5px] font-semibold border-amber-500/40 bg-background/80 hover:bg-background text-foreground"
              >
                Responder por outra linha WhatsApp
              </Button>
            )}
            {otherConnectedWa.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11.5px] font-semibold border-amber-500/40 bg-background/80 hover:bg-background text-foreground gap-1"
                  >
                    <span>Responder por outra linha WhatsApp</span>
                    <ChevronDown className="size-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 p-1 z-50">
                  {otherConnectedWa.map((inst) => (
                    <DropdownMenuItem
                      key={inst.id}
                      onClick={() => onSelectInstance?.(inst.id)}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer text-[12px]"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold truncate">{inst.display_name || inst.instance_name}</span>
                        {inst.numero && <span className="text-[10px] text-muted-foreground">+{inst.numero}</span>}
                      </div>
                      {(inst.provider === "dapi_official" || inst.provider === "oficial_meta") && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-semibold shrink-0">
                          Oficial
                        </span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canManageConnection ? (
              <Button
                type="button"
                size="sm"
                asChild
                className="h-7 px-2.5 text-[11.5px] font-semibold bg-amber-600 hover:bg-amber-700 text-white"
              >
                <Link to="/app/conexao">Reconectar em Conexões</Link>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={notifyingAdmin}
                onClick={async () => {
                  if (!onNotifyAdmin || notifyingAdmin) return;
                  setNotifyingAdmin(true);
                  try {
                    await onNotifyAdmin();
                  } finally {
                    setNotifyingAdmin(false);
                  }
                }}
                className="h-7 px-2.5 text-[11.5px] font-semibold bg-amber-600 hover:bg-amber-700 text-white"
              >
                {notifyingAdmin ? "Avisando…" : "Avisar administrador"}
              </Button>
            )}
          </div>
        </div>
      )}

      {replyTo && (
        <div role="status" className="cc-quote flex items-center gap-2.5">
          <Reply className="size-3.5 text-[color:var(--brand)] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate text-[color:var(--chat-accent)]">
              {tr("chat.replying_to", "Respondiendo a")}{" "}
              {replyTo.direcao === "saida"
                ? tr("chat.you_badge", "Tú")
                : isGrupo(active)
                  ? (replyTo.contato_nome ?? tr("chat.contact", "Contacto"))
                  : (activeName || replyTo.contato_nome || tr("chat.contact", "Contacto"))}
            </div>
            <div className="text-[12px] text-muted-foreground truncate">
              {stripAiMediaAnalysis(replyTo.texto) || (replyTo.midia_tipo ? `[${replyTo.midia_tipo}]` : "")}
            </div>
          </div>
          {replyTo.midia_tipo && (
            <QuotedMediaThumb
              messageId={replyTo.id}
              tipo={replyTo.midia_tipo}
              url={replyTo.midia_url}
            />
          )}
          <button
            type="button"
            onClick={() => onCancelReply?.()}
            className="size-9 shrink-0 grid place-items-center rounded-full hover:bg-card"
            aria-label={tr("common.cancel", "Cancelar")}
            title={tr("common.cancel", "Cancelar")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}


      {showTpl && filtered.length > 0 && (
        <div className="mx-4 mb-2 mt-2 max-h-56 overflow-auto rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-lg p-1">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground px-2 py-1.5 font-semibold">
            Respostas rápidas · Esc fecha
          </div>
          {filtered.map((item) => (
            <button
              key={`${item.kind}-${item.id}`}
              type="button"
              onClick={() => {
                if (item.kind === "quick") {
                  void pickQuickReply(item.qr);
                } else {
                  const tpl = templates.find((t) => t.id === item.id);
                  setText(tpl?.texto ?? "");
                  setShowTpl(false);
                  inputRef.current?.focus();
                }
              }}
              className="w-full text-left flex gap-2 px-2 py-2 rounded-md hover:bg-[color:var(--panel-2)] text-sm items-center"
            >
              <code className="text-[11px] bg-muted px-1.5 py-0.5 rounded font-mono shrink-0">/{item.atalho}</code>
              {item.kind === "quick" && item.tipo !== "texto" && (
                <span className="text-[10px] uppercase font-semibold text-[color:var(--brand)] shrink-0">{item.tipo}</span>
              )}
              <span className="truncate text-muted-foreground">{item.preview}</span>
            </button>
          ))}
        </div>
      )}

      {!recording && (
        <div
          data-compact={favoritos.length === 0 && waInstances.length <= 1 && !isGroup}
          className="cc-shortcuts flex items-center gap-1.5 min-w-0"
        >
          {(channel === "whatsapp" || !channel) && isGroup && waInstances.length === 1 && (
            <div
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[12px] font-semibold shrink-0"
              title={waInstances[0]?.numero ? `+${waInstances[0].numero}` : undefined}
            >
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: activeMeta?.color || "#10b981" }}
              />
              <span className="text-muted-foreground font-normal hidden sm:inline">{tr("chat.reply_via", "Responder por:")}</span>
              <span className="font-bold truncate max-w-[140px]">
                {waInstances[0]?.display_name || waInstances[0]?.instance_name || "WhatsApp"}
              </span>
            </div>
          )}
          {(channel === "whatsapp" || !channel) && waInstances.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[12px] font-semibold hover:bg-emerald-500/20 transition shadow-sm shrink-0"
                  title={tr("chat.choose_whatsapp_line", "Elegir línea de WhatsApp")}
                >
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: activeMeta?.color || "#10b981" }}
                  />
                  <span className="text-muted-foreground font-normal hidden sm:inline">{tr("chat.reply_via", "Responder por:")}</span>
                  <span className="font-bold truncate max-w-[120px]">
                    {activeSendInstance?.display_name || activeSendInstance?.instance_name || "WhatsApp"}
                  </span>
                  <ChevronDown className="size-3.5 text-muted-foreground ml-0.5 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 p-1 z-50">
                <div className="px-2.5 py-1.5 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider">
                  {tr("chat.choose_whatsapp_line", "Elegir línea de WhatsApp")}
                </div>
                {waInstances.map((inst: any) => {
                  const meta = getInstanceVisualMeta(inst.id, inst.provider, instances || []);
                  const isSelected = activeSendInstance?.id === inst.id;
                  const isSticky = stickyInstance?.id === inst.id;
                  return (
                    <DropdownMenuItem
                      key={inst.id}
                      onClick={() => onSelectInstance?.(inst.id)}
                      className={cn(
                        "flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer rounded-md text-[12.5px]",
                        isSelected && "bg-accent font-bold"
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: meta?.color || "#10b981" }} />
                        <div className="flex flex-col min-w-0">
                          <span className="truncate">{inst.display_name || inst.instance_name}</span>
                          {inst.numero && <span className="text-[10px] text-muted-foreground">+{inst.numero}</span>}
                        </div>
                      </div>
                      {isSticky && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-semibold shrink-0">
                          {tr("chat.auto_badge", "Automático")}
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowQuickPanel(true)}
            aria-label={tr("chat.quick_replies", "Respuestas Rápidas")}
            title={tr("chat.quick_replies", "Respuestas Rápidas")}
            className="cc-shortcut-button h-8 shrink-0 rounded-full px-2.5 text-[12px]"
          >
            <MessageSquareText className="size-3.5 shrink-0" />
            <span className="whitespace-nowrap">{tr("chat.quick_replies", "Respuestas Rápidas")}</span>
          </Button>
          <button type="button" onClick={() => favoritesRef.current?.scrollBy({ left: -220, behavior: "smooth" })} className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--hairline)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${favoriteScroll.left ? "visible" : "invisible"}`} aria-label="Ver favoritos anteriores" tabIndex={favoriteScroll.left ? 0 : -1}>
            <ChevronLeft className="size-4" />
          </button>
          <div ref={favoritesRef} className="min-w-0 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1">
          {favoritos.map((qr) => (
            <button
              key={qr.id}
              type="button"
              disabled={busy}
              onClick={() => void sendQuickReply(qr)}
              title={qr.tipo === "texto" ? (qr.texto || "") : (qr.media_nome || qr.tipo)}
              className="inline-flex items-center gap-1.5 shrink-0 max-w-[140px] sm:max-w-[220px] px-2.5 sm:px-3 py-1.5 rounded-full border border-[color:var(--hairline)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] text-[12px] sm:text-[12.5px] font-medium hover:brightness-95 transition disabled:opacity-50"
            >
              <Send className="size-3.5 shrink-0 opacity-70" />
              <span className="truncate">{qr.titulo || `/${qr.atalho}`}</span>
            </button>
          ))}
          </div>
          <button type="button" onClick={() => favoritesRef.current?.scrollBy({ left: 220, behavior: "smooth" })} className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--hairline)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${favoriteScroll.right ? "visible" : "invisible"}`} aria-label="Ver mais favoritos" tabIndex={favoriteScroll.right ? 0 : -1}>
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}

      {recording ? (
        <div className="px-2.5 sm:px-4 py-2 sm:py-3 flex items-center gap-2 sm:gap-3">
          <button type="button" onClick={cancelRecording} className="size-10 rounded-full grid place-items-center text-red-500 hover:bg-red-500/10" aria-label="Cancelar">
            <Trash2 className="size-4" />
          </button>
          <div className="flex-1 flex items-center gap-2 px-4 py-2.5 rounded-full bg-red-500/10 text-red-500">
            <span className="size-2.5 rounded-full bg-red-500 animate-pulse" />
            <span className="text-[13px] font-semibold tabular-nums">
              {Math.floor(recSecs / 60).toString().padStart(2, "0")}:{(recSecs % 60).toString().padStart(2, "0")}
            </span>
            <div className="flex-1 min-w-0 flex items-center gap-[2px] h-7" aria-hidden>
              {Array.from({ length: 48 }).map((_, i) => {
                const lvl = recLevels[recLevels.length - 48 + i] ?? 0;
                const h = Math.max(8, Math.round(lvl * 100));
                return (
                  <span
                    key={i}
                    className="flex-1 rounded-full bg-red-500/70 transition-[height] duration-75"
                    style={{ height: `${h}%`, minWidth: 2 }}
                  />
                );
              })}
            </div>
            <span className="text-[12px] opacity-70 truncate hidden sm:inline">
              {isMobileWidth && !recLocked
                ? (holdDy > 20 ? "↑ Solte para travar" : "↑ Arraste pra travar · ← cancelar")
                : recLocked ? "Travado · toque em enviar" : "Gravando…"}
            </span>


          </div>

          <button
            type="button"
            onClick={() => void stopAndSendAudio()}
            disabled={busy}
            className="size-11 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition"
            aria-label="Enviar áudio"
          >
            <Send className="size-4" />
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
          className={`cc-compose-form flex flex-col gap-1.5 relative ${
            composerMode === "note" ? "bg-amber-50/70 dark:bg-amber-950/20 border-t border-amber-300/70 dark:border-amber-800/60" : ""
          }`}
        >
          <div className="cc-compose-modes flex items-center gap-1.5 pb-0.5">
            <button
              type="button"
              onClick={() => { setComposerMode("reply"); setMentionQuery(null); }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                composerMode === "reply"
                  ? "bg-background text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isGroup
                ? tr("chat.replyToGroup", "Responder al grupo")
                : tr("chat.replyToClient", "Responder al cliente")}
            </button>
            <button
              type="button"
              onClick={() => { setComposerMode("note"); onTypingChange?.(false); }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                composerMode === "note"
                  ? "bg-amber-200/90 text-amber-950 dark:bg-amber-800/70 dark:text-amber-100 border border-amber-400/70"
                  : "text-muted-foreground hover:text-amber-700 dark:hover:text-amber-300"
              }`}
            >
              <Lock className="size-3" />
              <span>{tr("chat.internalNoteMode", "Nota interna")}</span>
            </button>
            {composerMode === "note" && (
              <span className="text-[10.5px] text-amber-700 dark:text-amber-300 ml-auto hidden sm:inline">
                {tr("chat.internalNoteHint", "Solo visible para tu equipo · usa @ para mencionar")}
              </span>
            )}
          </div>
          {composerMode === "note" && (
            <MentionSuggestionList
              members={members}
              currentUserId={currentUserId}
              mentionQuery={mentionQuery}
              onPick={(mb) => {
                const nextText = text.replace(/@([^\s@]*)$/, `@${mb.nome || mb.email || "agente"} `);
                setText(nextText);
                setMentionedIds((prev) => (mb.user_id && !prev.includes(mb.user_id) ? [...prev, mb.user_id] : prev));
                setMentionQuery(null);
                inputRef.current?.focus();
              }}
            />
          )}
          {/* Dock de anexos e mídias / produto do catálogo em espera (estilo WhatsApp / Telegram) */}
          {(stagedFiles.length > 0 || stagedProduto) && (
            <div className="flex items-center gap-2 overflow-x-auto py-1 px-0.5 mb-1 max-w-full no-scrollbar animate-in fade-in duration-150">
              {/* Produto do catálogo em espera */}
              {stagedProduto && (
                <div className="relative flex items-center gap-2.5 p-1.5 pr-3 rounded-xl bg-card border border-[color:var(--brand)]/40 shadow-sm shrink-0 max-w-[280px]">
                  <div className="size-11 rounded-lg overflow-hidden bg-muted flex items-center justify-center shrink-0 border border-border">
                    {(stagedProduto.foto_url || (stagedProduto.fotos && stagedProduto.fotos[0])) ? (
                      <img
                        src={stagedProduto.foto_url || stagedProduto.fotos![0]}
                        alt={stagedProduto.nome}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="size-5 text-[color:var(--brand)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-semibold text-[color:var(--brand)] uppercase tracking-wider flex items-center gap-1">
                      <Package className="size-3" /> Catálogo
                    </div>
                    <div className="text-xs font-semibold truncate text-foreground">{stagedProduto.nome}</div>
                    <div className="text-[11px] font-bold text-foreground/80">
                      {fmtCurr(Number(stagedProduto.preco || 0))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStagedProduto(null)}
                    className="size-5 rounded-full bg-muted hover:bg-destructive hover:text-destructive-foreground flex items-center justify-center text-muted-foreground transition shrink-0 ml-1"
                    title="Remover produto"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              )}

              {/* Arquivos / Imagens coladas ou anexadas */}
              {stagedUrls.map((item, idx) => (
                <div
                  key={`${item.file.name}-${idx}`}
                  className="relative group flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-card border border-border shadow-sm shrink-0 max-w-[220px]"
                >
                  <div className="size-11 rounded-lg overflow-hidden bg-muted flex items-center justify-center shrink-0 border border-border">
                    {item.isImg ? (
                      <img
                        src={item.url}
                        alt={item.file.name}
                        className="w-full h-full object-cover"
                      />
                    ) : item.isVid ? (
                      <VideoIcon className="size-5 text-[color:var(--brand)]" />
                    ) : (
                      <FileText className="size-5 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate text-foreground" title={item.file.name}>
                      {item.file.name}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {(item.file.size / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeStagedFile(idx)}
                    className="size-5 rounded-full bg-muted hover:bg-destructive hover:text-destructive-foreground flex items-center justify-center text-muted-foreground transition shrink-0"
                    title="Remover anexo"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {isAlternativeLine && (() => {
            const isOutside24hWindow = !lastIncomingAt || Date.now() - new Date(lastIncomingAt).getTime() > 24 * 60 * 60 * 1000;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11.5px] text-sky-900 dark:text-sky-200">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <AlertTriangle className="size-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>
                    {tr("chat.alt_line_sending", "Enviando por")}{" "}
                    <strong>{altLineName}</strong>{" "}
                    {tr("chat.alt_line_diff", "(número diferente del original)")}
                  </span>
                  {(activeSendInstance?.provider === "dapi_official" || activeSendInstance?.provider === "oficial_meta") && isOutside24hWindow && (
                    <span className="text-[11px] text-sky-800/85 dark:text-sky-200/85">
                      · {tr("chat.alt_line_meta_24h", "API Oficial Meta: fuera de la ventana de 24 h en este número, usa una plantilla aprobada")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectInstance?.(null)}
                  className="text-[11px] font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
                >
                  {tr("chat.alt_line_back", "Volver")}
                </button>
              </div>
            );
          })()}

          <div className="cc-compose-input flex gap-1 items-end w-full">
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                if (list.length) {
                  setStagedFiles((prev) => [...prev, ...list]);
                }
                if (fileRef.current) fileRef.current.value = "";
              }}
            />
            {pendingFiles.length > 0 && (
              <MediaPreviewDialog
                files={pendingFiles}
                busy={busy}
                onRemove={(i) => setPendingFiles((p) => p.filter((_, idx) => idx !== i))}
                onCancel={() => setPendingFiles([])}
                onSend={async (caption) => {
                  const list = pendingFiles;
                  setPendingFiles([]);
                  for (let i = 0; i < list.length; i++) {
                    await handleFile(list[i]!, i === 0 ? caption : "");
                  }
                }}
              />
            )}
            <ComposerPlusMenu
              disabled={disabled}
              onAttach={() => fileRef.current?.click()}
              onContact={() => setContactOpen(true)}
              onLocation={() => setLocationOpen(true)}
              onCatalog={() => void openProdutos()}

              onEmoji={(e) => {
                setText((t) => t + e);
                inputRef.current?.focus();
              }}
            />
            <SendContactDialog
              open={contactOpen}
              onOpenChange={setContactOpen}
              numero={active}
              contatoNome={activeName}
            />
            <SendLocationDialog
              open={locationOpen}
              onOpenChange={setLocationOpen}
              numero={active}
              contatoNome={activeName}
              replyToMessageId={replyTo?.id ?? null}
              instanceId={activeSendInstance?.id ?? null}
              companyId={companyId}
              onSent={() => {
                onCancelReply?.();
                onRefreshRecent?.();
              }}
            />

            {!isGroup && (
              <>
                <AiAssistButton
                  numero={active}
                  rascunho={text}
                  disabled={disabled}
                  onTexto={(t) => {
                    setText(t);
                    setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                />

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setAgendarOpen(true)}
                  title="Agendar"
                  aria-label="Agendar"
                  className="size-10 shrink-0 rounded-full grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)] hover:text-[color:var(--brand)] transition disabled:opacity-50"
                >
                  <CalendarPlus className="size-5" />
                </button>
              </>
            )}

            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => {
                const val = e.target.value;
                handleTextChange(val);
                if (composerMode === "note") {
                  const m = val.match(/@([^\s@]*)$/);
                  setMentionQuery(m ? m[1] : null);
                } else {
                  setMentionQuery(null);
                  onTypingChange?.(Boolean(val.trim()));
                }
              }}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items ?? []);
                const files = items
                  .filter((it) => it.kind === "file")
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => !!f);
                if (!files.length) return;
                e.preventDefault();
                const namedFiles = files.map((f, i) => {
                  if (f.name && f.name !== "image.png") return f;
                  const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
                  return new File([f], `captura-${Date.now()}-${i + 1}.${ext}`, { type: f.type });
                });
                setStagedFiles((prev) => [...prev, ...namedFiles]);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setShowTpl(false);
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); }
              }}

              placeholder={
                lineBlocked
                  ? tr("chat.composer_line_disconnected", "Línea desconectada — reconecta o elige otra línea…")
                  : isMobileWidth
                    ? tr("chat.composer_placeholder_mobile", "Mensaje…  (/ atajos)")
                    : tr("chat.composer_placeholder", "Escribe un mensaje…   (/ para respuestas rápidas)")
              }
              disabled={busy || lineBlocked}
              rows={1}
              wrap="soft"
              lang={localeCode}
              spellCheck={true}
              autoCorrect="on"
              autoCapitalize="sentences"
              className="chat-composer-textarea no-scrollbar flex-1 min-w-0 resize-none overflow-x-hidden overflow-y-auto whitespace-pre-wrap break-words max-h-[150px] min-h-10 bg-transparent px-1 py-2.5 text-base lg:text-sm leading-5 outline-none"
            />

            {(text.trim() || stagedFiles.length > 0 || stagedProduto) ? (
              <button
                type="submit"
                disabled={disabled || busy}
                onMouseDown={(e) => e.preventDefault()}
                className="size-10 sm:size-11 shrink-0 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition disabled:opacity-50 shadow-sm"
                aria-label="Enviar"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            ) : (
              <button
                type="button"
                onPointerDown={onMicPointerDown}
                onClick={(e) => { if (e.detail === 0 || (e.nativeEvent as PointerEvent).pointerType === "mouse") void startRecording(); }}
                onContextMenu={(e) => e.preventDefault()}
                disabled={disabled}
                style={{ touchAction: "none" }}
                className="size-10 sm:size-11 shrink-0 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition disabled:opacity-50 shadow-sm select-none"
                aria-label="Gravar áudio"
                title="Gravar áudio (segure e arraste pra cima para travar)"
              >
                <Mic className="size-4" />
              </button>
            )}
          </div>
        </form>
      )}

      <Dialog open={showProdutos} onOpenChange={setShowProdutos}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="size-5 text-[color:var(--brand)]" /> Enviar produto do catálogo
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              placeholder="Buscar por nome, SKU, categoria..."
              value={prodSearch}
              onChange={(e) => setProdSearch(e.target.value)}
            />
            {!produtosLoaded ? (
              <div className="py-8 text-center text-sm text-muted-foreground">Carregando...</div>
            ) : produtos.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Nenhum produto ativo. Cadastre em <b>Catálogo</b>.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[420px] overflow-auto pr-1">
                {produtos
                  .filter((p) => {
                    const q = prodSearch.toLowerCase();
                    return !q || p.nome.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q) || (p.categoria || "").toLowerCase().includes(q);
                  })
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProdutoToStage(p)}
                      className="text-left rounded-lg border border-[color:var(--hairline)] overflow-hidden hover:border-[color:var(--brand)] hover:shadow-sm transition group"
                      title="Selecionar produto para enviar"
                    >
                      <div className="aspect-square bg-muted flex items-center justify-center relative overflow-hidden">
                        {(p.foto_url || (p.fotos && p.fotos[0])) ? (
                          <img
                            src={p.foto_url || p.fotos![0]}
                            alt={p.nome}
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                            loading="lazy"
                          />
                        ) : (
                          <Package className="size-8 text-muted-foreground/60" />
                        )}
                        {p.fotos && p.fotos.length > 1 && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/60 text-white backdrop-blur-sm">
                            +{p.fotos.length}
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="text-[12.5px] font-semibold truncate group-hover:text-[color:var(--brand)] transition-colors">{p.nome}</div>
                        <div className="text-[12px] font-bold text-[color:var(--brand)]">
                          {fmtCurr(Number(p.preco || 0))}
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <QuickRepliesDialog
        open={showQuickPanel}
        onOpenChange={setShowQuickPanel}
        items={quickReplies}
        onSend={(qr) => void sendQuickReply(qr)}
        onInsert={(qr) => insertQuickReply(qr)}
        onToggleFavorito={(qr) => void toggleFavorito(qr)}
        onDelete={(qr) => void removeQuickReply(qr)}
      />
      <QuickScheduleDialog
        open={agendarOpen}
        onOpenChange={setAgendarOpen}
        target={scheduleTarget}
      />
    </div>
  );
}


/* =============== Emoji Picker =============== */
const EMOJI_LIST = [
  "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","😉","😊","😇","🥰","😍","🤩","😘","😗","😚","😙",
  "😋","😛","😜","🤪","😝","🤑","🤗","🤭","🤫","🤔","🤐","🤨","😐","😑","😶","😏","😒","🙄","😬","🤥",
  "😌","😔","😪","🤤","😴","😷","🤒","🤕","🤢","🤮","🥵","🥶","🥴","😵","🤯","🤠","🥳","😎","🤓","🧐",
  "😕","😟","🙁","☹️","😮","😯","😲","😳","🥺","😦","😧","😨","😰","😥","😢","😭","😱","😖","😣","😞",
  "😓","😩","😫","🥱","😤","😡","😠","🤬","👍","👎","👏","🙏","🙌","👌","✌️","🤞","🤝","💪","❤️","🔥",
  "✨","🎉","🎊","💯","✅","❌","⚠️","💰","💵","💸","📌","📎","📷","📱","💻","⏰","🕐","📅","📞","✉️",
];

function EmojiPickerButton({ onPick, disabled }: { onPick: (e: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="size-10 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition disabled:opacity-40"
        aria-label="Emoji"
        title="Inserir emoji"
      >
        <Smile className="size-5" />
      </button>
      {open && (
        <div className="absolute bottom-12 left-0 z-30 w-[280px] max-h-[240px] overflow-auto p-2 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl grid grid-cols-8 gap-1">
          {EMOJI_LIST.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => { onPick(e); setOpen(false); }}
              className="size-8 grid place-items-center rounded-md hover:bg-[color:var(--panel-2)] text-lg"
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* =============== Composer Plus Menu (Attach + Catalog + Emoji) =============== */
function ComposerPlusMenu({
  disabled,
  onAttach,
  onCatalog,
  onContact,
  onLocation,
  onEmoji,
}: {
  disabled?: boolean;
  onAttach: () => void;
  onCatalog: () => void;
  onContact: () => void;
  onLocation: () => void;

  onEmoji: (e: string) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "emoji">("menu");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, [open]);

  useEffect(() => { if (!open) setView("menu"); }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="size-10 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition disabled:opacity-40"
        aria-label="Mais ações"
        title="Anexar, catálogo ou emoji"
      >
        <Plus className={`size-5 transition-transform ${open ? "rotate-45" : ""}`} />
      </button>
      {open && (
        view === "menu" ? (
          <div className="absolute bottom-12 left-0 z-30 min-w-[220px] p-1.5 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl">
            <button
              type="button"
              onClick={() => { setOpen(false); onAttach(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Paperclip className="size-4 text-muted-foreground" />
              <span>Anexar arquivo</span>
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); onContact(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <UserRound className="size-4 text-muted-foreground" />
              <span>Contato</span>
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); onLocation(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <MapPin className="size-4 text-muted-foreground" />
              <span>{t("chat.location", undefined, "Ubicación")}</span>
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); onCatalog(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Package className="size-4 text-muted-foreground" />
              <span>Catálogo</span>
            </button>

            <button
              type="button"
              onClick={() => setView("emoji")}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Smile className="size-4 text-muted-foreground" />
              <span>Emoji</span>
            </button>
          </div>
        ) : (
          <div className="absolute bottom-12 left-0 z-30 w-[280px] max-h-[260px] overflow-auto p-2 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl grid grid-cols-8 gap-1">
            {EMOJI_LIST.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => { onEmoji(e); setOpen(false); }}
                className="size-8 grid place-items-center rounded-md hover:bg-[color:var(--panel-2)] text-lg"
              >
                {e}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

// ============ Helpers de data ============
function isSameDay(a: string, b: string) {
  const d1 = new Date(a); const d2 = new Date(b);
  return d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();
}
function formatDaySeparator(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(); yest.setDate(today.getDate() - 1);
  const lang = getSavedLanguage();
  const locale = getLocaleCode(lang);
  if (isSameDay(iso, today.toISOString())) return lang === "es" ? "Hoy" : lang === "en" ? "Today" : "Hoje";
  if (isSameDay(iso, yest.toISOString())) return lang === "es" ? "Ayer" : lang === "en" ? "Yesterday" : "Ontem";
  return d.toLocaleDateString(locale, { day: "2-digit", month: "long", year: "numeric" });
}

// Formato estilo WhatsApp para a lista de conversas
function formatListTimestamp(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  const lang = getSavedLanguage();
  const locale = getLocaleCode(lang);
  if (diffDays <= 0) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (diffDays === 1) return lang === "es" ? "Ayer" : lang === "en" ? "Yesterday" : "Ontem";
  if (diffDays < 7) {
    const w = d.toLocaleDateString(locale, { weekday: "long" });
    return w.charAt(0).toUpperCase() + w.slice(1).replace("-feira", "");
  }
  return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}

// ============ Nova conversa ============
function NewConversationDialog({
  open, onOpenChange, onStart,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onStart: (numero: string, nome: string | null) => void;
}) {
  const { tr } = useLanguage();
  const [numero, setNumero] = useState("");
  const [nome, setNome] = useState("");

  function normalize(v: string) {
    return v.replace(/\D+/g, "");
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = normalize(numero);
    if (n.length < 8) {
      toast.error(tr("Ingresa un número válido con código de país o área.", "Informe um número válido com código internacional ou DDD.", "Enter a valid number with country or area code."));
      return;
    }
    const withCc = normalizePhone(n);
    onStart(withCc, nome.trim() || null);
    setNumero(""); setNome("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Nueva conversación", "Nova conversa", "New conversation")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3 pt-1">
          <div>
            <label className="text-[12px] font-semibold text-muted-foreground">{tr("Número (con código de país)", "Número (com DDD)", "Number (with area/country code)")}</label>
            <Input
              autoFocus
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              placeholder={tr("Ej.: +58 412 123-4567", "Ex: 11 91234-5678", "e.g. +1 555 123-4567")}
              className="mt-1"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("Si omites el código de país, se aplica el prefijo predeterminado.", "Sem o +55 é adicionado automaticamente.", "If omitted, the default country code is added automatically.")}
            </p>
          </div>
          <div>
            <label className="text-[12px] font-semibold text-muted-foreground">{tr("Nombre (opcional)", "Nome (opcional)", "Name (optional)")}</label>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder={tr("Cómo identificar a este contacto", "Como identificar este contato", "How to identify this contact")}
              className="mt-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button type="submit">
              <MessageSquareText className="size-4 mr-1.5" /> {tr("Abrir conversación", "Abrir conversa", "Open conversation")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ContactPickerDialog({
  open, onOpenChange, companyId, onPick,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  companyId?: string;
  onPick: (numero: string, nome: string | null) => void;
}) {
  const { tr } = useLanguage();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ numero: string; nome: string | null }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) { setQ(""); return; }
    if (!companyId) return;
    let cancel = false;
    setLoading(true);
    const t = setTimeout(async () => {
      let query = supabase.from("crm_cards").select("numero,nome").eq("company_id", companyId)
        .order("ultima_em", { ascending: false, nullsFirst: false }).limit(50);
      const term = q.trim().replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (term) query = query.or(`nome.ilike.%${term}%,numero.ilike.%${term}%`);
      const { data } = await query;
      if (!cancel) { setRows((data ?? []) as any); setLoading(false); }
    }, 250);
    return () => { cancel = true; clearTimeout(t); };
  }, [open, companyId, q]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Iniciar conversación con contacto guardado", "Iniciar conversa com contato salvo", "Start conversation with saved contact")}</DialogTitle>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Buscar por nombre o número...", "Buscar por nome ou número...", "Search by name or number...")}
            aria-label={tr("Buscar contacto por nombre o número", "Buscar contato por nome ou número", "Search contact by name or number")}
            className="pl-9 h-10 rounded-xl bg-muted/60 border-transparent text-[13px]"
          />
        </div>
        <div className="max-h-[320px] overflow-auto -mx-2 px-2">
          {loading && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Cargando…", "Carregando…", "Loading…")}</p>}
          {!loading && rows.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">{tr("No se encontró ningún contacto.", "Nenhum contato encontrado.", "No contacts found.")}</p>
          )}
          {!loading && rows.map((c) => (
            <button
              key={c.numero}
              type="button"
              onClick={() => onPick(c.numero, c.nome)}
              className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-muted text-left transition-colors"
            >
              <InitialsAvatar name={c.nome ?? c.numero} size={34} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">{c.nome ?? c.numero}</div>
                <div className="text-[11.5px] text-muted-foreground font-mono truncate">{c.numero}</div>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
