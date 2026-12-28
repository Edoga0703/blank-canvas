import { lazy, memo, Suspense } from "react";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Forward,
  Gauge,
  Hand,
  MoreVertical,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
const EncaminharDialog = lazy(() =>
  import("@/components/chat/encaminhar-dialog").then((m) => ({ default: m.EncaminharDialog })),
);
import { ChannelBadge, type CanalChat } from "@/components/conversas/chat-ui-helpers";
import type { LeadCard, Member } from "@/components/crm/lead-drawer";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";

export interface ChatThreadHeaderProps {
  active: string;
  setActive: (v: string | null) => void;
  activeIsGrupo: boolean;
  activeGroup?: { nome: string | null; foto_url: string | null; participantes: number | null } | null;
  activeConv?: { nome: string | null } | null;
  activeCard?: LeadCard | null;
  activeChannel: CanalChat;
  userId: string;
  members: Member[];
  operationalMode: boolean;
  iaRespondeAqui: boolean;
  iaDaEtapa: boolean;
  iaAtivaAqui: boolean;
  onToggleIa: (v: boolean) => void;
  takingChat: boolean;
  onAssumir: () => void;
  onOpenFinalizar: () => void;
  showDetails: boolean;
  setShowDetails: React.Dispatch<React.SetStateAction<boolean>>;
  canTransfer: boolean;
  encaminharOpen: boolean;
  setEncaminharOpen: (v: boolean) => void;
  onEncaminharDone: (r: { department_id?: string | null; stage_id?: string | null; owner_id?: string | null }) => void;
  resumoAtivo: boolean;
  resumoLoading: boolean;
  onRunResumo: () => void;
  sentimentoAtivo: boolean;
  sentLoading: boolean;
  onRunSentimento: () => void;
  convitePendente: boolean;
  onResponderConvite: (aceitar: boolean) => void;
  inChatSearchOpen: boolean;
  setInChatSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  inChatQuery: string;
  setInChatQuery: (v: string) => void;
  inChatMatchIndex: number;
  setInChatMatchIndex: (v: number) => void;
  inChatMatchesCount: number;
  onScrollToInChatMatch: (idx: number) => void;
  onToggleArchive?: () => void;
}

export const ChatThreadHeader = memo(function ChatThreadHeader({
  active,
  setActive,
  activeIsGrupo,
  activeGroup,
  activeConv,
  activeCard,
  activeChannel,
  userId,
  members,
  operationalMode,
  iaRespondeAqui,
  iaDaEtapa,
  iaAtivaAqui,
  onToggleIa,
  takingChat,
  onAssumir,
  onOpenFinalizar,
  showDetails,
  setShowDetails,
  canTransfer,
  encaminharOpen,
  setEncaminharOpen,
  onEncaminharDone,
  resumoAtivo,
  resumoLoading,
  onRunResumo,
  sentimentoAtivo,
  sentLoading,
  onRunSentimento,
  convitePendente,
  onResponderConvite,
  inChatSearchOpen,
  setInChatSearchOpen,
  inChatQuery,
  setInChatQuery,
  inChatMatchIndex,
  setInChatMatchIndex,
  inChatMatchesCount,
  onScrollToInChatMatch,
  onToggleArchive,
}: ChatThreadHeaderProps) {
  const { t, tr } = useLanguage();

  return (
    <>
      <header className="cc-thread-head flex items-center gap-2 px-4 py-3 border-b border-border bg-card">
        <div className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActive(null)}
            className="lg:hidden size-9 grid place-items-center rounded-full hover:bg-[color:var(--panel-2)] shrink-0"
            aria-label={tr("Volver", "Voltar", "Back")}
          >
            <ChevronLeft className="size-5" />
          </button>
          <div className="cc-avatar relative size-10 shrink-0">
            <AvatarViewer
              name={activeGroup?.nome || activeConv?.nome || (activeIsGrupo ? "Grupo do WhatsApp" : active)}
              size={40}
              src={activeGroup?.foto_url ?? activeCard?.foto_url ?? undefined}
            />
            {!activeIsGrupo && iaRespondeAqui && (
              <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full border-2 border-background bg-[color:var(--brand)] text-white">
                <Bot className="size-2.5" />
              </span>
            )}
            <ChannelBadge canal={activeChannel} size={18} parentSize={40} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[15px] truncate">
              {activeGroup?.nome ||
                activeConv?.nome ||
                (activeIsGrupo ? tr("Grupo de WhatsApp", "Grupo do WhatsApp", "WhatsApp Group") : active)}
            </div>
            <div className="text-[11.5px] text-muted-foreground truncate">
              {activeIsGrupo
                ? activeGroup?.participantes != null
                  ? `${activeGroup.participantes} ${tr("participantes", "participantes", "participants")}`
                  : tr("Grupo de WhatsApp", "Grupo do WhatsApp", "WhatsApp Group")
                : iaRespondeAqui
                  ? tr("⚡ Atención automatizada", "⚡ Atendimento automatizado", "⚡ Automated support")
                  : activeCard?.owner_id === userId
                    ? t("chat.ticketYours", tr("En atención contigo", "Em atendimento com você", "Assigned to you"))
                    : activeCard?.owner_id
                      ? `${t("chat.chatBelongsTo", tr("Este chat es de", "Este chat é de", "This chat belongs to"))} ${
                          members.find((m) => m.user_id === activeCard.owner_id)?.nome ??
                          t("chat.anotherAgent", tr("otro agente", "outro atendente", "another agent"))
                        }`
                      : t("chat.noTicketOpen", tr("Sin responsable asignado", "Sem responsável", "Unassigned"))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            title={
              showDetails
                ? tr("Ocultar panel", "Ocultar painel", "Hide panel")
                : tr("Mostrar panel", "Mostrar painel", "Show panel")
            }
            aria-label={
              showDetails
                ? tr("Ocultar panel", "Ocultar painel", "Hide panel")
                : tr("Mostrar panel", "Mostrar painel", "Show panel")
            }
            className="lg:hidden shrink-0 grid size-9 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)]"
          >
            {showDetails ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
          </button>
        </div>

        <div className="cc-thread-tools flex items-center gap-1.5 ml-auto shrink-0">
          {!activeIsGrupo && !operationalMode && (
            <label
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-[color:var(--hairline)] text-[11.5px] sm:text-[12px] font-semibold cursor-pointer bg-[color:var(--panel)] shadow-xs hover:bg-[color:var(--panel-2)] transition-colors"
              title={
                !iaDaEtapa
                  ? tr(
                      "Esta etapa del embudo está en atención manual — el agente de IA no responde aquí.",
                      "Esta etapa do funil está em atendimento manual — o agente de IA não responde aqui.",
                      "This funnel stage is set to manual support — the AI agent will not reply here.",
                    )
                  : undefined
              }
            >
              <Bot className={`size-3.5 ${iaRespondeAqui ? "text-[color:var(--brand-text)]" : "text-muted-foreground"}`} />
              <span className={`hidden sm:inline ${iaRespondeAqui ? "text-[color:var(--brand-text)]" : "text-muted-foreground"}`}>
                {!iaDaEtapa
                  ? "IA off"
                  : iaAtivaAqui
                    ? tr("IA activa", "IA ativa", "AI active")
                    : tr("IA pausada", "IA pausada", "AI paused")}
              </span>
              <Switch checked={iaAtivaAqui} onCheckedChange={(v) => onToggleIa(v)} className="scale-75 sm:scale-90" />
            </label>
          )}

          {activeIsGrupo ? null : activeCard?.owner_id === userId ? (
            <Button
              size="sm"
              className="h-9 px-3 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-1.5 transition"
              onClick={onOpenFinalizar}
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
              onClick={onAssumir}
              title={t("chat.takeTooltip", "Aceptar / Tomar atención")}
            >
              <Hand className="size-4 text-[color:var(--brand)]" />
              <span className="hidden sm:inline">{t("chat.takeBtn", "Tomar")}</span>
            </Button>
          )}

          <Button
            size="sm"
            variant="outline"
            className={cn(
              "size-9 p-0 rounded-full text-[12.5px] shadow-xs transition-colors",
              inChatSearchOpen
                ? "bg-[color:var(--brand)] text-white hover:bg-[color:var(--brand-strong)] hover:text-white"
                : "hover:bg-[color:var(--panel-2)] text-muted-foreground hover:text-foreground",
            )}
            onClick={() => {
              setInChatSearchOpen((prev) => !prev);
              if (!inChatSearchOpen) setInChatMatchIndex(0);
              else setInChatQuery("");
            }}
            title={tr("Buscar en esta conversación (Ctrl+F)", "Buscar nesta conversa (Ctrl+F)", "Search in this conversation (Ctrl+F)")}
            aria-label={tr("Buscar en esta conversación", "Buscar nesta conversa", "Search in this conversation")}
          >
            <Search className="size-4" />
          </Button>

          {!activeIsGrupo && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="size-9 p-0 rounded-full shadow-xs text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition-colors"
                  title={t("chat.more_actions", undefined, tr("Más acciones", "Mais ações", "More actions"))}
                  aria-label={t("chat.more_actions", undefined, tr("Más acciones", "Mais ações", "More actions"))}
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
                {onToggleArchive && (
                  <DropdownMenuItem onClick={onToggleArchive} className="flex items-center gap-2 cursor-pointer py-2">
                    {(activeCard as any)?.archived_at ? (
                      <>
                        <ArchiveRestore className="size-4 text-emerald-600" />
                        <span>{tr("Desarchivar conversación", "Desarquivar conversa", "Unarchive conversation")}</span>
                      </>
                    ) : (
                      <>
                        <Archive className="size-4 text-muted-foreground" />
                        <span>{tr("Archivar conversación", "Arquivar conversa", "Archive conversation")}</span>
                      </>
                    )}
                  </DropdownMenuItem>
                )}
                {resumoAtivo && (
                  <DropdownMenuItem disabled={resumoLoading} onClick={onRunResumo} className="flex items-center gap-2 cursor-pointer py-2">
                    <Sparkles className="size-4 text-blue-500" />
                    <span>
                      {resumoLoading
                        ? tr("Generando resumen...", "Gerando resumo...", "Generating summary...")
                        : tr("Resumir con IA", "Resumir com IA", "Summarize with AI")}
                    </span>
                  </DropdownMenuItem>
                )}
                {sentimentoAtivo && (
                  <DropdownMenuItem disabled={sentLoading} onClick={onRunSentimento} className="flex items-center gap-2 cursor-pointer py-2">
                    <Gauge className="size-4 text-violet-500" />
                    <span>
                      {sentLoading
                        ? tr("Analizando...", "Analisando...", "Analyzing...")
                        : tr("Analizar sentimiento", "Analisar sentimento", "Analyze sentiment")}
                    </span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {!activeIsGrupo && encaminharOpen && (
            <Suspense fallback={null}>
              <EncaminharDialog
                open={encaminharOpen}
                onOpenChange={setEncaminharOpen}
                numero={active}
                onDone={onEncaminharDone}
              />
            </Suspense>
          )}

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            title={showDetails ? tr("Ocultar panel", "Ocultar painel", "Hide panel") : tr("Mostrar panel", "Mostrar painel", "Show panel")}
            aria-label={showDetails ? tr("Ocultar panel", "Ocultar painel", "Hide panel") : tr("Mostrar panel", "Mostrar painel", "Show panel")}
            className="hidden lg:grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)]"
          >
            {showDetails ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </button>

          {activeCard?.provider?.startsWith("meta") && activeCard?.status === "expired" && (
            <div className="flex-1 flex items-center justify-center">
              <div className="bg-red-50 text-red-600 px-4 py-1.5 rounded-full border border-red-100 flex items-center gap-2 text-xs font-medium animate-in fade-in slide-in-from-top-1">
                <AlertCircle className="size-3.5" />
                {activeCard?.provider === "meta_instagram" ? "Instagram" : "Messenger"}{" "}
                {tr("no conectado. Reconecta el canal en Conexiones.", "não conectado. Reconecte o canal em Conexões.", "not connected. Reconnect the channel in Connections.")}
              </div>
            </div>
          )}
        </div>
      </header>

      {convitePendente && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3">
          <div className="text-[13px] text-amber-900">
            <span className="font-semibold">
              {tr("Atención transferida para ti.", "Atendimento encaminhado para você.", "Conversation transferred to you.")}
            </span>{" "}
            {tr("Acepta para tomar la conversación.", "Aceite para assumir a conversa.", "Accept to take over the conversation.")}
          </div>
          <div className="flex gap-2">
            <Button size="sm" className="h-8 rounded-full" onClick={() => onResponderConvite(true)}>
              {tr("Tomar", "Assumir", "Accept")}
            </Button>
            <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={() => onResponderConvite(false)}>
              {tr("Rechazar", "Recusar", "Decline")}
            </Button>
          </div>
        </div>
      )}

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
                  if (e.shiftKey) onScrollToInChatMatch(inChatMatchIndex - 1);
                  else onScrollToInChatMatch(inChatMatchIndex + 1);
                } else if (e.key === "Escape") {
                  setInChatSearchOpen(false);
                  setInChatQuery("");
                }
              }}
              placeholder={tr("Buscar en esta conversación... (Enter para navegar)", "Buscar nesta conversa... (Enter para navegar)", "Search in this conversation... (Enter to jump)")}
              className="pl-8 pr-7 h-8 rounded-lg bg-muted/60 border-transparent text-[12.5px]"
            />
            {inChatQuery && (
              <button
                type="button"
                onClick={() => {
                  setInChatQuery("");
                  setInChatMatchIndex(0);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-[11px] font-medium text-muted-foreground px-1 tabular-nums whitespace-nowrap">
              {inChatQuery.trim().length < 2
                ? tr("Escribe 2+ letras", "Digite 2+ letras", "Type 2+ chars")
                : inChatMatchesCount === 0
                  ? tr("Sin resultados", "Sem resultados", "No results")
                  : `${inChatMatchIndex + 1} ${tr("de", "de", "of")} ${inChatMatchesCount}`}
            </span>

            <button
              type="button"
              disabled={inChatMatchesCount === 0}
              onClick={() => onScrollToInChatMatch(inChatMatchIndex - 1)}
              className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title={tr("Anterior (Shift+Enter)", "Anterior (Shift+Enter)", "Previous (Shift+Enter)")}
            >
              <ChevronUp className="size-4" />
            </button>
            <button
              type="button"
              disabled={inChatMatchesCount === 0}
              onClick={() => onScrollToInChatMatch(inChatMatchIndex + 1)}
              className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title={tr("Siguiente (Enter)", "Próximo (Enter)", "Next (Enter)")}
            >
              <ChevronDown className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setInChatSearchOpen(false);
                setInChatQuery("");
              }}
              className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors ml-1"
              title={tr("Cerrar búsqueda (Esc)", "Fechar busca (Esc)", "Close search (Esc)")}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
});
