import "@/components/chat/inbox.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, stripAiMediaAnalysis } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { useLanguage, translateDefaultStageName, translateDefaultPipelineName } from "@/lib/i18n/context";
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
import { searchMessagesGlobal, fetchMessagesForContact, searchContactsGlobal, fetchInboxCardsPage, type MessageSearchResult, type ContactSearchResult } from "@/lib/message-search.functions";
import { listChatInternalNotes, createChatInternalNote, deleteChatInternalNote, parseChatSystemEvent, takeChatWithAudit, recordCloseChatAudit, releaseChatWithAudit, type ChatInternalNote, type ChatSystemEventPayload } from "@/lib/chat-notes.functions";



import { 
  DropdownMenu, 
  DropdownMenuTrigger, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuSeparator 
} from "@/components/ui/dropdown-menu";
import { WhatsAppGlyph, MessengerGlyph, InstagramGlyph } from "@/components/ui/channel-icons";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { useWhatsappStatus } from "@/hooks/use-whatsapp-status";
import { sendCsat, moveLeadToCsatDestino } from "@/lib/csat.functions";
import { resumirConversa } from "@/lib/resumo.functions";
import { analisarSentimento } from "@/lib/sentimento.functions";
import { Badge } from "@/components/ui/badge";
import { useCapacidadeAtiva } from "@/hooks/use-capacidades";
import { getCsatConfig } from "@/lib/csat-config.functions";
import { toast, isAbortLike } from "@/components/ui/sonner";
import { sendWhatsappText, sendWhatsappLocation, setContactIaActive, getWhatsappProfilePic, handleChatAction, syncWhatsappHistory, notifyDisconnectedInstance } from "@/lib/whatsapp.functions";
import { type LeadCard, type Stage, type Member } from "@/components/crm/lead-drawer";
import { listTemplates, type MessageTemplate } from "@/lib/templates.functions";
import { listQuickReplies, type QuickReply } from "@/lib/quick-replies.functions";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseLocationText } from "@/components/chat/chat-location";
import { markConvRead, markConvUnread, getConvReadMap, CONV_FORCE_UNREAD } from "@/hooks/use-unread-conversations";
import { getInboxSectors, type SectorOption } from "@/lib/sectors.functions";
import { listarGrupos, enviarMensagemGrupo, sincronizarGrupos, criarGrupoWhatsapp, getGruposStatus, detalhesGrupo, saveGlobalGroupPreferences } from "@/lib/grupos.functions";
import { setCachedGroupPreferences, shouldMuteGroupNotification, useGroupPreferences } from "@/lib/group-prefs";
import { responderTransferencia } from "@/lib/sectors.functions";
import { Forward } from "lucide-react";
import { useFeatureEnabled } from "@/hooks/use-feature-flags";
import { hasPermission } from "@/lib/permissions";
import { salvarRelatorioAtendimento, sugerirRelatorioAtendimento } from "@/lib/atendimento-relatorios.functions";
import type { RelatorioState } from "@/components/conversas/conversas-dialogs";
import { MediaLightbox } from "@/components/chat/media-lightbox";
import { syncMetaNow } from "@/lib/meta-content.functions";
import { backfillMetaProfiles } from "@/lib/meta.functions";


import { requirePermission } from "@/lib/route-guards";
import {
  cleanDisplayText,
  highlightMatchedTextInSnippet,
  isExternalEchoName,
  CANAL_CHAT,
  INBOX_CHANNELS,
  ChannelBadge,
  channelFromProvider,
  instanceMatchesChannel,
  getChannel,
  getInstanceVisualMeta,
  FILTER_LABELS,
  QUICK_FILTERS,
  QUICK_FILTERS_ATENDENTE,
  isGrupo,
  numeroComparable,
  InboxSearchInput,
  DataRow,
  MiniChip,
  StageChip,
  isSameDay,
  formatDaySeparator,
  formatListTimestamp,
  type CanalChat,
  type Msg,
  type InstanceItem,
  type Filter,
  type StageWithTipo,
  type PipelineOption,
} from "@/components/conversas/chat-ui-helpers";
import {
  Bubble,
  SystemEventPill,
  InternalNoteBubble,
} from "@/components/conversas/chat-bubbles";
import { Composer } from "@/components/conversas/chat-composer";
import { InboxFoldersNav } from "@/components/conversas/inbox-folders-nav";
import { ConversationListSidebar } from "@/components/conversas/conversation-list-sidebar";
import { ChatThreadHeader } from "@/components/conversas/chat-thread-header";
import { ChatThreadBody } from "@/components/conversas/chat-thread-body";
import { ChatDetailsSidebar } from "@/components/conversas/chat-details-sidebar";

const ConversasDialogs = lazy(() =>
  import("@/components/conversas/conversas-dialogs").then((m) => ({ default: m.ConversasDialogs })),
);
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  applyCardUpdatesBatch,
  applyMessageUpdatesBatch,
  compareIsoDesc,
  findLatestIncomingMessageAt,
  insertMessageSorted,
  pruneMessagesMemory,
  withJitter,
  type CardBatchOp,
} from "@/lib/conversas-helpers";
import { getCompanyHubStatus, subscribeCompanyHubStatus, subscribeCompanyTable } from "@/lib/company-realtime-hub";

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
      { title: `${brand.name} — Conversaciones` },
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

function ConversasPage() {
  const { t, tr, language, formatDate, formatTime } = useLanguage();
  const { confirm: confirmInboxAction, ConfirmModal: InboxConfirmModal } = useConfirmDialog();
  const getFilterLabel = useCallback((f: Filter) => {
    switch (f) {
      case "todas": return t("chat.filter_all", undefined, "Todas las Conversaciones");
      case "nao_lidas": return t("chat.filter_unread", undefined, "Esperando Respuesta");
      case "minhas": return t("chat.filter_mine", undefined, "Mis Atenciones");
      case "equipe": return t("chat.filter_team", undefined, "En Atención (Equipo)");
      case "grupos": return t("chat.filter_groups", undefined, "Grupos");
      case "sem_responsavel": return t("chat.filter_unassigned", undefined, "Sin Responsable");
      case "ia_ativa": return t("chat.filter_ai", undefined, "Atención IA");
      case "resolvidas": return t("chat.filter_closed", undefined, "Cerradas");
      case "arquivadas": return tr("Archivadas", "Arquivadas", "Archived");
    }
  }, [t, tr]);
  const getQuickLabel = useCallback((key: Filter) => {
    switch (key) {
      case "todas": return t("chat.quick_all", undefined, "Todas");
      case "nao_lidas": return t("chat.quick_unread", undefined, "Esperando respuesta");
      case "minhas": return t("chat.quick_mine", undefined, "Mías");
      case "equipe": return t("chat.quick_team", undefined, "Equipo");
      case "grupos": return t("chat.filter_groups", undefined, "Grupos");
      default: return key;
    }
  }, [t]);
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
  const responderTransferenciaFn = useServerFn(responderTransferencia);
  const takeChatWithAuditFn = useServerFn(takeChatWithAudit);
  const recordCloseChatAuditFn = useServerFn(recordCloseChatAudit);
  const releaseChatWithAuditFn = useServerFn(releaseChatWithAudit);
  const [takeConfirmOpen, setTakeConfirmOpen] = useState(false);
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
  const [initialLoading, setInitialLoading] = useState(true);
  const [globalResults, setGlobalResults] = useState<{
    key: string;
    query: string;
    messages: MessageSearchResult[];
    contacts: ContactSearchResult[];
    hasMoreMessages: boolean;
    hasMoreContacts: boolean;
    contactsDone: boolean;
    messagesDone: boolean;
  } | null>(null);
  const searchKey = `${search}||${channelFilter ?? "all"}||${filter}`;
  const results = globalResults?.key === searchKey ? globalResults : null;
  const globalMessageResults = results?.messages ?? [];
  const globalContactResults = results?.contacts ?? [];
  const hasMoreSearchMessages = results?.hasMoreMessages ?? false;
  const searchingContacts = search.length >= 2 && !(results?.contactsDone);
  const searchingMessages = search.length >= 2 && !(results?.messagesDone);
  const searching = searchingContacts || searchingMessages;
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
  const [serverFolderCounts, setServerFolderCounts] = useState<{
    todas: number;
    nao_lidas: number;
    minhas: number;
    equipe?: number;
    sem_responsavel: number;
    arquivadas: number;
  } | null>(null);
  const [serverChannelCounts, setServerChannelCounts] = useState<{
    todos: number;
    whatsapp: number;
    instagram: number;
    messenger: number;
    telegram: number;
  } | null>(null);
  const loadingMoreInboxRef = useRef(false);
  const inboxMoreSentinelRef = useRef<HTMLLIElement>(null);

  // Buscador interno en el chat activo (In-Thread)
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [inChatMatchIndex, setInChatMatchIndex] = useState(0);

  // The input already debounces. A slow response must never replace a newer search.
  // Contacts & messages resolve independently so fast contact results render immediately
  // without waiting for full-text message search, and both honor active channel & folder filters.
  useEffect(() => {
    if (search.length < 2) {
      setGlobalResults(null);
      return;
    }
    let cancelled = false;
    const key = `${search}||${channelFilter ?? "all"}||${filter}`;
    const data = { query: search, limit: 35, offset: 0, channel: channelFilter, folder: filter };

    setGlobalResults({
      key,
      query: search,
      messages: [],
      contacts: [],
      hasMoreMessages: false,
      hasMoreContacts: false,
      contactsDone: false,
      messagesDone: false,
    });

    void searchContactsGlobalFn({ data })
      .catch(() => ({ contacts: [], hasMore: false }))
      .then((contacts) => {
        if (cancelled) return;
        startTransition(() => {
          setGlobalResults((prev) =>
            prev && prev.key === key
              ? {
                  ...prev,
                  contacts: contacts?.contacts ?? [],
                  hasMoreContacts: Boolean((contacts as any)?.hasMore),
                  contactsDone: true,
                }
              : prev,
          );
        });
      });

    void searchMessagesGlobalFn({ data })
      .catch(() => ({ results: [], hasMore: false }))
      .then((messages) => {
        if (cancelled) return;
        startTransition(() => {
          setGlobalResults((prev) =>
            prev && prev.key === key
              ? {
                  ...prev,
                  messages: messages?.results ?? [],
                  hasMoreMessages: Boolean((messages as any)?.hasMore),
                  messagesDone: true,
                }
              : prev,
          );
        });
      });

    return () => {
      cancelled = true;
    };
  }, [search, channelFilter, filter, searchMessagesGlobalFn, searchContactsGlobalFn]);

  const loadMoreSearchMessages = useCallback(async () => {
    if (search.length < 2 || !hasMoreSearchMessages || loadingMoreSearchRef.current) return;
    loadingMoreSearchRef.current = true;
    setLoadingMoreSearch(true);
    const activeKey = `${search}||${channelFilter ?? "all"}||${filter}`;
    const activeQuery = search;
    const nextOffset = globalMessageResults.length;
    try {
      const res: any = await searchMessagesGlobalFn({
        data: { query: activeQuery, limit: 35, offset: nextOffset, channel: channelFilter, folder: filter },
      });
      const incoming = (res?.results ?? []) as MessageSearchResult[];
      setGlobalResults((prev) => {
        if (!prev || prev.key !== activeKey) return prev;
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
    setActive((cur) => (cur === numero ? null : cur));
    toast.success(t("chat.marked_unread", undefined, tr("Conversación marcada como no leída", "Conversa marcada como não lida", "Conversation marked as unread")));
  }, [companyId, userId, t, tr]);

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

  useEffect(() => { setOverrideInstanceId(null); }, [active]);
  const [drawerCard, setDrawerCard] = useState<LeadCard | null>(null);
  const [sending, setSending] = useState(false);
  const [loadingActiveCard, setLoadingActiveCard] = useState(false);
  const [finalizarDialogOpen, setFinalizarDialogOpen] = useState(false);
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
  const INBOX_MIN = operationalMode ? 380 : 320;
  const INBOX_MAX = 520;
  const [inboxWidth, setInboxWidth] = useState<number>(() => {
    if (typeof window === "undefined") return operationalMode ? 410 : 340;
    const saved = Number(localStorage.getItem("conv:inboxWidth"));
    if (saved && saved >= INBOX_MIN && saved <= INBOX_MAX) return saved;
    return operationalMode ? 410 : 340;
  });
  const inboxWidthLiveRef = useRef(inboxWidth);
  useEffect(() => {
    inboxWidthLiveRef.current = inboxWidth;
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
      const w = Math.min(INBOX_MAX, Math.max(INBOX_MIN, Math.round(e.clientX - left - filterWidth)));
      inboxWidthLiveRef.current = w;
      // Atualiza CSS var diretamente sem re-renderizar ConversasPage 60x/s durante arrasto
      gridRootRef.current.style.setProperty("--inbox-w", `${w}px`);
    }
    function onUp() {
      if (resizingRef.current) {
        resizingRef.current = false;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        setInboxWidth(inboxWidthLiveRef.current);
      }
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };
  }, [INBOX_MIN, INBOX_MAX]);

  const onResetInboxWidthStable = useCallback(() => {
    const defaultW = operationalMode ? 410 : 340;
    inboxWidthLiveRef.current = defaultW;
    gridRootRef.current?.style.setProperty("--inbox-w", `${defaultW}px`);
    setInboxWidth(defaultW);
  }, [operationalMode]);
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
  const wppStatus = useWhatsappStatus(60000); // Realtime whatsapp_instances cobre mudanças instantâneas; polling 60s + jitter como respaldo
  const threadRef = useRef<HTMLDivElement>(null);
  const lastMsgIsoRef = useRef<string | null>(null);
  const lastCardIsoRef = useRef<string | null>(null);
  const refreshInflightRef = useRef<boolean>(false);
  const lastRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    if (!companyId) return;
    let activeSub = true;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenSince: number | null =
      typeof document !== "undefined" && document.visibilityState !== "visible" ? Date.now() : null;
    void load(companyId);

    const unsubAgent = subscribeCompanyTable(
      companyId,
      "agent_config",
      (ev) => {
        if (ev.new?.tipo === "qualificacao") {
          setAgentConfig({
            avatar_traits: ev.new.avatar_traits,
            avatar_url: ev.new.avatar_url,
            nome_agente: ev.new.nome_agente,
          });
        }
      },
      ["UPDATE"],
    );

    const unsubInstances = subscribeCompanyTable(companyId, "whatsapp_instances", () => {
      void loadInstancesForCompany(companyId);
    });

    // Micro-batching de Realtime (~80 ms para chats em segundo plano; 0 ms imediato para o chat ativo)
    let pendingMsgInserts: Msg[] = [];
    let pendingMsgUpdates: Msg[] = [];
    let pendingCardOps: Array<CardBatchOp<LeadCard>> = [];
    let batchTimer: ReturnType<typeof setTimeout> | null = null;

    const flushRealtimeBatch = () => {
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      if (!activeSub) return;
      if (pendingMsgInserts.length > 0 || pendingMsgUpdates.length > 0) {
        const ins = pendingMsgInserts;
        const upds = pendingMsgUpdates;
        pendingMsgInserts = [];
        pendingMsgUpdates = [];
        setMsgs((p) => applyMessageUpdatesBatch(p, ins, upds));
      }
      if (pendingCardOps.length > 0) {
        const ops = pendingCardOps;
        pendingCardOps = [];
        setCards((p) => applyCardUpdatesBatch(p, ops));
      }
    };

    const scheduleRealtimeFlush = (immediate: boolean) => {
      if (immediate) {
        flushRealtimeBatch();
        return;
      }
      if (!batchTimer) {
        batchTimer = setTimeout(flushRealtimeBatch, 80);
      }
    };

    const isActiveChatNumero = (num?: string | null) => {
      const cur = activeRef.current;
      if (!cur || !num) return false;
      if (num === cur) return true;
      if (isGrupo(cur) || isGrupo(num)) return false;
      const compCur = numeroComparable(cur);
      return Boolean(compCur && numeroComparable(num) === compCur);
    };

    const unsubMsgsInsert = subscribeCompanyTable(
      companyId,
      "mensagens",
      (ev) => {
        const m = ev.new as Msg | null;
        if (!m) return;
        if (m.created_at && (!lastMsgIsoRef.current || compareIsoDesc(m.created_at, lastMsgIsoRef.current) < 0)) {
          lastMsgIsoRef.current = m.created_at;
        }
        pendingMsgInserts.push(m);
        scheduleRealtimeFlush(isActiveChatNumero(m.numero));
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
      ["INSERT"],
    );

    const unsubMsgsUpdate = subscribeCompanyTable(
      companyId,
      "mensagens",
      (ev) => {
        const m = ev.new as Msg | null;
        if (!m) return;
        pendingMsgUpdates.push(m);
        scheduleRealtimeFlush(isActiveChatNumero(m.numero));
      },
      ["UPDATE"],
    );

    const unsubPause = subscribeCompanyTable(companyId, "contact_pause", (ev) => {
      if (ev.eventType === "DELETE") {
        const oldNum = (ev.old as any)?.numero;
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
      const row = ev.new as any;
      if (!row?.numero) { void loadPauses(companyId); return; }
      const comp = numeroComparable(row.numero);
      setPauses((prev) => ({
        ...prev,
        [row.numero]: !!row.pausado,
        ...(comp ? { [comp]: !!row.pausado } : {}),
      }));
    });

    const unsubCards = subscribeCompanyTable(companyId, "crm_cards", (ev) => {
      if (ev.eventType === "DELETE") {
        const oldId = (ev.old as any)?.id as string | undefined;
        const oldNum = (ev.old as any)?.numero as string | undefined;
        pendingCardOps.push({ type: "delete", id: oldId, numero: oldNum });
        scheduleRealtimeFlush(isActiveChatNumero(oldNum));
        return;
      }
      const row = ev.new as LeadCard | null;
      if (!row?.numero) { void loadCards(companyId); return; }
      // Evita pisar o owner_id otimista enquanto takeChatWithAudit estiver em voo
      if (takingChatRef.current.has(row.numero)) return;
      if (row.ultima_em && (!lastCardIsoRef.current || compareIsoDesc(row.ultima_em, lastCardIsoRef.current) < 0)) {
        lastCardIsoRef.current = row.ultima_em;
      }
      pendingCardOps.push({ type: "upsert", row });
      scheduleRealtimeFlush(isActiveChatNumero(row.numero));
    });

    // NO-REINTRODUCIR: No añadir Presence de "escribiendo..." (presence:chat:*) ni .channel() sueltos.
    // Polling adaptativo incremental ligado al estado real del Hub (60s sano / 12s degradado + jitter ±15%)
    // Ver docs/PROHIBICIONES_AGENTES.md.
    const clearPoll = () => {
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const scheduleAdaptivePoll = () => {
      clearPoll();
      if (!activeSub) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const healthy = getCompanyHubStatus(companyId) === "SUBSCRIBED";
      const baseMs = healthy ? 60_000 : 12_000;
      pollTimer = setTimeout(() => {
        if (!activeSub) return;
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
        void refreshRecent(companyId, { incremental: true }).finally(() => {
          scheduleAdaptivePoll();
        });
      }, withJitter(baseMs));
    };

    const unsubStatus = subscribeCompanyHubStatus(companyId, (next, prev) => {
      if (!activeSub) return;
      if (
        next === "SUBSCRIBED" &&
        (prev === "CHANNEL_ERROR" || prev === "TIMED_OUT" || prev === "CLOSED")
      ) {
        // Reconexão após microcorte: busca recentes sem filtro temporal para recuperar também UPDATEs de recibo
        void refreshRecent(companyId, { incremental: false }).finally(() => {
          scheduleAdaptivePoll();
        });
        return;
      }
      scheduleAdaptivePoll();
    });

    const onVisibility = () => {
      if (!activeSub) return;
      if (document.visibilityState !== "visible") {
        hiddenSince = Date.now();
        clearPoll();
        return;
      }
      const awayMs = hiddenSince ? Date.now() - hiddenSince : 0;
      hiddenSince = null;
      if (awayMs >= 15_000 && Date.now() - lastRefreshAtRef.current >= 10_000) {
        void refreshRecent(companyId, { incremental: true }).finally(() => {
          scheduleAdaptivePoll();
        });
      } else {
        scheduleAdaptivePoll();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    scheduleAdaptivePoll();

    return () => {
      activeSub = false;
      clearPoll();
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      unsubAgent();
      unsubInstances();
      unsubMsgsInsert();
      unsubMsgsUpdate();
      unsubPause();
      unsubCards();
      unsubStatus();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [companyId]);

  const checkedMissingCardsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    checkedMissingCardsRef.current.clear();
    loadedThreads.current.clear();
    lastMsgIsoRef.current = null;
    lastCardIsoRef.current = null;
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
    // Janela deslizante de memória (PERF-010): em sessões longas (8h+, >3500 msgs), poda threads inativos
    // mantendo até 300 msgs da conversa ativa e até 10 msgs recentes de cada conversa inativa
    // (preservando badges de múltiplas não lidas, lastOut e detecção de linha/canal).
    setMsgs((prev) => {
      const { pruned, droppedNumeros, didPrune } = pruneMessagesMemory(prev, active, 300, 10, 3500);
      if (!didPrune) return prev;
      for (const num of droppedNumeros) {
        if (num !== active) loadedThreads.current.delete(num);
      }
      return pruned;
    });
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

  const composerHasDraftRef = useRef(false);
  useEffect(() => {
    composerHasDraftRef.current = false;
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && active && !e.defaultPrevented) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) return;
        // No cerrar el hilo si hay un diálogo/lightbox/popover o menú del compositor abierto
        if (document.querySelector('[role="dialog"], [data-radix-popper-content-wrapper], [data-composer-popover="open"]')) return;
        if (showDetails) {
          setShowDetails(false);
          return;
        }
        if (composerHasDraftRef.current) return;
        setActive(null);
        (document.activeElement as HTMLElement | null)?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, showDetails]);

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
    "id,company_id,numero,nome,foto_url,owner_id,pipeline_id,stage_id,canal_chat,department_id,transfer_para_user_id,transfer_de_user_id,transfer_status,tags,valor,email,campos_extras,ctwa_clid,fbclid,gclid,utm_source,utm_medium,utm_campaign,utm_content,utm_term,origem,referrer,first_page,status,ultima_em,ultima_direcao,ultima_mensagem,created_at,archived_at";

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

    if (c && c.length > 0 && (c[0] as any)?.ultima_em) {
      lastCardIsoRef.current = (c[0] as any).ultima_em;
    }
    setCards((prev) => {
      const map: Record<string, LeadCard> = { ...prev };
      (c ?? []).forEach((r) => { map[r.numero] = r; });
      return map;
    });
    setStages((st ?? []) as any);
    if (pips) setPipelines(pips as any);
    setPauses(pmap);
    setPausesLoaded(true);
    if (quick?.length) {
      if ((quick[0] as any)?.created_at) lastMsgIsoRef.current = (quick[0] as any).created_at;
      setMsgs(quick as Msg[]);
    }
    setInitialLoading(false);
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

    // NO-REINTRODUCIR: No volver a descargar 3,000 mensajes globales en segundo plano.
    // La lista izquierda ya se arma con crm_cards (fetchCardsPage + fetchInboxCardsPageFn)
    // y los 300 mensajes recientes (L1305); cada hilo carga sus 50 mensajes bajo demanda
    // en loadThreadForContact (ver docs/PROHIBICIONES_AGENTES.md).
  }


  async function runAction(numero: string, action: any) {
    try {
      const res: any = await chatActionFn({ data: { numero, action } });
      if (action === "arquivar") {
        const ts = res?.archived_at || new Date().toISOString();
        setCards((prev) => ({
          ...prev,
          [numero]: { ...(prev[numero] ?? { numero }), archived_at: ts } as any,
        }));
        setServerFolderCounts((prev) =>
          prev
            ? {
                ...prev,
                todas: Math.max(0, prev.todas - 1),
                arquivadas: prev.arquivadas + 1,
              }
            : prev,
        );
        if (active === numero) setActive(null);
        toast.success(tr("Conversación archivada", "Conversa arquivada", "Conversation archived"));
        return;
      }
      if (action === "desarquivar") {
        setCards((prev) => ({
          ...prev,
          [numero]: { ...(prev[numero] ?? { numero }), archived_at: null } as any,
        }));
        setServerFolderCounts((prev) =>
          prev
            ? {
                ...prev,
                todas: prev.todas + 1,
                arquivadas: Math.max(0, prev.arquivadas - 1),
              }
            : prev,
        );
        if (active === numero && filter === "arquivadas") setActive(null);
        toast.success(tr("Conversación desarchivada", "Conversa desarquivada", "Conversation unarchived"));
        return;
      }
      toast.success(tr("Acción completada con éxito", "Ação concluída com sucesso", "Action completed successfully"));
      if (action === "excluir" || action === "excluir_local") {
        setMsgs(prev => prev.filter(m => m.numero !== numero));
        setCards((prev) => {
          if (!prev[numero]) return prev;
          const next = { ...prev };
          delete next[numero];
          return next;
        });
        setDrawerCard((cur) => (cur?.numero === numero ? null : cur));
        if (active === numero) {
          setShowDetails(false);
          setActive(null);
        }
      }
    } catch (e: any) {
      toast.error(e.message || tr("Error al ejecutar la acción", "Erro ao executar ação", "Failed to execute action"));
    }
  }

  async function refreshRecent(cid: string, opts?: { incremental?: boolean }) {
    if (refreshInflightRef.current) return;
    refreshInflightRef.current = true;
    lastRefreshAtRef.current = Date.now();
    try {
      const incremental = Boolean(opts?.incremental);
      const msgSince =
        incremental && lastMsgIsoRef.current
          ? new Date(Math.max(0, Date.parse(lastMsgIsoRef.current) - 10_000)).toISOString()
          : null;
      const cardSince =
        incremental && lastCardIsoRef.current
          ? new Date(Math.max(0, Date.parse(lastCardIsoRef.current) - 10_000)).toISOString()
          : null;

      let msgQuery = supabase
        .from("mensagens")
        .select(MSG_COLS)
        .eq("company_id", cid)
        .order("created_at", { ascending: false })
        .limit(incremental ? 100 : 50);
      if (msgSince) msgQuery = msgQuery.gte("created_at", msgSince);

      let cardQuery = supabase
        .from("crm_cards")
        .select(CARD_COLS)
        .eq("company_id", cid)
        .order("ultima_em", { ascending: false, nullsFirst: false })
        .limit(incremental ? 100 : 200);
      if (cardSince) cardQuery = cardQuery.gte("ultima_em", cardSince);

      const [{ data }, { data: cds }] = await Promise.all([msgQuery, cardQuery]);
      if (companyIdRef.current !== cid) return;

      if (data && data.length > 0) {
        const newestMsg = (data as any[])[0]?.created_at as string | undefined;
        if (newestMsg && (!lastMsgIsoRef.current || compareIsoDesc(newestMsg, lastMsgIsoRef.current) < 0)) {
          lastMsgIsoRef.current = newestMsg;
        }
      }
      if (cds && cds.length > 0) {
        const newestCard = (cds as any[])[0]?.ultima_em as string | undefined;
        if (newestCard && (!lastCardIsoRef.current || compareIsoDesc(newestCard, lastCardIsoRef.current) < 0)) {
          lastCardIsoRef.current = newestCard;
        }
      }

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
      if (!data || data.length === 0) return;
      setMsgs((prev) => {
        const prevById = new Map<string, Msg>();
        for (const m of prev) prevById.set(m.id, m);

        const incomingList = data as unknown as Msg[];
        const hasNewOrUpdated = incomingList.some((m) => {
          const old = prevById.get(m.id);
          if (!old) return true;
          return (
            old.status_envio !== m.status_envio ||
            old.texto !== m.texto ||
            old.reacao !== m.reacao ||
            old.deletado_em !== m.deletado_em ||
            old.editado_em !== m.editado_em
          );
        });
        const hasTmp = prev.some((m) => m.id.startsWith("tmp-"));
        if (!hasNewOrUpdated && !hasTmp) return prev; // Sem mudanças reais: preserva referência e pula re-renders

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
                break;
              }
            }
          }
        }
        // mescla com o resto que não estava nos recentes
        for (const m of prev) if (!m.id.startsWith("tmp-") && !byId.has(m.id)) byId.set(m.id, m);
        return Array.from(byId.values()).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      });
    } finally {
      refreshInflightRef.current = false;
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

  const stagesById = useMemo(() => {
    const map = new Map<string, StageWithTipo>();
    for (const s of stages) map.set(s.id, s);
    return map;
  }, [stages]);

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
        const cardPipelineId = card?.pipeline_id ?? (card?.stage_id ? stagesById.get(card.stage_id)?.pipeline_id : null);
        if (cardPipelineId !== pipelineFilter) return false;
      }

      if (stageFilter) {
        if (stageFilter === "_none") {
          if (card?.stage_id) return false;
        } else {
          if (card?.stage_id !== stageFilter) return false;
        }
      }


      const isArchived = Boolean((card as any)?.archived_at);
      if (filter === "arquivadas") {
        if (!isArchived) return false;
      } else if (isArchived) {
        return false;
      }

      const iaAtiva = !(pauses[c.numero] ?? false);
      const tipo = card?.stage_id ? stagesById.get(card.stage_id)?.tipo : null;
      const resolvida = tipo === "ganho" || tipo === "perda";
      switch (filter) {
        case "nao_lidas": return (unread[c.numero] ?? 0) > 0 || (card as any)?.ultima_direcao === "entrada";
        case "minhas": return card?.owner_id === userId || ((card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId);
        case "equipe": return Boolean(card?.owner_id && card.owner_id !== userId);
        case "sem_responsavel": return !card?.owner_id;
        case "ia_ativa": return iaAtiva && !resolvida;
        case "resolvidas": return resolvida;
        case "arquivadas": return isArchived;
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
    stagesById,
    userId,
    groupPrefs.groups,
    operationalMode,
    restrictChatsToMine,
  ]);

  const feedLimit = search ? searchLimit : conversationFeedLimit;
  const visibleConversations = useMemo(
    () => conversations.slice(0, feedLimit),
    [conversations, feedLimit],
  );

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
        if (res?.serverCounts && typeof res.serverCounts === "object") {
          setServerFolderCounts(res.serverCounts);
        }
        if (res?.serverChannelCounts && typeof res.serverChannelCounts === "object") {
          setServerChannelCounts(res.serverChannelCounts);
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


  const prevThreadRef = useRef<Msg[]>([]);
  const thread = useMemo(() => {
    if (!active) {
      prevThreadRef.current = [];
      return prevThreadRef.current;
    }
    const activeComp = isGrupo(active) ? active : numeroComparable(active);
    const next = [...msgs]
      .filter((m) => m.numero === active || (!isGrupo(m.numero) && activeComp && numeroComparable(m.numero) === activeComp))
      .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
    // Preserva referência se mensagens que chegaram pertencem a OUTRO chat (0 re-renders no hilo ativo)
    const prev = prevThreadRef.current;
    if (prev.length === next.length && next.every((m, idx) => m === prev[idx])) {
      return prev;
    }
    prevThreadRef.current = next;
    return next;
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
    const unsubNotes = subscribeCompanyTable(
      companyId,
      "chat_internal_notes",
      (ev) => {
        if (ev.eventType === "INSERT") {
          const row = ev.new as ChatInternalNote | null;
          if (!row || row.numero !== active) return;
          setInternalNotes((prev) => (prev.some((n) => n.id === row.id) ? prev : [...prev, row]));
          return;
        }
        if (ev.eventType === "DELETE") {
          const oldId = (ev.old as any)?.id as string | undefined;
          if (!oldId) return;
          setInternalNotes((prev) => prev.filter((n) => n.id !== oldId));
        }
      },
      ["INSERT", "DELETE"],
    );
    return () => {
      cancelled = true;
      unsubNotes();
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

  // Mapa isolado apenas com as citações referenciadas pelo thread ativo:
  // evita re-renderizar ChatThreadBody quando chegam mensagens em OUTRAS conversas.
  const prevThreadQuotedRef = useRef<Map<string, Msg>>(new Map());
  const threadQuotedById = useMemo(() => {
    const next = new Map<string, Msg>();
    for (const m of thread) {
      next.set(m.id, m);
      if (m.whatsapp_message_id) next.set(m.whatsapp_message_id, m);
      if (m.reply_to_id) {
        const q = msgsByIdMap.get(m.reply_to_id);
        if (q) next.set(m.reply_to_id, q);
      }
      const rp = (m as any).raw_payload?.data;
      const ctxRaw =
        rp?.context ||
        rp?.contextInfo ||
        rp?.message?.extendedTextMessage?.contextInfo ||
        rp?.message?.contextInfo;
      const rawWamid: string | null =
        ctxRaw?.id || ctxRaw?.stanzaId || ctxRaw?.stanza_id || ctxRaw?.quoted_message_id || null;
      if (rawWamid) {
        const q = msgsByIdMap.get(rawWamid);
        if (q) next.set(rawWamid, q);
      }
    }
    const prev = prevThreadQuotedRef.current;
    if (prev.size === next.size) {
      let same = true;
      for (const [k, v] of next) {
        if (prev.get(k) !== v) {
          same = false;
          break;
        }
      }
      if (same) return prev;
    }
    prevThreadQuotedRef.current = next;
    return next;
  }, [thread, msgsByIdMap]);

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

  
  const activeGroup = useMemo(
    () => (active ? grupos.find((g) => g.jid === active) : undefined),
    [active, grupos],
  );
  const activeCard = useMemo(() => {
    if (!active) return undefined;
    if (cards[active]) return cards[active];
    if (isGrupo(active)) return undefined;
    const comp = numeroComparable(active);
    if (!comp) return undefined;
    return Object.values(cards).find((c) => numeroComparable(c.numero) === comp);
  }, [active, cards]);
  const activeConv = useMemo(() => {
    if (!active) return null;
    const found = conversations.find((c) => c.numero === active);
    if (found) return found;
    return {
      numero: active,
      nome: activeGroup?.nome ?? activeCard?.nome ?? null,
      last: thread[thread.length - 1],
      fallbackMsgs: thread,
      lastNonFailedInstanceId: null,
      lastNonFailedInstanceAt: -1,
    };
  }, [active, conversations, activeGroup?.nome, activeCard?.nome, thread]);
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
  const activeStage = activeCard?.stage_id ? (stagesById.get(activeCard.stage_id) ?? null) : null;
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

  // Contadores por aba e por responsável (sobre TODAS as conversas, sem colapsar ao digitar busca)
  const inboxCounts = useMemo(() => {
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
      return true;
    });
    const groupJids = new Set([...grupos.map((g) => g.jid), ...all.filter((x) => isGrupo(x.numero)).map((x) => x.numero)]);
    const c: Record<Filter, number> = {
      todas: 0,
      nao_lidas: 0,
      minhas: 0,
      equipe: 0,
      grupos: groupJids.size,
      sem_responsavel: 0,
      ia_ativa: 0,
      resolvidas: 0,
      arquivadas: 0,
    };
    const byOwner: Record<string, number> = {};
    for (const it of all) {
      const card = cards[it.numero];
      const iaAtiva = !(pauses[it.numero] ?? false);
      const tipo = card?.stage_id ? stagesById.get(card.stage_id)?.tipo : null;
      const resolvida = tipo === "ganho" || tipo === "perda";
      // Grupos têm aba própria: não entram no contador de "Não lidas".
      if (isGrupo(it.numero)) continue;
      if ((card as any)?.archived_at) {
        c.arquivadas++;
        continue;
      }
      c.todas++;
      if ((unread[it.numero] ?? 0) > 0 || (card as any)?.ultima_direcao === "entrada") c.nao_lidas++;
      if (card?.owner_id === userId || ((card as any)?.transfer_status === "pendente" && (card as any)?.transfer_para_user_id === userId)) c.minhas++;
      if (card?.owner_id && card.owner_id !== userId) c.equipe++;
      if (card?.owner_id) byOwner[card.owner_id] = (byOwner[card.owner_id] ?? 0) + 1;
      if (!card?.owner_id) c.sem_responsavel++;
      if (iaAtiva && !resolvida) c.ia_ativa++;
      if (resolvida) c.resolvidas++;
    }
    if (!sectorFilter) {
      if (serverFolderCounts) {
        c.nao_lidas = Math.max(c.nao_lidas, serverFolderCounts.nao_lidas);
        c.todas = Math.max(c.todas, serverFolderCounts.todas, c.nao_lidas);
        c.minhas = Math.max(c.minhas, serverFolderCounts.minhas);
        if (typeof serverFolderCounts.equipe === "number") {
          c.equipe = Math.max(c.equipe, serverFolderCounts.equipe);
        }
        c.sem_responsavel = Math.max(c.sem_responsavel, serverFolderCounts.sem_responsavel);
        c.arquivadas = Math.max(c.arquivadas, serverFolderCounts.arquivadas);
      } else if (serverWaitingCount != null) {
        c.nao_lidas = Math.max(c.nao_lidas, serverWaitingCount);
        c.todas = Math.max(c.todas, c.nao_lidas);
      }
    }
    return { tabs: c, byOwner };
  }, [
    conversationIndex,
    sectorFilter,
    mySectorIds,
    unread,
    cards,
    pauses,
    stagesById,
    userId,
    serverWaitingCount,
    serverFolderCounts,
    grupos,
    operationalMode,
    restrictChatsToMine,
  ]);

  const tabCounts = inboxCounts.tabs;
  const memberChatCounts = inboxCounts.byOwner;

  const channelCounts = useMemo(() => {
    const counts = { todos: 0, whatsapp: 0, instagram: 0, messenger: 0, telegram: 0 };
    for (const c of conversationIndex) {
      if (isGrupo(c.numero)) continue;
      const card = cards[c.numero];
      if ((card as any)?.archived_at) continue;
      const canal = getChannel(card, c.last, c.fallbackMsgs);
      counts.todos++;
      counts[canal]++;
    }
    if (!sectorFilter && serverChannelCounts) {
      counts.whatsapp = Math.max(counts.whatsapp, serverChannelCounts.whatsapp);
      counts.instagram = Math.max(counts.instagram, serverChannelCounts.instagram);
      counts.messenger = Math.max(counts.messenger, serverChannelCounts.messenger);
      counts.telegram = Math.max(counts.telegram, serverChannelCounts.telegram);
      counts.todos = Math.max(
        counts.todos,
        serverChannelCounts.todos,
        counts.whatsapp + counts.instagram + counts.messenger + counts.telegram,
      );
    }
    return counts;
  }, [conversationIndex, cards, sectorFilter, serverChannelCounts]);

  const channelOptions = useMemo(
    () =>
      INBOX_CHANNELS.map((channel) => ({
        channel,
        Icon: channel ? CANAL_CHAT[channel].Icon : Inbox,
        label:
          channel === "instagram"
            ? "Instagram"
            : channel
              ? CANAL_CHAT[channel].label
              : t("chat.quick_all", undefined, "Todas"),
        count: channelCounts[channel ?? "todos"],
      })),
    [channelCounts, t],
  );

  const filteredStages = useMemo(() => {
    if (!pipelineFilter) return stages;
    return stages.filter((s) => (s as any).pipeline_id === pipelineFilter);
  }, [stages, pipelineFilter]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let noStage = 0;
    for (const c of conversationIndex) {
      if (isGrupo(c.numero)) continue;
      const card = cards[c.numero];
      if (pipelineFilter) {
        const cardPipelineId = card?.pipeline_id ?? (card?.stage_id ? stagesById.get(card.stage_id)?.pipeline_id : null);
        if (cardPipelineId !== pipelineFilter) continue;
      }
      if (card?.stage_id) {
        counts[card.stage_id] = (counts[card.stage_id] ?? 0) + 1;
      } else {
        noStage++;
      }
    }
    return { counts, noStage };
  }, [conversationIndex, cards, stagesById, pipelineFilter]);

  const pipelineCounts = useMemo(() => {
    const pcounts: Record<string, number> = {};
    for (const c of conversationIndex) {
      if (isGrupo(c.numero)) continue;
      const card = cards[c.numero];
      const pId = card?.pipeline_id ?? (card?.stage_id ? stagesById.get(card.stage_id)?.pipeline_id : null);
      if (pId) {
        pcounts[pId] = (pcounts[pId] ?? 0) + 1;
      }
    }
    return pcounts;
  }, [conversationIndex, cards, stagesById]);

  const currentStageObj = stageFilter && stageFilter !== "_none" ? (stagesById.get(stageFilter) ?? null) : null;
  const currentPipelineObj = useMemo(
    () => (pipelineFilter ? (pipelines.find((p) => p.id === pipelineFilter) ?? null) : null),
    [pipelineFilter, pipelines],
  );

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
  }, [filter, getFilterLabel, currentPipelineObj, stageFilter, currentStageObj, channelFilter, t]);


  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      const targetEl = ev.target as HTMLElement | null;
      const typing = targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA" || (targetEl as any).isContentEditable);
      if (typing) return;
      if (ev.key === "j" || ev.key === "k") {
        ev.preventDefault();
        const idx = conversations.findIndex((c) => c.numero === active);
        const next = ev.key === "j" ? Math.min(conversations.length - 1, idx + 1) : Math.max(0, idx - 1);
        const target = conversations[next];
        if (target) setActive(target.numero);
      } else if (ev.key === "e" && active) {
        ev.preventDefault();
        void toggleIa(false);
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

  async function finalizarComRelatorio(manterDono: boolean, relatorioData?: RelatorioState): Promise<boolean> {
    if (!active || !relatorioData?.solicitacao.trim()) {
      toast.error(t("chat.reportMissingReq", "Indica la solicitud del cliente."));
      return false;
    }
    try {
      await salvarRelatorioFn({ data: {
        numero: active, contatoNome: activeConv?.nome, solicitacao: relatorioData.solicitacao,
        resolucao: relatorioData.resolucao, situacao: relatorioData.situacao,
        pendenteCom: relatorioData.pendenteCom || null, aiSugerido: relatorioData.aiSugerido,
      } });
      await finalizar(manterDono);
      return true;
    } catch (e: any) {
      toast.error(e?.message ?? t("chat.reportSaveError", "No se pudo guardar el registro."));
      return false;
    }
  }

  async function sendMsg(text?: string) {
    const txt = (text ?? "").trim();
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
    setMsgs((p) => insertMessageSorted(p, optimistic));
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
            setReplyTo(currentReply);
          }
          toast.error(result.error ?? tr("No se pudo enviar el mensaje.", "A mensagem não foi enviada.", "Message could not be sent."));
        }
        if (cid) void refreshRecent(cid);
      }
    } catch (e: any) {
      setMsgs((p) => p.filter((m) => m.id !== tmpId));
      if (activeRef.current === targetNumero) {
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
          // Evita duplicar burbujas fallidas cuando el reintento vuelve a registrar fallo en BD
          if ((result as any).messageId && (result as any).messageId !== failedMsg.id) {
            try {
              await supabase.from("mensagens").delete().eq("id", failedMsg.id);
            } catch {}
            setMsgs((p) => p.filter((item) => item.id !== failedMsg.id));
            void refreshRecent(cid);
          }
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
    setMsgs((p) => insertMessageSorted(p, optimistic));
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

  const composerLastIncomingAt = useMemo(
    () => findLatestIncomingMessageAt(thread, activeSendInstance?.id ?? null, Boolean(overrideInstanceId)),
    [thread, activeSendInstance?.id, overrideInstanceId],
  );

  const composerScheduleTarget = useMemo(
    () => ({
      numero: active ?? "",
      nome: activeCard?.nome ?? activeConv?.nome ?? null,
      cardId: activeCard?.id,
    }),
    [active, activeCard?.nome, activeConv?.nome, activeCard?.id],
  );

  const activeOwnerNome = useMemo(
    () => (activeCard?.owner_id ? (membersById[activeCard.owner_id] || "Humano") : "Humano"),
    [activeCard?.owner_id, membersById],
  );

  const hasMoreOlderActive = active ? hasMoreOlder[active] : undefined;

  const handleComposerDraftChange = useCallback((hasDraft: boolean) => {
    composerHasDraftRef.current = hasDraft;
  }, []);

  const handleCancelReply = useCallback(() => {
    setReplyTo(null);
  }, []);

  const handleSelectInstance = useCallback((id: string | null) => {
    setOverrideInstanceId(id);
  }, []);

  // Referencia de acciones siempre fresca + wrappers con identidad 100% estable
  // para que React.memo en los 6 paneles y filas no se invalide por arrows inline.
  const actionsRef = useRef({
    handleSyncMeta,
    runAction,
    handleSelectContactResult,
    handleSelectMessageResult,
    toggleIa,
    assumir,
    responderConvite,
    loadOlderMessages,
    jumpToQuotedMessage,
    retryFailedMessage,
    reloadQuickReplies,
    sendMsg,
    refreshRecent,
    addLocalMedia,
    removeLocalMsg,
    handleNotifyDisconnectedAdmin,
    refreshLeadData,
    syncGruposFn,
    criarGrupoFn,
    listarGruposFn,
    saveGlobalGroupPrefsFn,
    resumirFn,
    sentimentoFn,
    groupPrefs,
    companyId,
    active,
    language,
    t,
    tr,
  });
  actionsRef.current = {
    handleSyncMeta,
    runAction,
    handleSelectContactResult,
    handleSelectMessageResult,
    toggleIa,
    assumir,
    responderConvite,
    loadOlderMessages,
    jumpToQuotedMessage,
    retryFailedMessage,
    reloadQuickReplies,
    sendMsg,
    refreshRecent,
    addLocalMedia,
    removeLocalMsg,
    handleNotifyDisconnectedAdmin,
    refreshLeadData,
    syncGruposFn,
    criarGrupoFn,
    listarGruposFn,
    saveGlobalGroupPrefsFn,
    resumirFn,
    sentimentoFn,
    groupPrefs,
    companyId,
    active,
    language,
    t,
    tr,
  };

  const onSyncMetaStable = useCallback(() => void actionsRef.current.handleSyncMeta(), []);
  const onRunActionStable = useCallback((numero: string, action: string) => void actionsRef.current.runAction(numero, action), []);
  const onSelectContactResultStable = useCallback((c: ContactSearchResult) => actionsRef.current.handleSelectContactResult(c), []);
  const onSelectMessageResultStable = useCallback((m: MessageSearchResult) => void actionsRef.current.handleSelectMessageResult(m), []);
  const onSyncGruposStable = useCallback(async () => {
    setSyncingGrupos(true);
    try {
      const res = await actionsRef.current.syncGruposFn();
      setGrupos(res.groups ?? []);
      toast.success(
        actionsRef.current.t("connection.groups_synced", { count: String(res.synced) }, `${res.synced} grupo(s) sincronizado(s).`),
      );
    } catch (e: any) {
      toast.error(e?.message ?? actionsRef.current.t("connection.groups_sync_error", undefined, "Erro ao sincronizar grupos"));
    } finally {
      setSyncingGrupos(false);
    }
  }, []);
  const onCreateGroupStable = useCallback(
    (payload: { nome: string; participantes: string[]; descricao?: string }) => actionsRef.current.criarGrupoFn({ data: payload }),
    [],
  );
  const onRefreshGroupsAsyncStable = useCallback(async () => {
    const list = await actionsRef.current.listarGruposFn().catch(() => []);
    setGrupos(Array.isArray(list) ? list : []);
  }, []);
  const onRefreshGroupsVoidStable = useCallback(() => {
    void actionsRef.current.listarGruposFn()
      .then((g: any) => setGrupos(Array.isArray(g) ? g : []))
      .catch(() => {});
  }, []);
  const onToggleGroupSilenceStable = useCallback(async () => {
    setTogglingGroupSilence(true);
    try {
      const next = await actionsRef.current.saveGlobalGroupPrefsFn({
        data: { silenceGroupNotifications: !actionsRef.current.groupPrefs.silenceGroupNotifications },
      });
      setCachedGroupPreferences(actionsRef.current.companyId, next);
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
  }, []);
  const onToggleIaStable = useCallback((v: boolean) => void actionsRef.current.toggleIa(v), []);
  const onAssumirStable = useCallback(() => void actionsRef.current.assumir(), []);
  const onPauseIaStable = useCallback(() => void actionsRef.current.toggleIa(false), []);
  const onOpenFinalizarStable = useCallback(() => setFinalizarDialogOpen(true), []);
  const onOpenEncaminharStable = useCallback(() => setEncaminharOpen(true), []);
  const onOpenGroupSettingsStable = useCallback(() => setShowDetails(true), []);
  const onEncaminharDoneStable = useCallback((r: { department_id?: string | null; stage_id?: string | null; owner_id?: string | null }) => {
    const cur = activeRef.current;
    if (!cur) return;
    setCards((prev) => ({
      ...prev,
      [cur]: {
        ...(prev[cur] as any),
        department_id: r.department_id,
        stage_id: r.stage_id ?? (prev[cur] as any)?.stage_id,
        owner_id: r.owner_id,
      },
    }));
    if (r.owner_id) setPauses((p) => ({ ...p, [cur]: true }));
  }, []);
  const onRunResumoStable = useCallback(async () => {
    const targetNumero = activeRef.current;
    if (!targetNumero) return;
    setResumoOpen(true);
    setResumoLoading(true);
    setResumoTexto("");
    try {
      const r: any = await actionsRef.current.resumirFn({ data: { numero: targetNumero, language: actionsRef.current.language } });
      if (activeRef.current !== targetNumero) return;
      if (r?.ok) setResumoTexto(r.resumo);
      else toast.warning(r?.erro ?? actionsRef.current.tr("No se pudo generar el resumen.", "Não foi possível resumir.", "Could not summarize."));
      if (r?.ok === false) setResumoOpen(false);
    } catch (e: any) {
      if (activeRef.current !== targetNumero) return;
      toast.error(e?.message ?? actionsRef.current.tr("Error al resumir", "Erro ao resumir", "Error summarizing"));
      setResumoOpen(false);
    } finally {
      setResumoLoading(false);
    }
  }, []);
  const onRunSentimentoStable = useCallback(async () => {
    const targetNumero = activeRef.current;
    if (!targetNumero) return;
    setSentOpen(true);
    setSentLoading(true);
    setSentRes(null);
    try {
      const r: any = await actionsRef.current.sentimentoFn({ data: { numero: targetNumero, language: actionsRef.current.language } });
      if (activeRef.current !== targetNumero) return;
      if (r?.ok) setSentRes(r);
      else {
        toast.warning(r?.erro ?? actionsRef.current.tr("No se pudo analizar el sentimiento.", "Não foi possível analisar.", "Could not analyze."));
        setSentOpen(false);
      }
    } catch (e: any) {
      if (activeRef.current !== targetNumero) return;
      toast.error(e?.message ?? actionsRef.current.tr("Error al analizar", "Erro ao analisar", "Error analyzing"));
      setSentOpen(false);
    } finally {
      setSentLoading(false);
    }
  }, []);
  const onResponderConviteStable = useCallback((aceitar: boolean) => void actionsRef.current.responderConvite(aceitar), []);
  const onLoadOlderStable = useCallback(() => void actionsRef.current.loadOlderMessages(), []);
  const onJumpToMessageStable = useCallback((id?: string | null, wamid?: string | null) => void actionsRef.current.jumpToQuotedMessage(id, wamid), []);
  const onRetryFailedMessageStable = useCallback((m: Msg) => void actionsRef.current.retryFailedMessage(m), []);
  const onReloadQuickRepliesStable = useCallback(() => void actionsRef.current.reloadQuickReplies(), []);
  const onSendTextStable = useCallback((txt: string) => void actionsRef.current.sendMsg(txt), []);
  const onRefreshRecentStable = useCallback(() => {
    const cid = companyIdRef.current;
    if (cid) void actionsRef.current.refreshRecent(cid);
  }, []);
  const onLocalMediaStable = useCallback((url: string, tipo: string, mime?: string | null) => actionsRef.current.addLocalMedia(url, tipo, mime), []);
  const onLocalMediaFailStable = useCallback((id: string) => actionsRef.current.removeLocalMsg(id), []);
  const onNotifyAdminStable = useCallback(() => void actionsRef.current.handleNotifyDisconnectedAdmin(), []);
  const onLeftGroupStable = useCallback((leftJid: string) => {
    setGrupos((prev) => prev.filter((x) => x.jid !== leftJid));
    setActive((cur) => (cur === leftJid ? null : cur));
    setShowDetails(false);
  }, []);
  const onOpenPrivateStable = useCallback((numero: string, nome: string | null) => {
    setActive(numero);
    const cid = companyIdRef.current;
    setCards((current) =>
      current[numero] ? current : { ...current, [numero]: { numero, nome, company_id: cid } as any },
    );
    setShowDetails(false);
  }, []);
  const onRefreshLeadDataStable = useCallback((cid: string) => void actionsRef.current.refreshLeadData(cid), []);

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
        <InboxFoldersNav
          foldersCollapsed={foldersCollapsed}
          setFoldersCollapsed={setFoldersCollapsed}
          hideAllTab={hideAllTab}
          canViewAllChats={canViewAllChats}
          gruposAtivos={gruposAtivos}
          filter={filter}
          setFilter={setFilter}
          agentFilter={agentFilter}
          setAgentFilter={setAgentFilter}
          tabCounts={tabCounts}
          getFilterLabel={getFilterLabel}
          members={members}
          memberChatCounts={memberChatCounts}
          userId={userId}
          conversationsCount={conversations.length}
          initialLoading={initialLoading}
        />

        {/* ============ LEFT — INBOX ============ */}
        <ConversationListSidebar
          active={active}
          setActive={setActive}
          companyId={companyId}
          userId={userId}
          operationalMode={operationalMode}
          operationalManager={operationalManager}
          resizingRef={resizingRef}
          onResetInboxWidth={onResetInboxWidthStable}
          activeFilterSubtitle={activeFilterSubtitle}
          setNewConvOpen={setNewConvOpen}
          setContactPickerOpen={setContactPickerOpen}
          filterOpen={filterOpen}
          setFilterOpen={setFilterOpen}
          pipelineFilter={pipelineFilter}
          setPipelineFilter={setPipelineFilter}
          stageFilter={stageFilter}
          setStageFilter={setStageFilter}
          channelFilter={channelFilter}
          setChannelFilter={setChannelFilter}
          sectorFilter={sectorFilter}
          setSectorFilter={setSectorFilter}
          agentFilter={agentFilter}
          setAgentFilter={setAgentFilter}
          filter={filter}
          setFilter={setFilter}
          baseFilter={baseFilter}
          hideAllTab={hideAllTab}
          canViewAllChats={canViewAllChats}
          canDeleteChats={canDeleteChats}
          canManageConnection={canManageConnection}
          gruposAtivos={gruposAtivos}
          pipelines={pipelines}
          stages={stages}
          filteredStages={filteredStages}
          pipelineCounts={pipelineCounts}
          stageCounts={stageCounts}
          channelCounts={channelCounts}
          channelOptions={channelOptions}
          sectors={sectors}
          members={members}
          notifMuted={notifMuted}
          setNotifMuted={setNotifMuted}
          instances={instances}
          wppStatus={wppStatus}
          syncingMeta={syncingMeta}
          onSyncMeta={onSyncMetaStable}
          applySearch={applySearch}
          search={search}
          tabCounts={tabCounts}
          getQuickLabel={getQuickLabel}
          getFilterLabel={getFilterLabel}
          currentPipelineObj={currentPipelineObj}
          currentStageObj={currentStageObj}
          syncingGrupos={syncingGrupos}
          onSyncGrupos={onSyncGruposStable}
          createGroupOpen={createGroupOpen}
          setCreateGroupOpen={setCreateGroupOpen}
          onCreateGroup={onCreateGroupStable}
          onRefreshGroups={onRefreshGroupsAsyncStable}
          groupPrefs={groupPrefs}
          togglingGroupSilence={togglingGroupSilence}
          onToggleGroupSilence={onToggleGroupSilenceStable}
          conversations={conversations}
          visibleConversations={visibleConversations}
          inboxHasMore={inboxHasMore}
          loadingMoreInbox={loadingMoreInbox}
          inboxMoreSentinelRef={inboxMoreSentinelRef}
          grupos={grupos}
          unread={unread}
          pauses={pauses}
          pausesLoaded={pausesLoaded}
          usaIa={usaIa}
          cards={cards}
          onMarkUnread={markUnread}
          onRunAction={onRunActionStable}
          onConfirmAction={confirmInboxAction}
          initialLoading={initialLoading}
          searching={searching}
          searchingContacts={searchingContacts}
          searchingMessages={searchingMessages}
          globalContactResults={globalContactResults}
          onSelectContactResult={onSelectContactResultStable}
          globalMessageResults={globalMessageResults}
          hasMoreSearchMessages={hasMoreSearchMessages}
          loadingMoreSearch={loadingMoreSearch}
          searchMoreSentinelRef={searchMoreSentinelRef}
          onSelectMessageResult={onSelectMessageResultStable}
        />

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
                <div>
                  <h3 className="text-lg font-extrabold text-foreground">
                    {t("chat.your_inbox", undefined, "Tu bandeja de entrada")}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("chat.your_inbox_subtitle", undefined, "Selecciona una conversación para comenzar.")}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              <ChatThreadHeader
                active={active}
                setActive={setActive}
                activeIsGrupo={activeIsGrupo}
                activeGroup={activeGroup}
                activeConv={activeConv}
                activeCard={activeCard}
                activeChannel={activeChannel}
                userId={userId}
                members={members}
                operationalMode={operationalMode}
                iaRespondeAqui={iaRespondeAqui}
                iaDaEtapa={iaDaEtapa}
                iaAtivaAqui={iaAtivaAqui}
                onToggleIa={onToggleIaStable}
                takingChat={takingChat}
                onAssumir={onAssumirStable}
                onOpenFinalizar={onOpenFinalizarStable}
                showDetails={showDetails}
                setShowDetails={setShowDetails}
                canTransfer={canTransfer}
                encaminharOpen={encaminharOpen}
                setEncaminharOpen={setEncaminharOpen}
                onEncaminharDone={onEncaminharDoneStable}
                resumoAtivo={resumoAtivo}
                resumoLoading={resumoLoading}
                onRunResumo={onRunResumoStable}
                sentimentoAtivo={sentimentoAtivo}
                sentLoading={sentLoading}
                onRunSentimento={onRunSentimentoStable}
                convitePendente={Boolean(convitePendente)}
                onResponderConvite={onResponderConviteStable}
                inChatSearchOpen={inChatSearchOpen}
                setInChatSearchOpen={setInChatSearchOpen}
                inChatQuery={inChatQuery}
                setInChatQuery={setInChatQuery}
                inChatMatchIndex={inChatMatchIndex}
                setInChatMatchIndex={setInChatMatchIndex}
                inChatMatchesCount={inChatMatches.length}
                onScrollToInChatMatch={scrollToInChatMatch}
                onToggleArchive={() => onRunActionStable(active, (activeCard as any)?.archived_at ? "desarquivar" : "arquivar")}
              />

              <ChatThreadBody
                threadRef={threadRef}
                active={active}
                companyId={companyId}
                userId={userId}
                userEmail={ctx.user.email}
                activeCard={activeCard}
                activeConvNome={activeConv?.nome ?? null}
                activeIsGrupo={activeIsGrupo}
                isLineDisconnected={isLineDisconnected}
                activeSendInstance={activeSendInstance}
                instances={instances}
                agentConfig={agentConfig}
                thread={thread}
                timelineItems={timelineItems}
                msgsByIdMap={threadQuotedById}
                membersById={membersById}
                loadingOlder={loadingOlder}
                hasMoreOlder={hasMoreOlderActive}
                onLoadOlder={onLoadOlderStable}
                onDeleteInternalNote={handleDeleteInternalNote}
                onReplyMsg={handleReplyMsg}
                onJumpToMessage={onJumpToMessageStable}
                onRetryFailedMessage={onRetryFailedMessageStable}
                onConfirmAction={confirmInboxAction}
                inChatSearchOpen={inChatSearchOpen}
                inChatQuery={inChatQuery}
                flashingMessageId={flashingMessageId}
                canDeleteChats={canDeleteChats}
              />

              {/* Composer estilo WhatsApp */}
              <Composer
                key={active}
                active={active}
                onDraftStateChange={handleComposerDraftChange}
                activeName={activeGroup?.nome ?? activeCard?.nome ?? activeConv?.nome ?? null}
                isGroup={activeIsGrupo}
                allowedGroupInstanceIds={allowedGroupInstanceIds}
                channel={activeChannel}
                templates={templates}
                quickReplies={quickReplies}
                onQuickRepliesChanged={onReloadQuickRepliesStable}
                sending={sending}
                onSendText={onSendTextStable}
                members={members}
                onSendInternalNote={handleSendInternalNote}
                onRefreshRecent={companyId ? onRefreshRecentStable : undefined}
                companyId={companyId ?? ""}
                iaAtiva={activeIsGrupo ? false : iaRespondeAqui}
                groupReadOnly={activeIsGrupo && Boolean(groupPrefs.groups[active]?.readOnly)}
                onOpenGroupSettings={activeIsGrupo ? onOpenGroupSettingsStable : undefined}
                canTakeAssigned={canTakeAssigned}
                takingChat={takingChat}
                loadingCard={loadingActiveCard}
                onAssumir={onAssumirStable}
                onPauseIa={onPauseIaStable}
                onEncaminhar={activeIsGrupo ? undefined : canTransfer ? onOpenEncaminharStable : undefined}
                ownerId={activeIsGrupo ? (userId ?? null) : activeCard?.owner_id ?? null}
                currentUserId={userId ?? null}
                ownerNome={activeOwnerNome}
                replyTo={effectiveReplyTo}
                onCancelReply={handleCancelReply}
                agentTraits={agentConfig?.avatar_traits}
                agentAvatarUrl={agentConfig?.avatar_url}
                scheduleTarget={composerScheduleTarget}
                onLocalMedia={onLocalMediaStable}
                onLocalMediaFail={onLocalMediaFailStable}
                instances={instances}
                activeSendInstance={activeSendInstance}
                stickyInstance={stickyInstance}
                threadOriginInstance={threadOriginInstance}
                isLineDisconnected={isLineDisconnected}
                otherConnectedWa={otherConnectedWa}
                canManageConnection={canManageConnection}
                onNotifyAdmin={onNotifyAdminStable}
                onSelectInstance={handleSelectInstance}
                lastIncomingAt={composerLastIncomingAt}
              />
            </>
          )}
        </section>

        {/* ============ RIGHT — DETAILS ============ */}
        <ChatDetailsSidebar
          showDetails={showDetails}
          setShowDetails={setShowDetails}
          active={active}
          setActive={setActive}
          activeIsGrupo={activeIsGrupo}
          activeGroup={activeGroup}
          activeConvNome={activeConv?.nome ?? null}
          activeCard={activeCard}
          companyId={companyId}
          stages={stages}
          members={members}
          operationalMode={operationalMode}
          onRefreshGroups={onRefreshGroupsVoidStable}
          onLeftGroup={onLeftGroupStable}
          onOpenPrivate={onOpenPrivateStable}
          onRefreshLeadData={onRefreshLeadDataStable}
        />
      </div>

      {/* Sempre montado para abrir imagens/vídeos/PDFs no primeiro clique */}
      <MediaLightbox />

      {(Boolean(drawerCard) ||
        newConvOpen ||
        contactPickerOpen ||
        finalizarDialogOpen ||
        resumoOpen ||
        sentOpen ||
        takeConfirmOpen) && (
        <Suspense fallback={null}>
          <ConversasDialogs
            companyId={companyId}
            active={active}
            activeCard={activeCard}
            drawerCard={drawerCard}
            setDrawerCard={setDrawerCard}
            stages={stages}
            members={members}
            operationalMode={operationalMode}
            onRefreshLeadData={onRefreshLeadDataStable}
            newConvOpen={newConvOpen}
            setNewConvOpen={setNewConvOpen}
            contactPickerOpen={contactPickerOpen}
            setContactPickerOpen={setContactPickerOpen}
            onStartConversation={(numero, nome) => {
              setActive(numero);
              if (nome) {
                setCards((c) => (c[numero] ? c : { ...c, [numero]: { numero, nome, company_id: companyId } as any }));
              }
            }}
            finalizarDialogOpen={finalizarDialogOpen}
            setFinalizarDialogOpen={setFinalizarDialogOpen}
            onSuggestRelatorio={(numero) => sugerirRelatorioFn({ data: { numero, language } })}
            onFinalizar={(keepOwner, relatorioData) => (operationalMode ? finalizarComRelatorio(keepOwner, relatorioData) : finalizar(keepOwner))}
            resumoOpen={resumoOpen}
            setResumoOpen={setResumoOpen}
            resumoLoading={resumoLoading}
            resumoTexto={resumoTexto}
            sentOpen={sentOpen}
            setSentOpen={setSentOpen}
            sentLoading={sentLoading}
            sentRes={sentRes}
            takeConfirmOpen={takeConfirmOpen}
            setTakeConfirmOpen={setTakeConfirmOpen}
            takingChat={takingChat}
            setTakingChat={setTakingChat}
            onConfirmTakeChat={(reason) => assumir({ reason, skipConfirm: true })}
          />
        </Suspense>
      )}

      {InboxConfirmModal}
    </div>
  );
}
