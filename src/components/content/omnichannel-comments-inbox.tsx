import { useState, useMemo, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Send,
  Sparkles,
  CheckCircle2,
  CheckCheck,
  Search,
  ExternalLink,
  Heart,
  Copy,
  Lock,
  MessageCircle,
  MessageSquareText,
  Flag,
  Plus,
  Trash2,
  Filter,
  RotateCcw,
  Reply,
  ChevronLeft,
  ChevronRight,
  PanelRight,
  X,
  Star,
  Pencil,
  Loader2,
  Image as ImageIcon,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import "@/components/chat/inbox.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  InstagramGlyph,
  FacebookGlyph,
  TikTokGlyph,
  YouTubeGlyph,
} from "@/components/ui/channel-icons";
import { EmojiPickerButton } from "@/components/conversas/chat-composer";
import { openMediaLightbox } from "@/components/chat/media-lightbox";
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
  postMetrics?: {
    likes?: number | null;
    comments?: number | null;
    views?: number | null;
    reach?: number | null;
  } | null;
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
  mediaUrl?: string | null;
  publishedAt: string | null;
  metrics?: {
    likes?: number | null;
    comments?: number | null;
    views?: number | null;
    reach?: number | null;
  } | null;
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

function PlatformIcon({ platform, className = "size-4" }: { platform: SocialPlatform; className?: string }) {
  if (platform === "tiktok") return <TikTokGlyph className={className} />;
  if (platform === "youtube") return <YouTubeGlyph className={className} />;
  if (platform === "instagram") return <InstagramGlyph className={className} />;
  return <FacebookGlyph className={className} />;
}

function platformDotColor(platform: SocialPlatform): string {
  if (platform === "instagram") return "#E1306C";
  if (platform === "facebook") return "#1877F2";
  if (platform === "youtube") return "#FF0000";
  return "#111827";
}

function formatAuthorDisplay(node: { author_name?: string | null; author_username?: string | null }): string {
  const rawName = (node.author_name || "").trim();
  const rawUser = (node.author_username || "").trim().replace(/^@/, "");
  if (rawName) {
    const cleanName = rawName.replace(/^@/, "");
    if (rawUser && cleanName.toLowerCase() === rawUser.toLowerCase()) return `@${rawUser}`;
    return rawName;
  }
  if (rawUser) return `@${rawUser}`;
  return "Usuario";
}

function getInitials(label: string): string {
  const clean = label.replace(/^@/, "").trim();
  if (!clean) return "U";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function isVideoPost(format?: string | null, url?: string | null): boolean {
  const f = String(format || "").toLowerCase();
  return f === "video" || f === "reel" || /\.(mp4|mov|webm)(\?|$)/i.test(String(url || ""));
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
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);

  // Hilo activo + panel derecho de publicación (estilo Conversaciones)
  const [selectedRootId, setSelectedRootId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [showPostPanel, setShowPostPanel] = useState(true);
  const [mobilePostModalOpen, setMobilePostModalOpen] = useState(false);

  // Estado por hilo
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [replyModeMap, setReplyModeMap] = useState<Record<string, "public" | "dm">>({});
  const [replyTargetMap, setReplyTargetMap] = useState<Record<string, string>>({});
  const [justRepliedIds, setJustRepliedIds] = useState<Record<string, boolean>>({});
  const [lastTplNoteMap, setLastTplNoteMap] = useState<Record<string, string>>({});

  const [sendingId, setSendingId] = useState<string | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [brokenVideos, setBrokenVideos] = useState<Record<string, boolean>>({});

  // Plantillas rápidas (estilo QuickRepliesDialog de Conversaciones + Fija/Aleatoria)
  const [templates, setTemplates] = useState<CommentQuickTemplate[]>([]);
  const [quickDialogOpen, setQuickDialogOpen] = useState(false);
  const [qrSearch, setQrSearch] = useState("");
  const [qrOnlyFav, setQrOnlyFav] = useState(false);
  const [editingTpl, setEditingTpl] = useState<CommentQuickTemplate | null>(null);
  const [creatingNewTpl, setCreatingNewTpl] = useState(false);
  const [tplDraftLabel, setTplDraftLabel] = useState("");
  const [tplDraftShortcut, setTplDraftShortcut] = useState("");
  const [tplDraftMode, setTplDraftMode] = useState<"random" | "fixed">("random");
  const [tplDraftVariants, setTplDraftVariants] = useState("");
  const [savingTemplates, setSavingTemplates] = useState(false);
  const lastTplIndexRef = useRef<Record<string, number>>({});

  // Carrusel de favoritas (exacto a ChatComposer)
  const favoritesRef = useRef<HTMLDivElement>(null);
  const [favoriteScroll, setFavoriteScroll] = useState({ left: false, right: false });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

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

  // Mantener hilo seleccionado válido
  useEffect(() => {
    if (!threadGroups.length) {
      setSelectedRootId(null);
      return;
    }
    if (!selectedRootId || !threadGroups.some((g) => g.rootId === selectedRootId)) {
      setSelectedRootId(threadGroups[0]!.rootId);
    }
  }, [threadGroups, selectedRootId]);

  const activeGroup = useMemo(
    () => threadGroups.find((g) => g.rootId === selectedRootId) ?? threadGroups[0] ?? null,
    [threadGroups, selectedRootId],
  );

  // Scroll al final del hilo cuando cambia el hilo activo o llegan respuestas nuevas
  useEffect(() => {
    if (!timelineRef.current) return;
    timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
  }, [activeGroup?.rootId, activeGroup?.nodes.length]);

  // Plantillas favoritas (hasta 5 en la barra rápida, exacto a ChatComposer)
  const favoriteTemplates = useMemo(() => {
    const favs = templates.filter((tp) => tp.favorito);
    if (favs.length > 0) return favs.slice(0, 5);
    return templates.slice(0, 3);
  }, [templates]);

  useEffect(() => {
    const el = favoritesRef.current;
    if (!el) return;
    const sync = () => {
      setFavoriteScroll({
        left: el.scrollLeft > 4,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      el.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [favoriteTemplates.length, activeGroup?.rootId]);

  // Contadores por plataforma para el selector animado .cc-channel-filters
  const platformCounts = useMemo(() => {
    const map: Record<string, number> = { all: threadGroups.length, instagram: 0, facebook: 0, tiktok: 0, youtube: 0 };
    for (const g of threadGroups) {
      const p = g.root.platform || "instagram";
      map[p] = (map[p] || 0) + 1;
    }
    return map;
  }, [threadGroups]);

  const pickTemplateVariant = (tpl: CommentQuickTemplate): { text: string; note: string } => {
    if (!tpl.variants.length) return { text: "", note: "" };
    let idx = 0;
    if (tpl.mode === "random" && tpl.variants.length > 1) {
      const prevIdx = lastTplIndexRef.current[tpl.id] ?? -1;
      do {
        idx = Math.floor(Math.random() * tpl.variants.length);
      } while (idx === prevIdx);
    }
    lastTplIndexRef.current[tpl.id] = idx;
    const note =
      tpl.mode === "random"
        ? `🎲 ${tpl.label} (${idx + 1}/${tpl.variants.length})`
        : `📌 ${tpl.label}`;
    return { text: tpl.variants[idx] || "", note };
  };

  const handleInsertTemplate = (threadKey: string, tpl: CommentQuickTemplate) => {
    const { text, note } = pickTemplateVariant(tpl);
    if (!text) return;
    setReplyTextMap((prev) => ({ ...prev, [threadKey]: text }));
    setLastTplNoteMap((prev) => ({ ...prev, [threadKey]: note }));
    setQuickDialogOpen(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSendTemplateNow = async (
    group: CommentThreadGroup,
    targetComment: ExtendedComment,
    tpl: CommentQuickTemplate,
  ) => {
    const { text } = pickTemplateVariant(tpl);
    if (!text) return;
    setQuickDialogOpen(false);
    await handleSendReply(group, targetComment, text);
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
        setLastTplNoteMap((prev) => ({
          ...prev,
          [group.rootId]: tr("✨ Borrador sugerido con IA", "✨ Rascunho sugerido com IA", "✨ AI draft ready"),
        }));
        toast.success(t("content.ai_draft_ready", "Borrador sugerido con IA listo."));
        setTimeout(() => inputRef.current?.focus(), 0);
      }
    } catch (err: any) {
      toast.error(err?.message || t("content.ai_draft_error", "No se pudo generar sugerencia."));
    } finally {
      setAiLoadingId(null);
    }
  };

  const handleSendReply = async (
    group: CommentThreadGroup,
    targetComment: ExtendedComment,
    overrideText?: string,
  ) => {
    const text = (overrideText ?? replyTextMap[group.rootId] ?? "").trim();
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
        activeFilter === "pending"
          ? prev.filter((c) => !targets.some((tg) => tg.comment.id === c.id))
          : prev.map((c) =>
              targets.some((tg) => tg.comment.id === c.id) ? { ...c, status: "read" } : c,
            ),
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

  // Persistir lista de plantillas (crear, editar, favoritos, borrar)
  const persistTemplates = async (nextList: CommentQuickTemplate[], successMsg?: string) => {
    setSavingTemplates(true);
    try {
      const cleaned = nextList
        .map((tp) => ({
          ...tp,
          label: tp.label.trim(),
          shortcut: (tp.shortcut || "")
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "")
            .slice(0, 24),
          favorito: Boolean(tp.favorito),
          variants: tp.variants.map((v) => v.trim()).filter(Boolean),
        }))
        .filter((tp) => tp.label && tp.variants.length > 0);
      await saveTemplatesFn({ data: { templates: cleaned } });
      setTemplates(cleaned);
      if (successMsg) toast.success(successMsg);
      return true;
    } catch (err: any) {
      toast.error(err?.message || t("content.templates_save_err", "Error al guardar plantillas."));
      return false;
    } finally {
      setSavingTemplates(false);
    }
  };

  const startCreateTemplate = () => {
    setEditingTpl(null);
    setCreatingNewTpl(true);
    setTplDraftLabel("");
    setTplDraftShortcut("");
    setTplDraftMode("random");
    setTplDraftVariants("");
  };

  const startEditTemplate = (tpl: CommentQuickTemplate) => {
    setCreatingNewTpl(false);
    setEditingTpl(tpl);
    setTplDraftLabel(tpl.label);
    setTplDraftShortcut(tpl.shortcut || "");
    setTplDraftMode(tpl.mode);
    setTplDraftVariants(tpl.variants.join("\n"));
  };

  const handleSubmitTemplateForm = async () => {
    const label = tplDraftLabel.trim();
    const variants = tplDraftVariants
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!label || variants.length === 0) {
      toast.error(
        tr(
          "Ingresa un nombre y al menos un mensaje.",
          "Informe um nome e pelo menos uma mensagem.",
          "Enter a title and at least one message.",
        ),
      );
      return;
    }
    const autoShortcut =
      tplDraftShortcut.trim() ||
      label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 16);

    const favCount = templates.filter((x) => x.favorito).length;
    let nextList: CommentQuickTemplate[];
    if (editingTpl) {
      nextList = templates.map((item) =>
        item.id === editingTpl.id
          ? { ...item, label, shortcut: autoShortcut, mode: tplDraftMode, variants }
          : item,
      );
    } else {
      nextList = [
        ...templates,
        {
          id: `tpl_${Date.now()}`,
          label,
          shortcut: autoShortcut,
          favorito: favCount < 5,
          mode: tplDraftMode,
          variants,
        },
      ];
    }
    const ok = await persistTemplates(nextList, t("content.templates_saved", "Plantillas rápidas guardadas."));
    if (ok) {
      setCreatingNewTpl(false);
      setEditingTpl(null);
    }
  };

  const handleToggleFavoriteTemplate = async (tpl: CommentQuickTemplate) => {
    const favCount = templates.filter((x) => x.favorito).length;
    if (!tpl.favorito && favCount >= 5) {
      toast.error(
        tr(
          "Puedes fijar como favoritas un máximo de 5 plantillas en la barra.",
          "Você pode favoritar no máximo 5 modelos na barra rápida.",
          "You can pin up to 5 favorite templates in the quick bar.",
        ),
      );
      return;
    }
    const nextList = templates.map((item) =>
      item.id === tpl.id ? { ...item, favorito: !item.favorito } : item,
    );
    await persistTemplates(nextList);
  };

  const handleDeleteTemplate = async (tpl: CommentQuickTemplate) => {
    const nextList = templates.filter((item) => item.id !== tpl.id);
    await persistTemplates(
      nextList,
      tr("Plantilla eliminada.", "Modelo excluído.", "Template deleted."),
    );
  };

  // Variables derivadas del hilo activo
  const activeNodes = activeGroup?.nodes ?? [];
  const activeRoot = activeGroup?.root ?? null;
  const activeNodesByKey = useMemo(() => {
    const m = new Map<string, ExtendedComment>();
    for (const n of activeNodes) {
      const k = n.comment.external_comment_id || n.comment.id;
      if (k) m.set(k, n.comment);
    }
    return m;
  }, [activeNodes]);

  const activeTargetComment = useMemo(() => {
    if (!activeGroup) return null;
    const defaultTarget =
      [...activeGroup.nodes].reverse().find((n) => !n.comment.is_own)?.comment ||
      activeGroup.nodes[activeGroup.nodes.length - 1]?.comment ||
      activeGroup.root;
    const selectedTargetId = replyTargetMap[activeGroup.rootId];
    return (
      activeGroup.nodes.find((n) => (n.comment.external_comment_id || n.comment.id) === selectedTargetId)
        ?.comment || defaultTarget
    );
  }, [activeGroup, replyTargetMap]);

  const activeReplyText = activeGroup ? replyTextMap[activeGroup.rootId] || "" : "";
  const activeReplyMode = activeGroup ? replyModeMap[activeGroup.rootId] || "public" : "public";
  const activeLastTplNote = activeGroup ? lastTplNoteMap[activeGroup.rootId] || "" : "";

  // Autocompletado de barra "/" (exacto a ChatComposer)
  const slashMatches = useMemo(() => {
    if (!activeReplyText.startsWith("/")) return [];
    const q = activeReplyText.slice(1).trim().toLowerCase();
    return templates
      .filter(
        (tp) =>
          !q ||
          tp.label.toLowerCase().includes(q) ||
          (tp.shortcut || "").toLowerCase().includes(q) ||
          tp.variants.some((v) => v.toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [activeReplyText, templates]);

  // Datos de la publicación activa (con fallback desde postsList si existe más info)
  const activePostData = useMemo(() => {
    if (!activeRoot) return null;
    const fromList = postsList.find((p) => p.id === activeRoot.post_id);
    const thumbKey = activeRoot.post_id || activeRoot.external_post_id || activeGroup?.rootId || "post";
    const thumbnailUrl = activeRoot.postThumbnailUrl || fromList?.thumbnailUrl || null;
    const mediaUrl = activeRoot.postMediaUrl || fromList?.mediaUrl || null;
    const format = activeRoot.postFormat || fromList?.format || "post";
    const caption = activeRoot.postCaption || fromList?.caption || "";
    const permalink = activeRoot.permalink || fromList?.permalink || null;
    const publishedAt = activeRoot.postPublishedAt || fromList?.publishedAt || null;
    const metrics = activeRoot.postMetrics || fromList?.metrics || null;
    return {
      id: activeRoot.post_id || fromList?.id || null,
      thumbKey,
      platform: activeRoot.platform,
      format,
      caption,
      permalink,
      publishedAt,
      thumbnailUrl,
      mediaUrl,
      metrics,
      isVideo: isVideoPost(format, mediaUrl || thumbnailUrl),
    };
  }, [activeRoot, activeGroup?.rootId, postsList]);

  // Lista filtrada dentro del modal de Respuestas Rápidas
  const dialogTemplates = useMemo(() => {
    const q = qrSearch.trim().toLowerCase();
    return templates
      .filter((tp) => !qrOnlyFav || tp.favorito)
      .filter(
        (tp) =>
          !q ||
          tp.label.toLowerCase().includes(q) ||
          (tp.shortcut || "").toLowerCase().includes(q) ||
          tp.variants.some((v) => v.toLowerCase().includes(q)),
      )
      .sort((a, b) => Number(Boolean(b.favorito)) - Number(Boolean(a.favorito)));
  }, [templates, qrSearch, qrOnlyFav]);

  const renderPostDetailsContent = (onClosePanel?: () => void) => {
    if (!activeGroup || !activePostData) return null;
    const hasLiveImg = Boolean(activePostData.thumbnailUrl && !brokenThumbs[activePostData.thumbKey]);
    const hasLiveVideo = Boolean(
      activePostData.isVideo && activePostData.mediaUrl && !brokenVideos[activePostData.thumbKey],
    );
    const likesCount = activePostData.metrics?.likes;
    const commentsCount = activePostData.metrics?.comments;

    return (
      <div className="flex flex-col h-full bg-card">
        <div className="px-4 py-3.5 border-b border-[color:var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <PlatformIcon platform={activePostData.platform} className="size-4 shrink-0" />
            <h3 className="text-[15px] font-bold tracking-tight truncate">
              {tr("Detalles de la publicación", "Detalhes da publicação", "Post details")}
            </h3>
          </div>
          {onClosePanel && (
            <button
              type="button"
              onClick={onClosePanel}
              className="size-8 rounded-full grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)] shrink-0"
              aria-label={tr("Cerrar panel", "Fechar painel", "Close panel")}
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Preview visual real de la publicación (Imagen o Video R2/Meta) */}
          <div className="rounded-2xl overflow-hidden border border-[color:var(--border)] bg-[color:var(--panel-2)]">
            {hasLiveVideo ? (
              <div className="relative bg-black aspect-[4/5] max-h-[300px] w-full flex items-center justify-center">
                <video
                  src={activePostData.mediaUrl!}
                  poster={hasLiveImg ? activePostData.thumbnailUrl! : undefined}
                  controls
                  muted
                  playsInline
                  preload="metadata"
                  onError={() =>
                    setBrokenVideos((prev) => ({ ...prev, [activePostData.thumbKey]: true }))
                  }
                  className="w-full h-full object-contain bg-black"
                />
              </div>
            ) : hasLiveImg ? (
              <button
                type="button"
                onClick={() =>
                  openMediaLightbox({
                    url: activePostData.thumbnailUrl!,
                    tipo: "image",
                    nome: activePostData.caption?.slice(0, 80) || "Post",
                  })
                }
                className="group relative block w-full aspect-[4/3] max-h-[260px] overflow-hidden bg-muted"
                title={tr("Ampliar imagen", "Ampliar imagem", "Zoom image")}
              >
                <img
                  src={activePostData.thumbnailUrl!}
                  alt={activePostData.caption || "Post"}
                  onError={() =>
                    setBrokenThumbs((prev) => ({ ...prev, [activePostData.thumbKey]: true }))
                  }
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
                {activePostData.isVideo && (
                  <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-semibold">
                    <Play className="size-3 fill-current" />
                    {activePostData.format.toUpperCase()}
                  </span>
                )}
              </button>
            ) : (
              <div className="p-6 text-center space-y-2">
                <div className="mx-auto size-12 rounded-2xl grid place-items-center bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                  <PlatformIcon platform={activePostData.platform} className="size-6" />
                </div>
                <div className="text-xs font-semibold text-foreground capitalize">
                  {activePostData.platform} · {activePostData.format}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {tr(
                    "Sincroniza el historial en Contenido → Historial para archivar esta miniatura en la nube.",
                    "Sincronize o histórico em Conteúdo → Histórico para arquivar esta miniatura na nuvem.",
                    "Sync history in Content → History to archive this thumbnail in cloud storage.",
                  )}
                </p>
              </div>
            )}
          </div>

          {/* Tarjeta resumen estilo Embudo/Valor de Conversaciones */}
          <div className="rounded-2xl border border-[color:var(--border)] bg-[color:var(--panel-2)]/70 divide-y divide-[color:var(--border)]">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {tr("Canal y formato", "Canal e formato", "Channel & format")}
                </div>
                <div className="text-[13px] font-semibold capitalize text-foreground flex items-center gap-1.5 mt-0.5">
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: platformDotColor(activePostData.platform) }}
                  />
                  <span>{activePostData.platform}</span>
                  <span className="text-muted-foreground">·</span>
                  <span>{activePostData.format}</span>
                </div>
              </div>
              {activePostData.publishedAt && (
                <span className="text-[11px] text-muted-foreground shrink-0">
                  {new Date(activePostData.publishedAt).toLocaleDateString(localeCode)}
                </span>
              )}
            </div>

            {(likesCount != null || commentsCount != null) && (
              <div className="px-3.5 py-2.5 flex items-center gap-4 text-xs">
                {likesCount != null && (
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Heart className="size-3.5 text-rose-500" />
                    <span>{Number(likesCount).toLocaleString(localeCode)}</span>
                  </div>
                )}
                {commentsCount != null && (
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <MessageCircle className="size-3.5 text-[color:var(--brand)]" />
                    <span>{Number(commentsCount).toLocaleString(localeCode)}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Botón ancho menta estilo "Auditar Lead con IA" de Conversaciones */}
          {activeTargetComment && (
            <button
              type="button"
              disabled={aiLoadingId === activeGroup.rootId}
              onClick={() => void handleAiSuggest(activeGroup, activeTargetComment)}
              className="w-full py-2.5 px-3.5 rounded-xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] hover:brightness-95 transition text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Sparkles className={`size-4 ${aiLoadingId === activeGroup.rootId ? "animate-spin" : ""}`} />
              <span>
                {aiLoadingId === activeGroup.rootId
                  ? t("content.ai_generating", "Generando...")
                  : tr("Sugerir respuesta con IA", "Sugerir resposta com IA", "Suggest reply with AI")}
              </span>
            </button>
          )}

          {/* Selector de estado en 3 tarjetas (estilo Lead / Interno / Cliente) */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-foreground">
              {tr("Estado del hilo", "Status do tópico", "Thread status")}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={moderatingId === activeGroup.rootId || activeGroup.hasPending}
                onClick={() => void handleReopen(activeGroup)}
                className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                  activeGroup.hasPending
                    ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] font-bold"
                    : "border-[color:var(--border)] bg-[color:var(--panel-2)]/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                <MessageCircle className="size-4" />
                <span className="text-[11px] leading-tight">
                  {tr("Pendiente", "Pendente", "Pending")}
                </span>
              </button>
              <button
                type="button"
                disabled={moderatingId === activeGroup.rootId || !activeGroup.hasPending}
                onClick={() => void handleMarkAsRead(activeGroup)}
                className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                  activeGroup.isRead || (!activeGroup.hasPending && !activeGroup.isReported)
                    ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] font-bold"
                    : "border-[color:var(--border)] bg-[color:var(--panel-2)]/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                <CheckCircle2 className="size-4" />
                <span className="text-[11px] leading-tight">
                  {activeGroup.isRead
                    ? tr("Leído", "Lido", "Read")
                    : tr("Atendido", "Atendido", "Handled")}
                </span>
              </button>
              <button
                type="button"
                disabled={activeGroup.isReported}
                onClick={() => {
                  if (activeTargetComment && !activeTargetComment.is_own) {
                    setReportTarget(activeTargetComment);
                    setReportReason("Spam / Bot");
                    setReportHideMeta(true);
                  }
                }}
                className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                  activeGroup.isReported
                    ? "border-destructive bg-destructive/10 text-destructive font-bold"
                    : "border-[color:var(--border)] bg-[color:var(--panel-2)]/60 text-muted-foreground hover:text-destructive"
                }`}
              >
                <Flag className="size-4" />
                <span className="text-[11px] leading-tight">
                  {tr("Reportado", "Reportado", "Reported")}
                </span>
              </button>
            </div>
          </div>

          {/* Descripción de la publicación */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-foreground">
              {tr("Descripción", "Legenda", "Caption")}
            </div>
            <div className="rounded-xl border border-[color:var(--border)] p-3 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {activePostData.caption || t("content.no_post_caption", "Publicación sin descripción")}
            </div>
          </div>

          {/* Acciones rápidas del post */}
          <div className="space-y-2 pt-1">
            {activePostData.id && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPostFilter(postFilter === activePostData.id ? "all" : activePostData.id!);
                  setMobilePostModalOpen(false);
                }}
                className="w-full h-9 rounded-xl text-xs font-semibold"
              >
                <Filter className="size-3.5 mr-1.5" />
                {postFilter === activePostData.id
                  ? tr("Ver todas las publicaciones", "Ver todas as publicações", "Show all posts")
                  : t("content.filter_this_post", "Ver solo este post")}
              </Button>
            )}
            {activePostData.permalink && (
              <a
                href={activePostData.permalink}
                target="_blank"
                rel="noreferrer"
                className="w-full h-9 rounded-xl bg-[color:var(--brand)] text-primary-foreground hover:brightness-110 transition text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <span>{t("content.open_post", "Abrir post")}</span>
                <ExternalLink className="size-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="cc-inbox rounded-2xl border border-[color:var(--border)] bg-card shadow-sm overflow-hidden flex flex-col h-[calc(100vh-220px)] min-h-[600px] max-h-[860px]">
      {!isRealData && !loading && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 shrink-0">
          <Sparkles className="size-4 shrink-0" />
          <span className="font-semibold">{t("content.no_comments_badge", "Sin cuentas o comentarios")}:</span>
          <span className="truncate">
            {t("content.no_comments_desc", "Conecta tu cuenta de Instagram o Facebook en Conexiones para sincronizar publicaciones y comentarios reales.")}
          </span>
        </div>
      )}

      {/* 3-Panel Layout (List · Chat · Collapsible Post Details) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 1. LEFT PANEL: CONVERSATION LIST */}
        <aside
          data-inbox-list
          className={`${
            mobileShowThread ? "hidden lg:flex" : "flex"
          } w-full lg:w-[320px] xl:w-[350px] shrink-0 flex-col border-r border-[color:var(--border)] bg-card min-h-0`}
        >
          {/* Header + Filter Popover */}
          <div className="px-3.5 pt-3 pb-2.5 border-b border-[color:var(--border)] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[16px] font-bold tracking-tight truncate">
                  {tr("Comentarios", "Comentários", "Comments")}
                </h2>
                {counts.pending > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] shrink-0">
                    {counts.pending}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={`h-8 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition ${
                        postFilter !== "all"
                          ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                          : "border-[color:var(--border)] bg-card text-muted-foreground hover:bg-[color:var(--panel-2)]"
                      }`}
                      title={tr("Filtrar por publicación", "Filtrar por publicação", "Filter by post")}
                    >
                      <SlidersHorizontal className="size-3.5" />
                      <span className="hidden sm:inline">{tr("Post", "Post", "Post")}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-72 p-3 space-y-3 rounded-2xl">
                    <div className="text-xs font-bold text-foreground">
                      {tr("Filtrar por publicación", "Filtrar por publicação", "Filter by post")}
                    </div>
                    <select
                      value={postFilter}
                      onChange={(e) => {
                        setPostFilter(e.target.value);
                        setFilterPopoverOpen(false);
                      }}
                      className="w-full h-9 px-2.5 rounded-xl text-xs bg-[color:var(--panel-2)] border border-[color:var(--border)] text-foreground"
                    >
                      <option value="all">{t("content.all_posts_option", "Todas las publicaciones")}</option>
                      {postsList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.network.toUpperCase()} · {p.format}: {(p.caption || tr("Sin título", "Sem título", "Untitled")).slice(0, 34)}
                        </option>
                      ))}
                    </select>
                    {postFilter !== "all" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPostFilter("all");
                          setFilterPopoverOpen(false);
                        }}
                        className="w-full h-8 text-xs text-[color:var(--brand-text)]"
                      >
                        {tr("Limpiar filtro de publicación", "Limpar filtro de publicação", "Clear post filter")}
                      </Button>
                    )}
                  </PopoverContent>
                </Popover>

                <button
                  type="button"
                  onClick={() => setQuickDialogOpen(true)}
                  className="size-8 rounded-full border border-[color:var(--border)] grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)] hover:text-foreground"
                  title={tr("Respuestas rápidas", "Respostas rápidas", "Quick replies")}
                  aria-label={tr("Respuestas rápidas", "Respostas rápidas", "Quick replies")}
                >
                  <MessageSquareText className="size-4" />
                </button>
              </div>
            </div>

            {/* Search pill */}
            <div className="relative">
              <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("content.search_comments_ph", "Buscar usuario o texto...")}
                className="pl-8.5 h-9 rounded-full text-xs bg-[color:var(--panel-2)] border-transparent focus-visible:border-[color:var(--brand)]"
              />
            </div>

            {/* Channel filter pill bar (exact Conversaciones .cc-channel-filters!) */}
            <div className="cc-channel-filters">
              <button
                type="button"
                aria-pressed={platformFilter === "all"}
                onClick={() => setPlatformFilter("all")}
              >
                <MessageCircle className="size-4" />
                <span className="cc-channel-label">{t("content.platforms_all", "Todas")}</span>
                <span className="cc-channel-count">{platformCounts.all}</span>
              </button>
              <button
                type="button"
                data-channel="instagram"
                aria-pressed={platformFilter === "instagram"}
                onClick={() => setPlatformFilter("instagram")}
                title="Instagram"
              >
                <InstagramGlyph className="size-4" />
                <span className="cc-channel-label">Instagram</span>
                {platformCounts.instagram > 0 && (
                  <span className="cc-channel-count">{platformCounts.instagram}</span>
                )}
              </button>
              <button
                type="button"
                data-channel="facebook"
                aria-pressed={platformFilter === "facebook"}
                onClick={() => setPlatformFilter("facebook")}
                title="Facebook"
              >
                <FacebookGlyph className="size-4" />
                <span className="cc-channel-label">Facebook</span>
                {platformCounts.facebook > 0 && (
                  <span className="cc-channel-count">{platformCounts.facebook}</span>
                )}
              </button>
              {comments.some((c) => c.platform === "tiktok") && (
                <button
                  type="button"
                  aria-pressed={platformFilter === "tiktok"}
                  onClick={() => setPlatformFilter("tiktok")}
                  title="TikTok"
                >
                  <TikTokGlyph className="size-4" />
                  <span className="cc-channel-label">TikTok</span>
                </button>
              )}
              {comments.some((c) => c.platform === "youtube") && (
                <button
                  type="button"
                  aria-pressed={platformFilter === "youtube"}
                  onClick={() => setPlatformFilter("youtube")}
                  title="YouTube"
                >
                  <YouTubeGlyph className="size-4" />
                  <span className="cc-channel-label">YouTube</span>
                </button>
              )}
            </div>

            {/* Status filter tabs (horizontal scroll, zero wrapping/overlap) */}
            <div className="cc-quick-filters flex items-center gap-1 pb-0.5">
              {(
                [
                  { id: "pending", label: t("content.filter_pending", "Sin responder"), count: counts.pending },
                  { id: "all", label: t("content.filter_all", "Todos"), count: counts.all },
                  { id: "replied", label: t("content.filter_replied", "Respondidos"), count: counts.replied },
                  { id: "read", label: t("content.filter_read", "Leídos"), count: counts.read },
                  { id: "reported", label: t("content.filter_reported", "Reportados"), count: counts.reported },
                ] as const
              ).map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFilter(tab.id)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11.5px] font-semibold transition inline-flex items-center gap-1 ${
                      active
                        ? tab.id === "reported"
                          ? "bg-destructive text-destructive-foreground"
                          : "bg-[color:var(--brand)] text-primary-foreground"
                        : "bg-[color:var(--panel-2)] text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`text-[10px] tabular-nums ${active ? "opacity-90" : "opacity-75"}`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thread Rows */}
          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {loading ? (
              <div className="py-12 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                <Loader2 className="size-5 animate-spin text-[color:var(--brand)]" />
                <span>{t("content.loading_comments", "Cargando hilos de comentarios...")}</span>
              </div>
            ) : threadGroups.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-1.5">
                <CheckCircle2 className="size-8 text-[color:var(--brand)] mx-auto opacity-80" />
                <p className="text-xs font-semibold text-foreground">
                  {t("content.empty_comments_title", "No hay comentarios en esta vista")}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t("content.empty_comments_desc", "Prueba cambiando de pestaña o seleccionando otra publicación.")}
                </p>
              </div>
            ) : (
              threadGroups.map((group) => {
                const root = group.root;
                const latestNode = group.nodes[group.nodes.length - 1]?.comment || root;
                const isSelected = activeGroup?.rootId === group.rootId;
                const displayName = formatAuthorDisplay(root);
                const latestTime = latestNode.commented_at
                  ? new Date(latestNode.commented_at).toLocaleTimeString(localeCode, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "";
                const thumbKey = root.post_id || root.external_post_id || group.rootId;
                const hasMiniThumb = Boolean(root.postThumbnailUrl && !brokenThumbs[thumbKey]);

                return (
                  <button
                    key={group.rootId}
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => {
                      setSelectedRootId(group.rootId);
                      setMobileShowThread(true);
                    }}
                    className="cc-contact w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-2.5 transition"
                  >
                    <div className="relative size-10 shrink-0">
                      <div className="size-10 rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] grid place-items-center text-xs font-bold">
                        {getInitials(displayName)}
                      </div>
                      <span className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full bg-card grid place-items-center shadow-xs ring-1 ring-[color:var(--border)]">
                        <PlatformIcon platform={root.platform} className="size-2.5" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold truncate text-foreground">
                          {displayName}
                        </span>
                        <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                          {latestTime}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[12px] text-muted-foreground truncate">
                          {latestNode.is_own
                            ? `${latestNode.replyMode === "dm" ? "🔒 DM: " : "✓ "}${latestNode.text}`
                            : latestNode.text}
                        </p>
                        <div className="flex items-center gap-1 shrink-0">
                          {group.nodes.length > 1 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-[color:var(--panel-2)] text-[10px] font-bold text-muted-foreground tabular-nums">
                              {group.nodes.length}
                            </span>
                          )}
                          {group.hasPending ? (
                            <span className="size-2 rounded-full bg-amber-500 shrink-0" />
                          ) : group.isReported ? (
                            <Flag className="size-3 text-destructive shrink-0" />
                          ) : (
                            <CheckCheck className="size-3.5 text-[color:var(--brand)] shrink-0" />
                          )}
                        </div>
                      </div>

                      {root.postCaption && (
                        <div className="flex items-center gap-1.5 mt-1 text-[10.5px] text-muted-foreground">
                          {hasMiniThumb ? (
                            <img
                              src={root.postThumbnailUrl!}
                              alt=""
                              onError={() => setBrokenThumbs((prev) => ({ ...prev, [thumbKey]: true }))}
                              className="size-3.5 rounded object-cover shrink-0"
                            />
                          ) : (
                            <ImageIcon className="size-3 shrink-0 opacity-70" />
                          )}
                          <span className="truncate">{root.postCaption}</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* 2. CENTER PANEL: CONVERSATION THREAD (exact .cc-thread + chat-paper.svg!) */}
        <section
          className={`${
            mobileShowThread ? "flex" : "hidden lg:flex"
          } cc-thread flex-1 min-w-0 flex-col overflow-hidden`}
        >
          {!activeGroup || !activeRoot || !activeTargetComment ? (
            <div className="cc-empty flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
              <div className="cc-empty-icon">
                <MessageCircle />
                <Sparkles />
              </div>
              <div className="text-sm font-bold text-foreground">
                {tr("Selecciona un comentario", "Selecione um comentário", "Select a comment")}
              </div>
              <p className="text-xs text-muted-foreground max-w-xs">
                {tr(
                  "Elige un hilo de la lista izquierda para ver la publicación, el árbol de respuestas y responder en público o por DM privado.",
                  "Escolha um tópico na lista à esquerda para ver a publicação, o histórico e responder em público ou por DM privado.",
                  "Choose a thread on the left to inspect the post, view nested replies, and respond publicly or via private DM.",
                )}
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header (exact ChatThreadHeader style) */}
              <header className="cc-thread-head flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[color:var(--border)] bg-card shrink-0">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden size-9 rounded-full grid place-items-center hover:bg-[color:var(--panel-2)] shrink-0"
                    aria-label={tr("Volver", "Voltar", "Back")}
                  >
                    <ChevronLeft className="size-5" />
                  </button>

                  <div className="relative size-10 shrink-0">
                    <div className="size-10 rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] grid place-items-center text-xs font-bold">
                      {getInitials(formatAuthorDisplay(activeRoot))}
                    </div>
                    <span className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full bg-card grid place-items-center shadow-xs ring-1 ring-[color:var(--border)]">
                      <PlatformIcon platform={activeRoot.platform} className="size-2.5" />
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-[15px] truncate text-foreground">
                        {formatAuthorDisplay(activeRoot)}
                      </span>
                      {activeRoot.intent === "commercial" && (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                          {tr("Interés comercial", "Interesse comercial", "Buying intent")}
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-muted-foreground truncate capitalize">
                      {activeRoot.platform} · {activeRoot.postFormat || "Post"} · {activeNodes.length}{" "}
                      {activeNodes.length === 1
                        ? t("content.msg_singular", "comentario")
                        : t("content.msg_plural", "mensajes en hilo")}
                    </div>
                  </div>
                </div>

                {/* Header Right Actions (matches Finalizar + icons in Conversaciones!) */}
                <div className="cc-thread-tools flex items-center gap-1.5 shrink-0">
                  {activeGroup.hasPending ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={moderatingId === activeGroup.rootId}
                      onClick={() => void handleMarkAsRead(activeGroup)}
                      className="h-9 rounded-full px-3.5 bg-[color:var(--brand)] text-primary-foreground hover:brightness-110 text-xs font-semibold gap-1.5"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>{tr("Marcar leído", "Marcar lido", "Mark read")}</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={moderatingId === activeGroup.rootId}
                      onClick={() => void handleReopen(activeGroup)}
                      className="h-9 rounded-full px-3 text-xs font-semibold gap-1.5"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>{t("content.reopen_btn", "Reabrir")}</span>
                    </Button>
                  )}

                  {/* Toggle Post Details Panel (desktop) */}
                  <button
                    type="button"
                    onClick={() => setShowPostPanel((v) => !v)}
                    className={`hidden xl:grid size-9 rounded-full place-items-center border transition ${
                      showPostPanel
                        ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                        : "border-transparent text-muted-foreground hover:bg-[color:var(--panel-2)]"
                    }`}
                    title={tr("Mostrar/ocultar detalles de la publicación", "Mostrar/ocultar detalhes da publicação", "Toggle post details")}
                    aria-label={tr("Detalles de la publicación", "Detalhes da publicação", "Post details")}
                  >
                    <PanelRight className="size-4" />
                  </button>

                  {/* Open Post Details Dialog (mobile / tablet < xl) */}
                  <button
                    type="button"
                    onClick={() => setMobilePostModalOpen(true)}
                    className="xl:hidden h-9 px-3 rounded-full border border-[color:var(--border)] bg-card hover:bg-[color:var(--panel-2)] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ImageIcon className="size-3.5 text-[color:var(--brand)]" />
                    <span className="hidden sm:inline">{tr("Publicación", "Publicação", "Post")}</span>
                  </button>
                </div>
              </header>

              {/* Chat Timeline (exact .cc-timeline + .cc-message + .cc-bubble + .cc-quote) */}
              <div ref={timelineRef} className="cc-timeline flex-1 overflow-y-auto flex flex-col">
                {/* Date / Post Context Pill */}
                <div className="flex justify-center py-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (window.innerWidth >= 1280) setShowPostPanel(true);
                      else setMobilePostModalOpen(true);
                    }}
                    className="px-3 py-1 rounded-full bg-card/90 border border-[color:var(--border)] shadow-xs text-[11px] text-muted-foreground hover:text-foreground transition inline-flex items-center gap-1.5 max-w-[90%]"
                  >
                    <PlatformIcon platform={activeRoot.platform} className="size-3 shrink-0" />
                    <span className="truncate">
                      {activeRoot.postPublishedAt
                        ? `${new Date(activeRoot.postPublishedAt).toLocaleDateString(localeCode)} · `
                        : ""}
                      {activeRoot.postCaption
                        ? activeRoot.postCaption.slice(0, 64)
                        : tr("Ver publicación original", "Ver publicação original", "View original post")}
                    </span>
                  </button>
                </div>

                {/* Banner si está reportado */}
                {activeGroup.isReported && (() => {
                  const rep = activeNodes.find((n) => n.comment.reportMeta)?.comment.reportMeta;
                  if (!rep) return null;
                  return (
                    <div className="mx-auto max-w-lg w-full p-2.5 rounded-xl bg-destructive/10 border border-destructive/25 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-destructive">
                          {t("content.report_reason_label", "Motivo:")} {rep.reason}
                        </span>
                        {rep.hidden_in_meta && (
                          <span className="ml-1.5 text-[11px] text-muted-foreground">
                            · {t("content.hidden_in_meta_label", "Ocultado en Meta")}
                          </span>
                        )}
                      </div>
                      {activeRoot.permalink && (
                        <a
                          href={activeRoot.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-destructive text-destructive-foreground text-[11px] font-semibold"
                        >
                          <span>{t("content.open_post_moderate", "Abrir en app")}</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>
                  );
                })()}

                {/* Messages / Nested Comments rendered as Conversaciones chat bubbles */}
                {activeNodes.map(({ comment: node }) => {
                  const nodeKey = node.external_comment_id || node.id;
                  const isOwn = Boolean(node.is_own);
                  const isDm = isOwn && node.replyMode === "dm";
                  const isTargeted =
                    (activeTargetComment.external_comment_id || activeTargetComment.id) === nodeKey;
                  const parentNode = node.parent_external_id
                    ? activeNodesByKey.get(node.parent_external_id) || null
                    : null;
                  const timeStr = node.commented_at
                    ? new Date(node.commented_at).toLocaleTimeString(localeCode, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "";

                  return (
                    <div
                      key={nodeKey}
                      data-side={isOwn ? "out" : "in"}
                      className={`cc-message flex ${isOwn ? "justify-end" : "justify-start"}`}
                    >
                      <div className="cc-message-body min-w-0">
                        <div
                          className={`cc-bubble relative transition ${
                            isDm
                              ? "!bg-amber-50 dark:!bg-amber-950/50 border border-amber-300/70 dark:border-amber-700/60"
                              : ""
                          } ${isTargeted && !isOwn ? "ring-2 ring-[color:var(--brand)]/45" : ""}`}
                        >
                          {/* Quoted parent comment (exact .cc-quote from Conversaciones!) */}
                          {parentNode && (
                            <div className="cc-quote">
                              <strong className="block truncate text-[11.5px]">
                                {parentNode.is_own
                                  ? t("content.you_team", "Tú (Equipo)")
                                  : formatAuthorDisplay(parentNode)}
                              </strong>
                              <span className="block truncate text-[11.5px] opacity-85">
                                {parentNode.text}
                              </span>
                            </div>
                          )}

                          {/* Author / Origin line (matches "• PC" / "Admin (Tú)" in Conversaciones) */}
                          <div className="cc-author flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold mb-0.5">
                            <span
                              className="size-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: isOwn ? "var(--chat-action)" : platformDotColor(node.platform) }}
                            />
                            <span className="truncate">
                              {isOwn ? t("content.you_team", "Tú (Equipo)") : formatAuthorDisplay(node)}
                            </span>
                            {isOwn && (
                              <span
                                className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                                  isDm
                                    ? "bg-amber-200/80 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200"
                                    : "bg-[color:var(--brand)]/15 text-[color:var(--brand-text)]"
                                }`}
                              >
                                {isDm
                                  ? t("content.badge_dm_reply", "DM Privado")
                                  : t("content.badge_public_reply", "Público")}
                              </span>
                            )}
                            {node.isJustSent && (
                              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-[color:var(--brand)] text-primary-foreground">
                                {t("content.just_sent_badge", "Recién enviada")}
                              </span>
                            )}
                            {node.is_hidden && (
                              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">
                                {t("content.hidden_badge", "Oculto")}
                              </span>
                            )}
                          </div>

                          {/* Body text */}
                          <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {node.text}
                          </div>

                          {/* Footer: likes + time + checks */}
                          <div className="cc-time mt-1 flex items-center justify-end gap-2 text-[10.5px] text-muted-foreground">
                            {node.like_count ? (
                              <span className="inline-flex items-center gap-0.5">
                                <Heart className="size-3 text-rose-500" /> {node.like_count}
                              </span>
                            ) : null}
                            <span className="tabular-nums">{timeStr}</span>
                            {isOwn && <CheckCheck className="size-3.5 text-[color:var(--brand)]" />}
                          </div>
                        </div>
                      </div>

                      {/* Floating round action buttons (exact .cc-message-actions from Conversaciones!) */}
                      <div className="cc-message-actions">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTargetMap((prev) => ({ ...prev, [activeGroup.rootId]: nodeKey }));
                            setReplyModeMap((prev) => ({ ...prev, [activeGroup.rootId]: "public" }));
                            inputRef.current?.focus();
                          }}
                          title={t("content.reply_to_this", "Responder a este")}
                          aria-label={t("content.reply_to_this", "Responder a este")}
                        >
                          <Reply className="size-4" />
                        </button>
                        {!isOwn && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTargetMap((prev) => ({ ...prev, [activeGroup.rootId]: nodeKey }));
                              setReplyModeMap((prev) => ({ ...prev, [activeGroup.rootId]: "dm" }));
                              inputRef.current?.focus();
                            }}
                            title={t("content.mode_dm", "DM Privado")}
                            aria-label={t("content.mode_dm", "DM Privado")}
                          >
                            <Lock className="size-3.5" />
                          </button>
                        )}
                        {!isOwn && node.status !== "reported" && (
                          <button
                            type="button"
                            onClick={() => {
                              setReportTarget(node);
                              setReportReason("Spam / Bot");
                              setReportHideMeta(true);
                            }}
                            title={t("content.report_comment_title", "Reportar comentario")}
                            aria-label={t("content.report_comment_title", "Reportar comentario")}
                          >
                            <Flag className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Floating Composer (exact .cc-composer + .cc-shortcuts + .cc-compose-modes from Conversaciones!) */}
              <div className="cc-composer">
                {/* Slash command popover when typing "/" */}
                {slashMatches.length > 0 && (
                  <div className="absolute bottom-full left-2 right-2 mb-2 z-30 rounded-xl border border-[color:var(--border)] bg-card shadow-xl p-1.5 space-y-0.5 max-h-56 overflow-y-auto">
                    {slashMatches.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleInsertTemplate(activeGroup.rootId, tpl)}
                        className="w-full text-left flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[color:var(--panel-2)] text-xs"
                      >
                        <code className="text-[11px] bg-muted px-1.5 py-0.5 rounded font-mono shrink-0">
                          /{tpl.shortcut || tpl.label.toLowerCase().replace(/\s+/g, "").slice(0, 12)}
                        </code>
                        <span className="font-semibold shrink-0">
                          {tpl.mode === "random" ? "🎲" : "📌"} {tpl.label}
                        </span>
                        <span className="truncate text-muted-foreground">{tpl.variants[0]}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Row 1: cc-shortcuts (Respuestas Rápidas + ‹ Favorite chips ›) */}
                <div className="cc-shortcuts flex items-center gap-1.5 min-w-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setQuickDialogOpen(true)}
                    className="cc-shortcut-button h-8 shrink-0 rounded-full px-2.5 text-[12px]"
                  >
                    <MessageSquareText className="size-3.5 shrink-0" />
                    <span className="whitespace-nowrap">
                      {tr("Respuestas Rápidas", "Respostas Rápidas", "Quick Replies")}
                    </span>
                  </Button>

                  <button
                    type="button"
                    onClick={() => favoritesRef.current?.scrollBy({ left: -200, behavior: "smooth" })}
                    className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--border)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${
                      favoriteScroll.left ? "visible" : "invisible"
                    }`}
                    aria-label={tr("Ver anteriores", "Ver anteriores", "Scroll left")}
                    tabIndex={favoriteScroll.left ? 0 : -1}
                  >
                    <ChevronLeft className="size-4" />
                  </button>

                  <div
                    ref={favoritesRef}
                    className="min-w-0 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1"
                  >
                    {favoriteTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={sendingId === activeGroup.rootId}
                        onClick={() => handleInsertTemplate(activeGroup.rootId, tpl)}
                        title={
                          tpl.mode === "random"
                            ? `${t("content.template_random_tip", "Aleatoria entre variantes")} (${tpl.variants.length})`
                            : tpl.variants[0]
                        }
                        className="inline-flex items-center gap-1.5 shrink-0 max-w-[175px] px-3 py-1.5 rounded-full border border-[color:var(--border)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] text-[12px] font-medium hover:brightness-95 transition disabled:opacity-50"
                      >
                        <Send className="size-3 shrink-0 opacity-75" />
                        <span className="truncate">{tpl.label}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => favoritesRef.current?.scrollBy({ left: 200, behavior: "smooth" })}
                    className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--border)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${
                      favoriteScroll.right ? "visible" : "invisible"
                    }`}
                    aria-label={tr("Ver más", "Ver mais", "Scroll right")}
                    tabIndex={favoriteScroll.right ? 0 : -1}
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>

                {/* Row 2 & 3: Compose Form (exact Conversaciones reply / DM mode) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendReply(activeGroup, activeTargetComment);
                  }}
                  className={`cc-compose-form flex flex-col gap-1.5 relative p-1 ${
                    activeReplyMode === "dm"
                      ? "bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300/70 dark:border-amber-800/60"
                      : ""
                  }`}
                >
                  <div className="cc-compose-modes flex flex-wrap items-center justify-between gap-2 pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setReplyModeMap((prev) => ({ ...prev, [activeGroup.rootId]: "public" }))
                        }
                        className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors ${
                          activeReplyMode === "public"
                            ? "bg-background text-foreground shadow-xs border border-border"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {tr("Responder público", "Responder público", "Public reply")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReplyModeMap((prev) => ({ ...prev, [activeGroup.rootId]: "dm" }))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors ${
                          activeReplyMode === "dm"
                            ? "bg-amber-200/90 text-amber-950 dark:bg-amber-800/70 dark:text-amber-100 border border-amber-400/70"
                            : "text-muted-foreground hover:text-amber-700 dark:hover:text-amber-300"
                        }`}
                      >
                        <Lock className="size-3" />
                        <span>{t("content.mode_dm", "DM Privado")}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2 min-w-0 text-[11px] text-muted-foreground">
                      {activeLastTplNote && (
                        <span className="text-[color:var(--brand-text)] font-medium truncate hidden sm:inline">
                          {activeLastTplNote}
                        </span>
                      )}
                      <span className="truncate max-w-[240px]">
                        ↳{" "}
                        <strong className="text-foreground">
                          {activeTargetComment.is_own
                            ? t("content.you_team", "Tú (Equipo)")
                            : formatAuthorDisplay(activeTargetComment)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Input Row (Emoji + AI Sparkle + Textarea + Brand Circle Send!) */}
                  <div className="cc-compose-input flex gap-1.5 items-end w-full">
                    <EmojiPickerButton
                      onPick={(em) =>
                        setReplyTextMap((prev) => ({
                          ...prev,
                          [activeGroup.rootId]: (prev[activeGroup.rootId] || "") + em,
                        }))
                      }
                      disabled={sendingId === activeGroup.rootId}
                    />

                    <button
                      type="button"
                      disabled={aiLoadingId === activeGroup.rootId}
                      onClick={() => void handleAiSuggest(activeGroup, activeTargetComment)}
                      title={t("content.ai_suggest_btn", "Sugerir con IA")}
                      aria-label={t("content.ai_suggest_btn", "Sugerir con IA")}
                      className="size-9 shrink-0 rounded-full grid place-items-center text-[color:var(--brand-text)] hover:bg-[color:var(--brand-soft)] transition disabled:opacity-50"
                    >
                      <Sparkles className={`size-4 ${aiLoadingId === activeGroup.rootId ? "animate-spin" : ""}`} />
                    </button>

                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={activeReplyText}
                      onChange={(e) =>
                        setReplyTextMap((prev) => ({ ...prev, [activeGroup.rootId]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendReply(activeGroup, activeTargetComment);
                        }
                      }}
                      placeholder={
                        activeReplyMode === "dm"
                          ? tr(
                              "Escribe un DM privado… (/ para respuestas rápidas)",
                              "Escreva uma DM privada… (/ para respostas rápidas)",
                              "Write a private DM… (/ for quick replies)",
                            )
                          : tr(
                              "Escribe una respuesta… (/ para respuestas rápidas)",
                              "Escreva uma resposta… (/ para respostas rápidas)",
                              "Write a reply… (/ for quick replies)",
                            )
                      }
                      className="flex-1 min-w-0 resize-none bg-transparent px-2 py-2 text-[13.5px] leading-snug max-h-28 focus:outline-none placeholder:text-muted-foreground"
                    />

                    {activeReplyText.trim() && (
                      <button
                        type="button"
                        onClick={() => void handleCopyReply(activeReplyText)}
                        className="size-9 shrink-0 rounded-full grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)]"
                        title={t("content.copy_btn", "Copiar")}
                        aria-label={t("content.copy_btn", "Copiar")}
                      >
                        <Copy className="size-3.5" />
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={!activeReplyText.trim() || sendingId === activeGroup.rootId}
                      className="size-10 shrink-0 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition disabled:opacity-45 shadow-sm"
                      aria-label={
                        activeReplyMode === "dm"
                          ? t("content.send_dm_btn", "Enviar DM")
                          : t("content.send_reply_btn", "Responder")
                      }
                      title={
                        activeReplyMode === "dm"
                          ? t("content.send_dm_btn", "Enviar DM")
                          : t("content.send_reply_btn", "Responder")
                      }
                    >
                      {sendingId === activeGroup.rootId ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4" />
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </section>

        {/* 3. RIGHT PANEL: POST DETAILS (Collapsible, exact ChatDetailsSidebar style) */}
        {showPostPanel && activeGroup && activePostData && (
          <aside className="hidden xl:flex w-[320px] shrink-0 flex-col border-l border-[color:var(--border)] bg-card min-h-0">
            {renderPostDetailsContent(() => setShowPostPanel(false))}
          </aside>
        )}
      </div>

      {/* Modal de Detalles de la Publicación en pantallas < xl */}
      <Dialog open={mobilePostModalOpen} onOpenChange={setMobilePostModalOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden max-h-[88vh]">
          {renderPostDetailsContent(() => setMobilePostModalOpen(false))}
        </DialogContent>
      </Dialog>

      {/* Dialog de Respuestas Rápidas / Plantillas (estilo QuickRepliesDialog de Conversaciones + Crear/Editar Fija o Aleatoria) */}
      <Dialog
        open={quickDialogOpen}
        onOpenChange={(o) => {
          setQuickDialogOpen(o);
          if (!o) {
            setCreatingNewTpl(false);
            setEditingTpl(null);
          }
        }}
      >
        <DialogContent className="max-w-xl p-0 gap-0 overflow-hidden max-h-[86vh] flex flex-col">
          <DialogHeader className="px-5 pt-5 pb-3">
            <DialogTitle className="text-[17px]">
              {tr("Respuestas rápidas de comentarios", "Respostas rápidas de comentários", "Comment quick replies")}
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              {tr(
                "Haz clic para insertar, usa Enviar para publicar al instante, o marca ⭐ para fijar hasta 5 en la barra rápida.",
                "Clique para inserir, use Enviar para publicar na hora, ou marque ⭐ para fixar até 5 na barra rápida.",
                "Click to insert, use Send for 1-click reply, or star ⭐ up to 5 to pin in the quick bar.",
              )}
            </p>
          </DialogHeader>

          {/* Search + Favorites + Create New */}
          <div className="px-5 pb-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={qrSearch}
                onChange={(e) => setQrSearch(e.target.value)}
                placeholder={tr("Buscar por título o /atajo...", "Buscar por título ou /atalho...", "Search by title or /shortcut...")}
                className="pl-9 h-9 rounded-xl text-xs"
              />
            </div>
            <Button
              type="button"
              variant={qrOnlyFav ? "default" : "outline"}
              size="sm"
              className="h-9 rounded-xl gap-1.5 shrink-0 text-xs"
              onClick={() => setQrOnlyFav((v) => !v)}
            >
              <Star className={`size-3.5 ${qrOnlyFav ? "fill-current" : ""}`} />
              <span>{tr("Favoritas", "Favoritas", "Favorites")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-xl gap-1 shrink-0 text-xs bg-[color:var(--brand)] text-primary-foreground hover:brightness-110"
              onClick={startCreateTemplate}
            >
              <Plus className="size-3.5" />
              <span>{tr("Nueva", "Nova", "New")}</span>
            </Button>
          </div>

          {/* Inline Create / Edit Form */}
          {(creatingNewTpl || editingTpl) && (
            <div className="mx-5 mb-3 p-3.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--panel-2)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">
                  {editingTpl
                    ? tr("Editar plantilla", "Editar modelo", "Edit template")
                    : tr("Nueva plantilla rápida", "Novo modelo rápido", "New quick template")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCreatingNewTpl(false);
                    setEditingTpl(null);
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  {t("content.cancel_btn", "Cancelar")}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  value={tplDraftLabel}
                  onChange={(e) => setTplDraftLabel(e.target.value)}
                  placeholder={t("content.tpl_label_ph", "Nombre del botón")}
                  className="h-8 text-xs bg-background"
                />
                <Input
                  value={tplDraftShortcut}
                  onChange={(e) => setTplDraftShortcut(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""))}
                  placeholder={tr("Atajo (ej. precios)", "Atalho (ex. precos)", "Shortcut (e.g. prices)")}
                  className="h-8 text-xs font-mono bg-background"
                />
                <select
                  value={tplDraftMode}
                  onChange={(e) => setTplDraftMode(e.target.value === "fixed" ? "fixed" : "random")}
                  className="h-8 px-2 rounded-md text-xs bg-background border border-input"
                >
                  <option value="random">{t("content.tpl_mode_random", "🎲 Aleatoria (Anti-Spam)")}</option>
                  <option value="fixed">{t("content.tpl_mode_fixed", "📌 Fija (1 texto)")}</option>
                </select>
              </div>
              <Textarea
                rows={tplDraftMode === "random" ? 3 : 2}
                value={tplDraftVariants}
                onChange={(e) => setTplDraftVariants(e.target.value)}
                placeholder={
                  tplDraftMode === "random"
                    ? t("content.tpl_variants_ph", "Escribe una variante por línea...")
                    : t("content.tpl_fixed_ph", "Escribe el texto fijo...")
                }
                className="text-xs bg-background"
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingTemplates}
                  onClick={() => void handleSubmitTemplateForm()}
                  className="h-8 rounded-lg text-xs bg-[color:var(--brand)] text-primary-foreground"
                >
                  {savingTemplates ? t("content.saving_btn", "Guardando...") : t("content.save_btn", "Guardar")}
                </Button>
              </div>
            </div>
          )}

          {/* Templates list */}
          <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-1.5">
            {dialogTemplates.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                {tr("No se encontró ninguna plantilla.", "Nenhum modelo encontrado.", "No templates found.")}
              </div>
            ) : (
              dialogTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--panel-2)]/70 hover:bg-card transition"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (activeGroup) handleInsertTemplate(activeGroup.rootId, tpl);
                    }}
                    className="flex-1 min-w-0 text-left space-y-0.5"
                    title={tr("Insertar en el campo de respuesta", "Inserir no campo de resposta", "Insert into reply box")}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {tpl.shortcut && (
                        <code className="text-[10.5px] px-1.5 py-0.2 rounded bg-muted font-mono">
                          /{tpl.shortcut}
                        </code>
                      )}
                      <span className="text-[13px] font-semibold truncate text-foreground">
                        {tpl.mode === "random" ? "🎲" : "📌"} {tpl.label}
                      </span>
                      {tpl.mode === "random" && tpl.variants.length > 1 && (
                        <span className="text-[10.5px] text-muted-foreground">
                          ({tpl.variants.length} {tr("variantes", "variantes", "variants")})
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-muted-foreground truncate">{tpl.variants[0]}</p>
                  </button>

                  <button
                    type="button"
                    disabled={savingTemplates}
                    onClick={() => void handleToggleFavoriteTemplate(tpl)}
                    className={`p-1.5 rounded-lg hover:bg-muted transition ${
                      tpl.favorito ? "text-amber-500" : "text-muted-foreground"
                    }`}
                    title={
                      tpl.favorito
                        ? tr("Quitar de la barra rápida", "Remover da barra rápida", "Unpin from quick bar")
                        : tr("Fijar en la barra rápida", "Fixar na barra rápida", "Pin to quick bar")
                    }
                  >
                    <Star className={`size-4 ${tpl.favorito ? "fill-current" : ""}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => startEditTemplate(tpl)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                    title={t("content.edit_btn", "Editar")}
                  >
                    <Pencil className="size-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={savingTemplates}
                    onClick={() => void handleDeleteTemplate(tpl)}
                    className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10"
                    title={tr("Eliminar", "Excluir", "Delete")}
                  >
                    <Trash2 className="size-3.5" />
                  </button>

                  {activeGroup && activeTargetComment && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendingId === activeGroup.rootId}
                      onClick={() => void handleSendTemplateNow(activeGroup, activeTargetComment, tpl)}
                      className="h-8 rounded-full px-3 text-xs bg-[color:var(--brand)] text-primary-foreground hover:brightness-110 shrink-0"
                    >
                      <Send className="size-3 mr-1" />
                      {tr("Enviar", "Enviar", "Send")}
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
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
            <div className="p-2.5 rounded-xl bg-muted/40 border border-[color:var(--border)] text-xs space-y-1">
              <div className="font-bold">{formatAuthorDisplay(reportTarget)}</div>
              <div className="text-muted-foreground">"{reportTarget.text}"</div>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold">{t("content.report_reason_label", "Motivo:")}</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full h-9 px-2.5 rounded-xl text-xs bg-background border border-[color:var(--border)]"
            >
              <option value="Spam / Bot">Spam / Bot</option>
              <option value="Lenguaje ofensivo o acoso">
                {tr("Lenguaje ofensivo o acoso", "Linguagem ofensiva ou assédio", "Offensive language or harassment")}
              </option>
              <option value="Estafa / Phishing">
                {tr("Estafa / Phishing", "Golpe / Phishing", "Scam / Phishing")}
              </option>
              <option value="Contenido inapropiado">
                {tr("Contenido inapropiado", "Conteúdo inapropriado", "Inappropriate content")}
              </option>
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
