import { memo } from "react";
import {
  Archive,
  Bell,
  Bot,
  CheckCircle2,
  ChevronsLeft,
  ChevronsRight,
  Inbox,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import type { Member } from "@/components/crm/lead-drawer";
import { FILTER_LABELS, type Filter } from "@/components/conversas/chat-ui-helpers";

export interface InboxFoldersNavProps {
  foldersCollapsed: boolean;
  setFoldersCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  hideAllTab: boolean;
  canViewAllChats: boolean;
  gruposAtivos: boolean;
  filter: Filter;
  setFilter: (f: Filter) => void;
  agentFilter: string | null;
  setAgentFilter: (id: string | null) => void;
  tabCounts: Record<string, number>;
  getFilterLabel: (f: Filter) => string;
  members: Member[];
  memberChatCounts: Record<string, number>;
  userId: string;
  conversationsCount: number;
  initialLoading?: boolean;
}

export const InboxFoldersNav = memo(function InboxFoldersNav({
  foldersCollapsed,
  setFoldersCollapsed,
  hideAllTab,
  canViewAllChats,
  gruposAtivos,
  filter,
  setFilter,
  agentFilter,
  setAgentFilter,
  tabCounts,
  getFilterLabel,
  members,
  memberChatCounts,
  userId,
  conversationsCount,
  initialLoading = false,
}: InboxFoldersNavProps) {
  const { t, tr } = useLanguage();

  return (
    <nav
      aria-label={tr("Carpetas de conversaciones", "Pastas de conversas", "Conversation folders")}
      className={cn(
        "inbox-panel cc-folders hidden xl:flex flex-col min-h-0",
        foldersCollapsed ? "p-2 items-center" : "p-3",
      )}
    >
      <div
        className={cn(
          "w-full border-b border-border flex items-center",
          foldersCollapsed ? "justify-center py-3" : "justify-between gap-2 px-2 pt-3 pb-4",
        )}
      >
        {!foldersCollapsed && (
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-foreground truncate">
              {t("chat.messages", undefined, "Mensajes")}
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {t("chat.inboxes", undefined, "Bandejas de entrada")}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setFoldersCollapsed((v) => !v)}
          title={
            foldersCollapsed
              ? t("chat.expand_folders", undefined, "Expandir bandejas")
              : t("chat.collapse_folders", undefined, "Recoger bandejas")
          }
          aria-label={
            foldersCollapsed
              ? t("chat.expand_folders", undefined, "Expandir bandejas")
              : t("chat.collapse_folders", undefined, "Recoger bandejas")
          }
          className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground hover:bg-accent transition-colors"
        >
          {foldersCollapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
        </button>
      </div>

      <div
        className={cn(
          "flex-1 w-full overflow-y-auto py-3 space-y-1",
          foldersCollapsed && "flex flex-col items-center",
        )}
      >
        {(Object.keys(FILTER_LABELS) as Filter[])
          .filter(
            (key) =>
              !(hideAllTab && (key === "todas" || key === "sem_responsavel")) &&
              !(key === "equipe" && !canViewAllChats) &&
              !(key === "grupos" && !gruposAtivos),
          )
          .map((key) => {
            const activeFilter = filter === key && !agentFilter;
            const FilterIcon =
              key === "nao_lidas"
                ? Bell
                : key === "minhas"
                  ? UserRound
                  : key === "equipe"
                    ? UserCheck
                    : key === "grupos"
                      ? Users
                      : key === "ia_ativa"
                        ? Bot
                        : key === "resolvidas"
                          ? CheckCircle2
                          : key === "arquivadas"
                            ? Archive
                            : key === "sem_responsavel"
                              ? UserPlus
                              : Inbox;
            const count = tabCounts[key] ?? 0;
            return (
              <div key={key} className={foldersCollapsed ? "w-full flex justify-center" : "w-full"}>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setFilter(key);
                    setAgentFilter(null);
                  }}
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
                    <span
                      className={`min-w-5 rounded-full px-1 text-center text-[10px] ${
                        activeFilter ? "bg-card text-primary" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {count}
                    </span>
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
                      .sort(
                        (a, b) =>
                          (memberChatCounts[b.user_id] ?? 0) - (memberChatCounts[a.user_id] ?? 0) ||
                          (a.nome || "").localeCompare(b.nome || ""),
                      )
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
                            <span
                              className={cn(
                                "text-[10px] tabular-nums px-1.5 rounded-full",
                                selectedAgent ? "bg-primary/15 text-primary font-bold" : "text-muted-foreground/80",
                              )}
                            >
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
        <div className="w-full border-t border-border px-2 py-3 text-[11px] text-muted-foreground">
          {initialLoading && (tabCounts[filter] ?? conversationsCount) === 0 ? (
            <span className="inline-block h-3 w-24 rounded bg-muted/70 animate-pulse align-middle" aria-label={tr("Cargando…", "Carregando…", "Loading…")} />
          ) : (
            <>
              {(tabCounts[filter] ?? conversationsCount)}{" "}{t("chat.conversations_count", undefined, tr("conversaciones", "conversas", "conversations"))}
            </>
          )}
        </div>
      ) : (
        <div
          className="w-full border-t border-border pt-2.5 pb-1 text-center text-[10px] font-bold text-muted-foreground tabular-nums"
          title={initialLoading && conversationsCount === 0 ? tr("Cargando…", "Carregando…", "Loading…") : `${conversationsCount} ${t("chat.conversations_count", undefined, tr("conversaciones", "conversas", "conversations"))}`}
        >
          {initialLoading && conversationsCount === 0 ? "…" : conversationsCount}
        </div>
      )}
    </nav>
  );
});
