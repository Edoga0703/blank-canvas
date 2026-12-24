import { useMemo } from "react";
import { BarChart3, Clock3, Download, HardDrive, Lightbulb } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLanguage } from "@/lib/i18n/context";

type Metrics = Partial<Record<"likes" | "comments" | "shares" | "saves" | "reach" | "impressions" | "views" | "total_interactions", number | null>>;

export type SocialIntelligencePost = {
  id: string;
  network: string;
  format: string;
  caption: string | null;
  permalink: string | null;
  published_at: string | null;
  archived_media_url: string | null;
  metrics_latest: Metrics | null;
};

const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
function interactionValue(post: SocialIntelligencePost): number | null {
  const metrics = post.metrics_latest ?? {};
  if (metrics.total_interactions != null) return number(metrics.total_interactions);
  const parts = [metrics.likes, metrics.comments, metrics.shares, metrics.saves];
  if (parts.every((value) => value == null)) return null;
  return parts.reduce<number>((sum, value) => sum + number(value), 0);
}

function average(rows: SocialIntelligencePost[], metric: "reach" | "views" | "interactions") {
  const values = rows.map((post) => metric === "interactions" ? interactionValue(post) : post.metrics_latest?.[metric])
    .filter((value): value is number => value !== null && value !== undefined && Number.isFinite(Number(value)))
    .map(Number);
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function csvCell(value: unknown) {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function MetaSocialIntelligence({ posts }: { posts: SocialIntelligencePost[] }) {
  const { tr, localeCode } = useLanguage();

  const formatLabels: Record<string, string> = {
    photo: tr("Foto", "Foto", "Photo"),
    video: tr("Video", "Vídeo", "Video"),
    reel: "Reel",
    story: tr("Historia", "Story", "Story"),
    carousel: tr("Carrusel", "Carrossel", "Carousel"),
    text: tr("Texto", "Texto", "Text"),
    link: tr("Enlace", "Link", "Link"),
    other: tr("Otro", "Outro", "Other"),
  };
  const weekdays = [
    tr("domingo", "domingo", "Sunday"),
    tr("lunes", "segunda", "Monday"),
    tr("martes", "terça", "Tuesday"),
    tr("miércoles", "quarta", "Wednesday"),
    tr("jueves", "quinta", "Thursday"),
    tr("viernes", "sexta", "Friday"),
    tr("sábado", "sábado", "Saturday"),
  ];
  const metricLabels: Record<keyof Metrics, string> = {
    reach: tr("Alcance", "Alcance", "Reach"),
    views: tr("Vistas", "Visualizações", "Views"),
    total_interactions: tr("Interacciones", "Interações", "Interactions"),
    shares: tr("Compartidos", "Compartilhamentos", "Shares"),
    saves: tr("Guardados", "Salvos", "Saves"),
    likes: tr("Me gusta", "Curtidas", "Likes"),
    comments: tr("Comentarios", "Comentários", "Comments"),
    impressions: tr("Impresiones", "Impressões", "Impressions"),
  };
  const display = (value: number | null | undefined, digits = 0) =>
    value == null ? "—" : value.toLocaleString(localeCode, { maximumFractionDigits: digits });

  const published = useMemo(() => posts.filter((post) => post.format !== "story" && post.published_at), [posts]);

  const formatRows = useMemo(() => {
    const groups = new Map<string, SocialIntelligencePost[]>();
    for (const post of published) groups.set(post.format, [...(groups.get(post.format) ?? []), post]);
    return [...groups.entries()].map(([format, rows]) => {
      const reach = average(rows, "reach");
      const total = average(rows, "interactions");
      return {
        format,
        count: rows.length,
        reach,
        views: average(rows, "views"),
        interactions: total,
        engagementRate: reach && total != null ? total / reach * 100 : null,
      };
    }).sort((a, b) => (b.interactions ?? 0) - (a.interactions ?? 0));
  }, [published]);

  const timing = useMemo(() => {
    const days = new Map<number, SocialIntelligencePost[]>();
    const hours = new Map<number, SocialIntelligencePost[]>();
    for (const post of published) {
      const date = new Date(post.published_at!);
      if (Number.isNaN(date.getTime())) continue;
      // Normalização horária UTC para consistência independente do fuso do navegador
      days.set(date.getUTCDay(), [...(days.get(date.getUTCDay()) ?? []), post]);
      hours.set(date.getUTCHours(), [...(hours.get(date.getUTCHours()) ?? []), post]);
    }
    // Exige amostra estatística mínima de pelo menos 3 publicações para não sugerir horários esparsos
    const best = (groups: Map<number, SocialIntelligencePost[]>, minSample = 3) => {
      const qualified = [...groups.entries()].filter(([_, rows]) => rows.length >= minSample);
      if (!qualified.length) return null;
      return qualified
        .map(([key, rows]) => ({ key, count: rows.length, score: average(rows, "interactions") ?? 0 }))
        .sort((a, b) => b.score - a.score)[0] ?? null;
    };
    return { day: best(days, 3), hour: best(hours, 3) };
  }, [published]);

  const coverage = useMemo(() => {
    const keys: Array<keyof Metrics> = ["reach", "views", "total_interactions", "shares", "saves"];
    return keys.map((key) => ({
      key,
      available: published.filter((post) => post.metrics_latest?.[key] !== null && post.metrics_latest?.[key] !== undefined).length,
      total: published.length,
    }));
  }, [published]);

  const totals = useMemo(() => {
    const reachValues = published.map((post) => post.metrics_latest?.reach).filter((value): value is number => value != null);
    const interactionValues = published.map(interactionValue).filter((value): value is number => value != null);
    const reach = reachValues.length ? reachValues.reduce((sum, value) => sum + number(value), 0) : null;
    const totalInteractions = interactionValues.length ? interactionValues.reduce((sum, value) => sum + value, 0) : null;
    const archived = posts.filter((post) => post.archived_media_url).length;
    return {
      reach,
      interactions: totalInteractions,
      engagementRate: reach && totalInteractions != null ? totalInteractions / reach * 100 : null,
      archived,
    };
  }, [posts, published]);

  const recommendations = useMemo(() => {
    const messages: string[] = [];
    if (!published.length) return [tr("Sincroniza publicaciones para generar recomendaciones con datos reales.", "Sincronize publicações para gerar recomendações com dados reais.", "Sync posts to generate recommendations from real data.")];
    const best = formatRows[0];
    if (best && formatRows.length > 1) {
      const label = formatLabels[best.format] ?? best.format;
      const avgText = display(best.interactions);
      messages.push(
        tr(
          `${label} tiene el mayor promedio de interacciones (${avgText} por publicación).`,
          `${label} possui a maior média de interações (${avgText} por publicação).`,
          `${label} has the highest average interactions (${avgText} per post).`,
        ),
      );
    }
    if (timing.day) {
      const dayName = weekdays[timing.day.key];
      messages.push(
        tr(
          `Patrón observado: mayor promedio el ${dayName} (${timing.day.count} publicaciones analizadas).`,
          `Padrão observacional: Maior média na ${dayName} (${timing.day.count} publicações analisadas).`,
          `Observed pattern: highest average on ${dayName} (${timing.day.count} posts analyzed).`,
        ),
      );
    } else {
      messages.push(tr("Muestra insuficiente para indicar el mejor día (mínimo 3 publicaciones por día).", "Amostra insuficiente para indicar o melhor dia (mínimo de 3 posts por dia).", "Not enough data to identify the best day (minimum 3 posts per day)."));
    }
    if (timing.hour) {
      const hourStr = String(timing.hour.key).padStart(2, "0");
      messages.push(
        tr(
          `Patrón observado: mayor promedio alrededor de las ${hourStr}:00 UTC (${timing.hour.count} publicaciones analizadas).`,
          `Padrão observacional: Maior média por volta de ${hourStr}:00 UTC (${timing.hour.count} publicações analisadas).`,
          `Observed pattern: highest average around ${hourStr}:00 UTC (${timing.hour.count} posts analyzed).`,
        ),
      );
    } else {
      messages.push(tr("Muestra insuficiente para indicar el mejor horario (mínimo 3 publicaciones por franja).", "Amostra insuficiente para indicar o melhor horário (mínimo de 3 posts por faixa horária).", "Not enough data to identify the best hour (minimum 3 posts per time slot)."));
    }
    const reachCoverage = coverage.find((item) => item.key === "reach");
    if (reachCoverage && reachCoverage.available < Math.ceil(reachCoverage.total * 0.6)) {
      messages.push(tr("La cobertura de alcance es baja. Revisa los permisos de estadísticas de Meta antes de tomar decisiones por alcance.", "A cobertura de alcance está baixa. Revise read_insights / instagram_manage_insights antes de tomar decisões por alcance.", "Reach coverage is low. Review Meta insights permissions before making reach-based decisions."));
    }
    if (totals.archived < posts.length) {
      const pending = posts.length - totals.archived;
      messages.push(
        tr(
          `${pending} archivo(s) aún dependen de la URL temporal de Meta. Usa la sincronización completa para respaldarlos en la nube.`,
          `${pending} mídia(s) ainda dependem da URL da Meta. Use a sincronização completa para arquivá-las gradualmente na nuvem.`,
          `${pending} media item(s) still depend on Meta's temporary URL. Run a full sync to archive them to cloud storage.`,
        ),
      );
    }
    return messages.slice(0, 5);
  }, [coverage, formatRows, localeCode, posts.length, published.length, timing, totals.archived, tr]);

  const exportCsv = () => {
    const header = ["network", "format", "published_at", "caption", "likes", "comments", "shares", "saves", "reach", "views", "interactions", "link"];
    const rows = posts.map((post) => [
      post.network, post.format, post.published_at ?? "", post.caption ?? "",
      post.metrics_latest?.likes ?? "", post.metrics_latest?.comments ?? "", post.metrics_latest?.shares ?? "",
      post.metrics_latest?.saves ?? "", post.metrics_latest?.reach ?? "", post.metrics_latest?.views ?? "",
      interactionValue(post) ?? "", post.permalink ?? "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `meta-content-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold"><BarChart3 className="h-4 w-4" />{tr("Inteligencia social", "Inteligência social", "Social intelligence")}</h3>
          <p className="text-xs text-muted-foreground">{tr("Cálculos realizados solo con las publicaciones y métricas almacenadas.", "Cálculos feitos somente com as publicações e métricas armazenadas.", "Calculated strictly from stored posts and metrics.")}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={exportCsv} disabled={!posts.length}><Download className="mr-2 h-4 w-4" />{tr("Exportar CSV", "Exportar CSV", "Export CSV")}</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="pt-5"><div className="text-xs text-muted-foreground">{tr("Publicaciones analizadas", "Publicações analisadas", "Posts analyzed")}</div><div className="text-2xl font-bold">{display(published.length)}</div></CardContent></Card>
        <Card><CardContent className="pt-5"><div className="text-xs text-muted-foreground" title={tr("Suma bruta sin deduplicar (Meta no entrega audiencia única consolidada entre varios posts)", "Soma bruta não deduplicada (Meta não fornece audiência única consolidada entre múltiplos posts)", "Raw non-deduplicated sum (Meta does not provide deduplicated unique reach across posts)")}>{tr("Alcance sumado (bruto)", "Alcance somado (bruto)", "Total reach (gross)")}</div><div className="text-2xl font-bold">{display(totals.reach)}</div><div className="text-[10px] text-muted-foreground mt-0.5">{tr("Sin deduplicar entre posts", "Não deduplicado entre posts", "Not deduplicated across posts")}</div></CardContent></Card>
        <Card><CardContent className="pt-5"><div className="text-xs text-muted-foreground">{tr("Tasa de interacción", "Taxa de interação", "Interaction rate")}</div><div className="text-2xl font-bold">{totals.engagementRate == null ? "—" : `${display(totals.engagementRate, 2)}%`}</div></CardContent></Card>
        <Card><CardContent className="pt-5"><div className="flex items-center gap-1 text-xs text-muted-foreground"><HardDrive className="h-3.5 w-3.5" />{tr("Medios archivados", "Mídias arquivadas", "Archived media")}</div><div className="text-2xl font-bold">{display(totals.archived)} / {display(posts.length)}</div></CardContent></Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">{tr("Desempeño por formato", "Desempenho por formato", "Performance by format")}</CardTitle></CardHeader>
          <CardContent>
            {!formatRows.length ? <p className="text-sm text-muted-foreground">{tr("Sin datos suficientes.", "Sem dados suficientes.", "Not enough data.")}</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>{tr("Formato", "Formato", "Format")}</TableHead><TableHead className="text-right">{tr("Posts", "Posts", "Posts")}</TableHead><TableHead className="text-right">{tr("Alcance prom.", "Alcance médio", "Avg. reach")}</TableHead><TableHead className="text-right">{tr("Vistas prom.", "Views médias", "Avg. views")}</TableHead><TableHead className="text-right">{tr("Interacciones prom.", "Interações médias", "Avg. interactions")}</TableHead><TableHead className="text-right">{tr("Tasa", "Taxa", "Rate")}</TableHead></TableRow></TableHeader>
                <TableBody>{formatRows.map((row) => <TableRow key={row.format}><TableCell><Badge variant="secondary">{formatLabels[row.format] ?? row.format}</Badge></TableCell><TableCell className="text-right">{row.count}</TableCell><TableCell className="text-right">{display(row.reach)}</TableCell><TableCell className="text-right">{display(row.views)}</TableCell><TableCell className="text-right">{display(row.interactions)}</TableCell><TableCell className="text-right">{row.engagementRate == null ? "—" : `${display(row.engagementRate, 2)}%`}</TableCell></TableRow>)}</TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Lightbulb className="h-4 w-4" />{tr("Recomendaciones", "Recomendações", "Recommendations")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {recommendations.map((message, index) => <div key={index} className="rounded-md border p-3 text-sm">{message}</div>)}
            {(timing.day || timing.hour) && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="h-4 w-4" />{tr("Las recomendaciones usan el promedio por publicación para no favorecer solo horarios con mayor volumen.", "As recomendações usam média por publicação, evitando favorecer apenas horários com maior volume.", "Recommendations use per-post averages to avoid biasing toward high-volume hours.")}</div>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">{tr("Cobertura de métricas", "Cobertura das métricas", "Metrics coverage")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {coverage.map((item) => {
            const percent = item.total ? Math.round(item.available / item.total * 100) : 0;
            return <div key={item.key} className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{metricLabels[item.key]}</div><div className="mt-1 text-lg font-semibold">{percent}%</div><div className="text-[11px] text-muted-foreground">{item.available} {tr("de", "de", "of")} {item.total} {tr("publicaciones", "publicações", "posts")}</div></div>;
          })}
        </CardContent>
      </Card>
    </div>
  );
}
