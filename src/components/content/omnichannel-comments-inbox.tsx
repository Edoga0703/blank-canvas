import { useState, useMemo, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Send,
  Sparkles,
  CheckCircle2,
  Search,
  ExternalLink,
  CornerDownRight,
  Heart,
  Copy,
  ShieldCheck,
  Lock,
  MessageCircle,
  Flag,
  Check,
  Settings2,
  Plus,
  Trash2,
  Filter,
  Smile,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  InstagramGlyph,
  FacebookGlyph,
  TikTokGlyph,
  YouTubeGlyph,
} from "@/components/ui/channel-icons";
import {
  listOmnichannelComments,
  suggestCommentReplyFn,
  listCommentTemplates,
  saveCommentTemplates,
  type CommentQuickTemplate,
} from "@/lib/omnichannel-content.functions";
import {
  replyMetaComment,
  sendMetaPrivateReply,
  moderateMetaComment,
} from "@/lib/meta-content.functions";
import type { ContentComment, SocialPlatform } from "@/lib/social-content.types";
import { useLanguage } from "@/lib/i18n/context";

interface ExtendedComment extends ContentComment {
  isLiked?: boolean;
  intent?: "commercial" | "positive" | "question" | "general";
  instance_name?: string | null;
  postCaption?: string | null;
  permalink?: string | null;
  postMediaUrl?: string | null;
  postThumbnailUrl?: string | null;
  postFormat?: string | null;
  postPublishedAt?: string | null;
  is_hidden?: boolean;
  replyMode?: "public" | "dm";
  reportMeta?: {
    reason?: string;
    reported_by_user_id?: string;
    reported_at?: string;
    hidden_in_meta?: boolean;
  } | null;
  automationStatus?: string | null;
  automationReason?: string | null;
  automationWorkflowId?: string | null;
  isJustSent?: boolean;
}

type PostSummary = {
  id: string;
  network: SocialPlatform;
  format: string;
  caption: string;
  permalink: string | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
};

type CommentThreadGroup = {
  rootId: string;
  root: ExtendedComment;
  nodes: Array<{ comment: ExtendedComment; depth: number }>;
  latestAt: number;
  hasPending: boolean;
  isReported: boolean;
  isRead: boolean;
  justReplied?: boolean;
};

type StatusTab = "pending" | "all" | "replied" | "read" | "reported";

const REPLY_EMOJIS = ["👍", "❤️", "🔥", "🚀", "✨", "👋", "💬", "✅"];

const INDENT_CLASSES = [
  "ml-0",
  "ml-4 sm:ml-7",
  "ml-8 sm:ml-14",
  "ml-12 sm:ml-20",
  "ml-14 sm:ml-24",
];

function PlatformIcon({ platform, className = "size-4" }: { platform: SocialPlatform; className?: string }) {
  if (platform === "tiktok") return <TikTokGlyph className={className} />;
  if (platform === "youtube") return <YouTubeGlyph className={className} />;
  if (platform === "instagram") return <InstagramGlyph className={className} />;
  return <FacebookGlyph className={className} />;
}

export function OmnichannelCommentsInbox({ initialPostId }: { initialPostId?: string }) {
  const { t, tr, localeCode } = useLanguage();
  const [comments, setComments] = useState<ExtendedComment[]>([]);
  const [relatedComments, setRelatedComments] = useState<ExtendedComment[]>([]);
  const [postsList, setPostsList] = useState<PostSummary[]>([]);
  const [isRealData, setIsRealData] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const [activeFilter, setActiveFilter] = useState<StatusTab>("pending");
  const [platformFilter, setPlatformFilter] = useState<SocialPlatform | "all">("all");
  const [postFilter, setPostFilter] = useState<string>(initialPostId || "all");
  const [searchQuery, setSearchQuery] = useState("");
  const [counts, setCounts] = useState({ pending: 0, replied: 0, read: 0, reported: 0, all: 0 });

  // Estado por hilo
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [replyModeMap, setReplyModeMap] = useState<Record<string, "public" | "dm">>({});
  const [replyTargetMap, setReplyTargetMap] = useState<Record<string, string>>({});
  const [expandedComposerMap, setExpandedComposerMap] = useState<Record<string, boolean>>({});
  const [justRepliedIds, setJustRepliedIds] = useState<Record<string, boolean>>({});
  const [emojiOpenMap, setEmojiOpenMap] = useState<Record<string, boolean>>({});
  const [lastTplNoteMap, setLastTplNoteMap] = useState<Record<string, string>>({});

  const [sendingId, setSendingId] = useState<string | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Plantillas editables Fija vs Aleatoria
  const [templates, setTemplates] = useState<CommentQuickTemplate[]>([]);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [draftTemplates, setDraftTemplates] = useState<CommentQuickTemplate[]>([]);
  const [savingTemplates, setSavingTemplates] = useState(false);
  const lastTplIndexRef = useRef<Record<string, number>>({});

  // Modal de reporte
  const [reportTarget, setReportTarget] = useState<ExtendedComment | null>(null);
  const [reportReason, setReportReason] = useState("Spam / Bot");
  const [reportHideMeta, setReportHideMeta] = useState(true);
  const [submittingReport, setSubmittingReport] = useState(false);

  const listCommentsFn = useServerFn(listOmnichannelComments);
  const replyMetaCommentFn = useServerFn(replyMetaComment);
  const sendPrivateReplyFn = useServerFn(sendMetaPrivateReply);
  const moderateCommentFn = useServerFn(moderateMetaComment);
  const suggestAiFn = useServerFn(suggestCommentReplyFn);
  const listTemplatesFn = useServerFn(listCommentTemplates);
  const saveTemplatesFn = useServerFn(saveCommentTemplates);

  useEffect(() => {
    if (initialPostId) setPostFilter(initialPostId);
  }, [initialPostId]);

  useEffect(() => {
    let alive = true;
    listTemplatesFn()
      .then((res: any) => {
        if (alive && Array.isArray(res?.templates)) {
          setTemplates(res.templates);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [listTemplatesFn]);

  const loadReqRef = useRef(0);

  const loadComments = async () => {
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const res: any = await listCommentsFn({
        data: {
          platform: platformFilter,
          status: activeFilter,
          search: searchQuery,
          postId: postFilter === "all" ? "" : postFilter,
          limit: 60,
          offset: 0,
        },
      });
      if (reqId !== loadReqRef.current) return;
      if (res?.counts) {
        setCounts({
          pending: Number(res.counts.pending ?? 0),
          replied: Number(res.counts.replied ?? 0),
          read: Number(res.counts.read ?? 0),
          reported: Number(res.counts.reported ?? 0),
          all: Number(res.counts.all ?? 0),
        });
      }
      if (Array.isArray(res?.posts)) setPostsList(res.posts);
      if (res?.hasConnectedAccounts || (res?.comments && res.comments.length > 0)) {
        setComments(res.comments ?? []);
        setRelatedComments(res.relatedComments ?? []);
        setIsRealData(true);
      } else {
        setComments([]);
        setRelatedComments([]);
        setIsRealData(false);
      }
    } catch {
      if (reqId === loadReqRef.current) setIsRealData(false);
    } finally {
      if (reqId === loadReqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    const reqId = ++loadReqRef.current;
    setLoading(true);
    listCommentsFn({
      data: {
        platform: platformFilter,
        status: activeFilter,
        search: searchQuery,
        postId: postFilter === "all" ? "" : postFilter,
        limit: 60,
        offset: 0,
      },
    })
      .then((res: any) => {
        if (!alive || reqId !== loadReqRef.current) return;
        if (res?.counts) {
          setCounts({
            pending: Number(res.counts.pending ?? 0),
            replied: Number(res.counts.replied ?? 0),
            read: Number(res.counts.read ?? 0),
            reported: Number(res.counts.reported ?? 0),
            all: Number(res.counts.all ?? 0),
          });
        }
        if (Array.isArray(res?.posts)) setPostsList(res.posts);
        if (res?.hasConnectedAccounts || (res?.comments && res.comments.length > 0)) {
          setComments(res.comments ?? []);
          setRelatedComments(res.relatedComments ?? []);
          setIsRealData(true);
        } else {
          setComments([]);
          setRelatedComments([]);
          setIsRealData(false);
        }
      })
      .catch(() => {
        if (alive && reqId === loadReqRef.current) setIsRealData(false);
      })
      .finally(() => {
        if (alive && reqId === loadReqRef.current) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [listCommentsFn, platformFilter, activeFilter, postFilter, searchQuery]);

  // Reconstrucción de árboles de conversación por comentario raíz
  const threadGroups = useMemo<CommentThreadGroup[]>(() => {
    const allNodesMap = new Map<string, ExtendedComment>();
    for (const c of [...relatedComments, ...comments]) {
      const key = c.external_comment_id || c.id;
      if (!key) continue;
      allNodesMap.set(key, c);
    }

    const findRootKey = (c: ExtendedComment): string => {
      let curr: ExtendedComment | undefined = c;
      const visited = new Set<string>();
      while (curr?.parent_external_id && allNodesMap.has(curr.parent_external_id)) {
        const nextKey = curr.parent_external_id;
        if (visited.has(nextKey)) break;
        visited.add(nextKey);
        curr = allNodesMap.get(nextKey);
      }
      return curr?.external_comment_id || curr?.id || c.id;
    };

    const childrenByParent = new Map<string, ExtendedComment[]>();
    const groupNodesMap = new Map<string, ExtendedComment[]>();

    for (const node of allNodesMap.values()) {
      const rootKey = findRootKey(node);
      if (!groupNodesMap.has(rootKey)) groupNodesMap.set(rootKey, []);
      groupNodesMap.get(rootKey)!.push(node);
    }

    // Mostrar solo grupos que tengan al menos 1 comentario coincidente con `comments` (o justReplied)
    const primaryRoots = new Set<string>();
    for (const c of comments) {
      primaryRoots.add(findRootKey(c));
    }

    const groups: CommentThreadGroup[] = [];
    for (const rootKey of primaryRoots) {
      const rawList = groupNodesMap.get(rootKey) || [];
      if (rawList.length === 0) continue;

      const sortedAsc = [...rawList].sort(
        (a, b) => new Date(a.commented_at || 0).getTime() - new Date(b.commented_at || 0).getTime(),
      );
      const nodeKeys = new Set(sortedAsc.map((x) => x.external_comment_id || x.id));
      childrenByParent.clear();

      for (const item of sortedAsc) {
        const pKey =
          item.parent_external_id && nodeKeys.has(item.parent_external_id)
            ? item.parent_external_id
            : "__root__";
        if (!childrenByParent.has(pKey)) childrenByParent.set(pKey, []);
        childrenByParent.get(pKey)!.push(item);
      }

      const orderedTree: Array<{ comment: ExtendedComment; depth: number }> = [];
      const walk = (parentKey: string, depth: number) => {
        const list = childrenByParent.get(parentKey) || [];
        for (const item of list) {
          orderedTree.push({ comment: item, depth });
          walk(item.external_comment_id || item.id, Math.min(depth + 1, 4));
        }
      };
      walk("__root__", 0);

      const rootComment = orderedTree[0]?.comment || sortedAsc[0];
      const latestAt = sortedAsc.reduce(
        (max, x) => Math.max(max, new Date(x.commented_at || 0).getTime() || 0),
        0,
      );
      const clientNodes = sortedAsc.filter((x) => !x.is_own);
      const hasPending = clientNodes.some((x) => x.status === "pending");
      const isReported = sortedAsc.some((x) => x.status === "reported");
      const isRead = !hasPending && !isReported && clientNodes.some((x) => x.status === "read");

      groups.push({
        rootId: rootKey,
        root: rootComment,
        nodes: orderedTree,
        latestAt,
        hasPending,
        isReported,
        isRead,
        justReplied: Boolean(justRepliedIds[rootKey]),
      });
    }

    groups.sort((a, b) => b.latestAt - a.latestAt);
    return groups;
  }, [comments, relatedComments, justRepliedIds]);

  const handleApplyTemplate = (threadKey: string, tpl: CommentQuickTemplate) => {
    if (!tpl.variants.length) return;
    let idx = 0;
    if (tpl.mode === "random" && tpl.variants.length > 1) {
      const prevIdx = lastTplIndexRef.current[tpl.id] ?? -1;
      do {
        idx = Math.floor(Math.random() * tpl.variants.length);
      } while (idx === prevIdx);
    }
    lastTplIndexRef.current[tpl.id] = idx;
    setReplyTextMap((prev) => ({ ...prev, [threadKey]: tpl.variants[idx] }));
    setExpandedComposerMap((prev) => ({ ...prev, [threadKey]: true }));
    setLastTplNoteMap((prev) => ({
      ...prev,
      [threadKey]:
        tpl.mode === "random"
          ? `${tpl.label}: ${idx + 1}/${tpl.variants.length}`
          : `${tpl.label}`,
    }));
  };

  const handleInsertEmoji = (threadKey: string, emoji: string) => {
    setReplyTextMap((prev) => ({ ...prev, [threadKey]: (prev[threadKey] || "") + emoji }));
    setEmojiOpenMap((prev) => ({ ...prev, [threadKey]: false }));
  };

  const handleCopyReply = async (text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("content.copied_reply", "Texto copiado al portapapeles."));
    } catch {
      toast.error(
        tr(
          "No se pudo copiar al portapapeles.",
          "Não foi possível copiar para a área de transferência.",
          "Could not copy to clipboard.",
        ),
      );
    }
  };

  const handleAiSuggest = async (group: CommentThreadGroup, targetComment: ExtendedComment) => {
    setAiLoadingId(group.rootId);
    const mode = replyModeMap[group.rootId] || "public";
    try {
      const res: any = await suggestAiFn({
        data: {
          commentText: targetComment.text,
          authorName: targetComment.author_name || targetComment.author_username || undefined,
          platform: targetComment.platform,
          postCaption: group.root.postCaption || undefined,
          mode,
        },
      });
      if (res?.suggestion) {
        setReplyTextMap((prev) => ({ ...prev, [group.rootId]: res.suggestion }));
        setExpandedComposerMap((prev) => ({ ...prev, [group.rootId]: true }));
        toast.success(t("content.ai_draft_ready", "Borrador sugerido con IA listo."));
      }
    } catch (err: any) {
      toast.error(err?.message || t("content.ai_draft_error", "No se pudo generar sugerencia."));
    } finally {
      setAiLoadingId(null);
    }
  };

  const handleSendReply = async (group: CommentThreadGroup, targetComment: ExtendedComment) => {
    const text = (replyTextMap[group.rootId] || "").trim();
    if (!text) {
      toast.error(t("content.reply_empty", "Escribe una respuesta para enviar."));
      return;
    }
    const mode = replyModeMap[group.rootId] || "public";
    setSendingId(group.rootId);
    try {
      if (mode === "dm") {
        const res: any = await sendPrivateReplyFn({
          data: {
            commentId: targetComment.external_comment_id || targetComment.id,
            message: text,
            instanceName: targetComment.instance_name || targetComment.platform,
            socialAccountId: targetComment.social_account_id || undefined,
            network: targetComment.platform,
            authorName: targetComment.author_name || undefined,
          },
        });
        const newReply: ExtendedComment = {
          id: String(res?.externalCommentId || `local_dm_${Date.now()}`),
          post_id: targetComment.post_id ?? null,
          social_account_id: targetComment.social_account_id ?? null,
          platform: targetComment.platform,
          external_comment_id: String(res?.externalCommentId || `local_dm_${Date.now()}`),
          external_post_id: targetComment.external_post_id ?? null,
          parent_external_id: targetComment.external_comment_id,
          author_name: t("content.you_team", "Tú (Equipo)"),
          author_username: "",
          text,
          is_own: true,
          replyMode: "dm",
          status: "replied",
          commented_at: new Date().toISOString(),
          isJustSent: true,
        };
        setRelatedComments((prev) => [...prev, newReply]);
        toast.success(t("content.dm_sent_ok", "DM privado enviado y guardado en el hilo."));
      } else {
        const res: any = await replyMetaCommentFn({
          data: {
            commentId: targetComment.external_comment_id || targetComment.id,
            message: text,
            instanceName: targetComment.instance_name || targetComment.platform,
            socialAccountId: targetComment.social_account_id || undefined,
            network: targetComment.platform,
          },
        });
        const newReply: ExtendedComment = {
          id: String(res?.externalCommentId || `local_reply_${Date.now()}`),
          post_id: targetComment.post_id ?? null,
          social_account_id: targetComment.social_account_id ?? null,
          platform: targetComment.platform,
          external_comment_id: String(res?.externalCommentId || `local_reply_${Date.now()}`),
          external_post_id: targetComment.external_post_id ?? null,
          parent_external_id: targetComment.external_comment_id,
          author_name: t("content.you_team", "Tú (Equipo)"),
          author_username: "",
          text,
          is_own: true,
          replyMode: "public",
          status: "replied",
          commented_at: new Date().toISOString(),
          isJustSent: true,
        };
        setRelatedComments((prev) => [...prev, newReply]);
        toast.success(t("content.reply_sent_ok", "Respuesta publicada y agregada al árbol."));
      }

      // Actualizar estado local para mantenerlo visible brevemente en el árbol
      const targetKey = targetComment.external_comment_id || targetComment.id;
      setComments((prev) =>
        prev.map((c) =>
          (c.external_comment_id || c.id) === targetKey ||
          (c.external_comment_id || c.id) === group.rootId
            ? { ...c, status: "replied", replied_at: new Date().toISOString() }
            : c,
        ),
      );
      setJustRepliedIds((prev) => ({ ...prev, [group.rootId]: true }));
      setCounts((prev) => ({
        ...prev,
        pending: Math.max(0, prev.pending - (group.hasPending ? 1 : 0)),
        replied: prev.replied + (group.hasPending ? 1 : 0),
      }));
      setReplyTextMap((prev) => ({ ...prev, [group.rootId]: "" }));
      setLastTplNoteMap((prev) => ({ ...prev, [group.rootId]: "" }));
      setExpandedComposerMap((prev) => ({ ...prev, [group.rootId]: false }));
    } catch (err: any) {
      toast.error(err?.message || t("content.reply_send_err", "Error al enviar respuesta vía API."));
    } finally {
      setSendingId(null);
    }
  };

  const handleMarkAsRead = async (group: CommentThreadGroup) => {
    setModeratingId(group.rootId);
    try {
      const targets = group.nodes.filter((n) => !n.comment.is_own && n.comment.status === "pending");
      for (const n of targets) {
        await moderateCommentFn({
          data: { commentId: n.comment.id, action: "mark_read" },
        });
      }
      setComments((prev) =>
        prev.filter((c) => !targets.some((tg) => tg.comment.id === c.id)),
      );
      setCounts((prev) => ({
        ...prev,
        pending: Math.max(0, prev.pending - 1),
        read: prev.read + 1,
      }));
      toast.success(t("content.marked_read_ok", "Hilo marcado como leído."));
    } catch (err: any) {
      toast.error(err?.message || t("content.moderate_err", "No se pudo actualizar el estado."));
    } finally {
      setModeratingId(null);
    }
  };

  const handleReopen = async (group: CommentThreadGroup) => {
    setModeratingId(group.rootId);
    try {
      await moderateCommentFn({ data: { commentId: group.root.id, action: "reopen" } });
      await loadComments();
      toast.success(t("content.reopened_ok", "Hilo reabierto en Sin responder."));
    } catch (err: any) {
      toast.error(err?.message || t("content.moderate_err", "No se pudo actualizar el estado."));
    } finally {
      setModeratingId(null);
    }
  };

  const handleConfirmReport = async () => {
    if (!reportTarget) return;
    setSubmittingReport(true);
    try {
      const res: any = await moderateCommentFn({
        data: {
          commentId: reportTarget.id,
          action: "report",
          reason: reportReason,
          hideInMeta: reportHideMeta,
        },
      });
      if (res?.hideWarning) {
        toast.warning(res.hideWarning);
      } else if (res?.hiddenInMeta) {
        toast.success(t("content.reported_hidden_ok", "Comentario reportado y ocultado en la publicación."));
      } else {
        toast.success(t("content.reported_ok", "Comentario guardado en Reportados para revisión del admin."));
      }
      setReportTarget(null);
      await loadComments();
    } catch (err: any) {
      toast.error(err?.message || t("content.moderate_err", "No se pudo guardar el reporte."));
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleSaveTemplatesModal = async () => {
    setSavingTemplates(true);
    try {
      const cleaned = draftTemplates
        .map((tp) => ({
          ...tp,
          label: tp.label.trim(),
          variants: tp.variants.map((v) => v.trim()).filter(Boolean),
        }))
        .filter((tp) => tp.label && tp.variants.length > 0);
      await saveTemplatesFn({ data: { templates: cleaned } });
      setTemplates(cleaned);
      setTplModalOpen(false);
      toast.success(t("content.templates_saved", "Plantillas rápidas guardadas."));
    } catch (err: any) {
      toast.error(err?.message || t("content.templates_save_err", "Error al guardar plantillas."));
    } finally {
      setSavingTemplates(false);
    }
  };

  const openTemplatesEditor = () => {
    setDraftTemplates(templates.map((tp) => ({ ...tp, variants: [...tp.variants] })));
    setTplModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Banner */}
      {isRealData ? (
        <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <span className="font-bold uppercase tracking-wider text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20">
                {t("content.comments_connected_badge", "Comentarios en vivo")}
              </span>
              <span>
                {t("content.comments_connected_desc", "Vista por hilos en árbol con contexto de cada publicación y respuesta pública o por DM.")}
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openTemplatesEditor}
            className="h-7 text-[11px] gap-1 shrink-0"
          >
            <Settings2 className="size-3" />
            <span>{t("content.edit_templates_btn", "Plantillas")}</span>
          </Button>
        </div>
      ) : !loading ? (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-400">
          <Sparkles className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <span className="font-bold uppercase tracking-wider text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-amber-500/20">
              {t("content.no_comments_badge", "Sin cuentas o comentarios")}
            </span>
            <span>
              {t("content.no_comments_desc", "Conecta tu cuenta de Instagram o Facebook en Conexiones para sincronizar publicaciones y comentarios reales.")}
            </span>
          </div>
        </div>
      ) : null}

      {/* Barra de Filtros, Posts y Búsqueda */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[var(--panel)] border border-[color:var(--hairline)] rounded-2xl shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap p-1 rounded-xl bg-muted/50 border border-[color:var(--hairline)] gap-0.5">
            <button
              type="button"
              onClick={() => setActiveFilter("pending")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                activeFilter === "pending"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{t("content.filter_pending", "Sin responder")}</span>
              {counts.pending > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                  {counts.pending}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter("all")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeFilter === "all"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("content.filter_all", "Todos")} ({counts.all})
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter("replied")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeFilter === "replied"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("content.filter_replied", "Respondidos")} ({counts.replied})
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter("read")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeFilter === "read"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("content.filter_read", "Leídos")} ({counts.read})
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter("reported")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1 ${
                activeFilter === "reported"
                  ? "bg-destructive text-destructive-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Flag className="size-3" />
              <span>{t("content.filter_reported", "Reportados")}</span>
              {counts.reported > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-destructive/20 text-destructive">
                  {counts.reported}
                </span>
              )}
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1 pl-2 border-l border-[color:var(--hairline)]">
            <button
              type="button"
              onClick={() => setPlatformFilter("all")}
              className={`px-2 py-1 rounded-lg text-xs font-medium transition ${
                platformFilter === "all" ? "bg-muted font-bold text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("content.platforms_all", "Todas")}
            </button>
            <button
              type="button"
              onClick={() => setPlatformFilter("instagram")}
              className={`p-1.5 rounded-lg transition ${
                platformFilter === "instagram" ? "bg-[#E1306C] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
              }`}
              title="Instagram"
            >
              <InstagramGlyph className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPlatformFilter("facebook")}
              className={`p-1.5 rounded-lg transition ${
                platformFilter === "facebook" ? "bg-[#0084FF] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
              }`}
              title="Facebook"
            >
              <FacebookGlyph className="size-3.5" />
            </button>
            {comments.some((c) => c.platform === "tiktok") && (
              <button
                type="button"
                onClick={() => setPlatformFilter("tiktok")}
                className={`p-1.5 rounded-lg transition ${
                  platformFilter === "tiktok" ? "bg-foreground text-background shadow-xs" : "hover:bg-muted text-muted-foreground"
                }`}
                title="TikTok"
              >
                <TikTokGlyph className="size-3.5" />
              </button>
            )}
            {comments.some((c) => c.platform === "youtube") && (
              <button
                type="button"
                onClick={() => setPlatformFilter("youtube")}
                className={`p-1.5 rounded-lg transition ${
                  platformFilter === "youtube" ? "bg-[#FF0000] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
                }`}
                title="YouTube"
              >
                <YouTubeGlyph className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {postsList.length > 0 && (
            <div className="flex items-center gap-1">
              <Filter className="size-3.5 text-muted-foreground" />
              <select
                value={postFilter}
                onChange={(e) => setPostFilter(e.target.value)}
                className="h-8 max-w-[220px] px-2 rounded-xl text-xs bg-muted/40 border border-[color:var(--hairline)] text-foreground"
              >
                <option value="all">{t("content.all_posts_option", "Todas las publicaciones")}</option>
                {postsList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.network.toUpperCase()} · {p.format}: {(p.caption || "Sin título").slice(0, 32)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative min-w-[190px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("content.search_comments_ph", "Buscar usuario o texto...")}
              className="pl-8 h-8 text-xs bg-muted/40 rounded-xl"
            />
          </div>
        </div>
      </div>

      {/* Lista de Hilos */}
      <div className="space-y-3">
        {loading ? (
          <div className="p-10 text-center bg-[var(--panel)] border border-[color:var(--hairline)] rounded-2xl text-xs text-muted-foreground">
            {t("content.loading_comments", "Cargando hilos de comentarios...")}
          </div>
        ) : threadGroups.length === 0 ? (
          <div className="p-12 text-center bg-[var(--panel)] border border-[color:var(--hairline)] rounded-2xl shadow-sm">
            <CheckCircle2 className="size-10 text-emerald-500 mx-auto mb-2 opacity-80" />
            <p className="text-sm font-semibold text-foreground">
              {t("content.empty_comments_title", "No hay comentarios en esta vista")}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("content.empty_comments_desc", "Prueba cambiando de pestaña o seleccionando otra publicación.")}
            </p>
          </div>
        ) : (
          threadGroups.map((group) => {
            const { root, nodes, hasPending, isReported, isRead, justReplied } = group;
            const defaultTarget =
              [...nodes].reverse().find((n) => !n.comment.is_own)?.comment ||
              nodes[nodes.length - 1]?.comment ||
              root;
            const selectedTargetId = replyTargetMap[group.rootId];
            const targetComment =
              nodes.find((n) => (n.comment.external_comment_id || n.comment.id) === selectedTargetId)
                ?.comment || defaultTarget;
            const mode = replyModeMap[group.rootId] || "public";
            const replyValue = replyTextMap[group.rootId] || "";
            const showComposer = hasPending || Boolean(expandedComposerMap[group.rootId]);
            const thumbKey = root.post_id || root.external_post_id || group.rootId;
            const hasThumb = Boolean(root.postThumbnailUrl && !brokenThumbs[thumbKey]);

            return (
              <div
                key={group.rootId}
                className={`p-4 sm:p-5 rounded-2xl border transition-all bg-[var(--panel)] ${
                  hasPending
                    ? "border-amber-500/35 shadow-sm ring-1 ring-amber-500/10"
                    : isReported
                      ? "border-destructive/40 shadow-sm"
                      : justReplied
                        ? "border-emerald-500/40 shadow-sm"
                        : "border-[color:var(--hairline)]"
                }`}
              >
                {/* Contexto de la Publicación */}
                {(root.post_id || root.postCaption || root.permalink || root.postThumbnailUrl) && (
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-2.5 rounded-xl bg-muted/40 border border-[color:var(--hairline)] mb-3">
                    {hasThumb ? (
                      <img
                        src={root.postThumbnailUrl!}
                        alt={root.postCaption || "Post"}
                        onError={() => setBrokenThumbs((prev) => ({ ...prev, [thumbKey]: true }))}
                        className="w-12 h-12 rounded-lg object-cover shrink-0 border border-[color:var(--hairline)]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg shrink-0 flex items-center justify-center bg-muted border border-[color:var(--hairline)]">
                        <PlatformIcon platform={root.platform} className="size-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold capitalize text-foreground">
                          {root.platform} · {root.postFormat || "Post"}
                        </span>
                        {root.postPublishedAt && (
                          <span className="text-[11px] text-muted-foreground">
                            {new Date(root.postPublishedAt).toLocaleDateString(localeCode)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {root.postCaption || t("content.no_post_caption", "Publicación sin descripción")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {root.post_id && postFilter !== root.post_id && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPostFilter(root.post_id!)}
                          className="h-7 text-[11px] px-2.5"
                        >
                          {t("content.filter_this_post", "Ver solo este post")}
                        </Button>
                      )}
                      {root.permalink && (
                        <a
                          href={root.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[color:var(--hairline)] text-[11px] font-medium text-primary hover:bg-muted"
                        >
                          <span>{t("content.open_post", "Abrir post")}</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Cabecera del Hilo */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-[color:var(--hairline)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <PlatformIcon platform={root.platform} className="size-4 shrink-0" />
                    <span className="text-xs font-bold text-foreground truncate">
                      {root.author_name || (root.author_username ? `@${root.author_username}` : "Usuario")}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      {nodes.length} {nodes.length === 1 ? t("content.msg_singular", "comentario") : t("content.msg_plural", "mensajes en hilo")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {hasPending ? (
                      <Badge className="bg-amber-500/10 text-amber-600 border-amber-500/20 text-[10px] font-semibold">
                        {t("content.status_pending", "Sin responder")}
                      </Badge>
                    ) : isReported ? (
                      <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px] font-semibold">
                        {t("content.status_reported", "Reportado")}
                      </Badge>
                    ) : isRead ? (
                      <Badge variant="outline" className="text-[10px] font-semibold text-muted-foreground">
                        {t("content.status_read", "Leído")}
                      </Badge>
                    ) : (
                      <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] font-semibold flex items-center gap-1">
                        <CheckCircle2 className="size-3" />
                        <span>{t("content.status_replied", "Respondido")}</span>
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Árbol Cronológico Indentado */}
                <div className="space-y-1.5">
                  {nodes.map(({ comment: node, depth }) => {
                    const nodeKey = node.external_comment_id || node.id;
                    const isOwn = Boolean(node.is_own);
                    const isTargeted =
                      showComposer && (targetComment.external_comment_id || targetComment.id) === nodeKey;
                    const indentCls = INDENT_CLASSES[depth] || INDENT_CLASSES[4];
                    const borderCls =
                      depth > 0
                        ? `pl-3 border-l-2 ${isOwn ? "border-emerald-500/60" : "border-primary/40"}`
                        : "";

                    return (
                      <div
                        key={nodeKey}
                        className={`${indentCls} ${borderCls} py-1.5 rounded-r-xl transition ${
                          isTargeted
                            ? "bg-muted/60 pr-2 ring-1 ring-primary/40"
                            : node.isJustSent
                              ? "bg-emerald-500/10 pr-2"
                              : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {depth > 0 && <CornerDownRight className="size-3 text-muted-foreground shrink-0" />}
                            <span className={`font-bold ${isOwn ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>
                              {isOwn
                                ? t("content.you_team", "Tú (Equipo)")
                                : node.author_name || (node.author_username ? `@${node.author_username}` : "Usuario")}
                            </span>
                            {!isOwn && node.author_username && (
                              <span className="text-[11px] text-muted-foreground">@{node.author_username}</span>
                            )}
                            {isOwn && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold border border-[color:var(--hairline)] bg-background text-muted-foreground">
                                {node.replyMode === "dm"
                                  ? t("content.badge_dm_reply", "DM Privado")
                                  : t("content.badge_public_reply", "Público")}
                              </span>
                            )}
                            <span className="text-[10.5px] text-muted-foreground">
                              {node.commented_at
                                ? new Date(node.commented_at).toLocaleTimeString(localeCode, { hour: "2-digit", minute: "2-digit" })
                                : ""}
                            </span>
                            {node.isJustSent && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-500 text-white">
                                {t("content.just_sent_badge", "Recién enviada")}
                              </span>
                            )}
                            {node.is_hidden && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-muted text-muted-foreground">
                                {t("content.hidden_badge", "Oculto")}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {node.like_count ? (
                              <span className="inline-flex items-center gap-0.5 text-[10.5px] text-muted-foreground">
                                <Heart className="size-3" /> {node.like_count}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTargetMap((prev) => ({ ...prev, [group.rootId]: nodeKey }));
                                setExpandedComposerMap((prev) => ({ ...prev, [group.rootId]: true }));
                              }}
                              className={`text-[11px] font-medium ${
                                isTargeted ? "text-primary font-bold" : "text-primary/80 hover:underline"
                              }`}
                            >
                              {isTargeted
                                ? t("content.replying_here", "✓ Respondiendo aquí")
                                : t("content.reply_to_this", "Responder a este")}
                            </button>
                            {!isOwn && node.status !== "reported" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReportTarget(node);
                                  setReportReason("Spam / Bot");
                                  setReportHideMeta(true);
                                }}
                                className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-destructive"
                                title={t("content.report_comment_title", "Reportar comentario")}
                              >
                                <Flag className="size-3" />
                                <span className="hidden sm:inline">{t("content.report_btn", "Reportar")}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs mt-1 leading-relaxed text-foreground whitespace-pre-wrap break-words">
                          {node.text}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Banner de Reporte si aplica */}
                {isReported && (() => {
                  const rep = nodes.find((n) => n.comment.reportMeta)?.comment.reportMeta;
                  if (!rep) return null;
                  return (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-destructive/10 border border-destructive/25 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-destructive">
                          {t("content.report_reason_label", "Motivo:")} {rep.reason}
                        </span>
                        {rep.hidden_in_meta && (
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            · {t("content.hidden_in_meta_label", "Ocultado en Meta")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {root.permalink && (
                          <a
                            href={root.permalink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-destructive text-destructive-foreground text-[11px] font-semibold"
                          >
                            <span>{t("content.open_post_moderate", "Abrir en app para denunciar/eliminar")}</span>
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={moderatingId === group.rootId}
                          onClick={() => void handleReopen(group)}
                          className="h-7 text-[11px] gap-1"
                        >
                          <RotateCcw className="size-3" />
                          <span>{t("content.reopen_btn", "Reabrir")}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })()}

                {/* Composer o Barra colapsada */}
                {showComposer ? (
                  <div className="pt-3 mt-3 border-t border-[color:var(--hairline)] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex p-0.5 rounded-lg bg-muted/60 border border-[color:var(--hairline)] text-xs">
                          <button
                            type="button"
                            onClick={() => setReplyModeMap((prev) => ({ ...prev, [group.rootId]: "public" }))}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                              mode === "public"
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <MessageCircle className="size-3" />
                            <span>{t("content.mode_public", "Público")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyModeMap((prev) => ({ ...prev, [group.rootId]: "dm" }))}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                              mode === "dm"
                                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <Lock className="size-3" />
                            <span>{t("content.mode_dm", "DM Privado")}</span>
                          </button>
                        </div>

                        <span className="text-[11px] text-muted-foreground">
                          {t("content.reply_target_prefix", "Destino:")}{" "}
                          <strong className="text-foreground">
                            {targetComment.author_name || `@${targetComment.author_username}`}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {hasPending && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={moderatingId === group.rootId}
                            onClick={() => void handleMarkAsRead(group)}
                            className="h-7 text-[11px] gap-1 px-2.5 text-muted-foreground"
                          >
                            <Check className="size-3" />
                            <span>{t("content.mark_read_btn", "Marcar como leído")}</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={aiLoadingId === group.rootId}
                          onClick={() => void handleAiSuggest(group, targetComment)}
                          className="h-7 text-[11px] gap-1 px-2.5 text-primary border-primary/25 hover:bg-primary/10 font-semibold"
                        >
                          <Sparkles className={`size-3 ${aiLoadingId === group.rootId ? "animate-spin" : ""}`} />
                          <span>
                            {aiLoadingId === group.rootId
                              ? t("content.ai_generating", "Generando...")
                              : t("content.ai_suggest_btn", "Sugerir con IA")}
                          </span>
                        </Button>
                      </div>
                    </div>

                    {/* Botones editables Fija / Aleatoria */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground mr-0.5">
                        {t("content.templates_label", "Plantillas:")}
                      </span>
                      {templates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleApplyTemplate(group.rootId, tpl)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-muted/60 hover:bg-muted text-foreground border border-[color:var(--hairline)] transition-colors"
                          title={
                            tpl.mode === "random"
                              ? t("content.template_random_tip", "Aleatoria entre variantes")
                              : t("content.template_fixed_tip", "Texto fijo")
                          }
                        >
                          <span>{tpl.mode === "random" ? "🎲" : "📌"}</span>
                          <span>{tpl.label}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={openTemplatesEditor}
                        className="px-2 py-1 text-[11px] text-primary hover:underline"
                      >
                        {t("content.edit_btn", "Editar")}
                      </button>
                    </div>
                    {lastTplNoteMap[group.rootId] && (
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        {lastTplNoteMap[group.rootId]}
                      </p>
                    )}

                    {/* Input de respuesta */}
                    <div className="relative flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEmojiOpenMap((prev) => ({ ...prev, [group.rootId]: !prev[group.rootId] }))
                        }
                        className="h-9 px-2.5 rounded-xl border border-[color:var(--hairline)] bg-muted/40 hover:bg-muted text-muted-foreground"
                        title={t("content.add_emoji_btn", "Agregar emoji")}
                      >
                        <Smile className="size-4" />
                      </button>
                      {emojiOpenMap[group.rootId] && (
                        <div className="absolute bottom-11 left-0 z-20 flex items-center gap-1 p-1.5 rounded-xl bg-popover border border-[color:var(--hairline)] shadow-lg">
                          {REPLY_EMOJIS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => handleInsertEmoji(group.rootId, em)}
                              className="w-7 h-7 rounded hover:bg-muted text-sm"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                      <Input
                        value={replyValue}
                        onChange={(e) =>
                          setReplyTextMap((prev) => ({ ...prev, [group.rootId]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendReply(group, targetComment);
                          }
                        }}
                        placeholder={
                          mode === "dm"
                            ? `${t("content.dm_ph", "Enviar DM privado a")} ${targetComment.author_name || targetComment.author_username}...`
                            : `${t("content.public_ph", "Responder públicamente a")} ${targetComment.author_name || targetComment.author_username}...`
                        }
                        className="h-9 text-xs bg-muted/30 rounded-xl"
                      />
                      {replyValue.trim() && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleCopyReply(replyValue)}
                          className="h-9 px-2 text-muted-foreground hover:text-foreground shrink-0"
                          title={t("content.copy_btn", "Copiar")}
                        >
                          <Copy className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={!replyValue.trim() || sendingId === group.rootId}
                        onClick={() => void handleSendReply(group, targetComment)}
                        className="h-9 px-3.5 bg-primary text-primary-foreground font-semibold rounded-xl text-xs gap-1.5 shrink-0"
                      >
                        <Send className="size-3.5" />
                        <span className="hidden sm:inline">
                          {mode === "dm"
                            ? t("content.send_dm_btn", "Enviar DM")
                            : t("content.send_reply_btn", "Responder")}
                        </span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2.5 mt-2.5 border-t border-[color:var(--hairline)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isRead && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={moderatingId === group.rootId}
                          onClick={() => void handleReopen(group)}
                          className="h-7 text-[11px] gap-1"
                        >
                          <RotateCcw className="size-3" />
                          <span>{t("content.reopen_btn", "Reabrir")}</span>
                        </Button>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setExpandedComposerMap((prev) => ({ ...prev, [group.rootId]: true }))
                      }
                      className="h-7 text-[11px]"
                    >
                      {t("content.continue_thread_btn", "Responder / continuar hilo")}
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Modal Editor de Plantillas Rápidas (Fija vs Aleatoria) */}
      <Dialog open={tplModalOpen} onOpenChange={setTplModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">
              {t("content.tpl_modal_title", "Plantillas Rápidas de Comentarios (Fija o Aleatoria)")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {t(
              "content.tpl_modal_desc",
              "Usa modo Aleatoria para cargar varias respuestas (una por línea); cada clic en el botón elegirá una diferente al azar y evitará amonestaciones por spam.",
            )}
          </p>
          <div className="space-y-3">
            {draftTemplates.map((tpl, idx) => (
              <div key={tpl.id} className="p-3 rounded-xl bg-muted/40 border border-[color:var(--hairline)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Input
                    value={tpl.label}
                    onChange={(e) =>
                      setDraftTemplates((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                      )
                    }
                    placeholder={t("content.tpl_label_ph", "Nombre del botón")}
                    className="h-8 text-xs font-semibold flex-1 min-w-[160px]"
                  />
                  <select
                    value={tpl.mode}
                    onChange={(e) =>
                      setDraftTemplates((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, mode: e.target.value === "fixed" ? "fixed" : "random" }
                            : item,
                        ),
                      )
                    }
                    className="h-8 px-2 rounded-lg text-xs bg-background border border-[color:var(--hairline)]"
                  >
                    <option value="random">{t("content.tpl_mode_random", "🎲 Aleatoria (Anti-Spam)")}</option>
                    <option value="fixed">{t("content.tpl_mode_fixed", "📌 Fija (1 texto)")}</option>
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDraftTemplates((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="h-8 px-2 text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <Textarea
                  rows={tpl.mode === "random" ? 4 : 2}
                  value={tpl.variants.join("\n")}
                  onChange={(e) =>
                    setDraftTemplates((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, variants: e.target.value.split("\n") }
                          : item,
                      ),
                    )
                  }
                  placeholder={
                    tpl.mode === "random"
                      ? t("content.tpl_variants_ph", "Escribe una variante por línea...")
                      : t("content.tpl_fixed_ph", "Escribe el texto fijo...")
                  }
                  className="text-xs"
                />
              </div>
            ))}
          </div>
          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setDraftTemplates((prev) => [
                  ...prev,
                  {
                    id: `tpl_${Date.now()}`,
                    label: t("content.tpl_new_default", "Nueva plantilla"),
                    mode: "random",
                    variants: [""],
                  },
                ])
              }
              className="text-xs gap-1"
            >
              <Plus className="size-3.5" />
              <span>{t("content.tpl_add_btn", "Agregar botón")}</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setTplModalOpen(false)}>
                {t("content.cancel_btn", "Cancelar")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={savingTemplates}
                onClick={() => void handleSaveTemplatesModal()}
              >
                {savingTemplates ? t("content.saving_btn", "Guardando...") : t("content.save_btn", "Guardar")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Reportar Comentario */}
      <Dialog open={Boolean(reportTarget)} onOpenChange={(o) => !o && setReportTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-1.5">
              <Flag className="size-4 text-destructive" />
              <span>{t("content.report_modal_title", "Reportar comentario")}</span>
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {t(
              "content.report_modal_desc",
              "El comentario quedará guardado en la pestaña Reportados junto al enlace de la publicación para que el administrador lo denuncie o elimine en Instagram/Facebook.",
            )}
          </p>
          {reportTarget && (
            <div className="p-2.5 rounded-xl bg-muted/40 border border-[color:var(--hairline)] text-xs space-y-1">
              <div className="font-bold">
                {reportTarget.author_name || `@${reportTarget.author_username}`}
              </div>
              <div className="text-muted-foreground">"{reportTarget.text}"</div>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold">{t("content.report_reason_label", "Motivo:")}</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full h-9 px-2.5 rounded-xl text-xs bg-background border border-[color:var(--hairline)]"
            >
              <option value="Spam / Bot">Spam / Bot</option>
              <option value="Lenguaje ofensivo o acoso">Lenguaje ofensivo o acoso</option>
              <option value="Estafa / Phishing">Estafa / Phishing</option>
              <option value="Contenido inapropiado">Contenido inapropiado</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={reportHideMeta}
              onChange={(e) => setReportHideMeta(e.target.checked)}
              className="accent-primary"
            />
            <span>{t("content.report_hide_checkbox", "Intentar ocultar comentario al público vía Meta API")}</span>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setReportTarget(null)}>
              {t("content.cancel_btn", "Cancelar")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={submittingReport}
              onClick={() => void handleConfirmReport()}
            >
              {submittingReport ? t("content.saving_btn", "Guardando...") : t("content.confirm_report_btn", "Guardar reporte")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
