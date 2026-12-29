import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Bot, Check, CheckCheck, CheckCircle2, ChevronDown, Download, ExternalLink, Forward,
  Lock, Megaphone, Pencil, Phone, Plus, Reply, RotateCcw, Smile, Smartphone, ThumbsDown, ThumbsUp, Trash2, UserCheck, UserRound, X,
} from "lucide-react";
import { extractAdContext } from "@/lib/tracking-utils";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import { AgentAvatar } from "@/components/agente/agent-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/sonner";
import { FormattedMessageText } from "@/components/chat/formatted-message-text";
import { WhatsappAudio } from "@/components/chat/whatsapp-audio";
import { ChatMedia, QuotedMediaThumb } from "@/components/chat/chat-media";
import { ChatLocation, parseLocationText } from "@/components/chat/chat-location";
import { openMediaLightbox } from "@/components/chat/media-lightbox";
import { ForwardMessageDialog } from "@/components/chat/forward-message-dialog";
import { reactMessage, editMessage, deleteMessage } from "@/lib/message-actions.functions";
import type { ChatInternalNote, ChatSystemEventPayload } from "@/lib/chat-notes.functions";
import type { Member } from "@/components/crm/lead-drawer";
import {
  cleanDisplayText,
  getInstanceVisualMeta,
  isExternalEchoName,
  parseTemplateData,
  type InstanceItem,
  type Msg,
} from "./chat-ui-helpers";

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
export const MORE_REACTIONS = ["👏", "🎉", "🔥", "✅", "🤔", "😍", "😡", "💯", "🙌", "🤝", "✨", "😅"];

export const Bubble = memo(function Bubble({
  m,
  quotedSnippet,
  companyId,
  onReply,
  onJumpToMessage,
  onRetry,
  onConfirmAction,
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
  cardAdReferral = null,
}: {
  m: Msg;
  quotedSnippet?: { sender: string; text: string; id?: string | null; wamid?: string | null; mediaUrl?: string | null; mediaType?: string | null } | null;
  companyId: string;
  onReply?: (m: Msg) => void;
  onJumpToMessage?: (targetId?: string | null, fallbackWamid?: string | null) => void;
  onRetry?: (m: Msg) => Promise<void> | void;
  onConfirmAction?: (opts: ConfirmOptions) => Promise<boolean>;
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
  cardAdReferral?: any;
}) {
  const instanceMeta = getInstanceVisualMeta(m.instance_id, m.provider, instances);
  const { t, tr, language } = useLanguage();
  const isOut = m.direcao === "saida";
  const ia = m.autor === "ia";
  const automacao = m.autor === "automacao";
  const templateData = parseTemplateData(m);
  const media = m.midia_tipo && m.midia_url ? { tipo: m.midia_tipo, url: m.midia_url, nome: m.midia_nome, mime: m.midia_mime } : null;
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [downFeedbackOpen, setDownFeedbackOpen] = useState(false);
  const [downFeedbackNote, setDownFeedbackNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const reactAfterMenu = useRef(false);
  const [showAllReactions, setShowAllReactions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(m.texto);
  const [adThumbFailed, setAdThumbFailed] = useState(false);

  // Vista previa de anuncio Meta Ads (CTWA / IG / Messenger) en mensajes entrantes
  const adPreview = useMemo(() => {
    if (isOut) return null;
    const rawPayload = (m as any).raw_payload;
    if (!rawPayload || typeof rawPayload !== "object") return null;
    const rawData = rawPayload.data || rawPayload;
    const hasReferralCandidate = Boolean(
      rawData?.referral ||
      rawData?.externalAdReply ||
      rawData?.external_ad_reply ||
      rawData?.contextInfo?.externalAdReply ||
      rawData?.contextInfo?.external_ad_reply ||
      rawData?.context_info?.external_ad_reply ||
      rawPayload?.referral,
    );
    if (!hasReferralCandidate) return null;
    const ctx = extractAdContext(rawPayload);
    if (!ctx) return null;
    const welcomeText = rawData?.referral?.welcome_message?.text || null;
    const headline = ctx.title || null;
    const body = ctx.body || welcomeText || null;
    const sourceId = ctx.sourceId || null;
    const sourceUrl =
      ctx.sourceUrl ||
      (sourceId ? `https://facebook.com/ads/experience/preview/?source_id=${sourceId}` : null);
    const sameCardAd = Boolean(
      cardAdReferral &&
      ((sourceId && cardAdReferral.source_id && String(cardAdReferral.source_id) === String(sourceId)) ||
        (ctx.ctwaClid && cardAdReferral.ctwa_clid && String(cardAdReferral.ctwa_clid) === String(ctx.ctwaClid)) ||
        (!sourceId && cardAdReferral.thumbnail_url)),
    );
    const cardThumb = sameCardAd
      ? cardAdReferral.thumbnail_url || cardAdReferral.media_url || cardAdReferral.image_url || null
      : null;
    // Priorizar URL permanente archivada en R2 del card sobre la URL temporal de fbcdn en raw_payload
    const isCardThumbPermanent =
      typeof cardThumb === "string" &&
      (cardThumb.includes("/api/public/catalog-media") ||
        (!cardThumb.includes("fbcdn.net") && !cardThumb.includes("cdninstagram.com") && cardThumb.startsWith("http")));
    const thumbnailUrl = isCardThumbPermanent ? cardThumb : ctx.thumbnailUrl || cardThumb || null;
    if (!headline && !body && !thumbnailUrl && !sourceId) return null;
    return { headline, body, thumbnailUrl, sourceUrl, sourceId };
  }, [isOut, (m as any).raw_payload, cardAdReferral]);

  useEffect(() => {
    setAdThumbFailed(false);
  }, [adPreview?.thumbnailUrl]);

  const reactFn = useServerFn(reactMessage);
  const editFn = useServerFn(editMessage);
  const deleteFn = useServerFn(deleteMessage);

  async function removeMessage() {
    if (busy) return;
    const desc = isOut
      ? t("chat.confirm_delete_message_wa", undefined, "Apagar esta mensagem no WhatsApp e no sistema?")
      : t("chat.confirm_delete_message_sys", undefined, "Remover esta mensagem do histórico do sistema?");
    const ok = onConfirmAction
      ? await onConfirmAction({
          title: tr("¿Eliminar mensaje?", "Apagar mensagem?", "Delete message?"),
          description: desc,
          confirmLabel: tr("Eliminar", "Apagar", "Delete"),
          destructive: true,
        })
      : false;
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

  async function rate(rating: "up" | "down", customNote?: string | null) {
    if (busy || feedback || !companyId) return;
    setBusy(true);
    try {
      const nota = rating === "down" ? (customNote?.trim() || null) : null;
      const { error } = await supabase.from("agent_feedback").insert({
        company_id: companyId, rating, nota,
        mensagem_texto: m.texto || "", mensagem_id: m.id, numero: m.numero,
      });
      if (error) {
        toast.error(tr("No se pudo guardar el feedback", "Não foi possível salvar o feedback", "Could not save feedback"));
        return;
      }
      setFeedback(rating);
      setDownFeedbackOpen(false);
      setDownFeedbackNote("");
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
                {media?.url && <DropdownMenuItem onClick={() => {
                  const fname = media.nome || "archivo";
                  const isEphemeral = /(?:backblazeb2\.com|d-api-media|media\.d-api\.cloud|lookaside\.fbsbx\.com|cdninstagram\.com|fbcdn\.net)/i.test(media.url);
                  const href = isEphemeral
                    ? `/api/public/chat-media?id=${encodeURIComponent(m.id)}&download=1&filename=${encodeURIComponent(fname)}`
                    : media.url.includes("/api/public/chat-media")
                      ? `${media.url}${media.url.includes("?") ? "&" : "?"}download=1&filename=${encodeURIComponent(fname)}`
                      : media.url;
                  const a = document.createElement("a");
                  a.href = href;
                  a.download = fname;
                  a.target = "_blank";
                  a.rel = "noreferrer";
                  a.click();
                }}><Download className="mr-2 size-4" />{t("chat.download", undefined, "Baixar")}</DropdownMenuItem>}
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
          {adPreview && (
            <div className="mb-1.5 flex items-start gap-2.5 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.04] dark:bg-white/[0.06] p-2">
              {adPreview.thumbnailUrl && !adThumbFailed ? (
                <button
                  type="button"
                  onClick={() =>
                    openMediaLightbox({
                      url: adPreview.thumbnailUrl!,
                      tipo: "image",
                      nome: adPreview.headline || tr("Anuncio Meta Ads", "Anúncio Meta Ads", "Meta Ads Ad"),
                    })
                  }
                  title={tr("Ampliar imagen del anuncio", "Ampliar imagem do anúncio", "Expand ad image")}
                  className="group relative size-12 shrink-0 overflow-hidden rounded-md border border-black/10 dark:border-white/10 bg-muted"
                >
                  <img
                    src={adPreview.thumbnailUrl}
                    alt={adPreview.headline || tr("Anuncio", "Anúncio", "Ad")}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                    onError={() => setAdThumbFailed(true)}
                  />
                </button>
              ) : (
                <div className="size-12 shrink-0 rounded-md border border-black/10 dark:border-white/10 bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center opacity-70">
                  <Megaphone className="size-4" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                    <Megaphone className="size-2.5 shrink-0" />
                    <span>{tr("Anuncio Meta", "Anúncio Meta", "Meta Ad")}</span>
                  </span>
                  {adPreview.sourceUrl && (
                    <a
                      href={adPreview.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                    >
                      <span>{tr("Ver anuncio", "Ver anúncio", "View ad")}</span>
                      <ExternalLink className="size-2.5" />
                    </a>
                  )}
                </div>
                {adPreview.headline && (
                  <div className="text-[12px] font-semibold leading-tight truncate">{adPreview.headline}</div>
                )}
                {adPreview.body && (
                  <div className="text-[11px] opacity-80 line-clamp-2 leading-snug">{adPreview.body}</div>
                )}
              </div>
            </div>
          )}
          {media && (
            <ChatMedia messageId={m.id} tipo={media.tipo} url={media.url} nome={media.nome} outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && m.midia_tipo && (
            <ChatMedia messageId={m.id} tipo={m.midia_tipo} url={m.midia_url || null} nome={m.midia_nome} outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && !m.midia_tipo && (m.texto === "Sticker" || (m as any).raw_payload?.data?.type === "sticker") && (
            <ChatMedia messageId={m.id} tipo="sticker" url={(m as any).raw_payload?.data?.media_url || null} nome="Sticker" outbound={isOut} onOpen={openMediaLightbox} />
          )}
          {!media && !m.midia_tipo && !m.texto && !adPreview && (() => {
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
                {m.deletado_em ? <span className="italic">{tr("· eliminada", "· apagada", "· deleted")}</span> : m.editado_em ? <span className="italic">{tr("· editada", "· editada", "· edited")}</span> : null}
                {isOut && m.status_envio === "pendente" && <span className="italic">{tr("· enviando", "· enviando", "· sending")}</span>}
                {isOut && m.status_envio === "falha" && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-300">
                    <span>{tr("· falló", "· falhou", "· failed")}</span>
                    {!isDeleted && !media && m.texto && onRetry && (
                      <button
                        type="button"
                        disabled={retryDisabled || retrying}
                        title={
                          retryDisabled
                            ? tr("Línea desconectada — reconecta o selecciona otra línea", "Linha desconectada — reconecte ou selecione outra linha", "Line disconnected — reconnect or select another line")
                            : tr("Reintentar envío", "Tentar enviar novamente", "Retry sending")
                        }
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
                        <span>{retrying ? tr("Reenviando…", "Reenviando…", "Resending…") : tr("Reintentar", "Tentar novamente", "Retry")}</span>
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
                <button
                  type="button"
                  onClick={() => void rate("up")}
                  disabled={busy || !!feedback}
                  className={`hover:opacity-100 transition ${feedback === "up" ? "opacity-100" : "opacity-60"}`}
                  title={tr("Buena respuesta", "Boa resposta", "Good response")}
                >
                  <ThumbsUp className="size-3" />
                </button>
                <Popover open={downFeedbackOpen} onOpenChange={setDownFeedbackOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      disabled={busy || !!feedback}
                      className={`hover:opacity-100 transition ${feedback === "down" ? "opacity-100" : "opacity-60"}`}
                      title={tr("Respuesta mejorable", "Resposta ruim", "Poor response")}
                    >
                      <ThumbsDown className="size-3" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    side="top"
                    className="w-64 p-2.5 space-y-2"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setDownFeedbackOpen(false);
                      }
                    }}
                  >
                    <div className="text-[11px] font-medium text-foreground">
                      {tr("¿Qué estuvo mal? (opcional)", "O que estava errado? (opcional)", "What was wrong? (optional)")}
                    </div>
                    <input
                      type="text"
                      value={downFeedbackNote}
                      onChange={(e) => setDownFeedbackNote(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void rate("down", downFeedbackNote);
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setDownFeedbackOpen(false);
                        }
                      }}
                      placeholder={tr("Ej: tono, precio incorrecto…", "Ex: tom, preço incorreto…", "e.g. tone, wrong price…")}
                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary"
                      maxLength={300}
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDownFeedbackOpen(false)}
                        className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
                      >
                        {tr("Cancelar", "Cancelar", "Cancel")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void rate("down", downFeedbackNote)}
                        className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        {tr("Enviar", "Enviar", "Send")}
                      </button>
                    </div>
                  </PopoverContent>
                </Popover>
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
export function SystemEventPill({ event, createdAt }: { event: ChatSystemEventPayload; createdAt: string }) {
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

export function MentionSuggestionList({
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

export const InternalNoteBubble = memo(function InternalNoteBubble({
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
