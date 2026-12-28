import { lazy, memo, Suspense, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import {
  Ban,
  Bell,
  BellOff,
  Bot,
  ChevronDown,
  Contact as ContactIcon,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageSquareText,
  Mic as MicIcon,
  Package,
  Plus,
  RefreshCw,
  Settings2,
  Trash,
  Trash2,
  UserRound,
  Video as VideoIcon,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { toast } from "@/components/ui/sonner";
import {
  InstagramGlyph,
  MessengerGlyph,
  WhatsAppGlyph,
} from "@/components/ui/channel-icons";
import {
  ChannelBadge,
  InboxSearchInput,
  MiniChip,
  QUICK_FILTERS,
  QUICK_FILTERS_ATENDENTE,
  StageChip,
  cleanDisplayText,
  formatListTimestamp,
  getChannel,
  highlightMatchedTextInSnippet,
  instanceMatchesChannel,
  isGrupo,
  type CanalChat,
  type Filter,
  type InstanceItem,
  type Msg,
  type PipelineOption,
  type StageWithTipo,
} from "@/components/conversas/chat-ui-helpers";
import {
  InboxFilterPopover,
  type ChannelOptionItem,
} from "@/components/conversas/inbox-filter-popover";
const CreateGroupDialog = lazy(() =>
  import("@/components/conversas/create-group-dialog").then((m) => ({ default: m.CreateGroupDialog })),
);
import type { LeadCard, Member } from "@/components/crm/lead-drawer";
import type {
  ContactSearchResult,
  MessageSearchResult,
} from "@/lib/message-search.functions";
import type { SectorOption } from "@/lib/sectors.functions";
import { shouldMuteGroupNotification } from "@/lib/group-prefs";
import {
  translateDefaultPipelineName,
  translateDefaultStageName,
  useLanguage,
} from "@/lib/i18n/context";

export interface ConversationRowItem {
  numero: string;
  nome: string | null;
  last: Msg;
  fallbackMsgs: Msg[];
  lastNonFailedInstanceId: string | null;
  lastNonFailedInstanceAt: number;
}

export interface GrupoItem {
  jid: string;
  nome: string | null;
  foto_url: string | null;
  participantes: number | null;
  ultima_em: string | null;
  instance_id?: string | null;
  instance_ids?: string[];
}

export interface ConversationListSidebarProps {
  active: string | null;
  setActive: (v: string | null) => void;
  companyId?: string;
  userId: string;
  operationalMode: boolean;
  operationalManager: boolean;
  resizingRef: React.MutableRefObject<boolean>;
  onResetInboxWidth: () => void;
  activeFilterSubtitle: string;
  setNewConvOpen: (v: boolean) => void;
  setContactPickerOpen: (v: boolean) => void;
  filterOpen: boolean;
  setFilterOpen: (v: boolean) => void;
  pipelineFilter: string | null;
  setPipelineFilter: (v: string | null) => void;
  stageFilter: string | null;
  setStageFilter: (v: string | null) => void;
  channelFilter: CanalChat | null;
  setChannelFilter: (v: CanalChat | null) => void;
  sectorFilter: string | null;
  setSectorFilter: (v: string | null) => void;
  agentFilter: string | null;
  setAgentFilter: (v: string | null) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  baseFilter: Filter;
  hideAllTab: boolean;
  canViewAllChats: boolean;
  canDeleteChats: boolean;
  canManageConnection: boolean;
  gruposAtivos: boolean;
  pipelines: PipelineOption[];
  stages: StageWithTipo[];
  filteredStages: StageWithTipo[];
  pipelineCounts: Record<string, number>;
  stageCounts: { counts: Record<string, number>; noStage: number };
  channelCounts: Record<string, number>;
  channelOptions: ChannelOptionItem[];
  sectors: SectorOption[];
  members: Member[];
  notifMuted: boolean;
  setNotifMuted: (v: boolean) => void;
  instances: InstanceItem[];
  wppStatus: string;
  syncingMeta: boolean;
  onSyncMeta: () => void;
  applySearch: (q: string) => void;
  search: string;
  tabCounts: Record<string, number>;
  getQuickLabel: (f: Filter) => string;
  getFilterLabel: (f: Filter) => string;
  currentPipelineObj?: PipelineOption | null;
  currentStageObj?: StageWithTipo | null;
  syncingGrupos: boolean;
  onSyncGrupos: () => Promise<void>;
  createGroupOpen: boolean;
  setCreateGroupOpen: (v: boolean) => void;
  onCreateGroup: (payload: { nome: string; participantes: string[]; descricao?: string }) => Promise<{ jid?: string } | null | undefined>;
  onRefreshGroups: () => Promise<void>;
  groupPrefs: { silenceGroupNotifications: boolean; groups: Record<string, { hidden?: boolean; readOnly?: boolean; muted?: boolean }> };
  togglingGroupSilence: boolean;
  onToggleGroupSilence: () => Promise<void>;
  conversations: ConversationRowItem[];
  visibleConversations: ConversationRowItem[];
  inboxHasMore: boolean;
  loadingMoreInbox: boolean;
  inboxMoreSentinelRef: React.RefObject<HTMLLIElement | null>;
  grupos: GrupoItem[];
  unread: Record<string, number>;
  pauses: Record<string, boolean>;
  pausesLoaded: boolean;
  usaIa: boolean;
  cards: Record<string, LeadCard>;
  onMarkUnread: (numero: string) => void;
  onRunAction: (numero: string, action: string) => void;
  onConfirmAction: (opts: { title: string; description: string; confirmLabel?: string; destructive?: boolean }) => Promise<boolean>;
  initialLoading?: boolean;
  searching: boolean;
  searchingContacts?: boolean;
  searchingMessages?: boolean;
  globalContactResults: ContactSearchResult[];
  onSelectContactResult: (contact: ContactSearchResult) => Promise<void>;
  globalMessageResults: MessageSearchResult[];
  hasMoreSearchMessages: boolean;
  loadingMoreSearch: boolean;
  searchMoreSentinelRef: React.RefObject<HTMLDivElement | null>;
  onSelectMessageResult: (msg: MessageSearchResult) => void;
}

export const ConversationListSidebar = memo(function ConversationListSidebar({
  active,
  setActive,
  companyId,
  userId,
  operationalMode,
  operationalManager,
  resizingRef,
  onResetInboxWidth,
  activeFilterSubtitle,
  setNewConvOpen,
  setContactPickerOpen,
  filterOpen,
  setFilterOpen,
  pipelineFilter,
  setPipelineFilter,
  stageFilter,
  setStageFilter,
  channelFilter,
  setChannelFilter,
  sectorFilter,
  setSectorFilter,
  agentFilter,
  setAgentFilter,
  filter,
  setFilter,
  baseFilter,
  hideAllTab,
  canViewAllChats,
  canDeleteChats,
  canManageConnection,
  gruposAtivos,
  pipelines,
  stages,
  filteredStages,
  pipelineCounts,
  stageCounts,
  channelCounts,
  channelOptions,
  sectors,
  members,
  notifMuted,
  setNotifMuted,
  instances,
  wppStatus,
  syncingMeta,
  onSyncMeta,
  applySearch,
  search,
  tabCounts,
  getQuickLabel,
  getFilterLabel,
  currentPipelineObj,
  currentStageObj,
  syncingGrupos,
  onSyncGrupos,
  createGroupOpen,
  setCreateGroupOpen,
  onCreateGroup,
  onRefreshGroups,
  groupPrefs,
  togglingGroupSilence,
  onToggleGroupSilence,
  conversations,
  visibleConversations,
  inboxHasMore,
  loadingMoreInbox,
  inboxMoreSentinelRef,
  grupos,
  unread,
  pauses,
  pausesLoaded,
  usaIa,
  cards,
  onMarkUnread,
  onRunAction,
  onConfirmAction,
  initialLoading = false,
  searching,
  searchingContacts,
  searchingMessages,
  globalContactResults,
  onSelectContactResult,
  globalMessageResults,
  hasMoreSearchMessages,
  loadingMoreSearch,
  searchMoreSentinelRef,
  onSelectMessageResult,
}: ConversationListSidebarProps) {
  const { t, tr } = useLanguage();

  const stagesById = useMemo(() => {
    const map = new Map<string, StageWithTipo>();
    for (const s of stages) map.set(s.id, s);
    return map;
  }, [stages]);

  const sectorsById = useMemo(() => {
    const map = new Map<string, SectorOption>();
    for (const s of sectors) map.set(s.id, s);
    return map;
  }, [sectors]);

  const instancesById = useMemo(() => {
    const map = new Map<string, InstanceItem>();
    for (const inst of instances) map.set(inst.id, inst);
    return map;
  }, [instances]);

  const gruposByJid = useMemo(() => {
    const map = new Map<string, GrupoItem>();
    for (const g of grupos) map.set(g.jid, g);
    return map;
  }, [grupos]);

  const membersById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      if (m.user_id && m.nome) map.set(m.user_id, m.nome);
    }
    return map;
  }, [members]);

  const hasMoreInboxList = search
    ? conversations.length > visibleConversations.length
    : conversations.length > visibleConversations.length || inboxHasMore;

  const conversationRows = (
    <>
      {visibleConversations.map((c) => {
        const conversaEhGrupo = isGrupo(c.numero);
        const grupo = conversaEhGrupo ? gruposByJid.get(c.numero) : undefined;
        const card = cards[c.numero];
        const stage = card?.stage_id ? (stagesById.get(card.stage_id) ?? null) : null;
        const sector = operationalManager && card?.department_id ? sectorsById.get(card.department_id) : undefined;
        const rowInst = c.lastNonFailedInstanceId ? instancesById.get(c.lastNonFailedInstanceId) : undefined;
        const rowInstOffline = Boolean(
          rowInst && ((rowInst.status !== "connected" && rowInst.status !== "open") || rowInst.paused),
        );
        const ownerName = card?.owner_id ? (membersById.get(card.owner_id) ?? null) : null;
        const isPaused = Boolean(pauses[c.numero]);
        const isGroupMuted = conversaEhGrupo ? shouldMuteGroupNotification(companyId, c.numero) : false;
        const isGroupReadOnly = conversaEhGrupo ? Boolean(groupPrefs.groups[c.numero]?.readOnly) : false;

        return (
          <ConversationRow
            key={c.numero}
            c={c}
            isActive={c.numero === active}
            unreadCount={unread[c.numero] ?? 0}
            isPaused={isPaused}
            pausesLoaded={pausesLoaded}
            usaIa={usaIa}
            card={card}
            grupo={grupo}
            stage={stage}
            sector={sector}
            ownerName={ownerName}
            rowInstOffline={rowInstOffline}
            isGroupMuted={isGroupMuted}
            isGroupReadOnly={isGroupReadOnly}
            userId={userId}
            canDeleteChats={canDeleteChats}
            onSelect={setActive}
            onMarkUnread={onMarkUnread}
            onRunAction={onRunAction}
            onConfirmAction={onConfirmAction}
          />
        );
      })}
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

  return (
    <aside
      data-inbox-list
      className={`inbox-panel ${active ? "hidden lg:flex" : "flex"} relative flex-col min-h-0`}
    >
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          resizingRef.current = true;
          document.body.style.cursor = "col-resize";
          document.body.style.userSelect = "none";
        }}
        onDoubleClick={onResetInboxWidth}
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

          <InboxFilterPopover
            open={filterOpen}
            onOpenChange={setFilterOpen}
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
            setFilter={setFilter}
            pipelines={pipelines}
            stages={stages}
            filteredStages={filteredStages}
            pipelineCounts={pipelineCounts}
            stageCounts={stageCounts}
            channelCounts={channelCounts}
            channelOptions={channelOptions}
            sectors={sectors}
            members={members}
            canViewAllChats={canViewAllChats}
          />

          <button
            type="button"
            onClick={() => {
              const next = !notifMuted;
              setNotifMuted(next);
              toast.success(
                next
                  ? tr("Notificaciones silenciadas", "Notificações silenciadas", "Notifications muted")
                  : tr("Notificaciones activadas", "Notificações ativadas", "Notifications enabled"),
              );
              if (
                !next &&
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "default"
              ) {
                void Notification.requestPermission();
              }
            }}
            title={
              notifMuted
                ? tr("Notificaciones silenciadas", "Notificações silenciadas", "Notifications muted")
                : tr("Silenciar notificaciones", "Silenciar notificações", "Mute notifications")
            }
            aria-label={
              notifMuted
                ? tr("Activar notificaciones", "Ativar notificações", "Enable notifications")
                : tr("Silenciar notificaciones", "Silenciar notificações", "Mute notifications")
            }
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
          {(() => {
            const waList = instances.filter((i) => instanceMatchesChannel(i, "whatsapp"));
            const isUp = (i: InstanceItem) => (i.status === "connected" || i.status === "open") && !i.paused;
            const upCount = waList.filter(isUp).length;
            const downCount = waList.length - upCount;
            const tooltip =
              waList.length > 0
                ? waList
                    .map((i) => {
                      const label = i.display_name || (i.numero ? `+${i.numero}` : i.instance_name);
                      if (i.paused) return `${label}: ${tr("Pausada", "Pausada", "Paused")}`;
                      return isUp(i)
                        ? `${label}: ${tr("Conectada", "Conectada", "Connected")}`
                        : `${label}: ${tr("Desconectada", "Desconectada", "Disconnected")}`;
                    })
                    .join("\n")
                : tr("Estado de WhatsApp", "Status do WhatsApp", "WhatsApp status");

            if (waList.length === 0) {
              return (
                <div className="inline-flex items-center gap-1.5" title={tooltip}>
                  {wppStatus === "connected" ? (
                    <>
                      <span className="size-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                      <WhatsAppGlyph className="size-3 text-[#25D366]" />
                      <span className="text-foreground">WhatsApp</span>
                    </>
                  ) : (wppStatus === "connecting" || (initialLoading && wppStatus === "unknown")) ? (
                    <>
                      <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
                      <WhatsAppGlyph className="size-3 text-[#25D366]" />
                      <span>{tr("Conectando…", "Conectando…", "Connecting…")}</span>
                    </>
                  ) : (
                    <>
                      <span className="size-2 rounded-full bg-amber-500/70" />
                      <WhatsAppGlyph className="size-3 text-muted-foreground" />
                      <span>{tr("WhatsApp pendiente", "WhatsApp pendente", "WhatsApp pending")}</span>
                    </>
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
                    {wppStatus === "connecting"
                      ? tr("Conectando…", "Conectando…", "Connecting…")
                      : tr("WhatsApp desconectado", "WhatsApp desconectado", "WhatsApp disconnected")}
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
                    WhatsApp · {downCount}{" "}
                    {downCount === 1
                      ? tr("desconectada", "desconectada", "disconnected")
                      : tr("desconectadas", "desconectadas", "disconnected")}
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

          {instances
            .filter((i) => i.provider === "meta_instagram")
            .map((inst) => (
              <div
                key={inst.id}
                className="inline-flex items-center gap-1.5 pl-2.5 border-l border-[color:var(--hairline)]"
                title={`Instagram: ${inst.display_name || inst.instance_name}`}
              >
                <span
                  className={`size-2 rounded-full ${
                    inst.status === "connected"
                      ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                      : "bg-amber-500"
                  }`}
                />
                <InstagramGlyph className="size-3 text-[#E4405F]" />
                <span className="text-foreground">{inst.display_name || "Instagram"}</span>
              </div>
            ))}

          {instances
            .filter((i) => i.provider === "meta_messenger")
            .map((inst) => (
              <div
                key={inst.id}
                className="inline-flex items-center gap-1.5 pl-2.5 border-l border-[color:var(--hairline)]"
                title={`Facebook Messenger: ${inst.display_name || inst.instance_name}`}
              >
                <span
                  className={`size-2 rounded-full ${
                    inst.status === "connected"
                      ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                      : "bg-amber-500"
                  }`}
                />
                <MessengerGlyph className="size-3 text-[#0084FF]" />
                <span className="text-foreground">{inst.display_name || "Messenger"}</span>
              </div>
            ))}

          {instances.some((i) => i.provider?.startsWith("meta_")) && (
            <button
              type="button"
              onClick={onSyncMeta}
              disabled={syncingMeta}
              className="inline-flex items-center gap-1 ml-auto px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-md border border-[color:var(--hairline)] transition-colors disabled:opacity-50"
              title={tr("Sincronizar conversaciones recientes de Messenger e Instagram", "Sincronizar conversas recentes do Messenger e Instagram", "Sync recent Messenger and Instagram conversations")}
            >
              <RefreshCw className={`size-2.5 ${syncingMeta ? "animate-spin text-primary" : ""}`} />
              <span>{syncingMeta ? tr("Sincronizando…", "Sincronizando…", "Syncing…") : tr("Sincronizar Meta", "Sincronizar Meta", "Sync Meta")}</span>
            </button>
          )}
        </div>
      </div>

      <div className="cc-list-filters px-4 pb-3">
        <InboxSearchInput onSearch={applySearch} />

        <div className="cc-channel-filters mt-2.5" role="group" aria-label={t("dashboard.channels", undefined, "Canais")}>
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
              {(!initialLoading || count > 0) && (count > 0 || channelFilter === channel) && (
                <span className="cc-channel-count">
                  {channelFilter !== channel && count > 99 ? "99+" : count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="cc-quick-filters mt-2 flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 xl:hidden">
          {(hideAllTab ? QUICK_FILTERS_ATENDENTE : QUICK_FILTERS)
            .filter((qf) => !(qf.key === "equipe" && !canViewAllChats) && !(qf.key === "grupos" && !gruposAtivos))
            .map((qf) => {
              const isActive = filter === qf.key;
              const count = tabCounts[qf.key] ?? 0;
              return (
                <button
                  key={qf.key}
                  aria-pressed={isActive}
                  type="button"
                  onClick={() => setFilter(qf.key)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 px-2.5 text-[10.5px] font-semibold whitespace-nowrap rounded-full transition-colors ${
                    isActive
                      ? "bg-[color:var(--brand)] text-primary-foreground shadow-sm"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {getQuickLabel(qf.key)}
                  <span className={`text-[10px] font-bold tabular-nums ${isActive ? "opacity-90" : "opacity-60"}`}>
                    {count}
                  </span>
                </button>
              );
            })}
        </div>

        {pipelineFilter && (
          <button
            type="button"
            onClick={() => {
              setPipelineFilter(null);
              setStageFilter(null);
            }}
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
          <button
            type="button"
            onClick={() => setAgentFilter(null)}
            className="mt-2 inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1.5 rounded-full bg-muted text-foreground text-[11px] font-semibold"
          >
            {members.find((m) => m.user_id === agentFilter)?.nome ?? "Atendente"}
            <X className="size-3" />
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
            onClick={() => void onSyncGrupos()}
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
                className={`size-7 shrink-0 ${
                  groupPrefs.silenceGroupNotifications ? "text-amber-600 border-amber-400/60" : ""
                }`}
                disabled={togglingGroupSilence}
                title={
                  groupPrefs.silenceGroupNotifications
                    ? "Notificaciones de grupos silenciadas (clic para reactivar)"
                    : "Silenciar sonidos y alertas de todos los grupos"
                }
                onClick={() => void onToggleGroupSilence()}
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

      {createGroupOpen && (
        <Suspense fallback={null}>
          <CreateGroupDialog
            open={createGroupOpen}
            onOpenChange={setCreateGroupOpen}
            onCreateGroup={onCreateGroup}
            onRefreshGroups={onRefreshGroups}
            onSelectActive={setActive}
          />
        </Suspense>
      )}

      {search ? (
        <div className="cc-list-results flex-1 overflow-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
          <div className="border-b border-[color:var(--hairline)]">
            <div className="px-4 py-2 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider bg-card/95 backdrop-blur-sm sticky top-0 z-20 border-b border-[color:var(--hairline)] flex items-center justify-between">
              <span>
                {t("chat.contacts_label", undefined, "Contactos")} ({globalContactResults.length})
              </span>
              {(searchingContacts ?? searching) && (
                <span className="inline-flex items-center gap-1 text-[10px] lowercase font-normal text-muted-foreground">
                  <Loader2 className="size-3 animate-spin text-[color:var(--brand)]" />
                  {tr("buscando...", "buscando...", "searching...")}
                </span>
              )}
            </div>
            {(searchingContacts ?? searching) && globalContactResults.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="size-4 animate-spin text-[color:var(--brand)]" />
                <span>{tr("Buscando contactos en la base...", "Buscando contatos na base...", "Searching contacts...")}</span>
              </div>
            ) : globalContactResults.length > 0 ? (
              <ul className="divide-y divide-border/50">
                {globalContactResults.map((contact) => (
                  <li key={`contact-${contact.id}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => void onSelectContactResult(contact)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void onSelectContactResult(contact);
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
                            {contact.nome ? highlightMatchedTextInSnippet(contact.nome, search) : contact.numero}
                          </span>
                          {contact.ultima_em && (
                            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                              {formatListTimestamp(contact.ultima_em)}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground truncate">{contact.numero}</span>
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
            ) : !searching && conversations.length === 0 && globalMessageResults.length === 0 ? null : (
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
              <ul>{conversationRows}</ul>
            </div>
          )}

          <div>
            <div className="px-4 py-2 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider bg-card/95 backdrop-blur-sm sticky top-0 z-20 border-b border-[color:var(--hairline)] flex items-center justify-between">
              <span>
                {t("chat.messages_label", undefined, "Mensajes")} ({globalMessageResults.length}
                {hasMoreSearchMessages ? "+" : ""})
              </span>
              {((searchingMessages ?? searching) || loadingMoreSearch) && (
                <span className="inline-flex items-center gap-1 text-[10px] lowercase font-normal text-muted-foreground">
                  <Loader2 className="size-3 animate-spin text-[color:var(--brand)]" />
                  {tr("buscando...", "buscando...", "searching...")}
                </span>
              )}
            </div>

            {(searchingMessages ?? searching) && globalMessageResults.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-2">
                <Loader2 className="size-5 animate-spin text-[color:var(--brand)]" />
                <span>{tr("Buscando en el historial de mensajes...", "Buscando no histórico de mensagens...", "Searching message history...")}</span>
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
                      onClick={() => onSelectMessageResult(msg)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectMessageResult(msg);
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
          {initialLoading && conversations.length === 0 ? (
            <li className="p-3 space-y-2.5" aria-busy="true" aria-label={tr("Cargando conversaciones…", "Carregando conversas…", "Loading conversations…")}>
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-2 py-2 rounded-xl animate-pulse">
                  <div className="size-10 rounded-full bg-muted/70 shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-3.5 w-28 rounded bg-muted/70" />
                      <div className="h-2.5 w-10 rounded bg-muted/50" />
                    </div>
                    <div className="h-3 w-44 rounded bg-muted/50" />
                  </div>
                </div>
              ))}
            </li>
          ) : conversations.length === 0 ? (
            <li className="p-8 text-sm text-muted-foreground text-center">
              {t("chat.no_conversations_in_filter", undefined, "Ninguna conversación en este filtro.")}
            </li>
          ) : null}
          {conversationRows}
        </ul>
      )}
    </aside>
  );
});

const ROW_CV_STYLE: React.CSSProperties = {
  contentVisibility: "auto",
  containIntrinsicSize: "0 76px",
};

interface ConversationRowProps {
  c: ConversationRowItem;
  isActive: boolean;
  unreadCount: number;
  isPaused: boolean;
  pausesLoaded: boolean;
  usaIa: boolean;
  card?: LeadCard;
  grupo?: GrupoItem;
  stage: StageWithTipo | null;
  sector?: SectorOption;
  ownerName: string | null;
  rowInstOffline: boolean;
  isGroupMuted: boolean;
  isGroupReadOnly: boolean;
  userId: string;
  canDeleteChats: boolean;
  onSelect: (numero: string | null) => void;
  onMarkUnread: (numero: string) => void;
  onRunAction: (numero: string, action: string) => void;
  onConfirmAction: (opts: { title: string; description: string; confirmLabel?: string; destructive?: boolean }) => Promise<boolean>;
}

const ConversationRow = memo(function ConversationRow({
  c,
  isActive: on,
  unreadCount: u,
  isPaused,
  pausesLoaded,
  usaIa,
  card,
  grupo,
  stage,
  sector: conversationSector,
  ownerName,
  rowInstOffline,
  isGroupMuted,
  isGroupReadOnly,
  userId,
  canDeleteChats,
  onSelect,
  onMarkUnread,
  onRunAction,
  onConfirmAction,
}: ConversationRowProps) {
  const { t, tr } = useLanguage();
  const conversaEhGrupo = isGrupo(c.numero);
  const iaAtiva = !isPaused;
  const isMine = card?.owner_id === userId;
  const transferidaPelaIa = usaIa && !iaAtiva && !card?.owner_id;
  const precisaAtender = !on && u > 0;

  return (
    <li style={ROW_CV_STYLE}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(c.numero)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(c.numero);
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
          <InitialsAvatar
            name={grupo?.nome || c.nome || c.numero}
            size={42}
            src={grupo?.foto_url ?? card?.foto_url ?? undefined}
          />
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
              className={`flex min-w-0 items-center gap-1.5 truncate text-[14.5px] ${
                precisaAtender ? "font-bold text-foreground" : "font-semibold"
              }`}
            >
              {conversationSector && (
                <span
                  className="size-2 shrink-0 rounded-full ring-2 ring-background"
                  style={{ backgroundColor: conversationSector.cor || "var(--brand)" }}
                  title={conversationSector.nome}
                />
              )}
              <span className="truncate">
                {grupo?.nome || c.nome || (conversaEhGrupo ? "Grupo do WhatsApp" : c.numero)}
              </span>
              {conversaEhGrupo && isGroupMuted && (
                <span title="Notificaciones silenciadas" className="shrink-0">
                  <BellOff className="size-3 text-amber-600" />
                </span>
              )}
              {conversaEhGrupo && isGroupReadOnly && (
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
              <span
                className={`text-[10.5px] whitespace-nowrap ${
                  precisaAtender ? "text-[color:var(--brand-strong)] font-semibold" : "text-muted-foreground"
                }`}
              >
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
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onMarkUnread(c.numero);
                      }}
                    >
                      <MessageSquareText className="size-3.5 mr-2" />{" "}
                      {t("chat.mark_unread", undefined, "Marcar como no leída")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onRunAction(c.numero, (card as any)?.archived_at ? "desarquivar" : "arquivar");
                      }}
                    >
                      <Package className="size-3.5 mr-2" />{" "}
                      {(card as any)?.archived_at
                        ? tr("Desarchivar", "Desarquivar", "Unarchive")
                        : t("chat.archive", undefined, tr("Archivar", "Arquivar", "Archive"))}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onRunAction(c.numero, isPaused ? "desbloquear" : "bloquear");
                      }}
                    >
                      <Ban className="size-3.5 mr-2" />{" "}
                      {isPaused
                        ? t("chat.unblock", undefined, tr("Desbloquear", "Desbloquear", "Unblock"))
                        : t("chat.block", undefined, tr("Bloquear", "Bloquear", "Block"))}
                    </DropdownMenuItem>
                    {canDeleteChats && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-red-500 focus:text-red-500 focus:bg-red-50"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onConfirmAction({
                              title: t("chat.remove_from_system", undefined, "Quitar del sistema"),
                              description: t(
                                "chat.confirm_remove_local",
                                { name: c.nome || c.numero },
                                `¿Quitar la conversación de "${c.nome || c.numero}" solo en el sistema Capiconversa?`,
                              ),
                              confirmLabel: t("chat.remove_from_system", undefined, "Quitar del sistema"),
                              destructive: true,
                            }).then((ok) => {
                              if (ok) onRunAction(c.numero, "excluir_local");
                            });
                          }}
                        >
                          <Trash2 className="size-3.5 mr-2" /> {t("chat.remove_from_system", undefined, "Quitar del sistema")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-red-500 focus:text-red-500 focus:bg-red-50 font-semibold"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onConfirmAction({
                              title: t("chat.delete_on_whatsapp", undefined, "Eliminar en WhatsApp"),
                              description: t(
                                "chat.confirm_delete_wa",
                                { name: c.nome || c.numero },
                                `ATENCIÓN: Acción IRREVERSIBLE.\n\n¿Eliminar la conversación de "${c.nome || c.numero}" en WhatsApp (teléfono) y en el sistema?`,
                              ),
                              confirmLabel: t("chat.delete_on_whatsapp", undefined, "Eliminar en WhatsApp"),
                              destructive: true,
                            }).then((ok) => {
                              if (ok) onRunAction(c.numero, "excluir");
                            });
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
            className={`text-[13px] truncate flex items-center gap-1 ${
              precisaAtender ? "text-foreground/90 font-medium" : "text-muted-foreground"
            }`}
          >
            {c.last.direcao === "saida" && <span className="font-semibold">{t("chat.you", undefined, "Tú:")} </span>}
            {c.last.midia_tipo === "image" ? (
              <>
                <ImageIcon className="size-3 shrink-0" />
                <span>{t("chat.media_image", undefined, "Imagen")}</span>
              </>
            ) : c.last.midia_tipo === "audio" ? (
              <>
                <MicIcon className="size-3 shrink-0" />
                <span>{t("chat.media_audio", undefined, "Audio")}</span>
              </>
            ) : c.last.midia_tipo === "video" ? (
              <>
                <VideoIcon className="size-3 shrink-0" />
                <span>{t("chat.media_video", undefined, "Video")}</span>
              </>
            ) : c.last.midia_tipo === "document" ? (
              <>
                <FileText className="size-3 shrink-0" />
                <span>{t("chat.media_document", undefined, "Documento")}</span>
              </>
            ) : (
              <span className="truncate">{cleanDisplayText(c.last.texto) || "…"}</span>
            )}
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
                {ownerName || t("chat.attendant", undefined, "Agente")}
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
});
