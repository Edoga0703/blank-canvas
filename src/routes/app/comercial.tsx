import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useMemo, useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { brand } from "@/config/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KpiCard, MetaCard } from "@/components/comercial/comercial-widgets";
import { PeriodFilter, defaultPeriod, type PeriodValue } from "@/components/comercial/period-filter";
import { VendaDialog, type VendaRow } from "@/components/comercial/venda-dialog";
import { MetaDialog, type MetaTarget } from "@/components/comercial/meta-dialog";
import { ProdutoEditDialog } from "@/components/catalogo/produto-edit-dialog";
import { saveProduto, deleteProduto, listProdutos, type Produto } from "@/lib/produtos.functions";
import { deleteSale } from "@/lib/comercial.functions";
import { getComercialStats, getTeamPerformance, getProductStats, getProductsPerformance, getReportsData } from "@/lib/comercial-stats.functions";
import { exportCSV, printReport } from "@/lib/comercial-export";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
const SalesSummaryChart = lazy(() =>
  import("@/components/comercial/sales-summary-chart").then((m) => ({ default: m.SalesSummaryChart })),
);
import { HelpTip } from "@/components/help-tip";
import {
  DollarSign, Receipt, TrendingUp, Target, Users, BarChart3, Search, Plus,
  MoreVertical, Trash2, Pencil, Trophy, Download, Edit3, ShoppingBag, Loader2,
} from "lucide-react";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/comercial")({
  beforeLoad: ({ context }) => requirePermission(context, "relatorios.view"),
  head: () => ({
    meta: [
      { title: `${brand.name} — Comercial` },
      { name: "description", content: "Gestão de vendas, metas, produtos e relatórios comerciais no Capiconversa." },
      { property: "og:title", content: `${brand.name} — Comercial` },
      { property: "og:description", content: "Gestão de vendas, metas, produtos e relatórios comerciais no Capiconversa." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ComercialPage,
});

function ComercialPage() {
  const { t, language, localeCode, currency, formatCurrency, formatDate, tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const fmtBRL = useCallback((cents: number) => formatCurrency((cents || 0) / 100), [formatCurrency]);
  const fmtDate = useCallback((iso?: string | null) => (iso ? formatDate(iso, { day: "2-digit", month: "short", year: "2-digit" }) : "—"), [formatDate]);
  const reports = useMemo(() => ([
    { key: "resumo-vendas", label: tr("Resumen de ventas", "Resumo de vendas", "Sales summary"), icon: BarChart3 },
    { key: "desempenho-equipe", label: tr("Desempeño del equipo", "Desempenho da equipe", "Team performance"), icon: Users },
    { key: "produtos-servicos", label: tr("Productos y servicios", "Produtos e serviços", "Products & services"), icon: Receipt },
    { key: "metas-relatorio", label: tr("Metas", "Metas", "Goals"), icon: Target },
  ] as const), [tr]);
  const getPresetLabel = useCallback((pv: PeriodValue) => {
    if (pv.preset === "mes") return tr("Este mes", "Este mês", "This month");
    if (pv.preset === "mes-anterior") return tr("Mes anterior", "Mês anterior", "Previous month");
    if (pv.preset === "7") return tr("Últimos 7 días", "Últimos 7 dias", "Last 7 days");
    if (pv.preset === "30") return tr("Últimos 30 días", "Últimos 30 dias", "Last 30 days");
    if (pv.preset === "90") return tr("Últimos 90 días", "Últimos 90 dias", "Last 90 days");
    return pv.label;
  }, [tr]);
  const ctx = Route.useRouteContext();
  const companyId = ctx.company?.id ?? "";
  const qc = useQueryClient();

  const statsFn = useServerFn(getComercialStats);
  const teamFn = useServerFn(getTeamPerformance);
  const productStatsFn = useServerFn(getProductStats);
  const productsPerformanceFn = useServerFn(getProductsPerformance);
  const reportsDataFn = useServerFn(getReportsData);
  const saveProdutoFn = useServerFn(saveProduto);
  const deleteProdutoFn = useServerFn(deleteProduto);
  const listProdutosFn = useServerFn(listProdutos);
  const deleteSaleFn = useServerFn(deleteSale);

  const [tab, setTab] = useState("visao-geral");
  const [periodoGeral, setPeriodoGeral] = useState<PeriodValue>(() => defaultPeriod(language));
  const [periodoVendas, setPeriodoVendas] = useState<PeriodValue>(() => defaultPeriod(language));
  const [activeReport, setActiveReport] = useState<string>("resumo-vendas");

  const [selectedVenda, setSelectedVenda] = useState<any>(null);
  const [vendaDialog, setVendaDialog] = useState<{ open: boolean; venda?: VendaRow | null }>({ open: false });
  const [metaDialog, setMetaDialog] = useState<{ open: boolean; target?: MetaTarget | null }>({ open: false });
  const [produtoDialog, setProdutoDialog] = useState<Partial<Produto> | null>(null);
  const [rankingOpen, setRankingOpen] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const [busca, setBusca] = useState("");
  const [fItem, setFItem] = useState("todos");
  const [fCanal, setFCanal] = useState("todos");
  const [fVendedor, setFVendedor] = useState("todos");
  const [buscaProduto, setBuscaProduto] = useState("");
  const [vendas, setVendas] = useState<any[]>([]);
  const [totalVendasPeriodo, setTotalVendasPeriodo] = useState(0);
  const [loadingVendas, setLoadingVendas] = useState(true);

  const rangeGeral = periodoGeral.range;
  const rangeVendas = periodoVendas.range;
  const clientTzOffsetMin = useMemo(() => new Date().getTimezoneOffset(), []);
  const selectedYearMonth = useMemo(() => {
    const d = new Date(new Date(rangeGeral.from).getTime() - clientTzOffsetMin * 60_000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }, [rangeGeral.from, clientTzOffsetMin]);
  const handlePeriodoGeralChange = useCallback((next: PeriodValue) => {
    setPeriodoGeral(next);
    setPeriodoVendas(next);
  }, []);

  const statsQ = useQuery({
    queryKey: ["comercial-stats", companyId, rangeGeral.from, rangeGeral.to, clientTzOffsetMin],
    queryFn: () => statsFn({ data: { companyId, from: rangeGeral.from, to: rangeGeral.to, tzOffsetMin: clientTzOffsetMin } }),
    enabled: !!companyId,
  });
  const teamQ = useQuery({
    queryKey: ["team-performance", companyId, rangeGeral.from, rangeGeral.to, clientTzOffsetMin],
    queryFn: () => teamFn({ data: { companyId, from: rangeGeral.from, to: rangeGeral.to, tzOffsetMin: clientTzOffsetMin } }),
    enabled: !!companyId,
  });
  const productStatsQ = useQuery({
    queryKey: ["product-stats", companyId, rangeGeral.from, rangeGeral.to],
    queryFn: () => productStatsFn({ data: { companyId, from: rangeGeral.from, to: rangeGeral.to } }),
    enabled: !!companyId,
  });
  const productsPerformanceQ = useQuery({
    queryKey: ["products-performance", companyId, rangeGeral.from, rangeGeral.to],
    queryFn: () => productsPerformanceFn({ data: { companyId, from: rangeGeral.from, to: rangeGeral.to } }),
    enabled: !!companyId,
  });
  const reportsDataQ = useQuery({
    queryKey: ["reports-data", companyId, rangeGeral.from, rangeGeral.to, clientTzOffsetMin, localeCode],
    queryFn: () => reportsDataFn({ data: { companyId, from: rangeGeral.from, to: rangeGeral.to, tzOffsetMin: clientTzOffsetMin, locale: localeCode } }),
    enabled: !!companyId,
  });

  const stats = statsQ.data ?? { receitaMes: 0, vendasRealizadas: 0, variacaoReceita: 0, ticketMedio: 0, metaGeral: 0, metaAlcancada: 0 };
  const team = (teamQ.data ?? []) as any[];
  const productStats = productStatsQ.data ?? { produtosAtivos: 0, maisVendido: "—", receitaProdutos: 0 };
  const productsPerformance = (productsPerformanceQ.data ?? []) as any[];
  const reportsData = reportsDataQ.data ?? { chart: [] };

  const members = useMemo(() => team.map((t) => ({ user_id: t.user_id, nome: t.nome })), [team]);

  const loadVendas = useCallback(async () => {
    if (!companyId) return;
    setLoadingVendas(true);
    try {
      const { data, count, error } = await supabase
        .from("crm_venda")
        .select("*", { count: "exact" })
        .eq("company_id", companyId)
        .gte("vendido_em", rangeVendas.from)
        .lt("vendido_em", rangeVendas.to)
        .order("vendido_em", { ascending: false })
        .limit(500);
      if (error) throw error;
      setVendas(data || []);
      setTotalVendasPeriodo(count ?? (data || []).length);
    } catch {
      toast.error(tr("Error al cargar las ventas", "Erro ao carregar vendas", "Failed to load sales"));
    } finally {
      setLoadingVendas(false);
    }
  }, [companyId, rangeVendas.from, rangeVendas.to, tr]);

  useEffect(() => { void loadVendas(); }, [loadVendas]);

  const refreshAll = useCallback(() => {
    void loadVendas();
    ["comercial-stats", "team-performance", "product-stats", "products-performance", "reports-data"].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }),
    );
  }, [loadVendas, qc]);

  const sellerMap = useMemo(() => {
    const m = new Map<string, { nome: string; avatar_url?: string | null }>();
    team.forEach((t) => { if (t?.user_id) m.set(t.user_id, { nome: t.nome, avatar_url: t.avatar_url }); });
    return m;
  }, [team]);
  const sellerName = useCallback(
    (ownerId?: string | null) =>
      (ownerId && sellerMap.get(ownerId)?.nome) || (ownerId ? tr("Agente", "Atendente", "Agent") : tr("Sin asignar", "Não atribuído", "Unassigned")),
    [sellerMap, tr],
  );

  const opcoesItem = useMemo(
    () => Array.from(new Set(vendas.map((v) => v.item_nome).filter(Boolean))).sort() as string[],
    [vendas],
  );
  const opcoesCanal = useMemo(
    () => Array.from(new Set(vendas.map((v) => v.canal).filter(Boolean))).sort() as string[],
    [vendas],
  );
  const opcoesVendedor = useMemo(() => {
    const ids = Array.from(new Set(vendas.map((v) => v.owner_id).filter(Boolean))) as string[];
    return ids.map((id) => ({ id, nome: sellerName(id) })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [vendas, sellerMap]);

  const filteredVendas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return vendas.filter((v) => {
      if (fItem !== "todos" && (v.item_nome || "") !== fItem) return false;
      if (fCanal !== "todos" && (v.canal || "") !== fCanal) return false;
      if (fVendedor !== "todos" && (v.owner_id || "") !== fVendedor) return false;
      if (!q) return true;
      return (
        v.contato_nome?.toLowerCase().includes(q) ||
        v.item_nome?.toLowerCase().includes(q) ||
        sellerName(v.owner_id).toLowerCase().includes(q)
      );
    });
  }, [vendas, busca, fItem, fCanal, fVendedor, sellerMap]);

  const totalFiltrado = useMemo(
    () => filteredVendas.reduce((s, v) => s + (v.valor_cents || 0), 0),
    [filteredVendas],
  );
  const filtrosAtivos = fItem !== "todos" || fCanal !== "todos" || fVendedor !== "todos" || !!busca.trim();


  const filteredProdutos = useMemo(() => {
    const q = buscaProduto.trim().toLowerCase();
    if (!q) return productsPerformance;
    return productsPerformance.filter((p) => p.nome?.toLowerCase().includes(q) || p.categoria?.toLowerCase().includes(q));
  }, [productsPerformance, buscaProduto]);

  async function handleDeleteVenda(id: string) {
    const ok = await confirmDialog({ title: tr("¿Eliminar esta venta?", "Excluir esta venda?", "Delete this sale?"), confirmLabel: tr("Eliminar", "Excluir", "Delete"), destructive: true });
    if (!ok) return;
    try { await deleteSaleFn({ data: { id } }); toast.success(tr("Venta eliminada", "Venda excluída", "Sale deleted")); setSelectedVenda(null); refreshAll(); }
    catch (e: any) { toast.error(e?.message ?? tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
  }

  async function handleDeleteProduto(id: string) {
    const ok = await confirmDialog({ title: tr("¿Eliminar este producto?", "Excluir este item do catálogo?", "Delete this item?"), confirmLabel: tr("Eliminar", "Excluir", "Delete"), destructive: true });
    if (!ok) return;
    try { await deleteProdutoFn({ data: { id } }); toast.success(tr("Artículo eliminado", "Item excluído", "Item deleted")); refreshAll(); }
    catch (e: any) { toast.error(e?.message ?? tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
  }

  async function openProdutoEdit(id: string) {
    try {
      const all = (await listProdutosFn()) as Produto[];
      const found = all.find((p) => p.id === id);
      if (!found) return toast.error(tr("Artículo no encontrado en el catálogo", "Item não encontrado no catálogo", "Item not found in catalog"));
      setProdutoDialog(found);
    } catch (e: any) { toast.error(e?.message ?? tr("Error al abrir el artículo", "Erro ao abrir item", "Failed to open item")); }
  }

  // ---------- Relatórios ----------
  const reportMeta = useMemo(() => {
    const fromLabel = formatDate(rangeGeral.from);
    const toDate = new Date(new Date(rangeGeral.to).getTime() - 1);
    const toLabel = Number.isNaN(toDate.getTime()) ? "" : formatDate(toDate);
    const subtitulo = `${getPresetLabel(periodoGeral)} · ${fromLabel} ${tr("al", "a", "to")} ${toLabel}`;
    const resumo = [
      { label: tr("Ingresos", "Receita", "Revenue"), value: fmtBRL(stats.receitaMes) },
      { label: tr("Ventas", "Vendas", "Sales"), value: String(stats.vendasRealizadas) },
      { label: tr("Ticket promedio", "Ticket médio", "Average ticket"), value: fmtBRL(stats.ticketMedio) },
    ];
    if (activeReport === "desempenho-equipe") {
      return {
        titulo: tr("Desempeño del equipo", "Desempenho da equipe", "Team performance"), subtitulo, resumo,
        headers: [tr("Vendedor", "Vendedor", "Seller"), tr("Ventas", "Vendas", "Sales"), tr("Ingresos", "Receita", "Revenue"), tr("Ticket promedio", "Ticket médio", "Avg. ticket"), tr("Meta", "Meta", "Goal"), tr("Progreso", "Progresso", "Progress")],
        rows: team.map((t) => [t.nome, t.vendas, fmtBRL(t.receita), fmtBRL(t.ticketMedio), fmtBRL(t.meta), `${t.progressoMeta}%`]),
      };
    }
    if (activeReport === "produtos-servicos") {
      return {
        titulo: tr("Productos y servicios", "Produtos e serviços", "Products & services"), subtitulo,
        resumo: [
          { label: tr("Artículos activos", "Itens ativos", "Active items"), value: String(productStats.produtosAtivos) },
          { label: tr("Más vendido", "Mais vendido", "Best seller"), value: productStats.maisVendido },
          { label: tr("Ingresos", "Receita", "Revenue"), value: fmtBRL(productStats.receitaProdutos) },
        ],
        headers: [tr("Artículo", "Item", "Item"), tr("Categoría", "Categoria", "Category"), tr("Ventas", "Vendas", "Sales"), tr("Ingresos", "Receita", "Revenue"), tr("Ticket promedio", "Ticket médio", "Avg. ticket")],
        rows: productsPerformance.map((p) => [p.nome, p.categoria || tr("General", "Geral", "General"), p.vendas, fmtBRL(p.receita), fmtBRL(p.ticketMedio)]),
      };
    }
    if (activeReport === "metas-relatorio") {
      return {
        titulo: tr("Metas", "Metas", "Goals"), subtitulo,
        resumo: [
          { label: tr("Meta general", "Meta geral", "Overall goal"), value: fmtBRL(stats.metaGeral) },
          { label: tr("Logrado", "Realizado", "Achieved"), value: fmtBRL(stats.receitaMes) },
          { label: tr("Cumplimiento", "Atingimento", "Attainment"), value: `${stats.metaAlcancada}%` },
        ],
        headers: [tr("Vendedor", "Vendedor", "Seller"), tr("Meta", "Meta", "Goal"), tr("Logrado", "Realizado", "Achieved"), tr("Progreso", "Progresso", "Progress"), tr("Faltante", "Falta", "Remaining")],
        rows: team.map((t) => [t.nome, fmtBRL(t.meta), fmtBRL(t.receita), `${t.progressoMeta}%`, fmtBRL(Math.max(0, t.meta - t.receita))]),
      };
    }
    const filtroDesc = [
      fItem !== "todos" ? `${tr("Artículo", "Item", "Item")}: ${fItem}` : null,
      fCanal !== "todos" ? `${tr("Canal", "Canal", "Channel")}: ${fCanal}` : null,
      fVendedor !== "todos" ? `${tr("Vendedor", "Vendedor", "Seller")}: ${sellerName(fVendedor)}` : null,
      busca.trim() ? `${tr("Búsqueda", "Busca", "Search")}: ${busca.trim()}` : null,
    ].filter(Boolean).join(" · ");
    return {
      titulo: tr("Resumen de ventas", "Resumo de vendas", "Sales summary"),
      subtitulo: filtroDesc ? `${subtitulo} · ${filtroDesc}` : subtitulo,
      resumo: [
        { label: tr("Ventas", "Vendas", "Sales"), value: String(filteredVendas.length) },
        { label: tr("Ingresos", "Receita", "Revenue"), value: fmtBRL(totalFiltrado) },
        { label: tr("Ticket promedio", "Ticket médio", "Average ticket"), value: fmtBRL(filteredVendas.length ? Math.round(totalFiltrado / filteredVendas.length) : 0) },
      ],
      headers: [tr("Fecha", "Data", "Date"), tr("Cliente", "Cliente", "Customer"), tr("Artículo", "Item", "Item"), tr("Canal", "Canal", "Channel"), tr("Vendedor", "Vendedor", "Seller"), tr("Pago", "Pagamento", "Payment"), tr("Valor", "Valor", "Amount")],
      rows: filteredVendas.map((v) => [fmtDate(v.vendido_em), v.contato_nome, v.item_nome || "—", v.canal || "—", sellerName(v.owner_id), v.metodo_pagamento || "—", fmtBRL(v.valor_cents)]),
    };
  }, [activeReport, team, productsPerformance, filteredVendas, totalFiltrado, busca, fItem, fCanal, fVendedor, stats, productStats, periodoGeral, rangeGeral, sellerName, formatDate, fmtBRL, fmtDate, getPresetLabel, tr]);


  function handleExportVendas() {
    if (!filteredVendas.length) return toast.error(tr("No hay ventas para exportar", "Nenhuma venda para exportar", "No sales to export"));
    exportCSV(
      `${tr("ventas", "vendas", "sales")}-${new Date().toISOString().slice(0, 10)}`,
      [tr("Fecha", "Data", "Date"), tr("Cliente", "Cliente", "Customer"), tr("Artículo", "Item", "Item"), tr("Canal", "Canal", "Channel"), tr("Vendedor", "Vendedor", "Seller"), tr("Pago", "Pagamento", "Payment"), tr("Valor", "Valor", "Amount")],
      filteredVendas.map((v) => [fmtDate(v.vendido_em), v.contato_nome, v.item_nome || "—", v.canal || "—", sellerName(v.owner_id), v.metodo_pagamento || "—", fmtBRL(v.valor_cents)]),
    );
    toast.success(tr("Ventas exportadas", "Vendas exportadas", "Sales exported"));
  }

  function handleExport() {
    if (!reportMeta.rows.length) return toast.error(tr("Sin datos en el período seleccionado", "Sem dados no período selecionado", "No data in selected period"));
    exportCSV(`${reportMeta.titulo.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}`, reportMeta.headers, reportMeta.rows as any);
    toast.success(tr("Planilla exportada", "Planilha exportada", "Spreadsheet exported"));
  }
  async function handlePDF() {
    if (!reportMeta.rows.length) return toast.error(tr("Sin datos en el período seleccionado", "Sem dados no período selecionado", "No data in selected period"));
    setGeneratingPdf(true);
    try {
      await printReport(reportMeta.titulo, reportMeta.subtitulo, reportMeta.headers, reportMeta.rows as any, reportMeta.resumo);
      toast.success(tr("PDF generado en el formato Capiconversa", "PDF gerado no padrão Capiconversa", "PDF generated in Capiconversa format"));
    } catch (error) {
      console.error("Falha ao gerar PDF comercial", error);
      toast.error(tr("No se pudo generar el PDF", "Não foi possível gerar o PDF", "Could not generate PDF"));
    } finally {
      setGeneratingPdf(false);
    }
  }

  const maxVendasProduto = Math.max(...productsPerformance.map((p) => p.vendas), 1);
  const faltaMeta = Math.max(0, stats.metaGeral - stats.receitaMes);

  return (
    <div className="space-y-6">
      {/* Cabeçalho padrão Capiconversa */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight flex items-center gap-2">
            {t("sales.title", undefined, "Comercial")}{" "}
            <HelpTip
              text={tr(
                "Registra ventas confirmadas, metas y rendimiento del equipo. Los totales de Ventas e Ingresos del panel se calculan a partir de las ventas registradas aquí (independiente de las tarjetas en etapa Ganado del Kanban).",
                "Registra vendas confirmadas, metas e desempenho da equipe. Os totais de Vendas e Faturamento do painel são calculados pelas vendas registradas aqui (independente dos cards em Ganho no Kanban).",
                "Tracks confirmed sales, targets, and team performance. Dashboard Sales and Revenue totals come from sales recorded here (separate from Won cards on the Kanban board).",
              )}
            />
          </h1>
          <p className="text-sm text-muted-foreground">{t("sales.subtitle", undefined, "Ingresos, metas y rendimiento de ventas en un solo lugar.")}</p>
        </div>
        <Button onClick={() => setVendaDialog({ open: true, venda: null })} className="gap-2">
          <Plus className="size-4" /> {t("sales.new_sale", undefined, "Nueva venta")}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="bg-[color:var(--panel)] p-1 rounded-xl border border-[color:var(--hairline)] h-auto w-full sm:w-auto overflow-x-auto justify-start">
          {[
            ["visao-geral", t("sales.overview", undefined, "Visión general")],
            ["vendas", t("sales.sales", undefined, "Ventas")],
            ["metas", t("sales.goals", undefined, "Metas")],
            ["produtos", t("sales.products", undefined, "Productos")],
            ["relatorios", t("sales.reports", undefined, "Reportes")],
          ].map(([v, l]) => (
            <TabsTrigger key={v} value={v} className="rounded-lg font-bold text-xs px-4 py-2 data-[state=active]:bg-[color:var(--brand)] data-[state=active]:text-white">{l}</TabsTrigger>
          ))}
        </TabsList>

        {/* ================= VISÃO GERAL ================= */}
        <TabsContent value="visao-geral" className="space-y-6 pt-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("sales.period", undefined, "Período")}: {getPresetLabel(periodoGeral)}</p>
            <PeriodFilter value={periodoGeral} onChange={handlePeriodoGeralChange} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard icon={<DollarSign />} label={t("sales.revenue", undefined, "Ingresos")} value={fmtBRL(stats.receitaMes)} variation={stats.variacaoReceita} hero />
            <KpiCard icon={<Receipt />} label={t("sales.sales_count", undefined, "Ventas")} value={String(stats.vendasRealizadas)} />
            <KpiCard icon={<TrendingUp />} label={t("sales.average_ticket", undefined, "Ticket promedio")} value={fmtBRL(stats.ticketMedio)} />
            <MetaCard meta={stats.metaGeral} receitaMes={stats.receitaMes} pct={stats.metaAlcancada} onEdit={() => setMetaDialog({ open: true, target: { userId: null, valorCents: stats.metaGeral, yearMonth: selectedYearMonth } })} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm flex items-center gap-2"><Receipt className="size-4 text-[color:var(--brand)]" /> {t("sales.recent_sales", undefined, "Ventas recientes")}</h2>
                <Button variant="ghost" size="sm" className="text-xs font-bold text-[color:var(--brand)]" onClick={() => setTab("vendas")}>{t("sales.view_all", undefined, "Ver todas")}</Button>
              </div>
              <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-[color:var(--hairline)]">
                    <tr>
                      <th className="px-5 py-3">{t("sales.col_date", undefined, "Fecha")}</th>
                      <th className="px-5 py-3">{t("sales.customer", undefined, "Cliente")}</th>
                      <th className="px-5 py-3">{t("sales.item", undefined, "Artículo")}</th>
                      <th className="px-5 py-3 text-right">{t("sales.value", undefined, "Valor")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--hairline)]">
                    {loadingVendas ? (
                      <tr><td colSpan={4} className="p-10 text-center text-xs text-muted-foreground">{t("common.loading", undefined, "Cargando...")}</td></tr>
                    ) : vendas.length === 0 ? (
                      <tr><td colSpan={4} className="p-10 text-center text-xs text-muted-foreground">{t("sales.no_sales_period", undefined, "Ninguna venta en el período.")}</td></tr>
                    ) : vendas.slice(0, 6).map((v) => (
                      <tr key={v.id} className="hover:bg-muted/20 transition-colors cursor-pointer" onClick={() => setSelectedVenda(v)}>
                        <td className="px-5 py-4 text-[11px] font-bold text-muted-foreground uppercase">{fmtDate(v.vendido_em)}</td>
                        <td className="px-5 py-4 text-sm font-bold">{v.contato_nome}</td>
                        <td className="px-5 py-4 text-xs text-muted-foreground">{v.item_nome || "—"}</td>
                        <td className="px-5 py-4 text-right text-sm font-bold text-[color:var(--brand)]">{fmtBRL(v.valor_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-bold text-sm flex items-center gap-2"><Trophy className="size-4 text-amber-500" /> {t("sales.ranking_period", undefined, "Ranking del período")}</h2>
              <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] p-5 space-y-5">
                {team.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">{t("sales.no_team_data", undefined, "Sin datos de equipo.")}</p>}
                {team.slice(0, 3).map((member, i) => (
                  <div key={member.user_id} className="flex items-center gap-4">
                    <div className="relative">
                      <InitialsAvatar name={member.nome} src={member.avatar_url} className="size-11" />
                      <div className={`absolute -top-1 -right-1 size-5 rounded-lg border-2 border-[color:var(--panel)] grid place-items-center text-[10px] font-bold text-white ${i === 0 ? "bg-amber-400" : i === 1 ? "bg-slate-400" : "bg-amber-600"}`}>{i + 1}</div>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex justify-between items-end gap-2">
                        <p className="text-sm font-bold truncate">{member.nome}</p>
                        <p className="text-[11px] font-bold text-[color:var(--brand)]">{fmtBRL(member.receita)}</p>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <div className={`h-full ${i === 0 ? "bg-amber-400" : i === 1 ? "bg-slate-400" : "bg-amber-600"}`} style={{ width: `${Math.min(100, member.progressoMeta || 0)}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="pt-3 border-t border-[color:var(--hairline)]">
                  <Button variant="ghost" className="w-full text-xs font-bold text-[color:var(--brand)]" onClick={() => setRankingOpen(true)}>{t("sales.view_full_ranking", undefined, "Ver ranking completo")}</Button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ================= VENDAS ================= */}
        <TabsContent value="vendas" className="pt-6">
          <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] overflow-hidden">
            <div className="p-5 border-b border-[color:var(--hairline)] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input placeholder={t("sales.search_placeholder", undefined, "Buscar por cliente, item ou vendedor...")} className="pl-9 rounded-xl h-10" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </div>
                <PeriodFilter value={periodoVendas} onChange={setPeriodoVendas} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={fItem} onValueChange={setFItem}>
                  <SelectTrigger className="h-9 rounded-xl w-[190px] text-xs font-semibold"><SelectValue placeholder={t("sales.item", undefined, "Item")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">{t("sales.all_items", undefined, "Todos os itens")}</SelectItem>
                    {opcoesItem.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={fCanal} onValueChange={setFCanal}>
                  <SelectTrigger className="h-9 rounded-xl w-[170px] text-xs font-semibold"><SelectValue placeholder="Canal" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">{t("sales.all_channels", undefined, "Todos os canais")}</SelectItem>
                    {opcoesCanal.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={fVendedor} onValueChange={setFVendedor}>
                  <SelectTrigger className="h-9 rounded-xl w-[190px] text-xs font-semibold"><SelectValue placeholder={t("sales.seller", undefined, "Vendedor")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">{t("sales.all_sellers", undefined, "Todos os vendedores")}</SelectItem>
                    {opcoesVendedor.map((v) => <SelectItem key={v.id} value={v.id}>{v.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
                {filtrosAtivos && (
                  <Button variant="ghost" size="sm" className="h-9 rounded-xl text-xs font-bold" onClick={() => { setFItem("todos"); setFCanal("todos"); setFVendedor("todos"); setBusca(""); }}>
                    {t("sales.clear_filters", undefined, "Limpar filtros")}
                  </Button>
                )}
                <div className="ml-auto flex items-center gap-3">
                  <span className="text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    {filteredVendas.length} {tr("venta(s)", "venda(s)", "sale(s)")} · <span className="text-[color:var(--brand)]">{fmtBRL(totalFiltrado)}</span>
                  </span>
                  <Button variant="outline" size="sm" className="h-9 rounded-xl text-xs font-bold gap-2" onClick={handleExportVendas} disabled={filteredVendas.length === 0}>
                    <Download className="size-4" /> {t("sales.export", undefined, "Exportar")}
                  </Button>
                </div>
              </div>
            </div>
            {totalVendasPeriodo > vendas.length && (
              <p className="px-5 py-3 text-[11px] font-semibold text-amber-600 bg-amber-500/10 border-b border-[color:var(--hairline)]">
                {t("sales.list_truncated", { shown: vendas.length, total: totalVendasPeriodo }, "Mostrando as {shown} vendas mais recentes de {total} no período. Encurte o período para ver o restante; os indicadores já incluem todas.")}
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-[color:var(--hairline)]">
                  <tr>
                    <th className="px-5 py-3">{t("sales.col_date", undefined, "Data")}</th>
                    <th className="px-5 py-3">{t("sales.customer", undefined, "Cliente")}</th>
                    <th className="px-5 py-3">{t("sales.item", undefined, "Item")}</th>
                    <th className="px-5 py-3">{t("sales.seller", undefined, "Vendedor")}</th>
                    <th className="px-5 py-3">{t("sales.col_payment", undefined, "Pagamento")}</th>
                    <th className="px-5 py-3 text-right">{t("sales.value", undefined, "Valor")}</th>
                    <th className="px-5 py-3 text-right">{t("sales.col_actions", undefined, "Ações")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--hairline)]">
                  {loadingVendas ? (
                    <tr><td colSpan={7} className="p-10 text-center text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin inline mr-2" />{t("common.loading", undefined, tr("Cargando...", "Carregando...", "Loading..."))}</td></tr>
                  ) : filteredVendas.length === 0 ? (
                    <tr><td colSpan={7} className="p-10 text-center text-xs text-muted-foreground">{t("sales.no_sales_period", undefined, "Nenhuma venda encontrada no período.")}</td></tr>
                  ) : filteredVendas.map((v) => {
                    const s = v.owner_id ? sellerMap.get(v.owner_id) : null;
                    return (
                      <tr key={v.id} className="hover:bg-muted/20 transition-colors group cursor-pointer" onClick={() => setSelectedVenda(v)}>
                        <td className="px-5 py-4 text-[11px] font-bold text-muted-foreground uppercase">{fmtDate(v.vendido_em)}</td>
                        <td className="px-5 py-4 text-sm font-bold">{v.contato_nome}</td>
                        <td className="px-5 py-4 text-xs text-muted-foreground">{v.item_nome || "—"}</td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2">
                            <InitialsAvatar name={sellerName(v.owner_id)} src={s?.avatar_url} className="size-7" />
                            <span className="text-xs font-bold">{sellerName(v.owner_id)}</span>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-xs text-muted-foreground">{v.metodo_pagamento || "—"}</td>
                        <td className="px-5 py-4 text-right text-sm font-bold text-[color:var(--brand)]">{fmtBRL(v.valor_cents)}</td>
                        <td className="px-5 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <Button variant="ghost" size="icon" aria-label={tr("Editar venta", "Editar venda", "Edit sale")} className="size-8 rounded-lg" onClick={() => setVendaDialog({ open: true, venda: v })}>
                              <Pencil className="size-4" />
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label={tr("Más acciones", "Mais ações", "More actions")} className="size-8 rounded-lg"><MoreVertical className="size-4" /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem className="gap-2" onClick={() => setSelectedVenda(v)}><Search className="size-4" /> {tr("Ver detalles", "Ver detalhes", "View details")}</DropdownMenuItem>
                                <DropdownMenuItem className="gap-2 text-rose-600" onClick={() => handleDeleteVenda(v.id)}><Trash2 className="size-4" /> {tr("Eliminar", "Excluir", "Delete")}</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* ================= METAS ================= */}
        <TabsContent value="metas" className="pt-6 space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("sales.period", undefined, tr("Período", "Período", "Period"))}: {getPresetLabel(periodoGeral)}</p>
            <div className="flex items-center gap-2">
              <PeriodFilter value={periodoGeral} onChange={setPeriodoGeral} />
              <Button className="gap-2" onClick={() => setMetaDialog({ open: true, target: null })}><Plus className="size-4" /> {tr("Nueva meta", "Nova meta", "New goal")}</Button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{tr("Meta general de la empresa", "Meta geral da empresa", "Overall company goal")}</p>
                    <p className="text-3xl font-bold tracking-tighter mt-1">{fmtBRL(stats.metaGeral)}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {tr("Logrado", "Realizado", "Achieved")} <b className="text-[color:var(--brand)]">{fmtBRL(stats.receitaMes)}</b> ·{" "}
                      {stats.metaGeral <= 0
                        ? tr("Sin meta definida", "Sem meta definida", "No goal set")
                        : faltaMeta > 0
                          ? <>{tr("Faltan", "Faltam", "Remaining")} <b>{fmtBRL(faltaMeta)}</b></>
                          : tr("Meta cumplida 🎉", "Meta batida 🎉", "Goal achieved 🎉")}
                    </p>
                  </div>
                  <Button variant="outline" className="gap-2" onClick={() => setMetaDialog({ open: true, target: { userId: null, valorCents: stats.metaGeral, yearMonth: selectedYearMonth } })}>
                    <Edit3 className="size-4" /> {tr("Editar definiciones", "Editar definições", "Edit settings")}
                  </Button>
                </div>
                <div className="h-3 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-[color:var(--brand)] transition-all duration-700" style={{ width: `${Math.min(100, stats.metaAlcancada)}%` }} />
                </div>
                <p className="text-right text-xs font-bold text-[color:var(--brand)]">{stats.metaAlcancada}% {tr("alcanzado", "atingido", "achieved")}</p>
              </div>

              <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] overflow-hidden">
                <div className="px-5 py-3 border-b border-[color:var(--hairline)] text-[10px] uppercase font-bold tracking-wider text-muted-foreground">{tr("Metas por vendedor", "Metas por vendedor", "Goals by seller")}</div>
                <div className="divide-y divide-[color:var(--hairline)]">
                  {team.length === 0 && <p className="p-8 text-center text-xs text-muted-foreground">{tr("Ningún miembro en el equipo.", "Nenhum membro na equipe.", "No team members.")}</p>}
                  {team.map((m) => (
                    <div key={m.user_id} className="p-4 flex items-center gap-4">
                      <InitialsAvatar name={m.nome} src={m.avatar_url} className="size-10" />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex justify-between items-end gap-2">
                          <p className="text-sm font-bold truncate">{m.nome}</p>
                          <p className="text-[11px] font-bold text-muted-foreground">
                            <span className="text-[color:var(--brand)] font-bold">{fmtBRL(m.receita)}</span> / {fmtBRL(m.meta)}
                          </p>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-[color:var(--brand)]" style={{ width: `${Math.min(100, m.progressoMeta || 0)}%` }} />
                        </div>
                      </div>
                      <Button variant="ghost" size="icon" aria-label={tr("Editar meta del vendedor", "Editar meta do vendedor", "Edit seller goal")} className="size-9 rounded-lg" onClick={() => setMetaDialog({ open: true, target: { userId: m.user_id, nome: m.nome, valorCents: m.meta, yearMonth: selectedYearMonth } })}>
                        <Edit3 className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] p-6 space-y-5 h-fit">
              <div>
                <h3 className="font-bold">{tr("Configuración de la meta", "Configuração da meta", "Goal settings")}</h3>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{tr("Parámetros del período", "Parâmetros do período", "Period parameters")}</p>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Período", "Período", "Period")}</span><b>{formatDate(rangeGeral.from, { month: "long", year: "numeric" })}</b></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Métrica", "Métrica", "Metric")}</span><b>{t("sales.revenue", undefined, tr("Ingresos", "Receita", "Revenue"))} ({currency})</b></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Vendedores", "Vendedores", "Sellers")}</span><b>{team.length}</b></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{tr("Suma individuales", "Soma individuais", "Individual sum")}</span><b>{fmtBRL(team.reduce((s, t) => s + (t.meta || 0), 0))}</b></div>
              </div>
              <Button className="w-full gap-2" onClick={() => setMetaDialog({ open: true, target: null })}><Target className="size-4" /> {tr("Definir meta", "Definir meta", "Set goal")}</Button>
            </div>
          </div>
        </TabsContent>

        {/* ================= PRODUTOS ================= */}
        <TabsContent value="produtos" className="pt-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KpiCard icon={<ShoppingBag />} label={t("sales.active_items", undefined, "Artículos activos")} value={String(productStats.produtosAtivos)} />
            <KpiCard icon={<Trophy />} label={t("sales.best_seller", undefined, "Más vendido")} value={productStats.maisVendido} />
            <KpiCard icon={<DollarSign />} label={t("sales.revenue_items", undefined, "Ingresos en artículos")} value={fmtBRL(productStats.receitaProdutos)} hero />
          </div>

          <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] overflow-hidden">
            <div className="p-5 border-b border-[color:var(--hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold">{t("sales.products_and_services", undefined, "Productos y servicios")}</h2>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{t("sales.synced_with_catalog", undefined, "Sincronizado con el Catálogo")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative sm:min-w-[260px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input placeholder={t("sales.search_catalog", undefined, "Buscar en el catálogo...")} className="pl-9 h-10 rounded-xl" value={buscaProduto} onChange={(e) => setBuscaProduto(e.target.value)} />
                </div>
                <Button className="gap-2" onClick={() => setProdutoDialog({ ativo: true, tipo: "produto" })}><Plus className="size-4" /> {t("sales.new_item", undefined, "Nuevo artículo")}</Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider border-b border-[color:var(--hairline)]">
                  <tr><th className="px-5 py-3">{t("sales.item", undefined, "Artículo")}</th><th className="px-5 py-3">{t("catalog.category", undefined, "Categoría")}</th><th className="px-5 py-3 text-center">{t("sales.sales_count", undefined, "Ventas")}</th><th className="px-5 py-3">{t("sales.revenue", undefined, "Ingresos")}</th><th className="px-5 py-3">{t("sales.average_ticket", undefined, "Ticket promedio")}</th><th className="px-5 py-3 text-right">{t("common.actions", undefined, "Acciones")}</th></tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--hairline)]">
                  {filteredProdutos.length === 0 && (
                    <tr><td colSpan={6} className="p-10 text-center text-xs text-muted-foreground">{t("sales.no_items_in_catalog", undefined, "Ningún artículo en el catálogo.")}</td></tr>
                  )}
                  {filteredProdutos.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/20 transition-colors group">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="size-9 rounded-xl bg-muted grid place-items-center text-muted-foreground"><ShoppingBag className="size-4" /></div>
                          <div>
                            <span className="font-bold text-sm">{p.nome}</span>
                            {!p.ativo && <span className="ml-2 text-[10px] font-bold uppercase text-muted-foreground">{tr("Inactivo", "Inativo", "Inactive")}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4"><span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted px-2.5 py-1 rounded-full">{p.categoria || tr("General", "Geral", "General")}</span></td>
                      <td className="px-5 py-4">
                        <div className="flex flex-col items-center gap-1.5">
                          <span className="font-bold text-sm">{p.vendas}</span>
                          <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-[color:var(--brand)]" style={{ width: `${(p.vendas / maxVendasProduto) * 100}%` }} />
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 font-bold text-[color:var(--brand)] text-sm">{fmtBRL(p.receita)}</td>
                      <td className="px-5 py-4 text-sm font-bold">{fmtBRL(p.ticketMedio)}</td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" aria-label={tr("Editar artículo", "Editar item", "Edit item")} className="size-8 rounded-lg" onClick={() => openProdutoEdit(p.id)}><Edit3 className="size-4" /></Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={tr("Más acciones", "Mais ações", "More actions")} className="size-8 rounded-lg"><MoreVertical className="size-4" /></Button></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem className="gap-2 text-rose-600" onClick={() => handleDeleteProduto(p.id)}><Trash2 className="size-4" /> {tr("Eliminar", "Excluir", "Delete")}</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* ================= RELATÓRIOS ================= */}
        <TabsContent value="relatorios" className="pt-6">
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
            <div className="bg-[color:var(--panel)] p-3 rounded-2xl border border-[color:var(--hairline)] space-y-1">
              <h3 className="px-3 py-2 text-[10px] font-bold uppercase text-muted-foreground tracking-wider">{tr("Reportes disponibles", "Relatórios disponíveis", "Available reports")}</h3>
              {reports.map((r) => (
                <Button key={r.key} variant="ghost"
                  className={`w-full justify-start rounded-xl font-bold text-xs gap-3 h-10 px-3 ${activeReport === r.key ? "bg-[color:var(--brand)] text-white hover:bg-[color:var(--brand)]/90 hover:text-white" : ""}`}
                  onClick={() => setActiveReport(r.key)}>
                  <r.icon className="size-4" /> {r.label}
                </Button>
              ))}
              <div className="pt-3 px-1">
                <Button variant="outline" className="w-full rounded-xl gap-2 font-bold text-xs h-10" onClick={handlePDF} disabled={generatingPdf || !reportMeta.rows.length}>
                  {generatingPdf ? <Loader2 className="size-4 animate-spin" /> : <Receipt className="size-4" />} {tr("Generar reporte", "Gerar relatório", "Generate report")}
                </Button>
              </div>
            </div>

            <div className="bg-[color:var(--panel)] rounded-2xl border border-[color:var(--hairline)] p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">{reportMeta.titulo}</h2>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{reportMeta.subtitulo}</p>
                </div>
                <div className="flex items-center gap-2">
                  <PeriodFilter value={periodoGeral} onChange={handlePeriodoGeralChange} />
                  <Button variant="outline" size="sm" className="rounded-xl gap-2 font-bold text-xs h-10" onClick={handleExport}><Download className="size-4" /> {tr("Exportar", "Exportar", "Export")}</Button>
                  <Button size="sm" className="rounded-xl gap-2 font-bold text-xs h-10" onClick={handlePDF} disabled={generatingPdf || !reportMeta.rows.length}>
                    {generatingPdf ? <Loader2 className="size-4 animate-spin" /> : <Receipt className="size-4" />} {tr("Descargar PDF", "Baixar PDF", "Download PDF")}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {reportMeta.resumo.map((k) => (
                  <div key={k.label} className="p-4 rounded-xl border border-[color:var(--hairline)]">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">{k.label}</p>
                    <p className="text-xl font-bold tracking-tight truncate">{k.value}</p>
                  </div>
                ))}
              </div>

              {activeReport === "resumo-vendas" && (
                <div className="h-64 rounded-xl border border-[color:var(--hairline)] p-4">
                  <Suspense fallback={<div className="h-full w-full animate-pulse rounded-lg bg-muted/40" />}>
                    <SalesSummaryChart data={reportsData.chart} formatValue={fmtBRL} />
                  </Suspense>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-[color:var(--hairline)]">
                <table className="w-full text-left">
                  <thead className="bg-muted/40 text-[10px] uppercase font-semibold text-muted-foreground tracking-wider">
                    <tr>{reportMeta.headers.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--hairline)]">
                    {reportMeta.rows.length === 0 && (
                      <tr><td colSpan={reportMeta.headers.length} className="p-10 text-center text-xs text-muted-foreground">{tr("Sin datos en el período.", "Sem dados no período.", "No data in this period.")}</td></tr>
                    )}
                    {reportMeta.rows.slice(0, 100).map((r, i) => (
                      <tr key={i} className="hover:bg-muted/20">
                        {r.map((c, j) => <td key={j} className="px-4 py-3 text-sm font-medium">{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Drawer detalhes da venda */}
      <Sheet open={!!selectedVenda} onOpenChange={(o) => !o && setSelectedVenda(null)}>
        <SheetContent className="sm:max-w-md">
          <SheetHeader><SheetTitle>{tr("Detalles de la venta", "Detalhes da venda", "Sale details")}</SheetTitle></SheetHeader>
          {selectedVenda && (
            <div className="mt-6 space-y-4 text-sm">
              <div className="p-4 rounded-xl bg-muted/40">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{tr("Valor", "Valor", "Amount")}</p>
                <p className="text-3xl font-bold text-[color:var(--brand)] tracking-tighter">{fmtBRL(selectedVenda.valor_cents)}</p>
              </div>
              {[
                [tr("Cliente", "Cliente", "Customer"), selectedVenda.contato_nome],
                ["WhatsApp", selectedVenda.contato_numero],
                [tr("Artículo", "Item", "Item"), selectedVenda.item_nome || "—"],
                [tr("Vendedor", "Vendedor", "Seller"), sellerName(selectedVenda.owner_id)],
                [tr("Pago", "Pagamento", "Payment"), selectedVenda.metodo_pagamento || "—"],
                [tr("Fecha", "Data", "Date"), fmtDate(selectedVenda.vendido_em)],
                [tr("Canal", "Canal", "Channel"), selectedVenda.canal || "—"],
              ].map(([l, v]) => (
                <div key={l as string} className="flex justify-between gap-4 border-b border-[color:var(--hairline)] pb-2">
                  <span className="text-muted-foreground">{l}</span><b className="text-right">{v as any}</b>
                </div>
              ))}
              {selectedVenda.descricao && (
                <div><p className="text-muted-foreground mb-1">{tr("Observaciones", "Observações", "Notes")}</p><p className="text-sm">{selectedVenda.descricao}</p></div>
              )}
              <div className="flex gap-2 pt-2">
                <Button className="flex-1 gap-2" onClick={() => { setVendaDialog({ open: true, venda: selectedVenda }); setSelectedVenda(null); }}>
                  <Pencil className="size-4" /> {tr("Editar", "Editar", "Edit")}
                </Button>
                <Button variant="outline" aria-label={tr("Eliminar venta", "Excluir venda", "Delete sale")} className="gap-2 text-rose-600" onClick={() => handleDeleteVenda(selectedVenda.id)}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Ranking completo */}
      <Sheet open={rankingOpen} onOpenChange={setRankingOpen}>
        <SheetContent className="sm:max-w-md">
          <SheetHeader><SheetTitle>{tr("Ranking completo", "Ranking completo", "Full ranking")} — {getPresetLabel(periodoGeral)}</SheetTitle></SheetHeader>
          <div className="mt-6 divide-y divide-[color:var(--hairline)]">
            {team.map((m, i) => (
              <div key={m.user_id} className="py-3 flex items-center gap-3">
                <span className="text-xs font-bold text-muted-foreground w-5">{i + 1}º</span>
                <InitialsAvatar name={m.nome} src={m.avatar_url} className="size-9" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate">{m.nome}</p>
                  <p className="text-[11px] text-muted-foreground">{m.vendas} {tr("venta(s)", "venda(s)", "sale(s)")} · {tr("ticket", "ticket", "avg.")} {fmtBRL(m.ticketMedio)}</p>
                </div>
                <b className="text-sm text-[color:var(--brand)]">{fmtBRL(m.receita)}</b>
              </div>
            ))}
            {team.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">{tr("Sin datos en el período.", "Sem dados no período.", "No data in this period.")}</p>}
          </div>
        </SheetContent>
      </Sheet>

      <VendaDialog
        open={vendaDialog.open}
        onOpenChange={(o) => setVendaDialog({ open: o, venda: o ? vendaDialog.venda : null })}
        venda={vendaDialog.venda}
        members={members}
        onSaved={refreshAll}
      />

      <MetaDialog
        open={metaDialog.open}
        onOpenChange={(o) => setMetaDialog({ open: o, target: o ? metaDialog.target : null })}
        companyId={companyId}
        target={metaDialog.target}
        members={members}
        onSaved={refreshAll}
      />

      {produtoDialog && (
        <ProdutoEditDialog
          initial={produtoDialog}
          companyId={companyId}
          onClose={() => setProdutoDialog(null)}
          onSaved={() => { setProdutoDialog(null); refreshAll(); }}
          onSave={saveProdutoFn as any}
        />
      )}
          {ConfirmModal}
    </div>
  );
}
