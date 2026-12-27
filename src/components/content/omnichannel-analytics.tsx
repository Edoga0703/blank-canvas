import { useState, useMemo, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  TrendingUp,
  TrendingDown,
  Users,
  Eye,
  Flame,
  Award,
  Clock,
  Sparkles,
  Share2,
  MessageSquare,
  BarChart3,
  Calendar,
  CheckCircle2,
  Zap,
  ArrowUpRight,
  AlertTriangle,
  Lightbulb,
  Target,
  DollarSign,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Filter,
  Radio,
  Check,
  ChevronRight,
  ShieldCheck,
  Info,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  InstagramGlyph,
  FacebookGlyph,
  TikTokGlyph,
  YouTubeGlyph,
} from "@/components/ui/channel-icons";
import {
  getOmnichannelIntelligence,
  getContentAttributionSummary,
} from "@/lib/omnichannel-content.functions";
import { syncMetaContentHistory } from "@/lib/meta-history.functions";
import type { SocialAccount } from "@/lib/social-content.types";
import { useLanguage } from "@/lib/i18n/context";

interface Props {
  accounts: SocialAccount[];
}

export function OmnichannelAnalytics({ accounts }: Props) {
  const { tr, localeCode } = useLanguage();
  // Filtros de tempo e origem de postagem
  const [timeRange, setTimeRange] = useState<"today" | "7d" | "30d" | "90d" | "year">("30d");
  const [originFilter, setOriginFilter] = useState<"all" | "crm" | "external">("all");
  const [selectedPostDetail, setSelectedPostDetail] = useState<string | null>(null);

  // Integração com dados reais do backend
  const getIntelFn = useServerFn(getOmnichannelIntelligence);
  const getAttributionFn = useServerFn(getContentAttributionSummary);
  const syncFn = useServerFn(syncMetaContentHistory);
  const [isSyncing, setIsSyncing] = useState(false);

  const [realIntel, setRealIntel] = useState<{
    availability: "available" | "no_data";
    reason: string | null;
    kpis: any;
    heatmapBestHours: any[];
    accounts: any[];
    posts?: any[];
  } | null>(null);

  const [realAttribution, setRealAttribution] = useState<{
    events: any[];
    summary: { totalLeads: number; totalWonDeals: number; totalAttributedValue: number; hasEvidence: boolean };
  } | null>(null);

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const res = await syncFn({ data: { full: false } });
      if (res?.ok) {
        toast.success(
          tr(
            "¡Métricas sincronizadas con Meta!",
            "Métricas sincronizadas com a Meta!",
            "Metrics synced with Meta!",
          ),
        );
        const fresh = await getIntelFn({ data: { socialAccountId: null } });
        if (fresh) setRealIntel(fresh);
      } else {
        toast.error(
          res?.error ||
            tr(
              "Error al sincronizar datos de Meta.",
              "Erro ao sincronizar dados da Meta.",
              "Failed to sync Meta data.",
            ),
        );
      }
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "Error en la sincronización.",
            "Falha na sincronização.",
            "Sync failed.",
          ),
      );
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    let alive = true;
    getIntelFn({ data: { socialAccountId: null } })
      .then((res: any) => {
        if (alive && res) setRealIntel(res);
      })
      .catch(() => {});

    getAttributionFn({ data: {} })
      .then((res: any) => {
        if (alive && res) setRealAttribution(res);
      })
      .catch(() => {});

    return () => {
      alive = false;
    };
  }, [getIntelFn, getAttributionFn]);

  const isRealData = realIntel?.availability === "available" && !!realIntel?.kpis;

  const companyHandle = useMemo(() => {
    const acc = accounts.find((a) => a.username);
    return acc?.username ? `@${acc.username.replace(/^@/, "")}` : "@account";
  }, [accounts]);

  const companyName = useMemo(() => {
    const acc = accounts.find((a) => a.display_name);
    return acc?.display_name || tr("Tu Empresa", "Sua Empresa", "Your Company");
  }, [accounts, tr]);

  // Filtro real por ventana temporal sobre posts sincronizados
  const postsInRange = useMemo(() => {
    const raw = Array.isArray(realIntel?.posts) ? realIntel!.posts! : [];
    if (!raw.length) return [];
    const daysMap: Record<typeof timeRange, number> = {
      today: 1,
      "7d": 7,
      "30d": 30,
      "90d": 90,
      year: 365,
    };
    const cutoff = Date.now() - daysMap[timeRange] * 86_400_000;
    return raw.filter((p: any) => {
      if (!p.published_at) return true;
      const ts = new Date(p.published_at).getTime();
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }, [realIntel?.posts, timeRange]);

  // Métricas 100% reales separadas por red (cero números inventados)
  const profileMetrics = useMemo(() => {
    const accountList = realIntel?.accounts?.length ? realIntel.accounts : accounts;
    const igAcc = accountList.find((a: any) => a.network === "instagram");
    const fbAcc = accountList.find((a: any) => a.network === "facebook");

    const igFollowers = Number(igAcc?.followers) || 0;
    const fbFollowers = Number(fbAcc?.followers) || 0;
    const totalCalc = igFollowers + fbFollowers;

    const sumNetwork = (net: "instagram" | "facebook") => {
      let views = 0;
      let interactions = 0;
      for (const p of postsInRange) {
        if (p.network !== net) continue;
        const m = p.metrics_latest && typeof p.metrics_latest === "object" ? p.metrics_latest : {};
        views += Number(m.views ?? m.impressions ?? m.reach ?? 0);
        interactions +=
          Number(m.total_interactions) ||
          (Number(m.likes) || 0) + (Number(m.comments) || 0) + (Number(m.shares) || 0) + (Number(m.saves) || 0);
      }
      return { views, interactions };
    };

    const igStats = sumNetwork("instagram");
    const fbStats = sumNetwork("facebook");
    const activeLabel = tr("Activo (Meta API)", "Ativo (Meta API)", "Active (Meta API)");
    const disconnectedLabel = tr("No conectado", "Não conectado", "Not connected");

    return [
      {
        platform: "instagram",
        name: "Instagram",
        username: igAcc?.username ? `@${igAcc.username.replace(/^@/, "")}` : companyHandle,
        followers: igFollowers,
        views: igStats.views,
        interactions: igStats.interactions,
        leads: Math.round(realAttribution?.summary?.totalLeads || 0),
        growth: igAcc ? activeLabel : disconnectedLabel,
        icon: InstagramGlyph,
        color: "text-[#E1306C]",
        badgeBg: "bg-[#E1306C]/10 border-[#E1306C]/20 text-[#E1306C]",
        sharePercent: totalCalc > 0 ? Math.round((igFollowers / totalCalc) * 100) : 0,
        role: tr("Marca y Direct", "Construção de Marca & Direct", "Brand & Direct"),
        conversionRate:
          realAttribution?.summary?.hasEvidence && igStats.views > 0
            ? `${((realAttribution.summary.totalLeads / igStats.views) * 100).toFixed(2)}%`
            : "—",
      },
      {
        platform: "facebook",
        name: "Facebook Page",
        username: fbAcc?.display_name || companyHandle || "Facebook",
        followers: fbFollowers,
        views: fbStats.views || Number(fbAcc?.impressions) || 0,
        interactions: fbStats.interactions,
        leads: 0,
        growth: fbAcc ? activeLabel : disconnectedLabel,
        icon: FacebookGlyph,
        color: "text-[#0084FF]",
        badgeBg: "bg-[#0084FF]/10 border-[#0084FF]/20 text-[#0084FF]",
        sharePercent: totalCalc > 0 ? Math.round((fbFollowers / totalCalc) * 100) : 0,
        role: tr("Página y Messenger", "Página & Messenger", "Page & Messenger"),
        conversionRate: "—",
      },
      {
        platform: "tiktok",
        name: "TikTok",
        username: companyHandle,
        followers: 0,
        views: 0,
        interactions: 0,
        leads: 0,
        growth: disconnectedLabel,
        icon: TikTokGlyph,
        color: "text-foreground",
        badgeBg: "bg-foreground/10 border-foreground/20 text-foreground",
        sharePercent: 0,
        role: tr("Disponible para conectar", "Disponível para Conexão", "Available to connect"),
        conversionRate: "—",
      },
      {
        platform: "youtube",
        name: "YouTube Shorts",
        username: companyName,
        followers: 0,
        views: 0,
        interactions: 0,
        leads: 0,
        growth: disconnectedLabel,
        icon: YouTubeGlyph,
        color: "text-[#FF0000]",
        badgeBg: "bg-[#FF0000]/10 border-[#FF0000]/20 text-[#FF0000]",
        sharePercent: 0,
        role: tr("Disponible para conectar", "Disponível para Conexão", "Available to connect"),
        conversionRate: "—",
      },
    ];
  }, [accounts, realIntel, postsInRange, companyHandle, companyName, realAttribution, tr]);

  const totalFollowers = isRealData
    ? Number(realIntel!.kpis.totalFollowers) || 0
    : profileMetrics.reduce((acc, m) => acc + m.followers, 0);

  const totalViews = postsInRange.length > 0
    ? profileMetrics.reduce((acc, m) => acc + m.views, 0)
    : Number(realIntel?.kpis?.totalImpressions) || 0;

  const totalInteractions = postsInRange.length > 0
    ? profileMetrics.reduce((acc, m) => acc + m.interactions, 0)
    : Number(realIntel?.kpis?.totalInteractions) || 0;

  const totalLeads = realAttribution?.summary?.hasEvidence ? realAttribution.summary.totalLeads : 0;
  const totalWonDeals = realAttribution?.summary?.totalWonDeals ?? 0;
  const totalAttributedValue = realAttribution?.summary?.totalAttributedValue ?? 0;

  const estimatedRevenueText =
    realAttribution?.summary?.hasEvidence && totalAttributedValue > 0
      ? `$${totalAttributedValue.toLocaleString(localeCode)} USD`
      : tr("Sin ventas atribuidas aún", "Sem vendas atribuídas ainda", "No attributed sales yet");

  // Historial real de posts sincronizados (vacío si no hay datos; nunca un post falso)
  const omnichannelPosts = useMemo(() => {
    if (!postsInRange.length) return [];

    return postsInRange.slice(0, 20).map((p: any, idx: number) => {
      const metrics = p.metrics_latest && typeof p.metrics_latest === "object" ? p.metrics_latest : {};
      const likes = Number(metrics.likes) || 0;
      const comments = Number(metrics.comments) || 0;
      const shares = Number(metrics.shares) || 0;
      const saves = Number(metrics.saves) || 0;
      const views = Number(metrics.views ?? metrics.impressions ?? metrics.reach ?? 0);
      const totalInt = Number(metrics.total_interactions) || likes + comments + shares + saves;

      const firstLine =
        p.caption?.split("\n")[0]?.trim() ||
        tr(
          `Publicación en ${p.network === "instagram" ? "Instagram" : "Facebook"}`,
          `Publicação no ${p.network === "instagram" ? "Instagram" : "Facebook"}`,
          `Post on ${p.network === "instagram" ? "Instagram" : "Facebook"}`,
        );
      const title = firstLine.length > 70 ? `${firstLine.slice(0, 67)}…` : firstLine;
      const dateStr = p.published_at
        ? new Date(p.published_at).toLocaleDateString(localeCode, { day: "2-digit", month: "short", year: "numeric" })
        : tr("Sincronizado recientemente", "Sincronizado recentemente", "Recently synced");

      const isIg = p.network === "instagram";
      const platformName = isIg ? "Instagram" : "Facebook";
      const engagementRate = views > 0 ? Math.min(100, Math.round((totalInt / views) * 100)) : 0;

      return {
        id: p.id || `post-${idx}`,
        title,
        date: `${dateStr} • ${platformName}`,
        isCrmPublished: Boolean(p.crm_post_id),
        masterType: p.format === "video" || p.format === "reel" ? "video" : "image",
        totalViews: views.toLocaleString(localeCode),
        totalInteractions: totalInt.toLocaleString(localeCode),
        cpsScore: engagementRate,
        topPlatform: platformName,
        permalink: p.permalink,
        mediaUrl: p.thumbnail_url || p.media_url,
        aiInsight: tr(
          `Publicación sincronizada con ${likes} me gusta, ${comments} comentarios y ${saves} guardados.`,
          `Publicação sincronizada com ${likes} curtidas, ${comments} comentários e ${saves} salvamentos.`,
          `Synced post with ${likes} likes, ${comments} comments, and ${saves} saves.`,
        ),
        breakdown: [
          {
            platform: p.network,
            name: platformName,
            views: views.toLocaleString(localeCode),
            likes: likes.toLocaleString(localeCode),
            comments,
            retention: views > 0 ? `${((totalInt / views) * 100).toFixed(1)}%` : "—",
            sharePct: 100,
          },
        ],
      };
    });
  }, [postsInRange, localeCode, tr]);

  const filteredPosts = useMemo(() => {
    return omnichannelPosts.filter((p) => {
      if (originFilter === "crm" && !p.isCrmPublished) return false;
      if (originFilter === "external" && p.isCrmPublished) return false;
      return true;
    });
  }, [omnichannelPosts, originFilter]);

  const strategicInsights = useMemo(() => {
    const accountList = realIntel?.accounts?.length ? realIntel.accounts : accounts;
    const igAcc = accountList.find((a: any) => a.network === "instagram");
    const igHandle = igAcc?.username ? `@${igAcc.username.replace(/^@/, "")}` : companyHandle;

    return [
      {
        type: "action",
        title: tr("Resumen de Actividad Sincronizada", "Resumo de Atividade Sincronizada", "Synced Activity Summary"),
        icon: Target,
        color: "text-primary",
        border: "border-primary/30",
        bg: "bg-primary/5",
        badge: tr("Datos reales", "Dados reais", "Real data"),
        text: tr(
          `Con ${totalFollowers.toLocaleString(localeCode)} seguidores registrados y ${postsInRange.length} publicaciones en el período, se acumulan ${totalInteractions.toLocaleString(localeCode)} interacciones reales.`,
          `Com ${totalFollowers.toLocaleString(localeCode)} seguidores registrados e ${postsInRange.length} publicações no período, foram registradas ${totalInteractions.toLocaleString(localeCode)} interações reais.`,
          `With ${totalFollowers.toLocaleString(localeCode)} followers and ${postsInRange.length} posts in this range, you have ${totalInteractions.toLocaleString(localeCode)} real interactions.`,
        ),
      },
      {
        type: "conversion",
        title: tr("Atribución a Direct y WhatsApp", "Conversão Direta para WhatsApp & Direct", "Direct & WhatsApp Attribution"),
        icon: Lightbulb,
        color: "text-emerald-500",
        border: "border-emerald-500/30",
        bg: "bg-emerald-500/5",
        badge: tr("CRM", "CRM", "CRM"),
        text: tr(
          `Cuenta principal monitoreada: ${igHandle}. Los leads atribuidos verificables aparecen en el resumen superior cuando los comentarios o DMs se vinculan a oportunidades del CRM.`,
          `Conta principal monitorada: ${igHandle}. Os leads atribuídos verificáveis aparecem no resumo superior quando comentários ou DMs viram oportunidades no CRM.`,
          `Primary monitored account: ${igHandle}. Verified attributed leads appear above whenever comments or DMs convert into CRM opportunities.`,
        ),
      },
    ];
  }, [realIntel, accounts, companyHandle, totalFollowers, postsInRange.length, totalInteractions, localeCode, tr]);

  // Benchmarking real por formato a partir de postsInRange
  const formatBenchmarks = useMemo(() => {
    const buckets = {
      video: { count: 0, views: 0, interactions: 0 },
      image: { count: 0, views: 0, interactions: 0 },
      carousel: { count: 0, views: 0, interactions: 0 },
    };
    for (const p of postsInRange) {
      const m = p.metrics_latest && typeof p.metrics_latest === "object" ? p.metrics_latest : {};
      const views = Number(m.views ?? m.impressions ?? m.reach ?? 0);
      const ints = Number(m.total_interactions) || (Number(m.likes) || 0) + (Number(m.comments) || 0) + (Number(m.shares) || 0) + (Number(m.saves) || 0);
      const fmt = String(p.format || "").toLowerCase();
      const key = fmt === "video" || fmt === "reel" ? "video" : fmt === "carousel" ? "carousel" : "image";
      buckets[key].count += 1;
      buckets[key].views += views;
      buckets[key].interactions += ints;
    }
    const allViews = buckets.video.views + buckets.image.views + buckets.carousel.views;
    const pct = (v: number) => (allViews > 0 ? `${Math.round((v / allViews) * 100)}%` : "0%");
    const eng = (i: number, v: number) => (v > 0 ? `${((i / v) * 100).toFixed(1)}%` : "—");

    return [
      {
        format: tr("Reels y Videos Cortos", "Reels & Vídeos Curtos", "Reels & Short Videos"),
        share: `${pct(buckets.video.views)} (${buckets.video.count})`,
        cps: buckets.video.views > 0 ? Math.min(100, Math.round((buckets.video.interactions / buckets.video.views) * 100)) : 0,
        leadsRatio: eng(buckets.video.interactions, buckets.video.views),
        icon: Film,
        hint: tr("Rendimiento calculado sobre tus videos y reels sincronizados.", "Desempenho calculado sobre seus vídeos e reels sincronizados.", "Calculated from your synced videos and reels."),
      },
      {
        format: tr("Fotos e Imágenes", "Fotos & Imagens", "Photos & Images"),
        share: `${pct(buckets.image.views)} (${buckets.image.count})`,
        cps: buckets.image.views > 0 ? Math.min(100, Math.round((buckets.image.interactions / buckets.image.views) * 100)) : 0,
        leadsRatio: eng(buckets.image.interactions, buckets.image.views),
        icon: ImageIcon,
        hint: tr("Rendimiento calculado sobre tus publicaciones de imagen.", "Desempenho calculado sobre suas publicações de imagem.", "Calculated from your synced image posts."),
      },
      {
        format: tr("Carruseles", "Carrosséis", "Carousels"),
        share: `${pct(buckets.carousel.views)} (${buckets.carousel.count})`,
        cps: buckets.carousel.views > 0 ? Math.min(100, Math.round((buckets.carousel.interactions / buckets.carousel.views) * 100)) : 0,
        leadsRatio: eng(buckets.carousel.interactions, buckets.carousel.views),
        icon: Layers,
        hint: tr("Rendimiento calculado sobre tus álbumes y carruseles.", "Desempenho calculado sobre seus álbuns e carrosséis.", "Calculated from your synced carousel posts."),
      },
    ];
  }, [postsInRange, tr]);

  // Mejores horarios reales desde backend (realIntel.heatmapBestHours)
  const bestHours = useMemo(() => {
    const raw = Array.isArray(realIntel?.heatmapBestHours) ? realIntel!.heatmapBestHours : [];
    return raw.slice(0, 4).map((slot: any) => ({
      day: slot.dayLabel || slot.day || tr("Horario pico", "Horário pico", "Peak slot"),
      time: slot.hourLabel || (slot.hour != null ? `${String(slot.hour).padStart(2, "0")}:00` : "—"),
      score: slot.avgInteractions != null ? `${Math.round(Number(slot.avgInteractions))} int.` : "—",
      hint: tr(
        `Basado en ${slot.postsCount ?? slot.sampleSize ?? 1} publicación(es) sincronizada(s).`,
        `Baseado em ${slot.postsCount ?? slot.sampleSize ?? 1} publicação(ões) sincronizada(s).`,
        `Based on ${slot.postsCount ?? slot.sampleSize ?? 1} synced post(s).`,
      ),
      platform: slot.platform || "Meta",
    }));
  }, [realIntel?.heatmapBestHours, tr]);

  const handleCopySummary = async () => {
    const summary = tr(
      `📊 *REPORTE DE REDES SOCIALES*\nEmpresa: ${companyName}\nPeríodo: ${timeRange.toUpperCase()}\n\n👥 Audiencia: ${totalFollowers.toLocaleString(localeCode)}\n👀 Visualizaciones: ${totalViews.toLocaleString(localeCode)}\n💬 Interacciones: ${totalInteractions.toLocaleString(localeCode)}\n🎯 Leads atribuidos: ${totalLeads}\n💰 Ingresos atribuidos: ${estimatedRevenueText}`,
      `📊 *RELATÓRIO DE REDES SOCIAIS*\nEmpresa: ${companyName}\nPeríodo: ${timeRange.toUpperCase()}\n\n👥 Audiência: ${totalFollowers.toLocaleString(localeCode)}\n👀 Visualizações: ${totalViews.toLocaleString(localeCode)}\n💬 Interações: ${totalInteractions.toLocaleString(localeCode)}\n🎯 Leads atribuídos: ${totalLeads}\n💰 Receita atribuída: ${estimatedRevenueText}`,
      `📊 *SOCIAL MEDIA REPORT*\nCompany: ${companyName}\nRange: ${timeRange.toUpperCase()}\n\n👥 Audience: ${totalFollowers.toLocaleString(localeCode)}\n👀 Views: ${totalViews.toLocaleString(localeCode)}\n💬 Interactions: ${totalInteractions.toLocaleString(localeCode)}\n🎯 Attributed leads: ${totalLeads}\n💰 Attributed revenue: ${estimatedRevenueText}`,
    );
    try {
      await navigator.clipboard.writeText(summary);
      toast.success(
        tr(
          "Resumen copiado al portapapeles.",
          "Relatório copiado para a área de transferência!",
          "Summary copied to clipboard!",
        ),
      );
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

  return (
    <div className="space-y-6">
      {/* Banner de Estado de Sincronização */}
      {isRealData ? (
        <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div>
            <span className="font-bold uppercase tracking-wider text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20">
              {tr("DATOS REALES SINCRONIZADOS", "DADOS REAIS SINCRONIZADOS", "REAL SYNCED DATA")}
            </span>
            <span>
              {tr(
                "Métricas reales agregadas de cuentas conectadas con permisos de Insights y eventos verificables del CRM.",
                "Métricas reais agregadas a partir de contas conectadas com permissão de Insights e eventos verificáveis do CRM.",
                "Real metrics aggregated from connected accounts with Insights permissions and verifiable CRM events.",
              )}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-muted/50 border border-[color:var(--hairline)] text-xs text-muted-foreground">
          <Info className="size-4 shrink-0 text-primary" />
          <div>
            <span className="font-bold uppercase tracking-wider text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-primary/10 text-primary">
              {tr("SIN MÉTRICAS AÚN", "SEM MÉTRICAS AINDA", "NO METRICS YET")}
            </span>
            <span>
              {tr(
                "Sin métricas sincronizadas aún — haz clic en Sincronizar Meta.",
                "Sem métricas sincronizadas ainda — clique em Sincronizar Meta.",
                "No synced metrics yet — click Sync Meta.",
              )}
            </span>
          </div>
        </div>
      )}

      {/* Cabeçalho, Filtros de Período & Ações */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-foreground">
              {tr(
                "Panel General de Redes e Inteligencia",
                "Painel Geral de Redes & Inteligência",
                "Social Networks & Intelligence",
              )}
            </h2>
            <Badge variant="outline" className={`text-[10px] font-bold uppercase ${isRealData ? "text-emerald-600 border-emerald-500/30" : "text-muted-foreground border-[color:var(--hairline)]"}`}>
              {isRealData
                ? tr("Métricas Reales", "Métricas Reais", "Real Metrics")
                : tr("Sin Datos", "Sem Dados", "No Data")}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {tr(
              "Métricas unificadas con seguimiento diferencial para contenidos publicados vía CRM.",
              "Métricas unificadas com rastreamento diferencial para conteúdos publicados via CRM.",
              "Unified metrics with tracking for content published through the CRM.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botão Sincronizar com a Meta */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSyncing}
            onClick={handleSyncNow}
            className="h-8 text-xs gap-1.5 border-[color:var(--hairline)] hover:bg-muted font-medium text-emerald-600 dark:text-emerald-400"
            title={tr("Sincronizar métricas y publicaciones más recientes de Meta", "Sincronizar métricas e publicações mais recentes da Meta", "Sync latest Meta metrics and posts")}
          >
            <RefreshCw className={`size-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? tr("Sincronizando...", "Sincronizando...", "Syncing...") : tr("Sincronizar Meta", "Sincronizar Meta", "Sync Meta")}</span>
          </Button>

          {/* Botão Copiar Resumo Executivo */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopySummary}
            className="h-8 text-xs gap-1.5 border-[color:var(--hairline)] hover:bg-muted font-medium"
            title={tr("Copiar informe formateado para reuniones o clientes", "Copiar relatório formatado para reuniões ou clientes", "Copy formatted report for meetings or clients")}
          >
            <Copy className="size-3.5 text-primary" />
            <span>{tr("Copiar informe", "Copiar Relatório", "Copy Report")}</span>
          </Button>

          {/* Seletor de Período Ampliado */}
          <div className="inline-flex p-1 rounded-xl bg-muted/50 border border-[color:var(--hairline)]">
            <button
              type="button"
              onClick={() => setTimeRange("today")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeRange === "today" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("Hoy", "Hoje", "Today")}
            </button>
            <button
              type="button"
              onClick={() => setTimeRange("7d")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeRange === "7d" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("7 días", "7 dias", "7 days")}
            </button>
            <button
              type="button"
              onClick={() => setTimeRange("30d")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeRange === "30d" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("30 días", "30 dias", "30 days")}
            </button>
            <button
              type="button"
              onClick={() => setTimeRange("90d")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeRange === "90d" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("90 días", "90 dias", "90 days")}
            </button>
            <button
              type="button"
              onClick={() => setTimeRange("year")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeRange === "year" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("Este año", "Este Ano", "This Year")}
            </button>
          </div>
        </div>
      </div>

      {/* 1. Sumas Totais Consolidadas de Negócio (Executive Matrix) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <BarChart3 className="size-3.5 text-primary" />
            <span>{tr("Sumas Totales Consolidadas", "Somas Totais Consolidadas", "Consolidated Totals")}</span>
          </h3>
          <span className="text-[11px] text-muted-foreground">
            {isRealData
              ? tr("Métricas agregadas sin duplicaciones", "Métricas agregadas sem duplicações artificiais", "Aggregated metrics without duplication")
              : tr("Conecta y sincroniza Meta para ver datos reales", "Conecte e sincronize a Meta para ver dados reais", "Connect and sync Meta to see real data")}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* Total Visualizações */}
          <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] shadow-sm space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">{tr("Visualizaciones", "Visualizações", "Views")}</span>
              <Eye className="size-4 text-primary" />
            </div>
            <div className="text-2xl font-extrabold text-foreground tracking-tight">
              {totalViews.toLocaleString(localeCode)}
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <span>{tr("Impresiones / Views reales", "Impressões / Views apuradas", "Measured impressions / views")}</span>
            </p>
          </div>

          {/* Total Seguidores / Audiência */}
          <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] shadow-sm space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">{tr("Audiencia Global", "Audiência Global", "Total Audience")}</span>
              <Users className="size-4 text-primary" />
            </div>
            <div className="text-2xl font-extrabold text-foreground tracking-tight">
              {totalFollowers.toLocaleString(localeCode)}
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <span>{tr("Seguidores registrados", "Soma de seguidores registrados", "Registered followers")}</span>
            </p>
          </div>

          {/* Total Interações */}
          <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] shadow-sm space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">{tr("Interacciones Totales", "Interações Totais", "Total Interactions")}</span>
              <MessageSquare className="size-4 text-primary" />
            </div>
            <div className="text-2xl font-extrabold text-foreground tracking-tight">
              {totalInteractions.toLocaleString(localeCode)}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {tr("Me gusta, comentarios, shares y guardados", "Curtidas, comentários, shares e salvamentos", "Likes, comments, shares, and saves")}
            </p>
          </div>

          {/* Oportunidades / Leads de Vendas */}
          <div className="p-4 rounded-2xl bg-[var(--panel)] border border-amber-500/30 shadow-sm space-y-1 ring-1 ring-amber-500/15">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium text-amber-600 flex items-center gap-1">
                <Flame className="size-3.5 fill-amber-500 text-amber-500" /> {tr("Leads de venta", "Leads de Venda", "Sales Leads")}
              </span>
              <Badge className="bg-amber-500/10 text-amber-600 border-amber-500/20 text-[10px] font-bold">
                {realAttribution?.summary.hasEvidence
                  ? tr("Rastreados", "Rastreados", "Tracked")
                  : tr("Proyectados", "Projetados", "Projected")}
              </Badge>
            </div>
            <div className="text-2xl font-extrabold text-foreground tracking-tight">
              {totalLeads} leads
            </div>
            <p className="text-[11px] text-muted-foreground">
              {realAttribution?.summary.hasEvidence
                ? tr("Con evento de atribución CRM", "Com evento de atribuição CRM", "With CRM attribution event")
                : tr("Interacciones con intención comercial estimada", "Interações com intenção comercial estimada", "Interactions with estimated purchase intent")}
            </p>
          </div>

          {/* Pipeline de Vendas Estimado */}
          <div className="p-4 rounded-2xl bg-[var(--panel)] border border-emerald-500/30 shadow-sm space-y-1 ring-1 ring-emerald-500/15">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                <DollarSign className="size-3.5 text-emerald-600" /> {tr("Ventas confirmadas", "Vendas Confirmadas", "Confirmed Sales")}
              </span>
              <span className="text-[10px] text-emerald-600 font-bold bg-emerald-500/10 px-1.5 py-0.2 rounded">
                {realAttribution?.summary.hasEvidence && totalAttributedValue > 0 ? tr("Atribuidas", "Atribuídas", "Attributed") : "CRM"}
              </span>
            </div>
            <div className="text-xl font-extrabold text-foreground tracking-tight">
              {realAttribution?.summary.hasEvidence && totalAttributedValue > 0
                ? `$${totalAttributedValue.toLocaleString()} USD`
                : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {realAttribution?.summary.hasEvidence && totalAttributedValue > 0
                ? `${totalWonDeals} ${tr("negocio(s) ganado(s) vinculado(s)", "negócio(s) ganho(s) vinculado(s)", "linked won deal(s)")}`
                : tr("Requiere atribución CRM con tarjetas/UTM", "Requer atribuição CRM com cartões/UTM", "Requires CRM attribution with cards/UTM")}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Módulo Especial: "Diferencial Multicanal por Publicação (Rastreamento CRM)" */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Zap className="size-3.5 text-amber-500" />
              <span>
                {isRealData
                  ? tr("Publicaciones sincronizadas y rendimiento real (Meta)", "Publicações Sincronizadas & Desempenho Real (Meta)", "Synced Posts & Real Performance (Meta)")
                  : tr("Comparativa entre plataformas", "Diferencial Entre Plataformas", "Cross-Platform Comparison")}
              </span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isRealData
                ? tr(
                    "Publicaciones extraídas directamente de las cuentas conectadas en Meta con métricas reales de me gusta, comentarios y enlaces.",
                    "Publicações extraídas diretamente das contas conectadas na Meta com métricas apuradas de curtidas, comentários e links.",
                    "Posts pulled directly from connected Meta accounts with real likes, comments, and link metrics.",
                  )
                : tr(
                    "Al publicar contenido simultáneamente desde el CRM, puedes comparar el rendimiento de cada plataforma en igualdad de condiciones.",
                    "Como nossos vídeos foram publicados simultaneamente pelo CRM, podemos avaliar a performance de cada algoritmo em condições idênticas.",
                    "By publishing simultaneously through the CRM, you can compare each platform's performance under identical conditions.",
                  )}
            </p>
          </div>

          {/* Filtro de Origem: Todos vs Publicados via CRM vs Externos */}
          <div className="inline-flex p-1 rounded-xl bg-muted/50 border border-[color:var(--hairline)] shrink-0">
            <button
              type="button"
              onClick={() => setOriginFilter("all")}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition ${
                originFilter === "all" ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("Todos", "Todos", "All")}
            </button>
            <button
              type="button"
              onClick={() => setOriginFilter("crm")}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition flex items-center gap-1 ${
                originFilter === "crm" ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Zap className="size-3" />
              <span>{tr("Vía CRM", "Via CRM", "Via CRM")} ({omnichannelPosts.filter((p) => p.isCrmPublished).length})</span>
            </button>
            <button
              type="button"
              onClick={() => setOriginFilter("external")}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition ${
                originFilter === "external" ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr("Externos", "Externos", "External")}
            </button>
          </div>
        </div>

        {/* Cards de Publicações com Diferencial e Gráfico de Barras */}
        <div className="space-y-3">
          {filteredPosts.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--panel)] border border-dashed border-[color:var(--hairline)] text-center space-y-2">
              <p className="text-sm font-semibold text-foreground">
                {tr(
                  "No hay publicaciones sincronizadas en este período",
                  "Nenhuma publicação sincronizada neste período",
                  "No synced posts in this date range",
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "Haz clic en Sincronizar Meta para importar tu historial de Instagram y Facebook.",
                  "Clique em Sincronizar Meta para importar seu histórico do Instagram e Facebook.",
                  "Click Sync Meta to import your Instagram and Facebook history.",
                )}
              </p>
            </div>
          ) : filteredPosts.map((post) => {
            const isSelected = selectedPostDetail === post.id;

            return (
              <div
                key={post.id}
                className="p-5 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] space-y-4 shadow-sm hover:border-primary/30 transition-all"
              >
                {/* Linha Superior: Título, Badge de Origem CRM e Vencedor */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[color:var(--hairline)]">
                  <div className="flex items-center gap-3">
                    {(post as any).mediaUrl && (
                      <img
                        src={(post as any).mediaUrl}
                        alt=""
                        className="size-11 rounded-xl object-cover border border-[color:var(--hairline)] shrink-0 shadow-xs"
                      />
                    )}
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-foreground">{post.title}</span>
                        {post.isCrmPublished ? (
                          <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] font-bold flex items-center gap-1">
                            <CheckCircle2 className="size-3" />
                            <span>{tr("Seguimiento CRM activo", "Rastreamento CRM Ativo", "CRM Tracking Active")}</span>
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            {tr("Post sincronizado", "Post Sincronizado", "Synced Post")}
                          </Badge>
                        )}
                        {(post as any).permalink && (
                          <a
                            href={(post as any).permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-medium ml-1"
                          >
                            <span>{tr("Ver publicación", "Ver post", "View post")}</span>
                            <ArrowUpRight className="size-3" />
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">{post.date}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <span className="text-[10px] text-muted-foreground block">Score CPS</span>
                      <span className="text-sm font-extrabold text-primary">{post.cpsScore}/100</span>
                    </div>
                    <Badge variant="secondary" className="text-xs font-bold py-1 px-2.5">
                      🏆 {tr("Canal líder", "Canal Líder", "Top Channel")}: {post.topPlatform}
                    </Badge>
                  </div>
                </div>

                {/* Gráfico Visual de Barras: Participação de Views de Cada Rede */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                    <span>
                      {isRealData
                        ? tr("Distribución por red:", "Distribuição por Rede:", "Breakdown by network:")
                        : tr("Distribución de vistas por red social:", "Divisão de Visualizações por Rede Social:", "Views breakdown by social network:")}
                    </span>
                    <span className="font-bold text-foreground">{post.totalViews} {tr("vistas registradas", "views apuradas", "recorded views")}</span>
                  </div>

                  <div className="w-full h-3.5 rounded-full flex overflow-hidden gap-0.5 bg-muted/40 shadow-inner">
                    {post.breakdown.map((b, idx) => (
                      <div
                        key={idx}
                        style={{ width: `${b.sharePct}%` }}
                        className={`${
                          b.platform === "tiktok"
                            ? "bg-foreground"
                            : b.platform === "youtube"
                            ? "bg-[#FF0000]"
                            : b.platform === "instagram"
                            ? "bg-[#E1306C]"
                            : "bg-[#0084FF]"
                        }`}
                        title={`${b.name}: ${b.sharePct}% (${b.views})`}
                      />
                    ))}
                  </div>
                </div>

                {/* Grade Comparativa Lado a Lado das Redes */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                  {post.breakdown.map((b, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-muted/30 border border-[color:var(--hairline)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          {b.platform === "tiktok" && <TikTokGlyph className="size-3.5" />}
                          {b.platform === "youtube" && <YouTubeGlyph className="size-3.5 text-[#FF0000]" />}
                          {b.platform === "instagram" && <InstagramGlyph className="size-3.5 text-[#E1306C]" />}
                          {b.platform === "facebook" && <FacebookGlyph className="size-3.5 text-[#0084FF]" />}
                          <span className="truncate">{b.name}</span>
                        </span>
                        <span className="text-[10px] font-bold text-muted-foreground">{b.sharePct}%</span>
                      </div>

                      <div className="grid grid-cols-2 gap-1 pt-1 text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground block">{tr("Vistas", "Visualizações", "Views")}</span>
                          <span className="font-extrabold text-foreground">{b.views}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block">{tr("Me gusta", "Curtidas", "Likes")}</span>
                          <span className="font-bold text-muted-foreground">{b.likes}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-[color:var(--hairline)] text-[10.5px]">
                        <span className="text-amber-600 font-semibold">
                          {b.comments} {tr("comentarios", "comentários", "comments")}
                        </span>
                        <span className="text-muted-foreground">{tr("Retención", "Retenção", "Retention")}: {b.retention}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Insight da IA para essa Publicação Específica */}
                <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 flex items-start gap-2.5 text-xs text-foreground/90">
                  <Sparkles className="size-4 text-primary shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-primary font-bold">{tr("Diagnóstico Capiconversa:", "Diagnóstico Capiconversa:", "Capiconversa Insight:")}</strong> {post.aiInsight}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Matriz de Atribuição Estratégica por Canal (Qual rede traz maior retorno?) */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {tr("Atribución estratégica: el rol de cada canal en el embudo de ventas", "Atribuição Estratégica: O Papel de Cada Canal no Funil de Vendas", "Strategic Attribution: Each Channel's Role in the Sales Funnel")}
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {profileMetrics.map((pm, idx) => {
            const Icon = pm.icon;
            return (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] space-y-3 shadow-sm hover:border-primary/40 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl border shrink-0 ${pm.badgeBg}`}>
                    <Icon className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{pm.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{pm.username}</p>
                  </div>
                </div>

                <div className="p-2 rounded-lg bg-muted/40 border border-[color:var(--hairline)] space-y-0.5">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground">{tr("Rol en el embudo", "Função no Funil", "Funnel Role")}</span>
                  <p className="text-xs font-bold text-foreground">{pm.role}</p>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">{tr("Audiencia", "Audiência", "Audience")}</span>
                    <span className="font-extrabold text-foreground">{pm.followers.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">{tr("Tasa de conversión", "Taxa de Conversão", "Conversion Rate")}</span>
                    <span className="font-extrabold text-emerald-600">{pm.conversionRate}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[10.5px] pt-1 border-t border-[color:var(--hairline)]">
                  <span className="text-emerald-600 font-semibold">{pm.growth}</span>
                  <span className="text-muted-foreground font-medium">{pm.sharePercent}% {tr("del total", "do total", "of total")}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Motor de Insights & Recomendações da IA */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {tr("Insights estratégicos y recomendaciones de la IA Capiconversa", "Insights Estratégicos & Recomendações da IA Capiconversa", "Strategic Insights & Capiconversa AI Recommendations")}
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">{tr("Basado en el historial comparativo de publicaciones", "Baseado no histórico comparativo de postagens", "Based on comparative post history")}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {strategicInsights.map((insight, idx) => {
            const Icon = insight.icon;
            return (
              <div
                key={idx}
                className={`p-4 rounded-2xl border ${insight.border} ${insight.bg} space-y-2 transition-all hover:shadow-md`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-lg bg-background border border-[color:var(--hairline)] shrink-0 ${insight.color}`}>
                      <Icon className="size-4" />
                    </div>
                    <span className="text-xs font-bold text-foreground">{insight.title}</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-bold border-current shrink-0">
                    {insight.badge}
                  </Badge>
                </div>
                <p className="text-xs text-foreground/90 leading-relaxed font-medium pl-1">
                  {insight.text}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Benchmarking por Formato de Conteúdo */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {tr("Benchmark de formatos: qué genera mayor retorno", "Benchmark de Formatos: O Que Mais Gera Retorno", "Format Benchmark: What Drives the Most Return")}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {formatBenchmarks.map((fb, idx) => {
            const Icon = fb.icon;
            return (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] space-y-2.5 shadow-sm hover:border-primary/40 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" />
                    </div>
                    <span className="text-xs font-bold text-foreground">{fb.format}</span>
                  </div>
                  <Badge className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold">
                    CPS {fb.cps}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div>
                    <span className="text-[10.5px] text-muted-foreground">{tr("Participación", "Participação", "Share")}</span>
                    <p className="font-semibold text-foreground">{fb.share}</p>
                  </div>
                  <div>
                    <span className="text-[10.5px] text-muted-foreground">{tr("Tasa de compra", "Taxa de Compra", "Purchase Rate")}</span>
                    <p className="font-semibold text-emerald-600">{fb.leadsRatio}</p>
                  </div>
                </div>

                <p className="text-[11px] text-muted-foreground leading-tight pt-1 border-t border-[color:var(--hairline)]">
                  {fb.hint}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6. Mapa de Calor Propietario (Melhores Horários Recomendados) */}
      <div className="p-5 rounded-2xl bg-[var(--panel)] border border-[color:var(--hairline)] space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-primary" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {tr("Mapa de calor: mejores horarios recomendados para publicar", "Mapa de Calor: Melhores Horários Recomendados para Publicar", "Heatmap: Best Recommended Times to Publish")}
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {tr("Calculado con base en las primeras 3 horas de alcance e interacciones de tus publicaciones", "Calculado com base nas primeiras 3 horas de alcance e interações dos seus posts", "Calculated from the first 3 hours of reach and engagement on your posts")}
          </span>
        </div>

        {bestHours.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">
            {tr(
              "Sincroniza publicaciones para calcular tus mejores horarios reales.",
              "Sincronize publicações para calcular seus melhores horários reais.",
              "Sync posts to calculate your real peak hours.",
            )}
          </p>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {bestHours.map((bh, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-muted/40 border border-[color:var(--hairline)] space-y-1 hover:border-primary/40 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">{bh.day}</span>
                <span className="text-xs font-bold text-emerald-600">{bh.score}</span>
              </div>
              <p className="text-sm font-extrabold text-primary">{bh.time}</p>
              <p className="text-[10px] text-muted-foreground">{bh.hint}</p>
            </div>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}
