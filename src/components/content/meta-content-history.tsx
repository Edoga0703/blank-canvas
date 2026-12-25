import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, Archive, CheckCircle2, CircleSlash, ExternalLink, Film, Grid3x3, HardDrive, ImageIcon, Inbox, Layers, LayoutList, Loader2, PlayCircle, RefreshCw, Stethoscope, UserPlus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  getMetaProfileGrowth,
  getMetaOperationalHealth,
  getStoredMetaPost,
  archivePendingMetaMedia,
  listMetaSocialAccounts,
  reconcileMetaAssets,
  listStoredMetaPosts,
  runMetaChannelDiagnostics,
  syncMetaContentHistory,
} from "@/lib/meta-history.functions";
import { replyMetaComment } from "@/lib/meta-content.functions";
import {
  replySocialComment,
  syncPostComments,
  createLeadFromComment,
} from "@/lib/telegram-comments.functions";
import { MetaSocialIntelligence } from "@/components/content/meta-social-intelligence";
import { getLocaleCode, getSavedLanguage, useLanguage } from "@/lib/i18n/context";

type Account = { id: string; network: string; username: string | null; display_name: string | null; status: string; last_synced_at: string | null; last_error: string | null; instance_name: string | null };
type Metrics = Partial<Record<"likes" | "comments" | "shares" | "saves" | "reach" | "impressions" | "views" | "total_interactions" | "replies" | "avg_watch_time_ms" | "total_watch_time_ms", number | null>>;
type Post = {
  id: string; social_account_id: string | null; network: string; external_post_id?: string | null; format: string; caption: string | null; permalink: string | null;
  media_url: string | null; thumbnail_url: string | null; archived_media_url: string | null; archived_thumbnail_url: string | null;
  published_at: string | null; metrics_latest: Metrics;
};

const FORMAT_LABEL: Record<string, string> = { photo: "Foto", video: "Vídeo", reel: "Reel", story: "Story", carousel: "Carrossel", text: "Texto", link: "Link", other: "Outro" };
const METRIC_LABEL: Record<string, string> = { likes: "Curtidas", comments: "Comentários", shares: "Compart.", saves: "Salvos", reach: "Alcance", impressions: "Impressões", views: "Visualizações", total_interactions: "Interações", replies: "Respostas", avg_watch_time_ms: "Tempo médio (s)", total_watch_time_ms: "Tempo total (min)" };
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString(getLocaleCode(getSavedLanguage())));
const accountLabel = (a: Account) => {
  const net = a.network === "instagram" ? "Instagram" : a.network === "telegram" ? "Telegram" : a.network === "youtube" ? "YouTube" : a.network === "tiktok" ? "TikTok" : "Facebook";
  const user = a.username ? (a.network === "instagram" || a.network === "telegram" ? `@${a.username}` : a.username) : a.display_name ?? "canal";
  return `${net} · ${user}`;
};
const engagement = (m: Metrics) => (m.total_interactions ?? (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0));

function isVideo(p: Post) { return p.format === "video" || p.format === "reel" || /\.mp4|video/i.test(p.media_url ?? ""); }

function PostMedia({ post, controls = false }: { post: Post; controls?: boolean }) {
  const [failed, setFailed] = useState(false);
  const thumb = post.archived_thumbnail_url ?? post.thumbnail_url ?? (isVideo(post) ? null : post.archived_media_url ?? post.media_url);
  const src = post.archived_media_url ?? post.media_url;

  // Reprodutor oficial embutido para YouTube (Fase 2)
  if (controls && post.network === "youtube" && post.external_post_id) {
    return (
      <iframe
        src={`https://www.youtube.com/embed/${encodeURIComponent(post.external_post_id)}?rel=0`}
        title={post.caption || "YouTube Video"}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="h-full w-full rounded-md border-0 bg-black"
      />
    );
  }

  // Reprodutor oficial embutido para TikTok (Fase 2)
  if (controls && post.network === "tiktok" && post.external_post_id) {
    return (
      <iframe
        src={`https://www.tiktok.com/embed/v2/${encodeURIComponent(post.external_post_id)}`}
        title={post.caption || "TikTok Video"}
        allow="encrypted-media"
        className="h-full w-full rounded-md border-0 bg-black"
      />
    );
  }

  if (controls && isVideo(post) && src && !failed) {
    return <video src={src} poster={thumb ?? undefined} controls playsInline className="h-full w-full rounded-md bg-muted object-contain" onError={() => setFailed(true)} />;
  }
  if (thumb && !failed) return <img src={thumb} alt={post.caption?.slice(0, 80) ?? "Publicação"} loading="lazy" className="h-full w-full object-cover" onError={() => setFailed(true)} />;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted text-xs text-muted-foreground">
      <ImageIcon className="h-6 w-6" />
      {failed ? "Mídia expirada no provedor" : "Sem prévia"}
    </div>
  );
}

function FormatIcon({ format }: { format: string }) {
  if (format === "reel" || format === "video") return <Film className="h-3.5 w-3.5" />;
  if (format === "carousel") return <Layers className="h-3.5 w-3.5" />;
  if (format === "story") return <PlayCircle className="h-3.5 w-3.5" />;
  return <ImageIcon className="h-3.5 w-3.5" />;
}

export function MetaContentHistory() {
  const { tr } = useLanguage();
  const listAccounts = useServerFn(listMetaSocialAccounts);
  const reconcileAssets = useServerFn(reconcileMetaAssets);
  const listPosts = useServerFn(listStoredMetaPosts);
  const sync = useServerFn(syncMetaContentHistory);
  const growth = useServerFn(getMetaProfileGrowth);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [analyticsPosts, setAnalyticsPosts] = useState<Post[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<any[] | null>(null);
  const [view, setView] = useState<"grid" | "table">("grid");
  const [network, setNetwork] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [format, setFormat] = useState("all");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [profile, setProfile] = useState<any[]>([]);
  const [open, setOpen] = useState<Post | null>(null);

  const reconciledRef = useRef(false);
  const loadReqRef = useRef(0);
  const load = useCallback(async () => {
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const analysisEnd = until ? new Date(`${until}T23:59:59`) : new Date();
      const analysisStart = since ? new Date(`${since}T00:00:00`) : new Date(analysisEnd.getTime() - 30 * 86400_000);
      const span = Math.max(analysisEnd.getTime() - analysisStart.getTime(), 86400_000);
      const previousStart = new Date(analysisStart.getTime() - span).toISOString().slice(0, 10);
      const [a, p, analysis, g] = await Promise.all([
        listAccounts(),
        listPosts({ data: { network: network === "all" ? undefined : network, accountId: accountId === "all" ? undefined : accountId, format: format === "all" ? undefined : format, since: since || undefined, until: until || undefined, limit: 100, offset: 0 } }),
        listPosts({ data: { network: network === "all" ? undefined : network, accountId: accountId === "all" ? undefined : accountId, format: format === "all" ? undefined : format, since: previousStart, until: until || analysisEnd.toISOString().slice(0, 10), limit: 100, offset: 0 } }),
        growth({ data: { accountId: accountId === "all" ? undefined : accountId } }),
      ]);
      if (reqId !== loadReqRef.current) return;
      let accs = a.accounts as Account[];
      if (!a.error && accs.length === 0 && !reconciledRef.current) {
        reconciledRef.current = true;
        const rec = await reconcileAssets().catch(() => null);
        if (reqId !== loadReqRef.current) return;
        for (const w of rec?.warnings ?? []) toast.warning(w);
        if (rec?.ok && rec.count) accs = (await listAccounts()).accounts as Account[];
        if (reqId !== loadReqRef.current) return;
      }
      setAccounts(accs);
      setPosts(p.posts as Post[]);
      setTotalCount(p.totalCount ?? (p.posts?.length || 0));
      setHasMore(Boolean(p.hasMore));
      setNextOffset(p.nextOffset ?? (p.posts?.length || 0));
      setAnalyticsPosts(analysis.posts as Post[]);
      setProfile(g.profile);
      setError(a.error ?? p.error ?? analysis.error ?? g.error ?? null);
    } catch (e) {
      if (reqId !== loadReqRef.current) return;
      setError(e instanceof Error ? e.message : tr("Error al cargar el historial.", "Falha ao carregar histórico.", "Failed to load history."));
    } finally {
      if (reqId === loadReqRef.current) setLoading(false);
    }
  }, [listAccounts, reconcileAssets, listPosts, growth, network, accountId, format, since, until, tr]);

  const loadMorePosts = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const p = await listPosts({
        data: {
          network: network === "all" ? undefined : network,
          accountId: accountId === "all" ? undefined : accountId,
          format: format === "all" ? undefined : format,
          since: since || undefined,
          until: until || undefined,
          limit: 100,
          offset: nextOffset,
        },
      });
      const newPosts = p.posts as Post[];
      setPosts((prev) => [...prev, ...newPosts]);
      setHasMore(Boolean(p.hasMore));
      setNextOffset(p.nextOffset ?? (nextOffset + newPosts.length));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error al cargar más publicaciones.", "Falha ao carregar mais publicações.", "Failed to load more posts."));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => { void load(); }, [load]);

  async function runSync(full: boolean) {
    setSyncing(true);
    try {
      const r = await sync({ data: { accountId: accountId === "all" ? undefined : accountId, full } });
      for (const w of r.warnings ?? []) toast.warning(w);
      if (!r.ok) { toast.error(r.error ?? tr("Error en la sincronización.", "Falha na sincronização.", "Sync failed.")); return; }
      setSummary(r.results);
      const bad = r.results.filter((x: any) => x.status !== "ok").length;
      if (bad) toast.warning(tr(`Sincronización finalizada con ${bad} cuenta(s) parcial(es). Revisa el resumen.`, `Sincronização concluída com ${bad} conta(s) parcial(is). Veja o resumo.`, `Sync finished with ${bad} partial account(s). Check the summary.`));
      else toast.success(tr("Historial sincronizado.", "Histórico sincronizado.", "History synced."));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error en la sincronización.", "Falha na sincronização.", "Sync failed."));
    } finally {
      setSyncing(false);
    }
  }

  // Comparação de períodos (últimos N dias vs N anteriores) a partir do filtro de datas ou 30 dias.
  const comparison = useMemo(() => {
    const sum = (list: Post[], k: keyof Metrics) =>
      list.reduce((acc, p) => acc + (Number(p.metrics_latest?.[k]) || 0), 0);

    const end = until ? new Date(`${until}T23:59:59`) : new Date();
    const start = since ? new Date(since) : new Date(end.getTime() - 30 * 86400_000);
    const span = end.getTime() - start.getTime();
    const prevStart = new Date(start.getTime() - span);
    const inRange = (p: Post, a: Date, b: Date) =>
      p.published_at && new Date(p.published_at) >= a && new Date(p.published_at) <= b;

    let cur = analyticsPosts.filter((p) => inRange(p, start, end));
    let prev = analyticsPosts.filter((p) => inRange(p, prevStart, new Date(start.getTime() - 1)));
    let fallbackAll = false;

    if (!since && !until && cur.length === 0 && analyticsPosts.length > 0) {
      cur = analyticsPosts;
      prev = [];
      fallbackAll = true;
    }

    return {
      fallbackAll,
      items: (["reach", "views", "total_interactions"] as (keyof Metrics)[])
        .map((k) => ({ k, cur: sum(cur, k), prev: sum(prev, k) }))
        .concat([{ k: "posts" as any, cur: cur.length, prev: prev.length }]),
    };
  }, [analyticsPosts, since, until]);

  const ranking = useMemo(() => [...posts].filter((p) => p.format !== "story").sort((a, b) => engagement(b.metrics_latest ?? {}) - engagement(a.metrics_latest ?? {})).slice(0, 5), [posts]);
  const growthSeries = useMemo(() => profile.map((r) => ({ date: r.snapshot_date, followers: r.followers, reach: r.reach })), [profile]);

  const filteredAccounts = accounts.filter((a) => network === "all" || a.network === network);

  const formatLabelMap: Record<string, string> = {
    photo: tr("Foto", "Foto", "Photo"),
    video: tr("Video", "Vídeo", "Video"),
    reel: "Reel",
    story: "Story",
    carousel: tr("Carrusel", "Carrossel", "Carousel"),
    text: tr("Texto", "Texto", "Text"),
    link: tr("Enlace", "Link", "Link"),
    other: tr("Otro", "Outro", "Other"),
  };
  const metricLabelMap: Record<string, string> = {
    likes: tr("Me gusta", "Curtidas", "Likes"),
    comments: tr("Comentarios", "Comentários", "Comments"),
    shares: tr("Compartidos", "Compart.", "Shares"),
    saves: tr("Guardados", "Salvos", "Saves"),
    reach: tr("Alcance", "Alcance", "Reach"),
    impressions: tr("Impresiones", "Impressões", "Impressions"),
    views: tr("Visualizaciones", "Visualizações", "Views"),
    total_interactions: tr("Interacciones", "Interações", "Interactions"),
    replies: tr("Respuestas", "Respostas", "Replies"),
    avg_watch_time_ms: tr("Tiempo promedio (s)", "Tempo médio (s)", "Avg. watch time (s)"),
    total_watch_time_ms: tr("Tiempo total (min)", "Tempo total (min)", "Total watch time (min)"),
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div className="space-y-1"><span className="text-xs text-muted-foreground">{tr("Red", "Rede", "Network")}</span>
            <Select value={network} onValueChange={(v) => { setNetwork(v); setAccountId("all"); }}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("Todas", "Todas", "All")}</SelectItem>
                <SelectItem value="telegram">Telegram</SelectItem>
                <SelectItem value="instagram">Instagram</SelectItem>
                <SelectItem value="facebook">Facebook</SelectItem>
                <SelectItem value="youtube">YouTube</SelectItem>
                <SelectItem value="tiktok">TikTok</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><span className="text-xs text-muted-foreground">{tr("Cuenta", "Conta", "Account")}</span>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{tr("Todas las cuentas", "Todas as contas", "All accounts")}</SelectItem>{filteredAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{accountLabel(a)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><span className="text-xs text-muted-foreground">{tr("Formato", "Formato", "Format")}</span>
            <Select value={format} onValueChange={setFormat}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{tr("Todos", "Todos", "All")}</SelectItem>{Object.entries(formatLabelMap).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><span className="text-xs text-muted-foreground">{tr("Desde", "De", "From")}</span><Input type="date" value={since} onChange={(e) => setSince(e.target.value)} className="w-40" /></div>
          <div className="space-y-1"><span className="text-xs text-muted-foreground">{tr("Hasta", "Até", "To")}</span><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="w-40" /></div>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="icon" aria-label={tr("Galería", "Galeria", "Gallery")} onClick={() => setView("grid")} className={view === "grid" ? "bg-accent" : ""}><Grid3x3 className="h-4 w-4" /></Button>
            <Button variant="outline" size="icon" aria-label={tr("Tabla", "Tabela", "Table")} onClick={() => setView("table")} className={view === "table" ? "bg-accent" : ""}><LayoutList className="h-4 w-4" /></Button>
            <Button variant="outline" onClick={() => runSync(true)} disabled={syncing}>{tr("Completa", "Completa", "Full")}</Button>
            <Button onClick={() => runSync(false)} disabled={syncing}>{syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}{tr("Sincronizar historial", "Sincronizar histórico", "Sync history")}</Button>
          </div>
        </CardContent>
      </Card>

      {error && <Card className="border-destructive/40"><CardContent className="flex items-start gap-2 pt-6 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</CardContent></Card>}

      {summary && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">{tr("Resumen de sincronización", "Resumo da sincronização", "Sync summary")}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {summary.map((s: any) => {
              const acc = accounts.find((a) => a.id === s.accountId);
              return (
                <div key={s.accountId} className="rounded-md border p-3">
                  <div className="mb-1 flex items-center gap-2 font-medium">{acc ? accountLabel(acc) : s.network}<Badge variant={s.status === "ok" ? "secondary" : "destructive"}>{s.status}</Badge></div>
                  <div className="text-muted-foreground">{s.counts.posts} {tr("publicaciones importadas", "publicações importadas", "imported posts")} · {s.counts.comments} {tr("comentarios", "comentários", "comments")} · {s.counts.stories} stories · {s.counts.archived} {tr("archivos respaldados", "mídias arquivadas", "archived media")}</div>
                  <div className="text-muted-foreground">{tr("Métricas", "Métricas", "Metrics")}: {s.counts.snapshots_full ?? 0} {tr("snapshot(s) con datos del Graph", "snapshot(s) com dados do Graph", "snapshot(s) with Graph data")} ({s.counts.graph_metrics ?? 0} {tr("valores", "valores", "values")}) · {s.counts.snapshots_fallback ?? 0} {tr("básico(s) con me gusta/comentarios", "básico(s) com curtidas/comentários da publicação", "basic with post likes/comments")} ({s.counts.basic_metrics ?? 0} {tr("valores", "valores", "values")}){s.counts.db_errors ? ` · ${s.counts.db_errors} ${tr("error(es) de guardado", "erro(s) de gravação", "write error(s)")}` : ""}</div>
                  {s.stages.some((st: any) => st.stage === "posts" && !st.ok && st.kind === "permission_missing" && s.network === "facebook") && (
                    <div className="mt-1 text-destructive">{tr("Permiso faltante en Facebook: Meta exige pages_read_user_content o Page Public Content Access para leer las publicaciones de la Página.", "Permissão ausente no Facebook: a Meta exige pages_read_user_content ou Page Public Content Access para ler as publicações da Página.", "Missing Facebook permission: Meta requires pages_read_user_content or Page Public Content Access to read Page posts.")}</div>
                  )}
                  {(s.breakers ?? []).length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">{s.breakers.map((b: any, i: number) => <Badge key={i} variant="outline">Circuit breaker: {b.stage} [{b.kind}]</Badge>)}</div>
                  )}
                  <ul className="mt-2 space-y-0.5">
                    {s.stages.map((st: any, i: number) => (
                      <li key={i} className="flex items-start gap-1.5">
                        {st.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-primary" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 text-destructive" />}
                        <span><b>{st.stage}</b>{st.kind ? ` [${st.kind}]` : ""}{st.count !== undefined ? ` — ${st.count}` : ""}{st.message ? ` — ${st.message}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        {comparison.items.map((c) => {
          const delta = c.prev ? Math.round(((c.cur - c.prev) / c.prev) * 100) : null;
          return (
            <Card key={String(c.k)}><CardContent className="pt-5">
              <div className="text-xs text-muted-foreground flex items-center justify-between">
                <span>{c.k === ("posts" as any) ? tr("Publicaciones", "Publicações", "Posts") : (metricLabelMap[c.k as string] ?? METRIC_LABEL[c.k as string])}</span>
                {c.k !== ("posts" as any) && <span className="text-[10px] text-muted-foreground" title={tr("Métricas acumuladas hasta hoy de publicaciones del período (ciclo de vida)", "Métricas vitalícias acumuladas até hoje de posts publicados no período (ciclo de vida)", "Lifetime cumulative metrics to date for posts published in the period")}>{tr("Ciclo de vida", "Ciclo de vida", "Lifetime")}</span>}
              </div>
              <div className="text-2xl font-bold">{fmt(c.cur)}</div>
              <div className="text-xs text-muted-foreground">
                {comparison.fallbackAll
                  ? tr("Historial total", "Histórico total", "All-time history")
                  : `${tr("anterior", "anterior", "previous")}: ${fmt(c.prev)}${delta !== null ? ` (${delta >= 0 ? "+" : ""}${delta}%)` : ""}`}
              </div>
            </CardContent></Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">{tr("Crecimiento del perfil", "Crescimento do perfil", "Profile growth")}</CardTitle></CardHeader>
          <CardContent className="h-56">
            {growthSeries.length < 2 ? <p className="text-sm text-muted-foreground">{tr("Aún hay pocos registros diarios. El gráfico aparece después de dos sincronizaciones en días distintos.", "Ainda há poucos registros diários. O gráfico aparece após duas sincronizações em dias diferentes.", "Not enough daily snapshots yet. The chart appears after two syncs on different days.")}</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={growthSeries}><CartesianGrid strokeDasharray="3 3" className="stroke-border" /><XAxis dataKey="date" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Line type="monotone" dataKey="followers" name={tr("Seguidores", "Seguidores", "Followers")} stroke="hsl(var(--primary))" dot={false} /></LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">{tr("Ranking por interacciones", "Ranking por interações", "Top posts by engagement")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {ranking.length === 0 ? <p className="text-sm text-muted-foreground">{tr("Sin publicaciones con métricas.", "Sem publicações com métricas.", "No posts with metrics.")}</p> : ranking.map((p, i) => (
              <button key={p.id} type="button" onClick={() => setOpen(p)} className="flex w-full items-center gap-3 rounded-md p-1 text-left hover:bg-accent">
                <span className="w-4 text-sm font-bold text-muted-foreground">{i + 1}</span>
                <div className="h-10 w-10 overflow-hidden rounded"><PostMedia post={p} /></div>
                <span className="line-clamp-1 flex-1 text-sm">{p.caption || formatLabelMap[p.format] || FORMAT_LABEL[p.format]}</span>
                <span className="text-sm font-semibold">{fmt(engagement(p.metrics_latest ?? {}))}</span>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>

      <MetaSocialIntelligence posts={posts} />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tr("Cargando historial…", "Carregando histórico…", "Loading history…")}</div>
      ) : posts.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">{tr("Ninguna publicación almacenada con esos filtros. Haz clic en “Sincronizar historial” para importar desde Meta.", "Nenhuma publicação armazenada com esses filtros. Clique em “Sincronizar histórico” para importar da Meta.", "No stored posts match these filters. Click “Sync history” to import from Meta.")}</CardContent></Card>
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {posts.map((p) => (
            <button key={p.id} type="button" onClick={() => setOpen(p)} className="group overflow-hidden rounded-lg border bg-card text-left">
              <div className="relative aspect-square overflow-hidden">
                <PostMedia post={p} />
                <Badge className="absolute left-2 top-2 gap-1" variant="secondary"><FormatIcon format={p.format} />{formatLabelMap[p.format] || FORMAT_LABEL[p.format]}</Badge>
              </div>
              <div className="space-y-1 p-2 text-xs">
                <div className="line-clamp-1 text-muted-foreground">{p.published_at ? new Date(p.published_at).toLocaleDateString(getLocaleCode(getSavedLanguage())) : "—"} · {p.network === "instagram" ? "IG" : p.network === "telegram" ? "TG" : p.network === "tiktok" ? "TT" : p.network === "youtube" ? "YT" : "FB"}</div>
                <div className="flex gap-3"><span>❤ {fmt(p.metrics_latest?.likes)}</span><span>💬 {fmt(p.metrics_latest?.comments)}</span><span>👁 {fmt(p.metrics_latest?.views ?? p.metrics_latest?.reach)}</span></div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <Card><CardContent className="pt-4">
          <Table>
            <TableHeader><TableRow><TableHead>{tr("Publicación", "Publicação", "Post")}</TableHead><TableHead>{tr("Formato", "Formato", "Format")}</TableHead><TableHead>{tr("Fecha", "Data", "Date")}</TableHead>{(["likes", "comments", "shares", "saves", "reach", "views", "total_interactions"] as const).map((k) => <TableHead key={k} className="text-right">{metricLabelMap[k] ?? METRIC_LABEL[k]}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {posts.map((p) => (
                <TableRow key={p.id} className="cursor-pointer" onClick={() => setOpen(p)}>
                  <TableCell className="max-w-[260px]"><div className="flex items-center gap-2"><div className="h-9 w-9 shrink-0 overflow-hidden rounded"><PostMedia post={p} /></div><span className="line-clamp-1">{p.caption || "—"}</span></div></TableCell>
                  <TableCell>{formatLabelMap[p.format] || FORMAT_LABEL[p.format]}</TableCell>
                  <TableCell>{p.published_at ? new Date(p.published_at).toLocaleDateString(getLocaleCode(getSavedLanguage())) : "—"}</TableCell>
                  {(["likes", "comments", "shares", "saves", "reach", "views", "total_interactions"] as const).map((k) => <TableCell key={k} className="text-right">{fmt(p.metrics_latest?.[k])}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {hasMore && (
        <div className="flex justify-center pt-3">
          <Button variant="outline" onClick={loadMorePosts} disabled={loadingMore} className="gap-2">
            {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
            {tr("Cargar más publicaciones", "Carregar mais publicações", "Load more posts")} ({posts.length} {tr("de", "de", "of")} {totalCount})
          </Button>
        </div>
      )}

      <PostDetailDialog post={open} account={accounts.find((a) => a.id === open?.social_account_id) ?? null} onClose={() => setOpen(null)} />
    </div>
  );
}

function PostDetailDialog({ post, account, onClose }: { post: Post | null; account: Account | null; onClose: () => void }) {
  const { tr } = useLanguage();
  const getDetail = useServerFn(getStoredMetaPost);
  const reply = useServerFn(replySocialComment);
  const syncComments = useServerFn(syncPostComments);
  const createLead = useServerFn(createLeadFromComment);
  const [detail, setDetail] = useState<{
    snapshots: any[];
    media: any[];
    comments: any[];
    totalComments?: number;
    hasMoreComments?: boolean;
    nextCommentsOffset?: number;
  } | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);
  const [refreshingComments, setRefreshingComments] = useState(false);
  const [convertingLeadId, setConvertingLeadId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const fetchPostDetail = useCallback(async () => {
    if (!post) return;
    try {
      const d = await getDetail({ data: { postId: post.id, commentsLimit: 100, commentsOffset: 0 } });
      setDetail(d);
    } catch {
      setDetail({ snapshots: [], media: [], comments: [], totalComments: 0, hasMoreComments: false });
    }
  }, [post, getDetail]);

  useEffect(() => {
    if (!post) { setDetail(null); return; }
    let alive = true;
    getDetail({ data: { postId: post.id, commentsLimit: 100, commentsOffset: 0 } })
      .then((d: any) => { if (alive) setDetail(d); })
      .catch(() => alive && setDetail({ snapshots: [], media: [], comments: [], totalComments: 0, hasMoreComments: false }));
    return () => { alive = false; };
  }, [post, getDetail]);

  const loadMoreComments = async () => {
    if (!post || !detail?.hasMoreComments || loadingComments) return;
    setLoadingComments(true);
    try {
      const more: any = await getDetail({
        data: {
          postId: post.id,
          commentsLimit: 100,
          commentsOffset: detail.nextCommentsOffset ?? detail.comments.length,
        },
      });
      setDetail((prev) => prev ? ({
        ...prev,
        comments: [...prev.comments, ...(more.comments ?? [])],
        hasMoreComments: Boolean(more.hasMoreComments),
        nextCommentsOffset: more.nextCommentsOffset,
        totalComments: more.totalComments ?? prev.totalComments,
      }) : more);
    } catch (e) {
      toast.error(tr("Error al cargar más comentarios.", "Falha ao carregar mais comentários.", "Failed to load more comments."));
    } finally {
      setLoadingComments(false);
    }
  };

  const handleRefreshComments = async () => {
    if (!post || refreshingComments) return;
    setRefreshingComments(true);
    try {
      const res: any = await syncComments({ data: { postId: post.id } });
      toast.success(
        res?.count
          ? tr(`${res.count} comentarios sincronizados del canal.`, `${res.count} comentários sincronizados do canal!`, `${res.count} comments synced from channel!`)
          : tr("Comentarios actualizados.", "Comentários atualizados.", "Comments updated."),
      );
      await fetchPostDetail();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error al sincronizar comentarios.", "Falha ao sincronizar comentários.", "Failed to sync comments."));
    } finally {
      setRefreshingComments(false);
    }
  };

  const handleCreateLead = async (c: any) => {
    setConvertingLeadId(c.id);
    try {
      const res: any = await createLead({
        data: {
          commentId: c.external_comment_id || c.id,
          notes: `Convertido do ${post?.network || "canal"}: "${c.text.slice(0, 100)}"`,
        },
      });
      if (res?.leadCreated) {
        toast.success(
          tr(
            `Lead creado en el CRM con éxito (${c.author_name || c.author_username || "Social"}).`,
            `Lead criado no CRM com sucesso (${c.author_name || c.author_username || "Social"})!`,
            `Lead created in CRM (${c.author_name || c.author_username || "Social"})!`,
          ),
        );
      } else if (res?.alreadyExists) {
        toast.info(
          tr(
            "Este comentario ya tiene un Lead vinculado en el CRM.",
            "Este comentário já possui um Lead vinculado no CRM.",
            "This comment already has a linked Lead in the CRM.",
          ),
        );
      }
      setDetail((prev) => prev ? ({
        ...prev,
        comments: prev.comments.map((item) => (item.id === c.id ? { ...item, status: "lead_created" } : item)),
      }) : prev);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error al convertir comentario en Lead.", "Falha ao converter comentário em Lead.", "Failed to convert comment to Lead."));
    } finally {
      setConvertingLeadId(null);
    }
  };

  async function send() {
    if (!replyTo || !text.trim() || !post) return;
    setSending(true);
    try {
      await reply({
        data: {
          instanceName: account?.instance_name ?? undefined,
          commentId: replyTo,
          message: text.trim(),
          postId: post.id,
          network: post.network,
        },
      });
      toast.success(tr("Respuesta enviada con éxito.", "Resposta enviada com sucesso!", "Reply sent successfully!"));
      setText("");
      setReplyTo(null);
      await fetchPostDetail();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error al responder.", "Falha ao responder.", "Failed to reply."));
    } finally {
      setSending(false);
    }
  }

  const top = (detail?.comments ?? []).filter((c) => !c.parent_external_id);
  const repliesOf = (id: string) => (detail?.comments ?? []).filter((c) => c.parent_external_id === id);
  const series = (detail?.snapshots ?? []).map((s) => ({ date: s.collected_date, reach: s.reach, views: s.views, interactions: s.total_interactions ?? s.likes }));
  const last = detail?.snapshots?.[detail.snapshots.length - 1];

  const canReplyToAny = Boolean(account?.instance_name || post?.network === "telegram");

  return (
    <Dialog open={Boolean(post)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2">{post ? FORMAT_LABEL[post.format] : ""}{post?.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground"><ExternalLink className="h-4 w-4" /></a>}</DialogTitle></DialogHeader>
        {post && (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <div className="aspect-square overflow-hidden rounded-md border"><PostMedia post={post} controls /></div>
              {(detail?.media?.length ?? 0) > 1 && (
                <div>
                  <div className="mb-2 text-xs font-medium text-muted-foreground">Itens do carrossel ({detail?.media.length})</div>
                  <div className="grid grid-cols-3 gap-2">
                    {detail?.media.map((item: any) => {
                      const src = item.archived_url ?? item.media_url;
                      const video = /video|reel/i.test(String(item.media_type ?? ""));
                      return <div key={item.position} className="aspect-square overflow-hidden rounded-md border bg-muted">{src ? (video ? <video src={src} controls playsInline className="h-full w-full object-contain" /> : <img src={src} alt={`Mídia ${item.position + 1}`} loading="lazy" className="h-full w-full object-cover" />) : <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Sem mídia</div>}</div>;
                    })}
                  </div>
                </div>
              )}
              {post.caption && <p className="whitespace-pre-wrap text-sm">{post.caption}</p>}
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {Object.keys(METRIC_LABEL).map((k) => {
                  let v = (last?.[k] ?? post.metrics_latest?.[k as keyof Metrics]) as number | null | undefined;
                  if (k === "avg_watch_time_ms" && typeof v === "number") v = Math.round(v / 1000);
                  if (k === "total_watch_time_ms" && typeof v === "number") v = Math.round(v / 60000);
                  if (v === null || v === undefined) return null;
                  return <div key={k} className="rounded-md border p-2"><div className="text-[11px] text-muted-foreground">{METRIC_LABEL[k]}</div><div className="font-semibold">{fmt(v)}</div></div>;
                })}
              </div>
              {last?.unavailable && <p className="text-xs text-muted-foreground">Não fornecido pela Meta: {Object.entries(last.unavailable).map(([k, r]) => `${k} (${r})`).join(", ")}</p>}
              <div className="h-40">
                {series.length < 2 ? <p className="text-xs text-muted-foreground">A evolução aparece após coletas em dias diferentes.</p> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={series}><XAxis dataKey="date" fontSize={10} /><YAxis fontSize={10} /><Tooltip /><Line dataKey="reach" name="Alcance" stroke="hsl(var(--primary))" dot={false} /><Line dataKey="interactions" name="Interações" stroke="hsl(var(--muted-foreground))" dot={false} /></LineChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-sm font-semibold">
                    Comentários armazenados ({detail?.comments.length ?? 0}{detail?.totalComments ? ` de ${detail.totalComments}` : ""})
                  </h4>
                  {post.network === "telegram" && (
                    <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={handleRefreshComments} disabled={refreshingComments}>
                      <RefreshCw className={`h-3 w-3 ${refreshingComments ? "animate-spin" : ""}`} />
                      Sincronizar
                    </Button>
                  )}
                </div>
                {!detail ? <Loader2 className="h-4 w-4 animate-spin" /> : top.length === 0 ? <p className="text-xs text-muted-foreground">Sem comentários armazenados.</p> : (
                  <ul className="space-y-2">
                    {top.map((c) => (
                      <li key={c.id} className="rounded-md border p-2 text-sm">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>{c.author_username ? `@${c.author_username}` : c.author_name ?? "—"} · {c.commented_at ? new Date(c.commented_at).toLocaleString(getLocaleCode(getSavedLanguage())) : ""}{c.like_count ? ` · ❤ ${c.like_count}` : ""}{c.status === "hidden" ? " · oculto" : ""}</span>
                          {c.status === "lead_created" && <Badge variant="secondary" className="h-4 text-[10px] px-1 bg-primary/10 text-primary">Lead no CRM</Badge>}
                        </div>
                        <div className="mt-1">{c.text}</div>
                        {repliesOf(c.external_comment_id).map((r) => (
                          <div key={r.id} className="ml-4 mt-1 border-l pl-2 text-xs"><span className="text-muted-foreground">{r.is_own ? "Você" : r.author_username ? `@${r.author_username}` : r.author_name}:</span> {r.text}</div>
                        ))}
                        <div className="mt-2 flex items-center gap-2">
                          {canReplyToAny && (
                            <Button variant="link" size="sm" className="h-auto p-0 text-xs text-primary" onClick={() => setReplyTo(c.external_comment_id)}>
                              Responder
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 text-[11px] gap-1 px-2"
                            onClick={() => handleCreateLead(c)}
                            disabled={convertingLeadId === c.id || c.status === "lead_created"}
                          >
                            {convertingLeadId === c.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserPlus className="h-3 w-3" />}
                            {c.status === "lead_created" ? "Lead Vinculado" : "Criar Lead no CRM"}
                          </Button>
                        </div>
                        {replyTo === c.external_comment_id && (
                          <div className="mt-2 space-y-1">
                            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} placeholder="Escreva uma resposta oficial ao comentário..." />
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" onClick={() => { setReplyTo(null); setText(""); }}>Cancelar</Button>
                              <Button size="sm" onClick={send} disabled={sending || !text.trim()}>
                                {sending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                                Enviar
                              </Button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {detail?.hasMoreComments && (
                  <div className="pt-3 text-center">
                    <Button variant="outline" size="sm" onClick={loadMoreComments} disabled={loadingComments} className="gap-1.5 text-xs">
                      {loadingComments && <Loader2 className="h-3 w-3 animate-spin" />}
                      Carregar mais comentários ({detail.comments.length} de {detail.totalComments})
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Check = { key: string; label: string; status: "ok" | "warn" | "fail" | "skip"; detail: string; access?: string };

export function MetaDiagnosticsPanel() {
  const { tr } = useLanguage();
  const listAccounts = useServerFn(listMetaSocialAccounts);
  const diagnose = useServerFn(runMetaChannelDiagnostics);
  const reconcile = useServerFn(reconcileMetaAssets);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selected, setSelected] = useState("");
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [running, setRunning] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      let r = await listAccounts();
      if (!alive) return;
      if (!r.error && r.accounts.length === 0) {
        const rec = await reconcile().catch(() => null);
        if (!alive) return;
        for (const w of rec?.warnings ?? []) toast.warning(w);
        if (rec && !rec.ok && rec.error) toast.error(rec.error);
        r = await listAccounts();
        if (!alive) return;
      }
      setAccounts(r.accounts as Account[]);
      setLoadError(r.error);
      const first = (r.accounts as Account[]).find((a) => a.instance_name);
      if (first?.instance_name) setSelected(first.instance_name);
    })().catch((e) => {
      if (alive) setLoadError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      alive = false;
    };
  }, [listAccounts, reconcile]);

  async function run() {
    if (!selected) return;
    setRunning(true);
    try { setChecks((await diagnose({ data: { instanceName: selected } })).checks as Check[]); }
    catch (e) { toast.error(e instanceof Error ? e.message : tr("Error en el diagnóstico.", "Falha no diagnóstico.", "Diagnostics failed.")); }
    finally { setRunning(false); }
  }

  const icon = (s: Check["status"]) => s === "ok" ? <CheckCircle2 className="h-4 w-4 text-primary" /> : s === "warn" ? <AlertTriangle className="h-4 w-4 text-muted-foreground" /> : s === "fail" ? <XCircle className="h-4 w-4 text-destructive" /> : <CircleSlash className="h-4 w-4 text-muted-foreground" />;
  const accessLabel: Record<string, string> = { standard: "Standard Access", advanced_missing: "Falta Advanced Access", permission_missing: "Permissão ausente", endpoint_failure: "Falha do endpoint" };

  return (
    <div className="space-y-4">
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Stethoscope className="h-4 w-4" />Diagnóstico Meta (somente leitura)</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {loadError && <p className="text-sm text-destructive">{loadError}</p>}
        <div className="flex flex-wrap gap-2">
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger className="w-72"><SelectValue placeholder="Escolha um canal" /></SelectTrigger>
            <SelectContent>{accounts.filter((a) => a.instance_name).map((a) => <SelectItem key={a.id} value={a.instance_name!}>{accountLabel(a)}</SelectItem>)}</SelectContent>
          </Select>
          <Button onClick={run} disabled={!selected || running}>{running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Executar diagnóstico</Button>
        </div>
        {checks && (
          <ul className="divide-y rounded-md border">
            {checks.map((c) => (
              <li key={c.key} className="flex items-start gap-3 p-3 text-sm">
                <span className="mt-0.5">{icon(c.status)}</span>
                <div className="flex-1"><div className="font-medium">{c.label}</div><div className="break-words text-muted-foreground">{c.detail}</div></div>
                {c.access && <Badge variant="outline">{accessLabel[c.access] ?? c.access}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
    <MetaOperationsPanel />
    </div>
  );
}

function formatOperationalDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(getLocaleCode(getSavedLanguage()));
}

function MetaOperationsPanel() {
  const { tr } = useLanguage();
  const getHealth = useServerFn(getMetaOperationalHealth);
  const archiveMedia = useServerFn(archivePendingMetaMedia);
  const [health, setHealth] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setHealth(await getHealth()); }
    catch (e) { setError(e instanceof Error ? e.message : tr("Error al consultar la operación Meta.", "Falha ao consultar a operação Meta.", "Failed to load Meta operational health.")); }
    finally { setLoading(false); }
  }, [getHealth, tr]);

  useEffect(() => { void load(); }, [load]);

  async function runArchive() {
    setArchiving(true);
    try {
      const result = await archiveMedia();
      if (result.archived) toast.success(tr(`${result.archived} adjunto(s) archivado(s) en R2.`, `${result.archived} anexo(s) arquivado(s) no R2.`, `${result.archived} attachment(s) archived to R2.`));
      if (result.failed || result.skipped) toast.warning(tr(`${result.failed} error(es) y ${result.skipped} archivo(s) omitido(s).`, `${result.failed} falha(s) e ${result.skipped} arquivo(s) ignorado(s).`, `${result.failed} failed and ${result.skipped} skipped.`));
      if (!result.archived && !result.failed && !result.skipped) toast.info(tr("No hay adjuntos Meta pendientes.", "Não há anexos Meta pendentes.", "No pending Meta attachments."));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Error al archivar adjuntos.", "Falha ao arquivar anexos.", "Failed to archive attachments."));
    } finally {
      setArchiving(false);
    }
  }

  const statusTone = health?.status === "operational"
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : health?.status === "critical"
      ? "border-red-200 bg-red-50 text-red-800"
      : "border-amber-200 bg-amber-50 text-amber-800";
  const statusLabel = health?.status === "operational" ? "Operacional" : health?.status === "critical" ? "Crítico" : "Atenção";

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base"><Activity className="h-4 w-4" />Operação de mensagens Meta</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Webhooks, estados de entrega e arquivos recebidos. Nenhum payload ou token é exibido.</p>
          </div>
          <div className="flex items-center gap-2">
            {health && <Badge variant="outline" className={statusTone}>{statusLabel}</Badge>}
            <Button variant="outline" size="sm" onClick={() => void runArchive()} disabled={archiving || loading}>
              {archiving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}Arquivar anexos
            </Button>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Atualizar
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
        {health && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <OperationalMetric icon={<Inbox className="h-4 w-4" />} label="Processados 24h" value={health.inbox24h.processed} />
              <OperationalMetric icon={<XCircle className="h-4 w-4" />} label="Falhas 24h" value={health.inbox24h.failed} alert={health.inbox24h.failed > 0} />
              <OperationalMetric icon={<Activity className="h-4 w-4" />} label="Estagnados +5 min" value={health.inbox24h.stale} alert={health.inbox24h.stale > 0} />
              <OperationalMetric icon={<HardDrive className="h-4 w-4" />} label="Arquivos pendentes" value={health.attachments.pending} alert={health.attachments.pending > 0} />
              <OperationalMetric icon={<CircleSlash className="h-4 w-4" />} label="Estados órfãos 24h" value={health.orphanStatuses24h} alert={health.orphanStatuses24h > 0} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-md border">
                <div className="border-b px-3 py-2 text-sm font-medium">Canais e última atividade</div>
                <div className="divide-y">
                  {health.connections.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhum canal Meta cadastrado.</p>}
                  {health.connections.map((connection: any) => {
                    const latest = health.latestMessages?.[connection.provider];
                    const connected = ["connected", "open"].includes(String(connection.status));
                    return (
                      <div key={connection.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{connection.provider === "meta_instagram" ? "Instagram" : "Messenger"} · {connection.instance_name}</div>
                          <div className="text-xs text-muted-foreground">Última mensagem: {formatOperationalDate(latest?.provider_timestamp ?? latest?.created_at)}</div>
                        </div>
                        <Badge variant="outline" className={connected ? "text-emerald-700" : "text-destructive"}>{connection.status}</Badge>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-md border">
                <div className="border-b px-3 py-2 text-sm font-medium">Últimas falhas de webhook</div>
                <div className="max-h-64 divide-y overflow-auto">
                  {health.recentFailures.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhuma falha registrada.</p>}
                  {health.recentFailures.map((failure: any) => (
                    <div key={failure.id} className="space-y-1 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2"><b>{failure.provider}</b><span className="text-xs text-muted-foreground">{formatOperationalDate(failure.received_at)}</span></div>
                      <p className="break-words text-xs text-destructive">{failure.error_message ?? "Falha sem detalhe registrado."}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {health.attachments.pending > 0 && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Há {health.attachments.pending} arquivo(s) aguardando cópia para R2. O mais antigo é de {formatOperationalDate(health.attachments.oldestAt)}.</span>
              </div>
            )}
            {health.warnings.length > 0 && <p className="text-xs text-destructive">Consulta parcial: {health.warnings.join(" · ")}</p>}
            <p className="text-xs text-muted-foreground">Atualizado em {formatOperationalDate(health.generatedAt)}. Envios de Instagram e Messenger são bloqueados no servidor quando a última mensagem do contato ultrapassa 24 horas.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function OperationalMetric({ icon, label, value, alert = false }: { icon: React.ReactNode; label: string; value: number; alert?: boolean }) {
  return (
    <div className={`rounded-md border p-3 ${alert ? "border-amber-200 bg-amber-50" : "bg-muted/20"}`}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={`mt-1 text-2xl font-bold ${alert ? "text-amber-800" : ""}`}>{value}</div>
    </div>
  );
}
