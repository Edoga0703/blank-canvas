import { createFileRoute } from "@tanstack/react-router";
import { HelpTip } from "@/components/help-tip";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
import {
  Loader2, Power, QrCode, Trash2, Pause, Play,
  Activity, Smartphone,
  Plus, ChevronDown, ChevronRight, Search, WifiOff,
  Plug, History, Users, RefreshCw, Settings2, BellOff, Bell,
} from "lucide-react";
import { InstagramGlyph, MessengerGlyph, WhatsAppGlyph, TelegramGlyph } from "@/components/ui/channel-icons";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";
import { betaConfig } from "@/config/beta";
import {
  connectWhatsapp, connectDapiOfficial, checkWhatsappStatus, disconnectWhatsapp, deleteWhatsapp,
  reconfigureWebhook, listWhatsappInstances, syncDapiCoexistenceHistory,
  setWhatsappPaused,
} from "@/lib/whatsapp.functions";
import { getGruposStatus, toggleGruposAtivos, sincronizarGrupos, saveGlobalGroupPreferences } from "@/lib/grupos.functions";
import { GroupManagerDialog } from "@/components/conexao/group-manager-dialog";
import { EMPTY_GROUP_PREFERENCES, setCachedGroupPreferences, type CompanyGroupPreferences } from "@/lib/group-prefs";
import { usePlanFeatures } from "@/hooks/use-plan-features";
import { PlanUsageBadge } from "@/components/plan-usage-badge";
import { NovaConexaoDialog } from "@/components/conexao/nova-conexao-dialog";
import { QrCodeDialog } from "@/components/conexao/qr-code-dialog";
import { MetaOAuthHandler } from "@/components/conexao/meta-oauth-handler";
import { listStorePlugins } from "@/lib/plugin-store.functions";
import { TelegramConnectDialog } from "@/components/conexao/telegram-connect-dialog";
import { MetaConnectDialog } from "@/components/conexao/meta-connect-dialog";
import { MetaCapiCard } from "@/components/config/meta-capi-card";
import { requirePermission } from "@/lib/route-guards";
import { invalidateAppContextCache } from "@/routes/app";

export const Route = createFileRoute("/app/conexao")({
  beforeLoad: ({ context }) => requirePermission(context, "conexao.manage"),
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search?.tab === "string" ? search.tab : undefined,
  }),
  head: () => ({ meta: [{ title: `${brand.name} — Conexiones` }] }),
  component: ConexoesPage,
});

type Instance = {
  id?: string;
  instance_name: string;
  display_name?: string | null;
  status: string;
  numero: string | null;
  updated_at?: string;
  paused?: boolean;
  provider?: string | null;
  provider_type?: string | null;
  canal?: string | null;
};

function ConexoesPage() {
  const { company, user } = Route.useRouteContext();
  const { t, tr } = useLanguage();
  const connect = useServerFn(connectWhatsapp);
  const connectOfficial = useServerFn(connectDapiOfficial);
  const check = useServerFn(checkWhatsappStatus);
  const disconnect = useServerFn(disconnectWhatsapp);
  const removeInstance = useServerFn(deleteWhatsapp);
  const reconfWebhook = useServerFn(reconfigureWebhook);
  const syncCoexHistory = useServerFn(syncDapiCoexistenceHistory);
  const [telegramOpen, setTelegramOpen] = useState(false);
  const [metaDialog, setMetaDialog] = useState<"facebook" | "instagram" | null>(null);
  const setPaused = useServerFn(setWhatsappPaused);
  const listInstances = useServerFn(listWhatsappInstances);
  const fetchGruposStatus = useServerFn(getGruposStatus);
  const toggleGruposFn = useServerFn(toggleGruposAtivos);
  const syncGruposFn = useServerFn(sincronizarGrupos);
  const saveGlobalGroupPrefsFn = useServerFn(saveGlobalGroupPreferences);

  const providerLabel = (provider?: string | null) => {
    const key = provider || "dapi";
    if (key === "dapi") return "Web Bridge";
    if (key === "dapi_official" || key === "official") return tr("WhatsApp API Oficial (Meta Cloud API)", "WhatsApp API Oficial (Meta Cloud API)", "Official WhatsApp API (Meta Cloud API)");
    if (key === "oficial_meta") return tr("WhatsApp Oficial (Meta Coexistencia)", "WhatsApp Oficial (Meta Coexistência)", "Official WhatsApp (Meta Coexistence)");
    if (key === "meta_instagram") return "Instagram Direct";
    if (key === "meta_messenger") return "Facebook Messenger";
    if (key === "telegram") return "Telegram";
    return "Web Bridge";
  };

  const [gruposAtivos, setGruposAtivos] = useState(Boolean((company as any)?.grupos_ativos));
  const [groupPrefs, setGroupPrefs] = useState<CompanyGroupPreferences>(EMPTY_GROUP_PREFERENCES);
  const [togglingGrupos, setTogglingGrupos] = useState(false);
  const [syncingGrupos, setSyncingGrupos] = useState(false);
  const [savingGroupPrefs, setSavingGroupPrefs] = useState(false);
  const [groupManagerOpen, setGroupManagerOpen] = useState(false);
  const [groupManagerInstanceId, setGroupManagerInstanceId] = useState<string | null>(null);

  const plan = usePlanFeatures();
  const listPlugins = useServerFn(listStorePlugins);

  const [instances, setInstances] = useState<Instance[]>([]);
  const [webBridgeApproved, setWebBridgeApproved] = useState(false);
  const [plugins, setPlugins] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [qrByInstance, setQrByInstance] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newConnOpen, setNewConnOpen] = useState(false);
  const [initialProvider, setInitialProvider] = useState<"dapi" | "oficial_meta" | "meta_coexistence" | null>(null);
  const [search, setSearch] = useState("");
  const [qrDialog, setQrDialog] = useState<{ instanceName: string; qr: string | null } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);

  const routeSearch = Route.useSearch();
  const [activeTab, setActiveTab] = useState<string>(routeSearch?.tab === "tracking" ? "tracking" : "canais");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (routeSearch?.tab === "tracking") {
      setActiveTab("tracking");
    }
  }, [routeSearch?.tab]);

  useEffect(() => {
    void refresh();
    void loadPlugins();
    void fetchGruposStatus()
      .then((st) => {
        if (!mountedRef.current) return;
        setGruposAtivos(st.gruposAtivos);
        if (st.prefs) {
          setGroupPrefs(st.prefs);
          if (company?.id) setCachedGroupPreferences(company.id, st.prefs);
        }
      })
      .catch(() => {});
    if (routeSearch?.tab === "instagram") setMetaDialog("instagram");
    else if (routeSearch?.tab === "facebook" || routeSearch?.tab === "messenger") setMetaDialog("facebook");
    else if (routeSearch?.tab === "telegram") setTelegramOpen(true);
    else if (routeSearch?.tab === "whatsapp") { setInitialProvider(null); setNewConnOpen(true); }
  }, [routeSearch?.tab]);

  useEffect(() => {
    const anyPending = instances.some(
      (i) => i.status !== "connected" && (i.provider === "dapi" || !i.provider),
    );
    if (anyPending) {
      if (!pollRef.current) {
        pollRef.current = setInterval(() => {
          if (typeof document !== "undefined" && document.hidden) return;
          if (!refreshInFlightRef.current) void refresh(true);
        }, 5000);
      }
    } else if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [instances]);

  async function loadPlugins() {
    try {
      const p = await listPlugins();
      if (mountedRef.current) setPlugins(p);
    } catch {}
  }

  async function refresh(silent = false) {
    if (silent && refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const listed: any = await listInstances();
      if (!mountedRef.current) return;
      if (typeof listed?.webBridgeEnabled === "boolean") {
        setWebBridgeApproved(listed.webBridgeEnabled);
      }
      const list: Instance[] = (listed?.instances ?? []).map((i: any) => {
        const status = i.status === "expired" ? "disconnected" : i.status;
        return {
          ...i,
          status,
          canal:
            i.provider === "meta_instagram"
              ? "instagram"
              : i.provider === "meta_messenger"
                ? "messenger"
                : i.provider === "telegram"
                  ? "telegram"
                  : "whatsapp",
        };
      });
      setInstances(list);
      for (const inst of list) {
        if (!mountedRef.current) return;
        if (inst.provider !== "dapi") continue;
        if (inst.status !== "connected") {
          try {
            const r: any = await check({ data: { instanceName: inst.instance_name } });
            if (!mountedRef.current) return;
            if (r?.qrBase64 && typeof r.qrBase64 === "string" && r.qrBase64.startsWith("data:image/")) {
              setQrByInstance((prev) => ({ ...prev, [inst.instance_name]: r.qrBase64 }));
            }
            if (r?.status === "connected") setQrByInstance((prev) => ({ ...prev, [inst.instance_name]: null }));
          } catch {}
        } else {
          setQrByInstance((prev) => ({ ...prev, [inst.instance_name]: null }));
        }
      }
    } catch (e: any) {
      if (!silent && mountedRef.current) {
        toast.error(e?.message || tr("Error al cargar las conexiones", "Erro ao carregar conexões", "Failed to load connections"));
      }
    } finally {
      refreshInFlightRef.current = false;
    }
  }

  async function doCreate(displayName: string) {
    setCreating(true);
    try {
      const r: any = await connect({ data: { instanceName: null, createNew: true, displayName, provider: "dapi" } });
      if (r?.error) { toast.error(r.error); return; }
      const instanceName = r?.instanceName as string;
      if (instanceName) {
        if (r?.qrBase64) setQrByInstance((prev) => ({ ...prev, [instanceName]: r.qrBase64 }));
        setQrDialog({ instanceName, qr: r?.qrBase64 ?? null });
        setNewConnOpen(false);
      }
      void plan.refresh();
      void refresh(true);
    } catch (e: any) { toast.error(e?.message || tr("Error al crear la conexión", "Falha ao criar conexão", "Failed to create connection")); }
    finally { setCreating(false); }
  }

  async function doReconnect(inst: Instance) {
    if (inst.provider === "oficial_meta") {
      setInitialProvider("meta_coexistence");
      setNewConnOpen(true);
      return;
    }
    if (inst.provider === "dapi_official" || inst.provider_type === "dapi_official") {
      await doReconfWebhook(inst);
      return;
    }
    setBusy(inst.instance_name);
    try {
      const r: any = await connect({ data: { instanceName: inst.instance_name, createNew: false, provider: "dapi" } });
      const targetName = r?.instanceName || inst.instance_name;
      if (r?.qrBase64) setQrByInstance((prev) => ({ ...prev, [targetName]: r.qrBase64 }));
      setQrDialog({ instanceName: targetName, qr: r?.qrBase64 ?? null });
      await refresh(true);
    } catch (e: any) { toast.error(e?.message || tr("Error al reconectar", "Falha ao reconectar", "Failed to reconnect")); }
    finally { setBusy(null); }
  }

  async function doTogglePause(inst: Instance) {
    setBusy(inst.instance_name);
    try {
      await setPaused({ data: { instanceName: inst.instance_name, paused: !inst.paused } });
      await refresh(true);
      toast.success(
        inst.paused
          ? tr("Conexión reanudada", "Conexão retomada", "Connection resumed")
          : tr("Conexión pausada — la IA no responderá", "Conexão pausada — a IA não vai responder", "Connection paused — AI will not reply"),
      );
    } catch (e: any) { toast.error(e?.message || tr("Error al pausar la conexión", "Falha ao pausar", "Failed to pause connection")); }
    finally { setBusy(null); }
  }

  async function doDisconnect(inst: Instance) {
    const isConn = inst.status === "connecting";
    const label = inst.numero || inst.instance_name;
    if (
      !confirm(
        isConn
          ? tr("¿Cancelar intento de conexión?", "Cancelar tentativa de conexão?", "Cancel connection attempt?")
          : tr(`¿Desconectar "${label}"?`, `Desconectar "${label}"?`, `Disconnect "${label}"?`),
      )
    ) return;
    setBusy(inst.instance_name);
    setInstances((prev) =>
      prev.map((i) =>
        i.instance_name === inst.instance_name ? { ...i, status: "disconnected" } : i,
      ),
    );
    try {
      const res: any = await disconnect({ data: { instanceName: inst.instance_name } });
      await refresh(true);
      if (res?.warning) {
        toast.info(res.warning);
      } else {
        toast.success(
          isConn
            ? tr("Conexión cancelada", "Conexão cancelada", "Connection cancelled")
            : tr("Desconectado", "Desconectado", "Disconnected"),
        );
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al desconectar", "Falha ao desconectar", "Failed to disconnect"));
      await refresh(true);
    } finally {
      setBusy(null);
    }
  }

  async function doDelete(inst: Instance) {
    if (
      !confirm(
        tr(
          "¿Eliminar conexión? La instancia se quitará y tendrás que volver a conectarla.",
          "Excluir conexão? A instância será removida e você precisará reconectar.",
          "Delete connection? The instance will be removed and you will need to reconnect it.",
        ),
      )
    ) return;
    setBusy(inst.instance_name);
    // Remoção otimista imediata para que o card suma da tela sem atrasos
    setInstances((prev) =>
      prev.filter(
        (i) => i.instance_name !== inst.instance_name && (!inst.id || i.id !== inst.id),
      ),
    );
    try {
      if ((inst.provider ?? "").startsWith("meta_")) {
        const { disconnectMetaChannel } = await import("@/lib/meta.functions");
        await disconnectMetaChannel({ data: { instanceName: inst.instance_name } } as any);
      } else {
        await removeInstance({ data: { instanceName: inst.instance_name } });
      }
      await refresh(true);
      await plan.refresh();
      if (expanded === inst.instance_name) setExpanded(null);
      toast.success(tr("Conexión eliminada", "Conexão excluída", "Connection deleted"));
    } catch (e: any) {
      toast.error(e?.message || tr("Error al eliminar la conexión", "Falha ao excluir conexão", "Failed to delete connection"));
      await refresh(true);
    } finally {
      setBusy(null);
    }
  }

  async function doReconfWebhook(inst: Instance) {
    setBusy(inst.instance_name);
    try {
      await reconfWebhook({ data: { instanceName: inst.instance_name } as any });
      toast.success(tr("Webhook sincronizado.", "Webhook sincronizado.", "Webhook synchronized."));
    } catch (e: any) { toast.error(e?.message || tr("Error al sincronizar el webhook", "Falha ao sincronizar webhook", "Failed to synchronize webhook")); }
    finally { setBusy(null); }
  }

  async function doSyncCoexHistory(inst: Instance) {
    setBusy(inst.instance_name);
    try {
      const res: any = await syncCoexHistory({ data: { instanceName: inst.instance_name } });
      await refresh(true);
      if (res?.ok) {
        toast.success(
          res.message ||
            tr(
              "¡Sincronización de 6 meses (Coexistencia) solicitada con éxito!",
              "Sincronização de 6 meses (Coexistência) solicitada com sucesso!",
              "6-month history sync (Coexistence) requested successfully!",
            ),
        );
      } else {
        toast.warning(
          res?.message ||
            tr(
              "No se pudo solicitar la sincronización retroactiva.",
              "Não foi possível solicitar a sincronização retroativa.",
              "Could not request retroactive history sync.",
            ),
        );
      }
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "Error al sincronizar el historial de Coexistencia",
            "Erro ao sincronizar histórico Coexistência",
            "Error synchronizing Coexistence history",
          ),
      );
    } finally {
      setBusy(null);
    }
  }

  function pluginName(slug: string, fallback: string) {
    return plugins.find((p) => p.slug === slug)?.nome || fallback;
  }

  const FREE_KEYS = ["instagram", "messenger", "telegram"];
  const WA_KEYS = ["dapi", "dapi_official", "oficial_meta"];
  const waInstances = instances.filter((i) => WA_KEYS.includes((i.provider ?? "dapi") as string));
  const waUsed = waInstances.filter((i) => (i.provider ?? "dapi") === "dapi").length;
  const waOfficialUsed = waInstances.filter((i) => i.provider === "dapi_official" || i.provider === "oficial_meta").length;
  const waLimit = plan.limites.instancias;
  const waOfficialLimit = (plan.limites as any).instancias_oficiais;
  const webBridgeAllowedForNew = betaConfig.unofficialWhatsAppEnabled || webBridgeApproved;
  const showWebBridgeCard = webBridgeAllowedForNew || waUsed > 0;
  const isUnlimited = showWebBridgeCard
    ? waLimit >= 1000000
    : waOfficialLimit == null || waOfficialLimit >= 1000000;
  const canAddWa = waLimit >= 1000000 || waUsed < waLimit;
  const canAddOfficial = waOfficialLimit == null || waOfficialLimit >= 1000000 || waOfficialUsed < waOfficialLimit;
  const canAddChannel = (key: string) => {
    if (FREE_KEYS.includes(key)) return true;
    if (key === "oficial_meta" || key === "dapi_official" || key === "meta_coexistence") return canAddOfficial;
    return webBridgeAllowedForNew && canAddWa;
  };
  const canAdd = canAddOfficial || (webBridgeAllowedForNew && canAddWa);
  const badgeUsed = showWebBridgeCard ? waUsed : waOfficialUsed;
  const badgeLimit = showWebBridgeCard ? waLimit : (waOfficialLimit ?? 1000000);

  const pluginAtivo = (slug: string) =>
    plugins.some(
      (p) => p.slug === slug && p.instalado && p.ativo && p.liberado !== false && p.status === "ativo",
    );

  type Channel = {
    key: string;
    title: string;
    desc?: string;
    badge?: string;
    icon: React.ReactNode;
    match: (i: Instance) => boolean;
    onIntegrate: () => void;
    multi?: boolean;
  };

  const channels: Channel[] = [
    {
      key: "meta_tracking",
      title: t("connection.meta_tracking_title", undefined, "Meta Pixel & Conversions API (CAPI)"),
      desc: t("connection.meta_tracking_desc", undefined, "Rastreo de Anúncios · Configuração do Pixel, Dataset ID e conversões automáticas para Meta Ads"),
      badge: t("connection.meta_tracking_badge", undefined, "Pixel & CAPI"),
      icon: <Activity className="size-6 text-blue-500" />,
      match: () => false,
      onIntegrate: () => setActiveTab("tracking"),
      multi: false,
    },
    ...(showWebBridgeCard
      ? [
          {
            key: "dapi",
            title: t("connection.dapi_title", undefined, "Web Bridge"),
            desc: t("connection.dapi_desc", undefined, tr("Conexión directa por enlace web o código de vinculación", "Conexão direta por link web ou código de pareamento", "Direct connection via web link or pairing code")),
            badge: t("connection.dapi_badge", undefined, "Web Bridge"),
            icon: <WhatsAppGlyph className="size-6 text-emerald-500" />,
            match: (i: Instance) => {
              const p = i.provider ?? i.provider_type ?? "dapi";
              return (p === "dapi" || !p) && p !== "dapi_official" && p !== "official";
            },
            onIntegrate: () => { setInitialProvider("dapi"); setNewConnOpen(true); },
            multi: true,
          },
        ]
      : []),
    {
      key: "dapi_official",
      title: t("connection.official_title", undefined, "WhatsApp API Oficial Meta (Cloud API)"),
      desc: t("connection.official_desc", undefined, "Oficial Meta · Sem risco de bloqueio, com templates HSM e selo"),
      badge: t("connection.official_badge", undefined, "API Oficial Meta"),
      icon: <WhatsAppGlyph className="size-6 text-[#25D366]" />,
      match: (i) => {
        const p = i.provider ?? i.provider_type;
        return p === "dapi_official" || p === "official";
      },
      onIntegrate: () => { setInitialProvider("oficial_meta"); setNewConnOpen(true); },
      multi: true,
    },
    {
      key: "oficial_meta",
      title: t("connection.meta_coex_title", undefined, "WhatsApp Oficial (Meta Coexistência)"),
      desc: t("connection.meta_coex_desc", undefined, "Direto Meta · Embedded Signup oficial mantendo o WhatsApp Business no celular"),
      badge: t("connection.meta_coex_badge", undefined, "Direto Meta"),
      icon: <WhatsAppGlyph className="size-6 text-indigo-600" />,
      match: (i) => i.provider === "oficial_meta",
      onIntegrate: () => { setInitialProvider("meta_coexistence"); setNewConnOpen(true); },
      multi: true,
    },
  ];

  if (pluginAtivo("telegram")) {
    channels.push({
      key: "telegram",
      title: pluginName("telegram", "Telegram"),
      desc: t("connection.telegram_desc", undefined, "Conexão de bot via BotFather"),
      badge: t("connection.telegram_badge", undefined, "Bot API"),
      icon: <TelegramGlyph className="size-6 text-[#229ED9]" />,
      match: (i) => i.provider === "telegram",
      onIntegrate: () => setTelegramOpen(true),
      multi: true,
    });
  }

  if (betaConfig.metaChannelsEnabled) {
    channels.push({
      key: "instagram",
      title: pluginName("instagram", "Instagram Direct"),
      desc: t("connection.instagram_desc", undefined, "Mensagens diretas do Instagram via Meta Graph API"),
      badge: t("connection.instagram_badge", undefined, "Oficial Meta"),
      icon: <InstagramGlyph className="size-6 text-[#E4405F]" />,
      match: (i) => i.provider === "meta_instagram",
      onIntegrate: () => setMetaDialog("instagram"),
      multi: true,
    });
    channels.push({
      key: "messenger",
      title: pluginName("messenger", "Facebook Messenger"),
      desc: t("connection.messenger_desc", undefined, "Páginas do Facebook via Meta Graph API"),
      badge: t("connection.messenger_badge", undefined, "Oficial Meta"),
      icon: <MessengerGlyph className="size-6 text-[#0084FF]" />,
      match: (i) => i.provider === "meta_messenger",
      onIntegrate: () => setMetaDialog("facebook"),
      multi: true,
    });
  }

  const totalConectadas = instances.filter((i) => i.status === "connected").length;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="max-w-5xl mx-auto space-y-4 sm:space-y-6 px-0 sm:px-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
              {t("connection.title", undefined, "Conexões")} <HelpTip text={t("connection.subtitle", undefined, "Cada card é um canal. Ao conectar, a conta aparece dentro do próprio card.")} />
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {plan.loading
                ? tr("Cargando conexiones...", "Carregando conexões...", "Loading connections...")
                : totalConectadas > 0
                  ? `${totalConectadas} ${tr("cuenta(s) conectada(s)", "conta(s) conectada(s)", "connected account(s)")}`
                  : t("connection.no_connected_accounts", undefined, tr("Ninguna cuenta conectada todavía.", "Nenhuma conta conectada ainda.", "No accounts connected yet."))}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!plan.loading && (
              <div className="hidden sm:block">
                <PlanUsageBadge label={tr("conexiones", "conexões", "connections")} used={badgeUsed} limit={badgeLimit} />
              </div>
            )}
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => {
                setInitialProvider(null);
                setNewConnOpen(true);
              }}
              disabled={!canAdd}
            >
              <Plus className="size-4" /> {t("connection.new_connection", undefined, "Nova Conexão")}
            </Button>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="bg-muted/60 p-1 rounded-lg">
            <TabsTrigger value="canais" className="gap-2 text-xs sm:text-sm">
              <Smartphone className="size-4" />
              {t("connection.channels_tab", undefined, "Canais de Atendimento")}
            </TabsTrigger>
            <TabsTrigger value="tracking" className="gap-2 text-xs sm:text-sm data-[state=active]:text-blue-600 dark:data-[state=active]:text-blue-400">
              <Activity className="size-4 text-blue-500" />
              {t("connection.tracking_tab", undefined, "Tracking (Pixel & Meta CAPI)")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="canais" className="space-y-4 sm:space-y-6">
        {instances.length > 3 && (
          <div className="relative w-full sm:max-w-sm">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("connection.search_account", undefined, "Buscar conta...")} className="pl-9 h-9" />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {channels.map((ch) => {
            const accounts = instances.filter(ch.match).filter((i) => {
              if (!search) return true;
              const q = search.toLowerCase();
              return (i.numero || "").toLowerCase().includes(q) || (i.display_name || "").toLowerCase().includes(q) || i.instance_name.toLowerCase().includes(q);
            });
            const connected = accounts.some((a) => a.status === "connected");
            return (
              <Card key={ch.key} className={`overflow-hidden transition-colors ${connected ? "border-emerald-500/40" : ""}`}>
                <div className="flex items-center gap-3 p-4">
                  <div className={`size-12 rounded-xl flex items-center justify-center shrink-0 ${connected ? "bg-emerald-500/10" : "bg-muted"}`}>
                    {ch.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm truncate">{ch.title}</span>
                      {ch.badge && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-normal text-muted-foreground">
                          {ch.badge}
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {accounts.length === 0
                        ? ch.desc || (FREE_KEYS.includes(ch.key)
                            ? tr("Ninguna cuenta · gratis", "Nenhuma conta · grátis", "No accounts · free")
                            : tr("Ninguna cuenta", "Nenhuma conta", "No accounts"))
                        : `${accounts.length} ${accounts.length > 1
                            ? tr("cuentas", "contas", "accounts")
                            : tr("cuenta", "conta", "account")}`}
                    </div>
                  </div>
                  {accounts.length === 0 ? (
                    <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={ch.onIntegrate} disabled={!canAddChannel(ch.key)}>
                      <Plug className="size-3.5" /> {t("connection.integrate", undefined, "Integrar")}
                    </Button>
                  ) : ch.multi && canAddChannel(ch.key) ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="outline" size="icon" className="size-8" onClick={ch.onIntegrate}>
                          <Plus className="size-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("connection.add_another_account", undefined, "Adicionar outra conta")}</TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>

                {accounts.length > 0 && (
                  <div className="divide-y border-t">
                    {accounts.map((inst) => {
                      const isBusy = busy === inst.instance_name;
                      const isOpen = expanded === inst.instance_name;
                      const isOfficial = inst.provider === "dapi_official" || inst.provider === "oficial_meta" || inst.provider_type === "dapi_official" || inst.provider === "official";
                      return (
                        <div key={inst.instance_name} className="bg-muted/20">
                          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                            <button className="flex items-center gap-2 min-w-0 flex-1 text-left" onClick={() => setExpanded(isOpen ? null : inst.instance_name)}>
                              <span className="text-sm font-medium truncate">{inst.display_name || inst.numero || tr("Nueva conexión", "Nova conexão", "New connection")}</span>
                              <StatusBadge status={inst.status} paused={inst.paused} />
                              {isOfficial ? (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700 border-blue-500/30">
                                  {t("connection.official_badge", undefined, "API Oficial Meta")}
                                </Badge>
                              ) : inst.provider === "dapi" ? (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-emerald-500/10 text-emerald-700 border-emerald-500/30">
                                  {t("connection.dapi_badge", undefined, "Web Bridge")}
                                </Badge>
                              ) : null}
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {inst.provider === "oficial_meta" ? (
                                <IconAction
                                  tip={tr("Reconectar WhatsApp Oficial (Meta)", "Reconectar WhatsApp Oficial (Meta)", "Reconnect Official WhatsApp (Meta)")}
                                  onClick={() => doReconnect(inst)}
                                  disabled={isBusy}
                                >
                                  <RefreshCw className="size-4 text-indigo-600" />
                                </IconAction>
                              ) : isOfficial ? (
                                <>
                                  <IconAction tip={t("connection.sync_coex_history", undefined, "Sincronizar Histórico Coexistência (6 meses)")} onClick={() => doSyncCoexHistory(inst)} disabled={isBusy || inst.status !== "connected"}>
                                    <History className="size-4 text-blue-600" />
                                  </IconAction>
                                  <IconAction tip={t("connection.sync_webhook", undefined, "Sincronizar Webhook Oficial")} onClick={() => doReconfWebhook(inst)} disabled={isBusy}>
                                    <Plug className="size-4" />
                                  </IconAction>
                                </>
                              ) : inst.provider === "dapi" ? (
                                <>
                                  <IconAction tip={t("connection.reconnect_qr", undefined, "Reconectar / Gerar QR")} onClick={() => doReconnect(inst)} disabled={isBusy}>
                                    <QrCode className="size-4" />
                                  </IconAction>
                                  {inst.id && (
                                    <IconAction
                                      tip={t("connection.manage_groups_line", undefined, "Configurar grupos de esta línea")}
                                      onClick={() => {
                                        setGroupManagerInstanceId(inst.id ?? null);
                                        setGroupManagerOpen(true);
                                      }}
                                    >
                                      <Users className="size-4 text-emerald-600" />
                                    </IconAction>
                                  )}
                                </>
                              ) : null}
                              <IconAction tip={inst.paused ? t("connection.resume", undefined, "Retomar") : t("connection.pause", undefined, "Pausar")} onClick={() => doTogglePause(inst)} disabled={isBusy || inst.status !== "connected"}>
                                {inst.paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                              </IconAction>
                              {(inst.status === "connected" || inst.status === "connecting") && (inst.provider === "dapi" || isOfficial) && (
                                <IconAction tip={inst.status === "connecting" ? t("connection.cancel_connection", undefined, "Cancelar conexão") : t("connection.disconnect", undefined, "Desconectar")} onClick={() => doDisconnect(inst)} disabled={isBusy}>
                                  <Power className="size-4" />
                                </IconAction>
                              )}
                              <IconAction tip={t("connection.delete_connection", undefined, "Excluir conexão")} onClick={() => doDelete(inst)} disabled={isBusy} destructive>
                                <Trash2 className="size-4" />
                              </IconAction>
                              <Button variant="ghost" size="icon" className="size-8" onClick={() => setExpanded(isOpen ? null : inst.instance_name)}>
                                {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                              </Button>
                            </div>
                          </div>
                          {isOpen && (
                            <div className="px-4 pb-4 text-sm border-t pt-3 space-y-3">
                              <div className="grid grid-cols-2 gap-3">
                                <DetailRow label={tr("Nombre", "Nome", "Name")} value={inst.display_name || "—"} />
                                <DetailRow label={tr("Número", "Número", "Number")} value={inst.numero || "—"} />
                                <DetailRow label={tr("Proveedor", "Provedor", "Provider")} value={providerLabel(inst.provider)} />
                                <DetailRow label={tr("Última actualización", "Última atualização", "Last updated")} value={inst.updated_at ? new Date(inst.updated_at).toLocaleString() : "—"} />
                              </div>
                              {inst.provider === "dapi" && inst.id && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium">{tr("Capturar grupos en esta línea", "Capturar grupos nesta linha", "Capture groups on this line")}</div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {gruposAtivos
                                        ? tr("Controla si esta conexión recibe grupos en el CRM.", "Controla se esta conexão recebe grupos no CRM.", "Controls whether this connection receives groups in the CRM.")
                                        : tr("Activa el módulo de Grupos abajo para recibirlos aquí.", "Ative o módulo de Grupos abaixo para recebê-los aqui.", "Enable the Groups module below to receive them here.")}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 text-xs gap-1"
                                      onClick={() => {
                                        setGroupManagerInstanceId(inst.id ?? null);
                                        setGroupManagerOpen(true);
                                      }}
                                    >
                                      <Settings2 className="size-3" />
                                      {tr("Configurar", "Configurar", "Configure")}
                                    </Button>
                                    <Switch
                                      checked={!groupPrefs.disabledInstanceIds.includes(inst.id)}
                                      disabled={savingGroupPrefs || !gruposAtivos}
                                      onCheckedChange={async (checked) => {
                                        if (!inst.id) return;
                                        setSavingGroupPrefs(true);
                                        try {
                                          const next = await saveGlobalGroupPrefsFn({
                                            data: { instanceId: inst.id, instanceGroupsEnabled: checked },
                                          });
                                          setGroupPrefs(next);
                                          if (company?.id) setCachedGroupPreferences(company.id, next);
                                          toast.success(
                                            checked
                                              ? tr("Grupos activados en esta línea.", "Grupos ativados nesta linha.", "Groups enabled on this line.")
                                              : tr("Grupos desactivados en esta línea.", "Grupos desativados nesta linha.", "Groups disabled on this line."),
                                          );
                                        } catch (e: any) {
                                          toast.error(e?.message || tr("No se pudo actualizar esta línea.", "Não foi possível atualizar esta linha.", "Could not update this line."));
                                        } finally {
                                          setSavingGroupPrefs(false);
                                        }
                                      }}
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>

        {/* Card de configuración de Grupos (solo visible cuando Web Bridge está aprobado o ya hay líneas activas) */}
        {showWebBridgeCard && (() => {
          const dapiAccounts = instances.filter((i) => (i.provider ?? i.provider_type ?? "dapi") === "dapi");
          const hasConnectedDapi = dapiAccounts.some((i) => i.status === "connected" || i.status === "open");
          return (
            <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-border">
              <div className="flex items-start gap-3 min-w-0">
                <div className={`size-11 rounded-xl flex items-center justify-center shrink-0 ${gruposAtivos ? "bg-emerald-500/10 text-emerald-600" : "bg-muted text-muted-foreground"}`}>
                  <Users className="size-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">
                      {t("connection.groups_title", undefined, tr("Grupos (Web Bridge)", "Grupos (Web Bridge)", "Groups (Web Bridge)"))}
                    </span>
                    <Badge variant={gruposAtivos ? "default" : "outline"} className="text-[10px] px-1.5 py-0 h-4">
                      {gruposAtivos ? t("common.active", undefined, "Activo") : t("common.inactive", undefined, "Inactivo")}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("connection.groups_desc", undefined, tr("Permite recibir y responder mensajes de grupos en el Inbox (atención 100% humana, sin crear leads ni activar IA). Requiere conexión Web Bridge.", "Permite receber e responder mensagens de grupos na Caixa de Entrada (atendimento 100% humano, sem criar leads nem ativar IA). Requer conexão Web Bridge.", "Allows receiving and replying to group messages in Inbox (100% human support, no lead creation or AI). Requires Web Bridge connection."))}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-end sm:self-center">
                {gruposAtivos && (
                  <>
                    <Button
                      type="button"
                      variant={groupPrefs.silenceGroupNotifications ? "secondary" : "outline"}
                      size="sm"
                      className={`h-8 gap-1.5 text-xs ${groupPrefs.silenceGroupNotifications ? "text-amber-700 dark:text-amber-300 border-amber-400/60" : ""}`}
                      disabled={savingGroupPrefs}
                      title={tr(
                        "Apagar sonidos y alertas de escritorio solo para grupos",
                        "Desativar sons e alertas de área de trabalho apenas para grupos",
                        "Mute sounds and desktop alerts for groups only",
                      )}
                      onClick={async () => {
                        setSavingGroupPrefs(true);
                        try {
                          const next = await saveGlobalGroupPrefsFn({
                            data: { silenceGroupNotifications: !groupPrefs.silenceGroupNotifications },
                          });
                          setGroupPrefs(next);
                          if (company?.id) setCachedGroupPreferences(company.id, next);
                          toast.success(
                            next.silenceGroupNotifications
                              ? tr("Notificaciones de grupos silenciadas.", "Notificações de grupos silenciadas.", "Group notifications muted.")
                              : tr("Notificaciones de grupos activadas.", "Notificações de grupos ativadas.", "Group notifications enabled."),
                          );
                        } catch (e: any) {
                          toast.error(e?.message || tr("No se pudo guardar.", "Não foi possível salvar.", "Could not save."));
                        } finally {
                          setSavingGroupPrefs(false);
                        }
                      }}
                    >
                      {groupPrefs.silenceGroupNotifications ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
                      {groupPrefs.silenceGroupNotifications
                        ? tr("Grupos silenciados", "Grupos silenciados", "Groups muted")
                        : tr("Silenciar grupos", "Silenciar grupos", "Mute groups")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => {
                        setGroupManagerInstanceId(null);
                        setGroupManagerOpen(true);
                      }}
                    >
                      <Settings2 className="size-3.5" />
                      {t("connection.manage_groups", undefined, "Gestionar grupos")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      disabled={syncingGrupos || !hasConnectedDapi}
                      onClick={async () => {
                        setSyncingGrupos(true);
                        try {
                          const res = await syncGruposFn();
                          toast.success(
                            t("connection.groups_synced", { count: String(res.synced) }, `${res.synced} grupo(s) sincronizado(s).`),
                          );
                        } catch (e: any) {
                          toast.error(e?.message || t("connection.groups_sync_error", undefined, "Error al sincronizar grupos"));
                        } finally {
                          setSyncingGrupos(false);
                        }
                      }}
                    >
                      <RefreshCw className={`size-3.5 ${syncingGrupos ? "animate-spin" : ""}`} />
                      {t("connection.sync_groups", undefined, "Sincronizar grupos")}
                    </Button>
                  </>
                )}
                <Switch
                  checked={gruposAtivos}
                  disabled={togglingGrupos || (dapiAccounts.length === 0 && !gruposAtivos)}
                  onCheckedChange={async (checked) => {
                    setTogglingGrupos(true);
                    try {
                      const res = await toggleGruposFn({ data: { ativo: checked } });
                      invalidateAppContextCache();
                      setGruposAtivos(res.gruposAtivos);
                      toast.success(
                        checked
                          ? t("connection.groups_enabled", undefined, "Grupos habilitados. Ya aparecerán en Conversaciones.")
                          : t("connection.groups_disabled", undefined, "Grupos desactivados."),
                      );
                    } catch (e: any) {
                      toast.error(e?.message || t("common.error", undefined, "Error al guardar"));
                    } finally {
                      setTogglingGrupos(false);
                    }
                  }}
                />
              </div>
            </Card>
          );
        })()}

        {!isUnlimited && !canAdd && (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-center space-y-2 max-w-md mx-auto">
            <p className="text-sm font-semibold text-foreground">
              {tr(
                `Límite de conexiones alcanzado (${badgeUsed}/${badgeLimit})`,
                `Limite de conexões atingido (${badgeUsed}/${badgeLimit})`,
                `Connection limit reached (${badgeUsed}/${badgeLimit})`,
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {tr(
                `Tu plan actual incluye ${badgeLimit} ${badgeLimit === 1 ? "línea" : "líneas"}. Puedes añadir conexiones adicionales por separado o subir de plan para conectar más números.`,
                `Seu plano atual inclui ${badgeLimit} ${badgeLimit === 1 ? "linha" : "linhas"}. Você pode adicionar conexões extras ou fazer upgrade para conectar mais números.`,
                `Your current plan includes ${badgeLimit} ${badgeLimit === 1 ? "line" : "lines"}. You can add extra connections or upgrade your plan to connect more numbers.`,
              )}
            </p>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => window.location.href = "/app/configuracoes"}>
              <Plus className="size-3.5" /> {tr("Adquirir línea adicional", "Adquirir linha adicional", "Add extra line")}
            </Button>
          </div>
        )}
          </TabsContent>

          <TabsContent value="tracking" className="space-y-4">
            <MetaCapiCard />
          </TabsContent>
        </Tabs>

        <MetaOAuthHandler onConnected={() => void refresh()} />

        <MetaConnectDialog
          open={!!metaDialog}
          mode={metaDialog ?? "facebook"}
          onOpenChange={(v) => { if (!v) setMetaDialog(null); }}
        />

        <GroupManagerDialog
          open={groupManagerOpen}
          onOpenChange={setGroupManagerOpen}
          companyId={company?.id}
          gruposAtivos={gruposAtivos}
          dapiAccounts={instances
            .filter((i): i is Instance & { id: string } => Boolean(i.id) && (i.provider ?? i.provider_type ?? "dapi") === "dapi")
            .map((i) => ({
              id: i.id,
              instance_name: i.instance_name,
              display_name: i.display_name,
              numero: i.numero,
              status: i.status,
            }))}
          initialInstanceId={groupManagerInstanceId}
          onPrefsUpdated={(next) => setGroupPrefs(next)}
        />

        <TelegramConnectDialog
          open={telegramOpen}
          onOpenChange={setTelegramOpen}
          onConnected={() => void refresh()}
        />

        <NovaConexaoDialog
          open={newConnOpen}
          onOpenChange={(v) => {
            setNewConnOpen(v);
            if (!v) setInitialProvider(null);
          }}
          initialProvider={initialProvider}
          webBridgeEnabled={webBridgeAllowedForNew}
          creating={creating}
          companyId={company?.id ?? null}
          userId={user?.id ?? null}
          onCreateDapi={async (displayName) => {
            await doCreate(displayName);
          }}
          onCreateDapiOfficial={async (params) => {
            setCreating(true);
            try {
              await connectOfficial({ data: params });
              setNewConnOpen(false);
              await refresh(true);
              await plan.refresh();
              toast.success(
                tr(
                  "¡WhatsApp Oficial (Meta Cloud API) conectado!",
                  "WhatsApp Oficial (Meta Cloud API) conectado!",
                  "Official WhatsApp (Meta Cloud API) connected!",
                ),
              );
            } catch (e: any) {
              toast.error(
                e?.message ||
                  tr(
                    "Error al conectar WhatsApp Oficial",
                    "Falha ao conectar WhatsApp Oficial",
                    "Failed to connect Official WhatsApp",
                  ),
              );
            } finally {
              setCreating(false);
            }
          }}
          onConnectedMetaCoexistence={async () => {
            setNewConnOpen(false);
            await refresh(true);
            await plan.refresh();
            toast.success(
              tr(
                "¡WhatsApp Oficial (Meta Coexistencia) conectado!",
                "WhatsApp Oficial (Meta Coexistência) conectado!",
                "Official WhatsApp (Meta Coexistence) connected!",
              ),
            );
          }}
        />

        <QrCodeDialog
          open={!!qrDialog}
          instanceName={qrDialog?.instanceName ?? null}
          initialQr={qrDialog?.qr ?? null}
          onOpenChange={(v) => { if (!v) setQrDialog(null); }}
          onConnected={() => { void refresh(true); void plan.refresh(); }}
        />
      </div>
    </TooltipProvider>
  );
}

function StatusBadge({ status, paused }: { status: string; paused?: boolean }) {
  const { tr } = useLanguage();
  if (paused) return <Badge variant="outline" className="bg-amber-500/15 text-amber-700 border-amber-500/30 gap-1.5"><Pause className="size-3" /> {tr("Pausada", "Pausada", "Paused")}</Badge>;
  if (status === "connected") return <Badge className="bg-emerald-600 hover:bg-emerald-600 gap-1.5"><span className="size-1.5 rounded-full bg-white animate-pulse" /> {tr("Conectado", "Conectado", "Connected")}</Badge>;
  if (status === "connecting" || status === "pending" || status === "reconnecting") return <Badge variant="secondary" className="bg-amber-500/15 text-amber-700 gap-1.5"><Loader2 className="size-3 animate-spin" /> {status === "pending" ? tr("Esperando evento", "Aguardando evento", "Awaiting event") : status === "reconnecting" ? tr("Reconectando", "Reconectando", "Reconnecting") : tr("Conectando", "Conectando", "Connecting")}</Badge>;
  return <Badge variant="outline" className="gap-1.5"><WifiOff className="size-3" /> {tr("Desconectado", "Desconectado", "Disconnected")}</Badge>;
}

function IconAction({ children, tip, onClick, disabled, destructive }: { children: React.ReactNode; tip: string; onClick: () => void; disabled?: boolean; destructive?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={`size-8 ${destructive ? "text-destructive hover:text-destructive hover:bg-destructive/10" : ""}`}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium truncate">{value}</div>
    </div>
  );
}
