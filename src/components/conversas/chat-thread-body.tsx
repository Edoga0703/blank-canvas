import { memo, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { stripAiMediaAnalysis } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import {
  parseChatSystemEvent,
  type ChatInternalNote,
} from "@/lib/chat-notes.functions";
import {
  Bubble,
  InternalNoteBubble,
  SystemEventPill,
} from "@/components/conversas/chat-bubbles";
import {
  formatDaySeparator,
  isExternalEchoName,
  isGrupo,
  isSameDay,
  type InstanceItem,
  type Msg,
} from "@/components/conversas/chat-ui-helpers";
import type { LeadCard } from "@/components/crm/lead-drawer";

export type TimelineItem =
  | { kind: "msg"; ts: number; msg: Msg; msgIdx: number }
  | { kind: "note"; ts: number; note: ChatInternalNote };

export interface ChatThreadBodyProps {
  threadRef: React.RefObject<HTMLDivElement | null>;
  active: string;
  companyId?: string;
  userId: string;
  userEmail?: string | null;
  activeCard?: LeadCard | null;
  activeConvNome?: string | null;
  activeIsGrupo: boolean;
  isLineDisconnected: boolean;
  activeSendInstance?: InstanceItem | null;
  instances: InstanceItem[];
  agentConfig?: { avatar_traits?: any; avatar_url?: string } | null;
  thread: Msg[];
  timelineItems: TimelineItem[];
  msgsByIdMap: Map<string, Msg>;
  membersById: Record<string, string>;
  loadingOlder: boolean;
  hasMoreOlder?: boolean;
  onLoadOlder: () => void;
  onDeleteInternalNote: (id: string) => void;
  onReplyMsg: (m: Msg) => void;
  onJumpToMessage: (id?: string | null, wamid?: string | null) => void;
  onRetryFailedMessage: (m: Msg) => void;
  onConfirmAction: any;
  inChatSearchOpen: boolean;
  inChatQuery: string;
  flashingMessageId: string | null;
  canDeleteChats: boolean;
}

type QuotedSnippet = {
  sender: string;
  text: string;
  id?: string | null;
  wamid?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
};

export const ChatThreadBody = memo(function ChatThreadBody({
  threadRef,
  active,
  companyId,
  userId,
  userEmail,
  activeCard,
  activeConvNome,
  activeIsGrupo,
  isLineDisconnected,
  activeSendInstance,
  instances,
  agentConfig,
  thread,
  timelineItems,
  msgsByIdMap,
  membersById,
  loadingOlder,
  hasMoreOlder,
  onLoadOlder,
  onDeleteInternalNote,
  onReplyMsg,
  onJumpToMessage,
  onRetryFailedMessage,
  onConfirmAction,
  inChatSearchOpen,
  inChatQuery,
  flashingMessageId,
  canDeleteChats,
}: ChatThreadBodyProps) {
  const { t, tr } = useLanguage();
  const hasUnofficialInstance = useMemo(
    () =>
      instances.some(
        (i) =>
          (i.provider === "dapi" || (i as any).provider_type === "dapi") &&
          (i.status === "connected" || i.status === "open") &&
          !i.paused,
      ),
    [instances],
  );
  const cardAdReferral = (activeCard as any)?.campos_extras?.ad_referral ?? null;

  // Precalcula quotedSnippet por mensaje con referencias estables para que React.memo(Bubble) funcione
  const quotedSnippetsByMsgId = useMemo(() => {
    const map = new Map<string, QuotedSnippet | null>();
    const activeIsGroup = isGrupo(active);
    const contactFallback = activeCard?.nome || activeConvNome;
    for (const m of thread) {
      const rp = (m as any).raw_payload?.data;
      const ctxRaw =
        rp?.context ||
        rp?.contextInfo ||
        rp?.message?.extendedTextMessage?.contextInfo ||
        rp?.message?.contextInfo;
      const rawQuotedWamid: string | null =
        ctxRaw?.id || ctxRaw?.stanzaId || ctxRaw?.stanza_id || ctxRaw?.quoted_message_id || null;
      const quotedMsg =
        (m.reply_to_id ? msgsByIdMap.get(m.reply_to_id) : undefined) ??
        (rawQuotedWamid ? msgsByIdMap.get(rawQuotedWamid) : undefined) ??
        null;
      if (quotedMsg) {
        map.set(m.id, {
          sender:
            quotedMsg.direcao === "saida"
              ? quotedMsg.autor === "ia"
                ? t("chat.agent_ai", undefined, "Agente IA")
                : quotedMsg.remetente_nome ||
                  (quotedMsg.user_id ? membersById[quotedMsg.user_id] : null) ||
                  t("chat.you_badge", undefined, "Tú")
              : activeIsGroup
                ? (quotedMsg.contato_nome ?? t("chat.contact", undefined, "Contacto"))
                : contactFallback ||
                  quotedMsg.contato_nome ||
                  t("chat.contact", undefined, "Contacto"),
          text:
            stripAiMediaAnalysis(quotedMsg.texto) ||
            (quotedMsg.midia_tipo ? `[${quotedMsg.midia_tipo}]` : ""),
          id: quotedMsg.id,
          wamid: quotedMsg.whatsapp_message_id ?? rawQuotedWamid,
          mediaUrl: quotedMsg.midia_url ?? null,
          mediaType: quotedMsg.midia_tipo ?? null,
        });
      } else {
        const quotedTxt =
          ctxRaw?.quotedMessage?.conversation ||
          ctxRaw?.quotedMessage?.extendedTextMessage?.text ||
          ctxRaw?.quoted_content ||
          ctxRaw?.body ||
          null;
        if (quotedTxt || rawQuotedWamid) {
          map.set(m.id, {
            sender: t("chat.quoted_message", undefined, "Mensaje citado"),
            text: quotedTxt
              ? stripAiMediaAnalysis(quotedTxt)
              : t("chat.quoted_message", undefined, "Mensaje citado"),
            id: null,
            wamid: rawQuotedWamid,
          });
        } else {
          map.set(m.id, null);
        }
      }
    }
    return map;
  }, [thread, msgsByIdMap, active, activeCard?.nome, activeConvNome, membersById, t]);

  return (
    <div
      ref={threadRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollTop < 80 && hasMoreOlder && !loadingOlder) {
          onLoadOlder();
        }
      }}
      className="cc-timeline flex-1 overflow-auto flex flex-col"
    >
      {loadingOlder && (
        <div className="flex items-center justify-center py-2 text-xs text-muted-foreground gap-1.5">
          <Loader2 className="size-3.5 animate-spin text-[color:var(--brand)]" />
          <span>{tr("Cargando mensajes anteriores...", "Carregando mensagens anteriores...", "Loading earlier messages...")}</span>
        </div>
      )}
      {!loadingOlder && hasMoreOlder === false && thread.length > 0 && (
        <div className="text-center py-2 text-[11px] text-muted-foreground italic">
          {t("chat.conversation_start", undefined, "Inicio de la conversación")}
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
              onDelete={onDeleteInternalNote}
            />
          );
        }

        const m = item.msg;
        const i = item.msgIdx;
        const quotedSnippet = quotedSnippetsByMsgId.get(m.id) ?? null;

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
                (m.user_id
                  ? (membersById[m.user_id] ?? (m.user_id === userId && userEmail ? userEmail.split("@")[0] : null))
                  : null)
              }
              isMine={Boolean(m.user_id && m.user_id === userId) && !isExternalEchoName(m.remetente_nome)}
              quotedSnippet={quotedSnippet}
              companyId={companyId ?? ""}
              onReply={onReplyMsg}
              onJumpToMessage={onJumpToMessage}
              onRetry={onRetryFailedMessage}
              onConfirmAction={onConfirmAction}
              retryDisabled={!activeIsGrupo && isLineDisconnected && !activeSendInstance}
              hasUnofficialInstance={hasUnofficialInstance}
              agentTraits={agentConfig?.avatar_traits}
              agentAvatarUrl={agentConfig?.avatar_url}
              instances={instances}
              highlightText={inChatSearchOpen ? inChatQuery : undefined}
              isFlashing={flashingMessageId === m.id}
              canDeleteMessage={canDeleteChats}
              cardAdReferral={cardAdReferral}
            />
          </div>
        );
      })}
    </div>
  );
});
