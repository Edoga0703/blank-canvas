import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ExternalLink,
  Facebook,
  Heart,
  ImageIcon,
  Instagram,
  Loader2,
  MessageCircle,
  RefreshCw,
  Reply,
  Search,
  Send,
  Eye,
  Bookmark,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listMetaChannels } from "@/lib/meta.functions";
import { getLocaleCode, getSavedLanguage, useLanguage } from "@/lib/i18n/context";
import {
  getMetaContentPost,
  getMetaPostInsights,
  listMetaContent,
  listMetaPostComments,
  publishMetaContent,
  replyMetaComment,
  syncMetaNow,
} from "@/lib/meta-content.functions";

type MetaChannel = {
  instanceName: string;
  displayName: string | null;
  canal: "instagram" | "messenger";
  pageId: string | null;
  status: string;
};

type MetaComment = {
  id?: string;
  message?: string;
  text?: string;
  created_time?: string;
  timestamp?: string;
  username?: string;
  like_count?: number;
  from?: { name?: string; username?: string };
  replies?: { data?: MetaComment[] };
  comments?: { data?: MetaComment[] };
};

type MetaPost = {
  id?: string;
  message?: string;
  caption?: string;
  created_time?: string;
  timestamp?: string;
  permalink_url?: string;
  permalink?: string;
  media_url?: string;
  thumbnail_url?: string;
  media_type?: string;
  media_product_type?: string;
  like_count?: number;
  comments_count?: number;
  reactions?: { summary?: { total_count?: number } };
  comments?: { data?: MetaComment[]; summary?: { total_count?: number } };
  attachments?: {
    data?: Array<{ media?: { image?: { src?: string } }; url?: string; type?: string }>;
  };
  children?: {
    data?: MetaPost[];
  };
};

type Props = {
  requestedChannel?: string;
  requestedPost?: string;
  onRouteSelection?: (channel: string, post?: string) => void;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function postText(post: MetaPost, fallback: string) {
  return String(post.message ?? post.caption ?? fallback);
}

function isVideoPost(post: MetaPost) {
  const mediaType = String(post.media_type ?? "").toUpperCase();
  const productType = String(post.media_product_type ?? "").toUpperCase();
  return mediaType === "VIDEO" || productType === "REELS";
}

function postPreview(post: MetaPost) {
  if (isVideoPost(post)) {
    return post.thumbnail_url ?? post.media_url ?? null;
  }
  return (
    post.media_url ?? post.thumbnail_url ?? post.attachments?.data?.[0]?.media?.image?.src ?? null
  );
}

function postImage(post: MetaPost) {
  return postPreview(post);
}

function PostMedia({ post }: { post: MetaPost }) {
  const { tr } = useLanguage();
  if (isVideoPost(post) && post.media_url) {
    return (
      <video
        controls
        playsInline
        preload="metadata"
        poster={post.thumbnail_url}
        className="max-h-[430px] w-full rounded-lg border bg-black object-contain"
      >
        <source src={post.media_url} type="video/mp4" />
        {tr("Tu navegador no puede reproducir este video.", "Seu navegador não consegue reproduzir este vídeo.", "Your browser cannot play this video.")}
      </video>
    );
  }
  const source = postPreview(post);
  if (!source) {
    return (
      <div className="grid h-64 place-items-center rounded-lg border bg-muted/40">
        <ImageIcon className="size-10 text-muted-foreground" />
      </div>
    );
  }
  return (
    <img
      src={source}
      alt={tr("Multimedia de la publicación", "Mídia da publicação", "Post media")}
      className="max-h-[430px] w-full rounded-lg border object-contain"
    />
  );
}

function postComments(post: MetaPost) {
  return Array.isArray(post.comments?.data) ? post.comments.data : [];
}

function commentsCount(post: MetaPost) {
  return post.comments_count ?? post.comments?.summary?.total_count ?? postComments(post).length;
}

function reactionsCount(post: MetaPost) {
  return post.like_count ?? post.reactions?.summary?.total_count ?? 0;
}

function commentText(comment: MetaComment, fallback: string) {
  return String(comment.message ?? comment.text ?? fallback);
}

function commentAuthor(comment: MetaComment, fallback: string) {
  return String(comment.from?.name ?? comment.from?.username ?? comment.username ?? fallback);
}

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(getLocaleCode(getSavedLanguage()));
}

export function MetaContentCenter({ requestedChannel, requestedPost, onRouteSelection }: Props) {
  const { tr } = useLanguage();
  const loadChannels = useServerFn(listMetaChannels);
  const loadContent = useServerFn(listMetaContent);
  const loadPost = useServerFn(getMetaContentPost);
  const loadComments = useServerFn(listMetaPostComments);
  const replyComment = useServerFn(replyMetaComment);
  const publish = useServerFn(publishMetaContent);
  const runSync = useServerFn(syncMetaNow);
  const loadPostInsights = useServerFn(getMetaPostInsights);

  const [channels, setChannels] = useState<MetaChannel[]>([]);
  const [selected, setSelected] = useState("");
  const [posts, setPosts] = useState<MetaPost[]>([]);
  const [openedPost, setOpenedPost] = useState<MetaPost | null>(null);
  const [openedComments, setOpenedComments] = useState<MetaComment[]>([]);
  const [insights, setInsights] = useState<Array<{ name: string; title: string; value: number }>>([]);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const handledRequest = useRef("");
  const contentReqRef = useRef(0);
  const commentsReqRef = useRef(0);
  const insightsReqRef = useRef(0);

  const fallbackOpError = tr("No se pudo completar la operación.", "Não foi possível concluir a operação.", "Could not complete the operation.");
  const fallbackNoPostText = tr("Publicación sin texto", "Publicação sem texto", "Post without caption");
  const fallbackNoCommentText = tr("Comentario sin texto", "Comentário sem texto", "Comment without text");
  const fallbackContact = tr("Contacto", "Contato", "Contact");

  const activeChannel = useMemo(
    () => channels.find((channel) => channel.instanceName === selected) ?? null,
    [channels, selected],
  );

  const filteredPosts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return posts;
    return posts.filter((post) => postText(post, fallbackNoPostText).toLowerCase().includes(query));
  }, [posts, search, fallbackNoPostText]);

  const refreshChannels = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadChannels();
      const next = (result?.channels ?? []) as MetaChannel[];
      setChannels(next);
      setSelected((current) => {
        if (requestedChannel && next.some((item) => item.instanceName === requestedChannel))
          return requestedChannel;
        if (current && next.some((item) => item.instanceName === current)) return current;
        return next[0]?.instanceName ?? "";
      });
    } catch (error) {
      toast.error(errorMessage(error, fallbackOpError));
    } finally {
      setLoading(false);
    }
  }, [loadChannels, fallbackOpError]);

  // Sincroniza canal se a rota ou requestedChannel mudar externamente
  useEffect(() => {
    if (requestedChannel && channels.some((item) => item.instanceName === requestedChannel)) {
      setSelected((current) => (current !== requestedChannel ? requestedChannel : current));
    }
  }, [requestedChannel, channels]);

  const refreshContent = useCallback(
    async (instanceName: string) => {
      if (!instanceName) return;
      const reqId = ++contentReqRef.current;
      setContentLoading(true);
      try {
        const result = await loadContent({ data: { instanceName } });
        if (reqId !== contentReqRef.current) return;
        setPosts(Array.isArray(result?.posts) ? (result.posts as MetaPost[]) : []);
      } catch (error) {
        if (reqId !== contentReqRef.current) return;
        setPosts([]);
        toast.error(errorMessage(error, fallbackOpError));
      } finally {
        if (reqId === contentReqRef.current) setContentLoading(false);
      }
    },
    [loadContent, fallbackOpError],
  );

  const refreshOpenedComments = useCallback(
    async (instanceName: string, post: MetaPost) => {
      const postId = String(post.id ?? "");
      if (!instanceName || !postId) return;
      const reqId = ++commentsReqRef.current;
      setCommentsLoading(true);
      try {
        const result = await loadComments({ data: { instanceName, postId } });
        if (reqId !== commentsReqRef.current) return;
        setOpenedComments(
          Array.isArray(result?.comments) ? (result.comments as MetaComment[]) : postComments(post),
        );
      } catch (error) {
        if (reqId !== commentsReqRef.current) return;
        setOpenedComments(postComments(post));
        toast.error(errorMessage(error, fallbackOpError));
      } finally {
        if (reqId === commentsReqRef.current) setCommentsLoading(false);
      }
    },
    [loadComments, fallbackOpError],
  );

  const refreshInsights = useCallback(
    async (instanceName: string, post: MetaPost) => {
      const postId = String(post.id ?? "");
      if (!instanceName || !postId) return;
      const reqId = ++insightsReqRef.current;
      setInsightsLoading(true);
      try {
        const res = await loadPostInsights({
          data: {
            instanceName,
            postId,
            mediaProductType: post.media_product_type,
          },
        });
        if (reqId !== insightsReqRef.current) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const formatted = rows
          .map((item: any) => {
            const name = String(item?.name ?? item?.title ?? "");
            const title = item?.title || item?.description || name;
            const value = Number(item?.values?.[0]?.value ?? item?.value ?? 0);
            return { name, title, value };
          })
          .filter((item: any) => !Number.isNaN(item.value));
        setInsights(formatted);
      } catch {
        if (reqId === insightsReqRef.current) setInsights([]);
      } finally {
        if (reqId === insightsReqRef.current) setInsightsLoading(false);
      }
    },
    [loadPostInsights],
  );

  const openPost = useCallback(
    (post: MetaPost, updateRoute = true) => {
      setOpenedPost(post);
      setOpenedComments(postComments(post));
      setInsights([]);
      if (selected) {
        void refreshOpenedComments(selected, post);
        void refreshInsights(selected, post);
      }
      if (updateRoute && selected && post.id) onRouteSelection?.(selected, String(post.id));
    },
    [onRouteSelection, refreshOpenedComments, refreshInsights, selected],
  );

  useEffect(() => {
    void refreshChannels();
  }, [refreshChannels]);

  useEffect(() => {
    if (!selected) return;
    handledRequest.current = "";
    void refreshContent(selected);
  }, [selected, refreshContent]);

  useEffect(() => {
    if (!requestedPost || !selected || contentLoading) return;
    const requestKey = `${selected}:${requestedPost}`;
    if (handledRequest.current === requestKey) return;
    handledRequest.current = requestKey;
    const local = posts.find((post) => String(post.id) === requestedPost);
    if (local) {
      openPost(local, false);
      return;
    }
    let cancelled = false;
    void loadPost({ data: { instanceName: selected, postId: requestedPost } })
      .then((result) => {
        if (!cancelled && result?.post) openPost(result.post as MetaPost, false);
      })
      .catch((error) => {
        if (!cancelled) toast.error(errorMessage(error, fallbackOpError));
      });
    return () => {
      cancelled = true;
    };
  }, [contentLoading, fallbackOpError, loadPost, openPost, posts, requestedPost, selected]);

  async function handleReply(commentId: string) {
    const text = replyDrafts[commentId]?.trim();
    if (!selected || !openedPost || !text) return;
    setReplyingId(commentId);
    try {
      await replyComment({ data: { instanceName: selected, commentId, message: text } });
      setReplyDrafts((current) => ({ ...current, [commentId]: "" }));
      toast.success(
        tr(
          "Respuesta publicada en el comentario.",
          "Resposta publicada no comentário.",
          "Reply published to comment.",
        ),
      );
      await refreshOpenedComments(selected, openedPost);
      await refreshContent(selected);
    } catch (error) {
      toast.error(errorMessage(error, fallbackOpError));
    } finally {
      setReplyingId(null);
    }
  }

  async function handlePublish() {
    if (!selected || (!message.trim() && !link.trim() && !photoUrl.trim())) {
      toast.error(
        tr(
          "Ingresa texto, enlace o imagen para publicar.",
          "Informe texto, link ou imagem para publicar.",
          "Enter text, a link, or an image to publish.",
        ),
      );
      return;
    }
    setPublishing(true);
    try {
      await publish({
        data: {
          instanceName: selected,
          message: message.trim() || undefined,
          link: link.trim() || undefined,
          photoUrl: photoUrl.trim() || undefined,
        },
      });
      setMessage("");
      setLink("");
      setPhotoUrl("");
      toast.success(tr("Contenido publicado.", "Conteúdo publicado.", "Content published."));
      await refreshContent(selected);
    } catch (error) {
      toast.error(errorMessage(error, fallbackOpError));
    } finally {
      setPublishing(false);
    }
  }

  async function handleSync() {
    if (!selected) return;
    setSyncing(true);
    try {
      const response = await runSync({ data: { instanceName: selected, full: false } });
      const result = response?.result;
      toast.success(
        tr(
          `Actualizado: ${result?.comments ?? 0} comentarios y ${result?.messages ?? 0} mensajes conciliados.`,
          `Atualizado: ${result?.comments ?? 0} comentários e ${result?.messages ?? 0} mensagens reconciliados.`,
          `Updated: ${result?.comments ?? 0} comments and ${result?.messages ?? 0} messages reconciled.`,
        ),
      );
      await refreshContent(selected);
    } catch (error) {
      toast.error(errorMessage(error, fallbackOpError));
    } finally {
      setSyncing(false);
    }
  }

  if (loading) return <Loader2 className="mx-auto my-16 size-7 animate-spin" />;

  if (!channels.length) {
    return (
      <Card>
        <CardContent className="py-14 text-center">
          <ImageIcon className="mx-auto size-10 text-muted-foreground" />
          <p className="mt-4 font-semibold">{tr("Ningún canal de Meta conectado", "Nenhum canal Meta conectado", "No Meta channel connected")}</p>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
            {tr(
              "Conecta una Página de Facebook o una cuenta profesional de Instagram en Conexión para ver publicaciones, comentarios, menciones y reacciones.",
              "Conecte uma Página do Facebook ou uma conta profissional do Instagram em Conexão para visualizar publicações, comentários, menções e reações.",
              "Connect a Facebook Page or Instagram professional account in Connections to view posts, comments, mentions, and reactions.",
            )}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="grid gap-3 pt-6 lg:grid-cols-[minmax(240px,1fr)_minmax(260px,1fr)_auto] lg:items-end">
          <div className="space-y-1.5">
            <Label>{tr("Canal", "Canal", "Channel")}</Label>
            <div className="mt-1 flex flex-wrap gap-2">
              {channels.map((channel) => {
                const isSelected = channel.instanceName === selected;
                const isInsta = channel.canal === "instagram";
                return (
                  <button
                    key={channel.instanceName}
                    type="button"
                    onClick={() => {
                      if (channel.instanceName === selected) return;
                      setOpenedPost(null);
                      setOpenedComments([]);
                      setSelected(channel.instanceName);
                      onRouteSelection?.(channel.instanceName);
                    }}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-all ${
                      isSelected
                        ? isInsta
                          ? "border-pink-500 bg-pink-50 text-pink-700 shadow-xs dark:bg-pink-950/40 dark:text-pink-300"
                          : "border-blue-600 bg-blue-50 text-blue-700 shadow-xs dark:bg-blue-950/40 dark:text-blue-300"
                        : "border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    }`}
                  >
                    {isInsta ? (
                      <Instagram className={`size-4 ${isSelected ? "text-pink-600" : ""}`} />
                    ) : (
                      <Facebook className={`size-4 ${isSelected ? "text-blue-600" : ""}`} />
                    )}
                    <span>{channel.displayName || channel.instanceName}</span>
                    <Badge variant={isSelected ? "default" : "outline"} className="text-[10px] px-1 py-0">
                      {isInsta ? "Instagram" : "Facebook"}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <Label htmlFor="content-search">{tr("Buscar publicación", "Buscar publicação", "Search post")}</Label>
            <div className="relative mt-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="content-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9"
                placeholder={tr("Texto de la publicación", "Texto da publicação", "Post text")}
              />
            </div>
          </div>
          <Button
            variant="outline"
            disabled={syncing || contentLoading}
            onClick={() => void handleSync()}
          >
            <RefreshCw className={`mr-2 size-4 ${syncing ? "animate-spin" : ""}`} />
            {tr("Sincronizar", "Sincronizar", "Sync")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{tr("Nueva publicación", "Nova publicação", "New post")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <Label htmlFor="content-message">{tr("Texto o pie de foto", "Texto ou legenda", "Text or caption")}</Label>
            <Textarea
              id="content-message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={tr("Escribe el contenido", "Escreva o conteúdo", "Write your content")}
              className="mt-1 min-h-24"
            />
          </div>
          <div>
            <Label htmlFor="content-link">{tr("Enlace opcional", "Link opcional", "Optional link")}</Label>
            <Input
              id="content-link"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="https://..."
            />
          </div>
          <div>
            <Label htmlFor="content-photo">{tr("URL pública de la imagen", "URL pública da imagem", "Public image URL")}</Label>
            <Input
              id="content-photo"
              value={photoUrl}
              onChange={(event) => setPhotoUrl(event.target.value)}
              placeholder={tr("https://.../imagen.jpg", "https://.../imagem.jpg", "https://.../image.jpg")}
            />
          </div>
          <div className="lg:col-span-2 flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {activeChannel?.canal === "instagram"
                ? tr("Instagram requiere una imagen pública para publicar desde esta pantalla.", "O Instagram exige uma imagem pública para publicar por esta tela.", "Instagram requires a public image URL to publish from this screen.")
                : tr("Texto, enlace y foto se envían mediante la API oficial de Meta.", "Texto, link e foto são enviados pela API oficial da Meta.", "Text, link, and photo are sent via the official Meta API.")}
            </p>
            <Button disabled={publishing || (!message.trim() && !link.trim() && !photoUrl.trim())} onClick={() => void handlePublish()}>
              {publishing ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <Send className="mr-2 size-4" />
              )}
              {tr("Publicar", "Publicar", "Publish")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{tr("Publicaciones", "Publicações", "Posts")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr("Abre una publicación para leer la conversación completa y responder comentarios.", "Abra uma publicação para ler a conversa completa e responder comentários.", "Open a post to view the full thread and reply to comments.")}
          </p>
        </div>
        {activeChannel && (
          <Badge variant={activeChannel.status === "connected" ? "default" : "secondary"}>
            {activeChannel.canal === "instagram" ? (
              <Instagram className="mr-1 size-3" />
            ) : (
              <Facebook className="mr-1 size-3" />
            )}
            {activeChannel.status === "connected"
              ? tr("Conectado", "Conectado", "Connected")
              : activeChannel.status === "disconnected"
                ? tr("Desconectado", "Desconectado", "Disconnected")
                : activeChannel.status}
          </Badge>
        )}
      </div>

      {contentLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i} className="animate-pulse overflow-hidden">
              <div className="h-48 w-full bg-muted/60" />
              <CardContent className="space-y-3 pt-4">
                <div className="h-4 w-3/4 rounded bg-muted/60" />
                <div className="h-4 w-1/2 rounded bg-muted/60" />
                <div className="h-8 w-full rounded bg-muted/60" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center text-sm text-muted-foreground">
            {tr("No se encontraron publicaciones para este canal.", "Nenhuma publicação encontrada para este canal.", "No posts found for this channel.")}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredPosts.map((post) => {
            const image = postImage(post);
            const created = post.created_time ?? post.timestamp;
            return (
              <Card
                key={String(post.id)}
                className="cursor-pointer overflow-hidden transition-shadow hover:shadow-md"
                role="button"
                tabIndex={0}
                onClick={() => openPost(post)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") openPost(post);
                }}
              >
                {image ? (
                  <div className="relative h-48 w-full overflow-hidden bg-black/5">
                    <img
                      src={image}
                      alt={tr("Multimedia de la publicación", "Mídia da publicação", "Post media")}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    {isVideoPost(post) && (
                      <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white shadow">
                        {post.media_product_type === "REELS" ? "Reel" : tr("Video", "Vídeo", "Video")}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="grid h-48 place-items-center bg-muted/40">
                    <ImageIcon className="size-8 text-muted-foreground" />
                  </div>
                )}
                <CardContent className="space-y-3 pt-4">
                  <p className="line-clamp-3 min-h-[3.75rem] text-sm">{postText(post, fallbackNoPostText)}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="size-3.5" />
                      {commentsCount(post)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart className="size-3.5" />
                      {reactionsCount(post)}
                    </span>
                    {created && <span className="ml-auto">{formatDate(created)}</span>}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={(event) => {
                      event.stopPropagation();
                      openPost(post);
                    }}
                  >
                    {tr("Abrir comentarios", "Abrir comentários", "Open comments")}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(openedPost)}
        onOpenChange={(open) => {
          if (!open) {
            setOpenedPost(null);
            setOpenedComments([]);
            setInsights([]);
            if (selected) onRouteSelection?.(selected);
          }
        }}
      >
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
          {openedPost && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {activeChannel?.canal === "instagram" ? (
                    <Instagram className="size-5" />
                  ) : (
                    <Facebook className="size-5" />
                  )}
                  {tr("Publicación y comentarios", "Publicação e comentários", "Post and comments")}
                </DialogTitle>
                <DialogDescription>
                  {formatDate(openedPost.created_time ?? openedPost.timestamp)}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <div className="space-y-3">
                  <PostMedia post={openedPost} />
                  <p className="whitespace-pre-wrap text-sm">{postText(openedPost, fallbackNoPostText)}</p>
                  <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="size-4" />
                      {reactionsCount(openedPost)} {tr("reacciones", "reações", "reactions")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="size-4" />
                      {commentsCount(openedPost)} {tr("comentarios", "comentários", "comments")}
                    </span>
                  </div>

                  {/* Insights e Estatísticas detalhadas */}
                  <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {tr("Estadísticas de la publicación", "Estatísticas da publicação", "Post statistics")}
                      </span>
                      {insightsLoading && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="rounded-md border bg-background/60 p-2">
                        <span className="text-[10.5px] text-muted-foreground block">{tr("Me gusta", "Curtidas", "Likes")}</span>
                        <span className="text-sm font-semibold">{reactionsCount(openedPost)}</span>
                      </div>
                      <div className="rounded-md border bg-background/60 p-2">
                        <span className="text-[10.5px] text-muted-foreground block">{tr("Comentarios", "Comentários", "Comments")}</span>
                        <span className="text-sm font-semibold">{commentsCount(openedPost)}</span>
                      </div>
                      {insights.map((stat, idx) => (
                        <div key={idx} className="rounded-md border bg-background/60 p-2">
                          <span className="text-[10.5px] text-muted-foreground block truncate" title={stat.title}>
                            {stat.name === "views" ? tr("Vistas", "Visualizações", "Views") :
                             stat.name === "reach" ? tr("Alcance", "Alcance", "Reach") :
                             stat.name === "saved" ? tr("Guardados", "Salvos", "Saved") :
                             stat.name === "shares" ? tr("Compartidos", "Compartilhados", "Shares") :
                             stat.name === "total_interactions" ? tr("Interacciones", "Interações", "Interactions") :
                             stat.name === "ig_reels_avg_watch_time" ? tr("Tiempo promedio (s)", "Tempo médio (s)", "Avg watch time (s)") :
                             stat.name === "ig_reels_video_view_total_time" ? tr("Tiempo total (ms)", "Tempo total (ms)", "Total view time (ms)") :
                             stat.title}
                          </span>
                          <span className="text-sm font-semibold">{stat.value.toLocaleString(getLocaleCode(getSavedLanguage()))}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {(openedPost.permalink ?? openedPost.permalink_url) && (
                    <a
                      href={String(openedPost.permalink ?? openedPost.permalink_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                    >
                      {tr("Abrir en la red social", "Abrir na rede social", "Open on social network")} <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-semibold">{tr("Comentarios", "Comentários", "Comments")}</h3>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={commentsLoading}
                      onClick={() => void refreshOpenedComments(selected, openedPost)}
                    >
                      <RefreshCw className={`size-4 ${commentsLoading ? "animate-spin" : ""}`} />
                    </Button>
                  </div>
                  {commentsLoading && openedComments.length === 0 ? (
                    <Loader2 className="mx-auto my-12 size-6 animate-spin" />
                  ) : openedComments.length === 0 ? (
                    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                      {tr("Esta publicación aún no tiene comentarios.", "Esta publicação ainda não tem comentários.", "This post has no comments yet.")}
                    </div>
                  ) : (
                    <div className="max-h-[580px] space-y-3 overflow-y-auto pr-1">
                      {openedComments.map((comment) => {
                        const commentId = String(comment.id ?? "");
                        const replies = Array.isArray(comment.replies?.data)
                          ? comment.replies.data
                          : Array.isArray(comment.comments?.data)
                            ? comment.comments.data
                            : [];
                        return (
                          <div key={commentId} className="rounded-lg border p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold">{commentAuthor(comment, fallbackContact)}</p>
                                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                                  {commentText(comment, fallbackNoCommentText)}
                                </p>
                              </div>
                              {typeof comment.like_count === "number" && (
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                  <Heart className="size-3" />
                                  {comment.like_count}
                                </span>
                              )}
                            </div>
                            {replies.length > 0 && (
                              <div className="ml-4 mt-3 space-y-2 border-l pl-3">
                                {replies.map((reply) => (
                                  <div
                                    key={String(reply.id)}
                                    className="rounded-md bg-muted/40 p-2 text-xs"
                                  >
                                    <p className="font-semibold">{commentAuthor(reply, fallbackContact)}</p>
                                    <p className="mt-1 text-muted-foreground">
                                      {commentText(reply, fallbackNoCommentText)}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="mt-3 flex gap-2">
                              <Input
                                value={replyDrafts[commentId] ?? ""}
                                onChange={(event) =>
                                  setReplyDrafts((current) => ({
                                    ...current,
                                    [commentId]: event.target.value,
                                  }))
                                }
                                placeholder={tr("Responder comentario", "Responder comentário", "Reply to comment")}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" && !event.shiftKey) {
                                    event.preventDefault();
                                    void handleReply(commentId);
                                  }
                                }}
                              />
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label={tr("Responder comentario", "Responder comentário", "Reply to comment")}
                                title={tr("Responder", "Responder", "Reply")}
                                disabled={
                                  !replyDrafts[commentId]?.trim() || replyingId === commentId
                                }
                                onClick={() => void handleReply(commentId)}
                              >
                                {replyingId === commentId ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <Reply className="size-4" />
                                )}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
