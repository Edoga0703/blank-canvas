import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listCampaigns, saveCampaign, deleteCampaign, startCampaign,
  pauseCampaign, cancelCampaign, listAvailableTags, getCampaign,
  listCampaignConnections, listCampaignTemplates, previewAudience,
  searchCampaignContacts,
} from "@/lib/campaigns.functions";
import { listApprovedHsmForInstance } from "@/lib/hsm-templates.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Loader2, Plus, Play, Pause, Trash2, X, Send, Eye, Download,
  Upload, MessageSquare, CheckCircle2, BookOpen, AlertTriangle, RefreshCw, Search, Pencil,
} from "lucide-react";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";
import { withJitter } from "@/lib/conversas-helpers";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/campanhas")({
  beforeLoad: ({ context }) => requirePermission(context, "campanhas.manage"),
  head: () => ({ meta: [{ title: `${brand.name} — Campañas` }] }),
  component: CampanhasPage,
});

const STATUS_LABEL: Record<string, string> = {
  rascunho: "Rascunho",
  agendada: "Agendada",
  enviando: "Enviando",
  pausada: "Pausada",
  concluida: "Concluída",
  cancelada: "Cancelada",
};
const STATUS_DOT: Record<string, string> = {
  rascunho: "bg-muted-foreground",
  agendada: "bg-blue-500",
  enviando: "bg-amber-500",
  pausada: "bg-orange-500",
  concluida: "bg-emerald-500",
  cancelada: "bg-red-500",
};
const STATUS_BG: Record<string, string> = {
  rascunho: "bg-muted text-muted-foreground",
  agendada: "bg-blue-50 text-blue-700",
  enviando: "bg-amber-50 text-amber-700",
  pausada: "bg-orange-50 text-orange-700",
  concluida: "bg-violet-50 text-violet-700",
  cancelada: "bg-red-50 text-red-700",
};

type Connection = {
  id: string;
  instance_name: string;
  display_name: string | null;
  numero: string | null;
  provider?: string | null;
  provider_type: string;
  status: string;
  paused: boolean;
};
type Template = { id: string; atalho: string; texto: string };

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CampanhasPage() {
  const { t, tr, localeCode } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const getStatusLabel = (s: string) => t(`campaigns.status_${s}`, undefined, STATUS_LABEL[s] || s);

  const providerLabel = (pt: string) => {
    if (pt === "oficial_meta") return tr("API Oficial (Meta Directo)", "API Oficial (Meta Direto)", "Official API (Meta Direct)");
    if (pt === "dapi_official" || pt === "official") return tr("API Oficial (Meta Cloud API)", "API Oficial (Meta Cloud API)", "Official API (Meta Cloud API)");
    return "Web Bridge";
  };

  const relativeTime = (iso?: string | null) => {
    if (!iso) return "";
    const diff = Date.now() - new Date(iso).getTime();
    const s = Math.floor(diff / 1000);
    if (s < 60) return tr("hace unos segundos", "há instantes", "just now");
    const m = Math.floor(s / 60);
    if (m < 60) return tr(`hace ${m} min`, `há ${m} min`, `${m}m ago`);
    const h = Math.floor(m / 60);
    if (h < 24) return tr(`hace ${h} h`, `há ${h} h`, `${h}h ago`);
    const d = Math.floor(h / 24);
    if (d < 30) return tr(`hace ${d} día${d > 1 ? "s" : ""}`, `há ${d} dia${d > 1 ? "s" : ""}`, `${d}d ago`);
    const M = Math.floor(d / 30);
    if (M < 12) return tr(`hace ${M} mes${M > 1 ? "es" : ""}`, `há ${M} ${M > 1 ? "meses" : "mês"}`, `${M}mo ago`);
    return new Date(iso).toLocaleDateString(localeCode);
  };
  const list = useServerFn(listCampaigns);
  const save = useServerFn(saveCampaign);
  const remove = useServerFn(deleteCampaign);
  const start = useServerFn(startCampaign);
  const pause = useServerFn(pauseCampaign);
  const cancel = useServerFn(cancelCampaign);
  const tagsFn = useServerFn(listAvailableTags);
  const getOne = useServerFn(getCampaign);
  const connsFn = useServerFn(listCampaignConnections);
  const tplsFn = useServerFn(listCampaignTemplates);
  const previewFn = useServerFn(previewAudience);
  const searchContactsFn = useServerFn(searchCampaignContacts);

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [conns, setConns] = useState<Connection[]>([]);
  const [tpls, setTpls] = useState<Template[]>([]);
  const [hsmTpls, setHsmTpls] = useState<Template[]>([]);
  const hsmFn = useServerFn(listApprovedHsmForInstance);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [perPage, setPerPage] = useState<number>(10);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [details, setDetails] = useState<any | null>(null);
  const [confirmStart, setConfirmStart] = useState<string | null>(null);

  const [audiencePreview, setAudiencePreview] = useState<any | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactResults, setContactResults] = useState<any[]>([]);
  const [searchingContacts, setSearchingContacts] = useState(false);

  useEffect(() => {
    if (!open || !editing) {
      setAudiencePreview(null);
      return;
    }
    const customList = Array.isArray(editing.custom_targets) ? editing.custom_targets : [];
    if (editing.origem_destinatarios === "csv" && customList.length > 0) {
      setAudiencePreview(null);
      setLoadingPreview(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingPreview(true);
      try {
        const res = await previewFn({
          data: {
            tags: Array.isArray(editing.filtro_tags) ? editing.filtro_tags : [],
            pularAtivosDias: Number(editing.pular_ativos_dias ?? 15),
          },
        });
        if (!cancelled) setAudiencePreview(res);
      } catch {
        if (!cancelled) setAudiencePreview(null);
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, editing?.filtro_tags, editing?.pular_ativos_dias, editing?.origem_destinatarios, editing?.custom_targets]);

  useEffect(() => {
    if (!open || !contactSearch.trim()) {
      setContactResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingContacts(true);
      try {
        const res = await searchContactsFn({ data: { q: contactSearch.trim(), limit: 10 } });
        if (!cancelled) setContactResults(Array.isArray(res) ? res : []);
      } catch {
        if (!cancelled) setContactResults([]);
      } finally {
        if (!cancelled) setSearchingContacts(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, contactSearch]);

  async function refresh() {
    setLoading(true);
    try {
      const [r, t, c, tp] = await Promise.all([list(), tagsFn(), connsFn(), tplsFn()]);
      setRows(r as any[]);
      setTags(t as string[]);
      setConns(c as Connection[]);
      setTpls(tp as Template[]);
    } finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastTickAt = Date.now();
    const runTick = (respectCooldown = false) => {
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (respectCooldown && now - lastTickAt < 10_000) return;
      lastTickAt = now;
      void list().then((r) => {
        if (alive) setRows(r as any[]);
      });
    };
    const schedule = () => {
      if (!alive) return;
      timer = setTimeout(() => {
        runTick(false);
        schedule();
      }, withJitter(15_000));
    };
    schedule();
    const onVis = () => {
      if (typeof document !== "undefined" && !document.hidden) runTick(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const kpis = useMemo(() => {
    let total = 0, executando = 0, enviadas = 0, entregues = 0, lidas = 0, falhas = 0;
    for (const c of rows as any[]) {
      total++;
      if (c.status === "enviando") executando++;
      enviadas += c.total_enviados || 0;
      entregues += c.total_entregues || 0;
      lidas += c.total_lidas || 0;
      falhas += c.total_falhas || 0;
    }
    return { total, executando, enviadas, entregues, lidas, falhas };
  }, [rows]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows as any[]).filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (term && !`${c.nome} ${c.descricao ?? ""}`.toLowerCase().includes(term)) return false;
      return true;
    }).slice(0, perPage);
  }, [rows, q, statusFilter, perPage]);

  function openEdit(c: any) {
    setEditing({
      id: c.id,
      nome: c.nome ?? "",
      descricao: c.descricao ?? "",
      mensagem: c.mensagem ?? "",
      agendado_para: c.agendado_para ?? "",
      filtro_tags: Array.isArray(c.filtro_tags) ? c.filtro_tags : [],
      intervalo_min_seg: c.intervalo_min_seg ?? 5,
      intervalo_max_seg: c.intervalo_max_seg ?? 20,
      pausa_apos_envios: c.pausa_apos_envios ?? 50,
      pausa_duracao_min: c.pausa_duracao_min ?? 10,
      janela_dias: Array.isArray(c.janela_dias) ? c.janela_dias : [1, 2, 3, 4, 5],
      janela_hora_ini: c.janela_hora_ini ?? "09:00",
      janela_hora_fim: c.janela_hora_fim ?? "18:00",
      timezone: c.timezone ?? "America/Sao_Paulo",
      limite_diario: c.limite_diario ?? 200,
      aquecimento_ativo: Boolean(c.aquecimento_ativo),
      aquecimento_dia_inicio: c.aquecimento_dia_inicio ?? null,
      simular_digitacao: c.simular_digitacao !== false,
      pular_ativos_dias: c.pular_ativos_dias ?? 15,
      midia_url_v2: c.midia_url_v2 ?? null,
      midia_tipo: c.midia_tipo ?? null,
      midia_nome: c.midia_nome ?? null,
      origem_destinatarios: c.origem_destinatarios ?? "crm",
      custom_targets: Array.isArray(c.custom_targets) ? c.custom_targets : [],
      whatsapp_instance_id: c.whatsapp_instance_id ?? conns[0]?.id ?? null,
      velocidade_msg_seg: c.velocidade_msg_seg ?? 20,
      template_id: c.template_id ?? "",
    });
    setOpen(true);
  }

  function openNew() {
    setEditing({
      nome: "", descricao: "", mensagem: "", agendado_para: "", filtro_tags: [],
      intervalo_min_seg: 5, intervalo_max_seg: 20, pausa_apos_envios: 50, pausa_duracao_min: 10,
      janela_dias: [1, 2, 3, 4, 5], janela_hora_ini: "09:00", janela_hora_fim: "18:00",
      timezone: "America/Sao_Paulo", limite_diario: 200,
      aquecimento_ativo: false, aquecimento_dia_inicio: null,
      simular_digitacao: true, pular_ativos_dias: 15,
      midia_url_v2: null, midia_tipo: null, midia_nome: null,
      origem_destinatarios: "csv", custom_targets: [],
      whatsapp_instance_id: conns[0]?.id ?? null,
      velocidade_msg_seg: 20,
      template_id: "",
    });
    setOpen(true);
  }

  function parseFile(file: File): Promise<{ numero: string; nome: string | null }[]> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = async () => {
        try {
          const XLSX = await import("xlsx");
          const data = reader.result as ArrayBuffer;
          const wb = XLSX.read(data, { type: "array" });
          const sh = wb.Sheets[wb.SheetNames[0]];
          const rows: any[] = XLSX.utils.sheet_to_json(sh, { header: 1, defval: "" });
          const out: { numero: string; nome: string | null }[] = [];
          for (const r of rows) {
            if (!Array.isArray(r) || r.length === 0) continue;
            let numero = "", nome: string | null = null;
            for (const cell of r) {
              const s = String(cell ?? "").trim();
              const digits = s.replace(/\D/g, "");
              if (!numero && digits.length >= 8 && digits.length <= 15) numero = digits;
              else if (!nome && s && !/^[\d\s()+\-]+$/.test(s)) nome = s;
            }
            if (numero && !/^numero$|^phone$|^telefone$/i.test(numero)) {
              out.push({ numero, nome });
            }
          }
          resolve(out);
        } catch (e) { reject(e); }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  async function handleFileUpload(file: File) {
    try {
      const parsed = await parseFile(file);
      if (parsed.length === 0) {
        toast.error(tr("No se encontró ningún contacto válido en el archivo", "Nenhum contato válido encontrado no arquivo", "No valid contacts found in file"));
        return;
      }
      setEditing((p: any) => ({ ...p, custom_targets: parsed, origem_destinatarios: "csv" }));
      toast.success(tr(`${parsed.length} contactos importados`, `${parsed.length} contatos importados`, `${parsed.length} contacts imported`));
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al leer el archivo", "Falha ao ler arquivo", "Failed to read file"));
    }
  }

  function downloadTemplateCsv() {
    const csv = "numero,nome\n5511999998888,Ana Silva\n5511977776666,João Souza\n5511955554444,Maria Costa\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "modelo_campanha.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  async function exportCampaignCsv(id: string) {
    try {
      const r: any = await getOne({ data: { id } });
      const header = "numero,nome,status,enviado_em,erro\n";
      const csvCell = (c: unknown) => { const raw = String(c ?? "").replace(/[\r\n]+/g, " ").trim(); const safe = /^[=+@\t\r]/.test(raw) || (/^-/.test(raw) && !/^-[\d.,]/.test(raw)) ? `'${raw}` : raw; return `"${safe.replace(/"/g, '""')}"`; };
      const body = (r.targets ?? [])
        .map((t: any) => [
          csvCell(t.contato_numero ?? ""),
          csvCell(t.contato_nome ?? ""),
          csvCell(t.status ?? ""),
          csvCell(t.enviado_em ?? ""),
          csvCell(t.erro ?? ""),
        ].join(","))
        .join("\n");
      const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `campanha_${r.campaign.nome}.csv`; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al exportar", "Erro ao exportar", "Export failed"));
    }
  }

  async function openDetails(id: string) {
    try {
      const r: any = await getOne({ data: { id } });
      setDetails(r.campaign);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al cargar", "Erro ao carregar", "Failed to load"));
    }
  }

  async function handleSave() {
    if (!editing?.nome?.trim()) {
      toast.error(tr("Ingresa el nombre de la campaña", "Informe o nome da campanha", "Enter the campaign name"));
      return;
    }
    if (!editing?.whatsapp_instance_id) {
      toast.error(tr("Selecciona una conexión de WhatsApp", "Selecione uma conexão WhatsApp", "Select a WhatsApp connection"));
      return;
    }
    const template = (isOfficial ? hsmTpls : tpls).find((t) => t.id === editing.template_id);
    const mensagem = editing.mensagem?.trim() || template?.texto?.trim() || "";
    if (!mensagem) {
      toast.error(tr("Escribe un mensaje o selecciona un template", "Escreva uma mensagem ou selecione um template", "Write a message or select a template"));
      return;
    }
    try {
      await save({ data: {
        id: editing.id,
        nome: editing.nome.trim(),
        descricao: editing.descricao?.trim() || null,
        mensagem,
        agendado_para: editing.agendado_para || null,
        filtro_tags: editing.filtro_tags ?? [],
        intervalo_min_seg: editing.intervalo_min_seg,
        intervalo_max_seg: editing.intervalo_max_seg,
        pausa_apos_envios: editing.pausa_apos_envios,
        pausa_duracao_min: editing.pausa_duracao_min,
        janela_dias: editing.janela_dias ?? [1, 2, 3, 4, 5],
        janela_hora_ini: editing.janela_hora_ini || "09:00",
        janela_hora_fim: editing.janela_hora_fim || "18:00",
        timezone: editing.timezone || "America/Sao_Paulo",
        limite_diario: editing.limite_diario,
        aquecimento_ativo: editing.aquecimento_ativo,
        aquecimento_dia_inicio: editing.aquecimento_dia_inicio,
        simular_digitacao: editing.simular_digitacao,
        pular_ativos_dias: editing.pular_ativos_dias,
        midia_url_v2: editing.midia_url_v2,
        midia_tipo: editing.midia_tipo,
        midia_nome: editing.midia_nome,
        origem_destinatarios: editing.origem_destinatarios || "csv",
        custom_targets: editing.custom_targets ?? [],
        whatsapp_instance_id: editing.whatsapp_instance_id,
        velocidade_msg_seg: Number(editing.velocidade_msg_seg) || 20,
      } as any });
      toast.success(tr("Campaña guardada", "Campanha salva", "Campaign saved"));
      setOpen(false);
      await refresh();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save"));
    }
  }

  async function handleStart(id: string) {
    try {
      const r: any = await start({ data: { id } });
      const pulados = Number(r.pulados ?? 0);
      toast.success(tr(
        `Campaña iniciada — ${r.total} destinatarios${pulados ? ` (${pulados} excluidos por opt-out/bloqueo/pausa o actividad reciente)` : ""}`,
        `Campanha iniciada — ${r.total} destinatários${pulados ? ` (${pulados} excluídos por opt-out/bloqueio/pausa ou atividade recente)` : ""}`,
        `Campaign started — ${r.total} recipients${pulados ? ` (${pulados} excluded for opt-out/block/pause or recent activity)` : ""}`,
      ));
      setConfirmStart(null);
      await refresh();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al iniciar", "Erro ao iniciar", "Failed to start"));
    }
  }

  const selectedConn = conns.find((c) => c.id === editing?.whatsapp_instance_id);
  const selectedProvider = selectedConn?.provider || selectedConn?.provider_type || "";
  const isOfficial = selectedProvider === "dapi_official" || selectedProvider === "oficial_meta" || selectedProvider === "official";
  const activeTpls = isOfficial ? hsmTpls : tpls;

  useEffect(() => {
    if (!editing?.whatsapp_instance_id || !isOfficial) { setHsmTpls([]); return; }
    void hsmFn({ data: { instanceId: editing.whatsapp_instance_id } })
      .then((r: any) => setHsmTpls((r ?? []).map((x: any) => ({ id: x.id, atalho: x.nome, texto: x.corpo }))))
      .catch(() => setHsmTpls([]));
  }, [editing?.whatsapp_instance_id, isOfficial]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("campaigns.title", undefined, "Campanhas")}</h1>
          <p className="text-sm text-muted-foreground">{t("campaigns.subtitle", undefined, "Gerencie campanhas e templates de mensagens")}</p>
        </div>
        <Button onClick={openNew} className="shrink-0"><Plus className="size-4 mr-1" /> {t("campaigns.new_campaign", undefined, "Nova Campanha")}</Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi icon={<Send className="size-4" />} value={kpis.total} label={t("campaigns.total", undefined, "Campanhas")} tint="violet" />
        <Kpi icon={<Play className="size-4" />} value={kpis.executando} label={t("campaigns.running", undefined, "Executando")} tint="emerald" />
        <Kpi icon={<MessageSquare className="size-4" />} value={kpis.enviadas} label={t("campaigns.sent", undefined, "Enviadas")} tint="blue" />
        <Kpi icon={<CheckCircle2 className="size-4" />} value={kpis.entregues} label={t("campaigns.delivered", undefined, "Entregues")} tint="teal" />
        <Kpi icon={<BookOpen className="size-4" />} value={kpis.lidas} label={t("campaigns.read", undefined, "Lidas")} tint="cyan" />
        <Kpi icon={<AlertTriangle className="size-4" />} value={kpis.falhas} label={t("campaigns.failed", undefined, "Falhas")} tint="red" />
      </div>

      {/* Filters */}
      <Card className="p-3 flex flex-col md:flex-row gap-2 md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("campaigns.search_placeholder", undefined, "Buscar campanhas...")} className="pl-9 border-0 bg-transparent focus-visible:ring-0" />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-44"><SelectValue placeholder={t("campaigns.all_statuses", undefined, "Todos os status")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("campaigns.all_statuses", undefined, "Todos os status")}</SelectItem>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <SelectItem key={k} value={k}>{getStatusLabel(k)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(perPage)} onValueChange={(v) => setPerPage(Number(v))}>
          <SelectTrigger className="w-full md:w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="10">{t("campaigns.per_page", { count: 10 }, "10 por página")}</SelectItem>
            <SelectItem value="25">{t("campaigns.per_page", { count: 25 }, "25 por página")}</SelectItem>
            <SelectItem value="50">{t("campaigns.per_page", { count: 50 }, "50 por página")}</SelectItem>
            <SelectItem value="100">{t("campaigns.per_page", { count: 100 }, "100 por página")}</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" onClick={() => void refresh()}><RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /></Button>
      </Card>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="size-6 animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <Card className="p-10 text-center">
          <Send className="size-10 mx-auto mb-3 text-muted-foreground" />
          {q.trim() || statusFilter !== "all" ? (
            <>
              <p className="font-medium">
                {tr(
                  "Ninguna campaña coincide con los filtros actuales",
                  "Nenhuma campanha corresponde aos filtros atuais",
                  "No campaigns match your current filters",
                )}
              </p>
              <p className="text-sm text-muted-foreground mb-4">
                {tr(
                  "Prueba con otro término de búsqueda o limpia los filtros.",
                  "Tente outro termo de busca ou limpe os filtros.",
                  "Try another search term or clear your filters.",
                )}
              </p>
              <Button variant="outline" onClick={() => { setQ(""); setStatusFilter("all"); }}>
                <X className="size-4 mr-1" /> {tr("Limpiar filtros", "Limpar filtros", "Clear filters")}
              </Button>
            </>
          ) : (
            <>
              <p className="font-medium">{t("campaigns.no_campaigns", undefined, "Nenhuma campanha encontrada")}</p>
              <p className="text-sm text-muted-foreground mb-4">{t("campaigns.create_first", undefined, "Crie sua primeira campanha para começar.")}</p>
              <Button onClick={openNew}><Plus className="size-4 mr-1" /> {t("campaigns.new_campaign", undefined, "Nova Campanha")}</Button>
            </>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((c: any) => {
            const total = c.total_destinatarios || 0;
            const enviados = c.total_enviados || 0;
            const pct = total > 0 ? Math.round((enviados / total) * 100) : 0;
            const conn = conns.find((x) => x.id === c.whatsapp_instance_id);
            const tpl = tpls.find((x) => x.texto === c.mensagem);
            return (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold truncate">{c.nome}</h3>
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${STATUS_BG[c.status]}`}>
                        <span className={`size-1.5 rounded-full ${STATUS_DOT[c.status]}`} />
                        {getStatusLabel(c.status)}
                      </span>
                      {(c.filtro_tags ?? []).slice(0, 3).map((t: string) => (
                        <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-xs">
                      <div className="flex-1 min-w-0 max-w-md">
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <span className="text-muted-foreground whitespace-nowrap">{enviados}/{total} ({pct}%)</span>
                      {c.total_entregues > 0 && (
                        <span className="text-emerald-600 flex items-center gap-1 whitespace-nowrap"><CheckCircle2 className="size-3" /> {c.total_entregues}</span>
                      )}
                      {c.total_lidas > 0 && (
                        <span className="text-blue-600 flex items-center gap-1 whitespace-nowrap"><BookOpen className="size-3" /> {c.total_lidas}</span>
                      )}
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground flex items-center gap-3 flex-wrap">
                      <span>👥 {total || (c.custom_targets?.length ?? 0)} {t("campaigns.contacts", undefined, "contatos")}</span>
                      {conn && <span>📡 {conn.display_name || conn.instance_name}</span>}
                      {tpl && <span>📄 {tpl.atalho}</span>}
                      <span>{relativeTime(c.created_at)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {c.status === "rascunho" && (
                      <Button size="sm" onClick={() => setConfirmStart(c.id)}>
                        <Play className="size-4 mr-1" /> {t("campaigns.start", undefined, "Iniciar")}
                      </Button>
                    )}
                    {c.status === "enviando" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await pause({ data: { id: c.id, pause: true } });
                            await refresh();
                          } catch (e: any) {
                            toast.error(e?.message || t("campaigns.err_pause", undefined, "Não foi possível pausar a campanha."));
                          }
                        }}
                      >
                        <Pause className="size-4" />
                      </Button>
                    )}
                    {c.status === "pausada" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await pause({ data: { id: c.id, pause: false } });
                            await refresh();
                          } catch (e: any) {
                            toast.error(e?.message || t("campaigns.err_resume", undefined, "Não foi possível retomar a campanha."));
                          }
                        }}
                      >
                        <Play className="size-4" />
                      </Button>
                    )}
                    {(c.status === "rascunho" || c.status === "agendada" || c.status === "pausada") && (
                      <Button size="icon" variant="ghost" title={t("campaigns.edit", undefined, "Editar")} onClick={() => openEdit(c)}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                    {(c.status === "agendada" || c.status === "enviando" || c.status === "pausada") && (
                      <Button size="icon" variant="ghost" title={t("campaigns.cancel", undefined, "Cancelar")} onClick={async () => {
                        const ok = await confirmDialog({
                          title: tr("¿Cancelar campaña?", "Cancelar campanha?", "Cancel campaign?"),
                          description: tr(`Se detendrá el envío de "${c.nome}".`, `O envio de "${c.nome}" será interrompido.`, `Sending for "${c.nome}" will stop.`),
                          confirmLabel: tr("Sí, cancelar", "Sim, cancelar", "Yes, cancel"),
                          destructive: true,
                        });
                        if (!ok) return;
                        try { await cancel({ data: { id: c.id } }); toast.success(tr("Campaña cancelada", "Campanha cancelada", "Campaign canceled")); await refresh(); }
                        catch (e: any) { toast.error(e?.message || tr("Error al cancelar", "Erro ao cancelar", "Failed to cancel")); }
                      }}>
                        <X className="size-4" />
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" className="text-red-600" title={t("campaigns.delete", undefined, "Excluir")} onClick={async () => {
                        const ok = await confirmDialog({
                          title: tr("¿Eliminar campaña?", "Excluir campanha?", "Delete campaign?"),
                          description: tr(`Esta acción eliminará permanentemente "${c.nome}".`, `Esta ação excluirá permanentemente "${c.nome}".`, `This will permanently delete "${c.nome}".`),
                          confirmLabel: tr("Eliminar", "Excluir", "Delete"),
                          destructive: true,
                        });
                        if (!ok) return;
                        try { await remove({ data: { id: c.id } }); toast.success(tr("Campaña eliminada", "Campanha excluída", "Campaign deleted")); await refresh(); }
                        catch (e: any) { toast.error(e?.message || tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
                      }}>
                      <Trash2 className="size-4" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => exportCampaignCsv(c.id)}>
                      <Download className="size-4" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => openDetails(c.id)}>
                      <Eye className="size-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {ConfirmModal}

      {/* Nova campanha dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid place-items-center size-8 rounded-full bg-violet-100 text-violet-600"><Send className="size-4" /></span>
              {editing?.id ? t("campaigns.edit_campaign", undefined, "Editar Campanha") : t("campaigns.new_campaign", undefined, "Nova Campanha")}
            </DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.campaign_name", undefined, "Nome da Campanha")} *</Label>
                  <Input value={editing.nome} onChange={(e) => setEditing({ ...editing, nome: e.target.value })} placeholder={tr("Ej.: Promoción Black Friday", "Ex.: Promoção Black Friday", "E.g.: Black Friday Promo")} />
                </div>
                <div>
                  <Label>{t("campaigns.description", undefined, "Descrição")}</Label>
                  <Input value={editing.descricao ?? ""} onChange={(e) => setEditing({ ...editing, descricao: e.target.value })} placeholder={tr("Opcional...", "Opcional...", "Optional...")} />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label>{t("campaigns.contacts_list", undefined, "Lista de Contatos")} <span className="text-muted-foreground font-normal">({tr("opcional", "opcional", "optional")})</span></Label>
                </div>
                <label className="border-2 border-dashed rounded-md p-6 text-center cursor-pointer hover:bg-muted/40 block">
                  <Upload className="size-5 mx-auto mb-2 text-muted-foreground" />
                  <p className="text-sm">{t("campaigns.click_to_upload", undefined, "Clique para selecionar arquivo")}</p>
                  <p className="text-xs text-muted-foreground">{t("campaigns.file_formats", undefined, "CSV, TXT, XLSX ou XLS")}</p>
                  <input type="file" className="hidden" accept=".csv,.txt,.xlsx,.xls"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileUpload(f); e.target.value = ""; }} />
                </label>
                <div className="flex items-center justify-between mt-1 text-xs">
                  <span className="text-muted-foreground">{t("campaigns.format_help", undefined, "Não sabe o formato?")}</span>
                  <button type="button" onClick={downloadTemplateCsv} className="text-primary hover:underline flex items-center gap-1">
                    <Download className="size-3" /> {t("campaigns.download_template", undefined, "Baixar modelo .csv")}
                  </button>
                </div>
                {(editing.custom_targets ?? []).length > 0 && (
                  <p className="mt-1 text-xs text-emerald-600">✓ {editing.custom_targets.length} {t("campaigns.contacts_loaded", undefined, "contatos carregados")}</p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.whatsapp_connection", undefined, "Conexão WhatsApp")} *</Label>
                  <Select value={editing.whatsapp_instance_id ?? ""} onValueChange={(v) => setEditing({ ...editing, whatsapp_instance_id: v, template_id: "" })}>
                    <SelectTrigger><SelectValue placeholder={t("campaigns.select_connection", undefined, "Selecionar conexão")} /></SelectTrigger>
                    <SelectContent>
                      {conns.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("campaigns.no_active_connection", undefined, "Nenhuma conexão ativa")}</div>}
                      {conns.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {(c.display_name || c.instance_name)} — {providerLabel(c.provider || c.provider_type)}{c.numero ? ` · ${c.numero}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{isOfficial ? t("campaigns.template_hsm", undefined, "Template HSM (aprovado pela Meta)") : t("campaigns.template", undefined, "Template")}</Label>
                  <Select value={editing.template_id ?? ""} onValueChange={(v) => {
                    const tpl = (isOfficial ? hsmTpls : tpls).find((x) => x.id === v);
                    setEditing({ ...editing, template_id: v === "none" ? "" : v, mensagem: tpl?.texto ?? editing.mensagem });
                  }}>
                    <SelectTrigger><SelectValue placeholder={isOfficial ? t("campaigns.select_template", undefined, "Selecione um template aprovado") : t("campaigns.none_use_message", undefined, "Nenhum (usar mensagem)")} /></SelectTrigger>
                    <SelectContent>
                      {!isOfficial && <SelectItem value="none">{t("campaigns.none_use_message", undefined, "Nenhum (usar mensagem)")}</SelectItem>}
                      {isOfficial && activeTpls.length === 0 && (
                        <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("campaigns.no_approved_templates", undefined, "Nenhum template aprovado — crie em Templates")}</div>
                      )}
                      {activeTpls.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.id}>{tpl.atalho}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label>{t("campaigns.message", undefined, "Mensagem")} *</Label>
                <Textarea rows={4} value={editing.mensagem} onChange={(e) => setEditing({ ...editing, mensagem: e.target.value })} placeholder={t("campaigns.type_message", undefined, "Digite a mensagem...")} />
                {isOfficial && !editing.template_id && (
                  <p className="mt-1 text-[11px] text-amber-600 flex items-center gap-1">
                    <AlertTriangle className="size-3" /> {t("campaigns.no_template_warning", undefined, tr("Sin template aprobado, solo funciona para contactos activos en las últimas 24h", "Sem template aprovado, só funciona para contatos ativos nas últimas 24h", "Without an approved template, it only works for contacts active in the last 24h"))}
                  </p>
                )}
              </div>

              <div>
                <Label>{t("campaigns.filter_by_tags", undefined, "Segmentar por Tags")} <span className="text-muted-foreground font-normal">({tr("opcional", "opcional", "optional")})</span></Label>
                <Select
                  value=""
                  onValueChange={(v) => {
                    if (!v) return;
                    const cur = editing.filtro_tags ?? [];
                    if (cur.includes(v)) return;
                    const next = [...cur, v];
                    setEditing({ ...editing, filtro_tags: next, origem_destinatarios: next.length ? "crm" : editing.origem_destinatarios });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tags.length === 0 ? t("campaigns.no_tags", undefined, "Nenhuma tag cadastrada") : t("campaigns.select_tag", undefined, "Selecionar tag...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {tags.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("campaigns.no_tags", undefined, "Nenhuma tag cadastrada")}</div>}
                    {tags
                      .filter((t) => !(editing.filtro_tags ?? []).includes(t))
                      .map((t) => (
                        <SelectItem key={t} value={t}>{t}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {(editing.filtro_tags ?? []).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(editing.filtro_tags as string[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          const next = (editing.filtro_tags as string[]).filter((x) => x !== t);
                          setEditing({ ...editing, filtro_tags: next });
                        }}
                        className="text-xs px-2.5 py-1 rounded-full border bg-orange-100 text-orange-700 border-orange-300"
                      >
                        {t} <span className="ml-1">×</span>
                      </button>
                    ))}
                  </div>
                )}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tr("Crea nuevas etiquetas en el módulo CRM al editar un lead.", "Crie novas tags no módulo CRM ao editar um lead.", "Create new tags in the CRM module when editing a lead.")}
                </p>

                {/* Preview de audiencia en vivo: distingue destinatarios específicos vs segmento CRM */}
                {editing.origem_destinatarios === "csv" && Array.isArray(editing.custom_targets) && editing.custom_targets.length > 0 ? (
                  <div className="mt-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {tr(
                          `Modo: Destinatarios específicos (${editing.custom_targets.length})`,
                          `Modo: Destinatários específicos (${editing.custom_targets.length})`,
                          `Mode: Specific recipients (${editing.custom_targets.length})`,
                        )}
                      </span>
                      <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[10px]">
                        {tr("Envío acotado", "Envio restrito", "Scoped send")}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">
                      {tr(
                        `Esta campaña se enviará únicamente a estos ${editing.custom_targets.length} contacto(s) seleccionados (el segmento masivo de CRM queda ignorado).`,
                        `Esta campanha será enviada apenas para estes ${editing.custom_targets.length} contato(s) selecionados (o segmento geral do CRM é ignorado).`,
                        `This campaign will only send to these ${editing.custom_targets.length} selected contact(s) (the bulk CRM segment is ignored).`,
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="mt-2.5 rounded-lg border bg-muted/30 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">
                        {tr("Vista previa de audiencia CRM", "Prévia da audiência CRM", "CRM audience preview")}
                      </span>
                      {loadingPreview && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                    </div>
                    {audiencePreview ? (
                      <>
                        <div className="flex flex-wrap gap-3 text-muted-foreground">
                          <span>
                            <b className="text-foreground">{audiencePreview.total ?? 0}</b>{" "}
                            {tr("elegibles", "elegíveis", "eligible")}
                          </span>
                          <span>
                            <b className="text-foreground">{audiencePreview.totalPorTag ?? 0}</b>{" "}
                            {tr("en segmento", "no segmento", "in segment")}
                          </span>
                          <span>
                            <b className="text-amber-600">{audiencePreview.excluidosBloqueados ?? 0}</b>{" "}
                            {tr("opt-out/bloqueados", "opt-out/bloqueados", "opt-out/blocked")}
                          </span>
                          <span>
                            <b className="text-muted-foreground">{audiencePreview.excluidosAtivosRecentes ?? 0}</b>{" "}
                            {tr("activos recientes", "ativos recentes", "recently active")}
                          </span>
                        </div>
                        {Array.isArray(audiencePreview.sample) && audiencePreview.sample.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {audiencePreview.sample.slice(0, 5).map((s: any) => (
                              <span
                                key={s.numero}
                                className="px-2 py-0.5 rounded bg-background border text-[11px] text-muted-foreground"
                              >
                                {s.nome ? `${s.nome} (${s.masked})` : s.masked}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {tr("Selecciona etiquetas o deja vacío para calcular audiencia.", "Selecione tags ou deixe vazio para calcular a audiência.", "Select tags or leave empty to calculate audience.")}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Selector individual de contactos */}
              <div className="space-y-1.5">
                <Label>
                  {tr("Agregar contactos puntuales", "Adicionar contatos pontuais", "Add specific contacts")}{" "}
                  <span className="text-muted-foreground font-normal">({tr("opcional", "opcional", "optional")})</span>
                </Label>
                <div className="relative">
                  <Search className="size-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder={tr("Buscar contacto por nombre o teléfono...", "Buscar contato por nome ou telefone...", "Search contact by name or phone...")}
                  />
                </div>
                {searchingContacts && (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <Loader2 className="size-3 animate-spin" /> {tr("Buscando...", "Buscando...", "Searching...")}
                  </p>
                )}
                {contactResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-md border divide-y bg-background">
                    {contactResults.map((c: any) => {
                      const exists = (editing.custom_targets ?? []).some((x: any) => x.numero === c.numero);
                      return (
                        <button
                          key={c.id || c.numero}
                          type="button"
                          disabled={exists}
                          onClick={() => {
                            const prev = Array.isArray(editing.custom_targets) ? editing.custom_targets : [];
                            if (prev.some((x: any) => x.numero === c.numero)) return;
                            setEditing({
                              ...editing,
                              origem_destinatarios: "csv",
                              custom_targets: [...prev, { numero: c.numero, nome: c.nome ?? null }],
                            });
                            setContactSearch("");
                            setContactResults([]);
                          }}
                          className="w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between hover:bg-muted disabled:opacity-50"
                        >
                          <span className="truncate">
                            <span className="font-medium">{c.nome || tr("Sin nombre", "Sem nome", "Unnamed")}</span>{" "}
                            <span className="text-muted-foreground">{c.masked}</span>
                          </span>
                          <span className="text-[11px] text-primary shrink-0 ml-2">
                            {exists ? tr("Agregado", "Adicionado", "Added") : tr("+ Agregar", "+ Adicionar", "+ Add")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {Array.isArray(editing.custom_targets) && editing.custom_targets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {editing.custom_targets.slice(0, 20).map((ct: any) => (
                      <button
                        key={ct.numero}
                        type="button"
                        onClick={() => {
                          const next = (editing.custom_targets as any[]).filter((x) => x.numero !== ct.numero);
                          setEditing({
                            ...editing,
                            custom_targets: next,
                            origem_destinatarios: next.length === 0 ? "crm" : editing.origem_destinatarios,
                          });
                        }}
                        className="text-xs px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/30"
                      >
                        {ct.nome ? `${ct.nome} (${ct.numero.slice(-4)})` : ct.numero} <span className="ml-1">×</span>
                      </button>
                    ))}
                    {editing.custom_targets.length > 20 && (
                      <span className="text-[11px] text-muted-foreground self-center">
                        +{editing.custom_targets.length - 20} {tr("más", "mais", "more")}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.schedule_for", undefined, "Agendar para")}</Label>
                  <Input
                    type="datetime-local"
                    value={toLocalDatetimeInput(editing.agendado_para)}
                    onChange={(e) => setEditing({ ...editing, agendado_para: e.target.value ? new Date(e.target.value).toISOString() : "" })}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">{t("campaigns.schedule_tip", undefined, "Deixe vazio para iniciar manualmente")}</p>
                </div>
                <div>
                  <Label>{t("campaigns.speed", undefined, "Velocidade (msg/seg)")}</Label>
                  <Input type="number" min={1} max={60} value={editing.velocidade_msg_seg}
                    onChange={(e) => setEditing({ ...editing, velocidade_msg_seg: e.target.value })} />
                  <p className="text-[11px] text-muted-foreground mt-1">{t("campaigns.speed_tip", undefined, "Máximo recomendado: 20–30")}</p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel", undefined, "Cancelar")}</Button>
            <Button
              onClick={handleSave}
              disabled={
                !editing?.nome?.trim() ||
                (!editing?.mensagem?.trim() && !editing?.meta_template_id && !editing?.media_url)
              }
            >
              <Send className="size-4 mr-1" /> {editing?.id ? t("common.save", undefined, "Salvar") : t("campaigns.new_campaign", undefined, "Criar Campanha")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details dialog */}
      <Dialog open={!!details} onOpenChange={(v) => !v && setDetails(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="truncate">{details?.nome}</DialogTitle>
          </DialogHeader>
          {details && (() => {
            const total = details.total_destinatarios || 0;
            const enviados = details.total_enviados || 0;
            const entregues = details.total_entregues || 0;
            const lidas = details.total_lidas || 0;
            const falhas = details.total_falhas || 0;
            const pctEntrega = enviados > 0 ? Math.round((entregues / enviados) * 100) : 0;
            const pctLeitura = entregues > 0 ? Math.round((lidas / entregues) * 100) : 0;
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <StatCard value={total} label={t("common.total", undefined, "Total")} tint="slate" />
                  <StatCard value={enviados} label={t("campaigns.sent", undefined, "Enviadas")} tint="emerald" />
                  <StatCard value={entregues} label={t("campaigns.delivered", undefined, "Entregues")} tint="blue" />
                  <StatCard value={lidas} label={t("campaigns.read", undefined, "Lidas")} tint="violet" />
                </div>
                <div className="space-y-2">
                  <ProgressLine label={t("campaigns.delivery_rate", undefined, "Taxa de Entrega")} pct={pctEntrega} color="bg-emerald-500" />
                  <ProgressLine label={t("campaigns.read_rate", undefined, "Taxa de Leitura")} pct={pctLeitura} color="bg-blue-500" />
                </div>
                {falhas > 0 && (
                  <div className="rounded-md bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 flex items-center gap-2">
                    <AlertTriangle className="size-4" /> {falhas} {t("campaigns.failed", undefined, "falhas")}
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Confirm start */}
      <Dialog open={!!confirmStart} onOpenChange={(v) => !v && setConfirmStart(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid place-items-center size-8 rounded-full bg-emerald-100 text-emerald-600"><Play className="size-4" /></span>
              {t("campaigns.confirm_start_title", undefined, "Iniciar Campanha")}
            </DialogTitle>
            <DialogDescription>
              {t("campaigns.confirm_start_desc", undefined, "Deseja iniciar o disparo desta campanha? As mensagens começarão a ser enviadas imediatamente.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmStart(null)}>{t("common.cancel", undefined, "Cancelar")}</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => confirmStart && handleStart(confirmStart)}>{t("common.confirm", undefined, "Confirmar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Kpi({ icon, value, label, tint }: { icon: React.ReactNode; value: number; label: string; tint: string }) {
  const { formatNumber } = useLanguage();
  const tints: Record<string, string> = {
    violet: "bg-violet-100 text-violet-600",
    emerald: "bg-emerald-100 text-emerald-600",
    blue: "bg-blue-100 text-blue-600",
    teal: "bg-teal-100 text-teal-600",
    cyan: "bg-cyan-100 text-cyan-600",
    red: "bg-red-100 text-red-600",
  };
  return (
    <Card className="p-3 flex items-center gap-3">
      <span className={`grid place-items-center size-9 rounded-lg ${tints[tint] ?? tints.violet}`}>{icon}</span>
      <div className="min-w-0">
        <div className="text-lg font-semibold tabular-nums">{formatNumber(value)}</div>
        <div className="text-[11px] text-muted-foreground truncate">{label}</div>
      </div>
    </Card>
  );
}

function StatCard({ value, label, tint }: { value: number; label: string; tint: string }) {
  const { formatNumber } = useLanguage();
  const tints: Record<string, string> = {
    slate: "bg-slate-50 text-slate-900",
    emerald: "bg-emerald-50 text-emerald-700",
    blue: "bg-blue-50 text-blue-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return (
    <div className={`rounded-lg p-4 text-center ${tints[tint]}`}>
      <div className="text-2xl font-bold">{formatNumber(value)}</div>
      <div className="text-xs opacity-80">{label}</div>
    </div>
  );
}

function ProgressLine({ label, pct, color }: { label: string; pct: number; color: string }) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <span>{label}</span>
        <span className="font-semibold" style={{ color: color.includes("emerald") ? "#059669" : "#2563eb" }}>{pct}%</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}
