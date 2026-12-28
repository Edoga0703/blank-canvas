import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listCampaigns, saveCampaign, deleteCampaign, startCampaign,
  pauseCampaign, cancelCampaign, listAvailableTags, getCampaign,
  listCampaignConnections, listCampaignTemplates, previewAudience,
  searchCampaignContacts, uploadCampaignMedia,
} from "@/lib/campaigns.functions";
import { listApprovedHsmForInstance } from "@/lib/hsm-templates.functions";
import {
  extractTemplateVariableIndices,
  renderCampaignHsmPreview,
  type ApprovedHsmTemplate,
} from "@/lib/campaign-hsm";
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
  Calendar, ChevronLeft, ChevronRight, Users, ListFilter, FileUp,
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
  rascunho: "Borrador",
  agendada: "Programada",
  enviando: "Enviando",
  pausada: "Pausada",
  concluida: "Completada",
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
type HsmOption = ApprovedHsmTemplate & {
  id: string;
  atalho: string;
  texto: string;
};

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildInitialHsmVars(tpl: HsmOption, existing?: Record<string, string> | null): Record<string, string> {
  const out: Record<string, string> = { ...(existing && typeof existing === "object" ? existing : {}) };
  const bodyIndices = extractTemplateVariableIndices(tpl.corpo || "");
  const tplVars = tpl.variaveis && typeof tpl.variaveis === "object" && !Array.isArray(tpl.variaveis)
    ? (tpl.variaveis as Record<string, string>)
    : {};

  if (String(tpl.header_tipo || "").toUpperCase() === "TEXT" && /\{\{\s*1\s*\}\}/.test(String(tpl.header_conteudo || ""))) {
    if (!out.header_1) out.header_1 = tplVars.header_1 || "{{nombre}}";
  }
  for (const idx of bodyIndices) {
    const k = String(idx);
    if (!out[k]) {
      out[k] = idx === 1 ? "{{nombre}}" : (tplVars[k] || "");
    }
  }
  const botoes = Array.isArray(tpl.botoes) ? tpl.botoes : [];
  botoes.forEach((b, idx) => {
    const kind = String(b?.tipo || b?.type || "").toUpperCase();
    const url = String(b?.url || b?.valor || "");
    if (kind === "URL" && /\{\{\s*1\s*\}\}/.test(url) && !out[`button_${idx}`]) {
      out[`button_${idx}`] = String(b?.example?.[0] || "");
    }
  });
  return out;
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
  const uploadMediaFn = useServerFn(uploadCampaignMedia);
  const hsmFn = useServerFn(listApprovedHsmForInstance);

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [conns, setConns] = useState<Connection[]>([]);
  const [tpls, setTpls] = useState<Template[]>([]);
  const [hsmTpls, setHsmTpls] = useState<HsmOption[]>([]);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [perPage, setPerPage] = useState<number>(10);
  const [page, setPage] = useState<number>(1);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [details, setDetails] = useState<{ campaign: any; targets: any[] } | null>(null);
  const [confirmStart, setConfirmStart] = useState<string | null>(null);

  const [audiencePreview, setAudiencePreview] = useState<any | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactResults, setContactResults] = useState<any[]>([]);
  const [searchingContacts, setSearchingContacts] = useState(false);

  // CRM audience preview ONLY runs in explicit "crm" mode
  useEffect(() => {
    if (!open || !editing || editing.origem_destinatarios !== "crm") {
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
            pularAtivosDias: Math.max(0, Number(editing.pular_ativos_dias ?? 0)),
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
  }, [open, editing?.filtro_tags, editing?.pular_ativos_dias, editing?.origem_destinatarios]);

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
      const [r, tList, c, tp] = await Promise.all([list(), tagsFn(), connsFn(), tplsFn()]);
      setRows(r as any[]);
      setTags(tList as string[]);
      setConns(c as Connection[]);
      setTpls(tp as Template[]);
    } finally {
      setLoading(false);
    }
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

  const allFiltered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows as any[]).filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (term && !`${c.nome} ${c.descricao ?? ""}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [rows, q, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(allFiltered.length / perPage));
  const safePage = Math.min(page, totalPages);
  const filtered = useMemo(
    () => allFiltered.slice((safePage - 1) * perPage, safePage * perPage),
    [allFiltered, safePage, perPage],
  );

  function openEdit(c: any) {
    setContactSearch("");
    setContactResults([]);
    const hasRestrictedHours =
      (c.janela_hora_ini && c.janela_hora_ini !== "00:00") ||
      (c.janela_hora_fim && c.janela_hora_fim !== "23:59");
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
      janela_dias: Array.isArray(c.janela_dias) ? c.janela_dias : [0, 1, 2, 3, 4, 5, 6],
      janela_hora_ini: c.janela_hora_ini ?? "00:00",
      janela_hora_fim: c.janela_hora_fim ?? "23:59",
      use_send_window: hasRestrictedHours,
      timezone: c.timezone || getBrowserTimezone(),
      limite_diario: c.limite_diario ?? 200,
      aquecimento_ativo: Boolean(c.aquecimento_ativo),
      aquecimento_dia_inicio: c.aquecimento_dia_inicio ?? null,
      simular_digitacao: c.simular_digitacao !== false,
      pular_ativos_dias: c.pular_ativos_dias ?? 0,
      midia_url_v2: c.midia_url_v2 ?? null,
      midia_tipo: c.midia_tipo ?? null,
      midia_nome: c.midia_nome ?? null,
      origem_destinatarios: c.origem_destinatarios === "csv" ? "csv" : "crm",
      confirm_all_crm: c.origem_destinatarios !== "csv" && (!Array.isArray(c.filtro_tags) || c.filtro_tags.length === 0),
      custom_targets: Array.isArray(c.custom_targets) ? c.custom_targets : [],
      whatsapp_instance_id: c.whatsapp_instance_id ?? conns[0]?.id ?? null,
      velocidade_msg_seg: c.velocidade_msg_seg ?? 20,
      template_id: c.hsm_template_id ?? "",
      hsm_template_id: c.hsm_template_id ?? "",
      hsm_variables: c.hsm_variables && typeof c.hsm_variables === "object" ? { ...c.hsm_variables } : {},
    });
    setOpen(true);
  }

  function openNew() {
    setContactSearch("");
    setContactResults([]);
    setEditing({
      nome: "",
      descricao: "",
      mensagem: "",
      agendado_para: "",
      filtro_tags: [],
      intervalo_min_seg: 5,
      intervalo_max_seg: 20,
      pausa_apos_envios: 50,
      pausa_duracao_min: 10,
      janela_dias: [0, 1, 2, 3, 4, 5, 6],
      janela_hora_ini: "00:00",
      janela_hora_fim: "23:59",
      use_send_window: false,
      timezone: getBrowserTimezone(),
      limite_diario: 200,
      aquecimento_ativo: false,
      aquecimento_dia_inicio: null,
      simular_digitacao: true,
      pular_ativos_dias: 0,
      midia_url_v2: null,
      midia_tipo: null,
      midia_nome: null,
      origem_destinatarios: "csv",
      confirm_all_crm: false,
      custom_targets: [],
      whatsapp_instance_id: conns[0]?.id ?? null,
      velocidade_msg_seg: 20,
      template_id: "",
      hsm_template_id: "",
      hsm_variables: {},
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
          const sheetRows: any[] = XLSX.utils.sheet_to_json(sh, { header: 1, defval: "" });
          const out: { numero: string; nome: string | null }[] = [];
          for (const r of sheetRows) {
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

  async function handleHeaderMediaUpload(file: File) {
    if (uploadingMedia) return;
    if (file.size > 25 * 1024 * 1024) {
      toast.error(tr("El archivo supera el máximo de 25 MB.", "O arquivo excede o limite de 25 MB.", "File exceeds the 25 MB limit."));
      return;
    }
    setUploadingMedia(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result || ""));
        reader.readAsDataURL(file);
      });
      const res: any = await uploadMediaFn({
        data: { fileName: file.name, mime: file.type || "application/octet-stream", base64 },
      });
      const mime = String(file.type || "").toLowerCase();
      const inferredKind = mime.startsWith("video/")
        ? "video"
        : mime === "application/pdf"
          ? "document"
          : "image";
      setEditing((p: any) => ({
        ...p,
        midia_url_v2: res.url,
        midia_tipo: inferredKind,
        midia_nome: file.name,
      }));
      toast.success(tr("Archivo subido correctamente", "Arquivo enviado com sucesso", "File uploaded successfully"));
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al subir archivo", "Erro ao enviar arquivo", "Failed to upload file"));
    } finally {
      setUploadingMedia(false);
    }
  }

  function downloadTemplateCsv() {
    const csv = "numero,nome\n584141234567,Ana Silva\n584129876543,Carlos Pérez\n5511955554444,Maria Costa\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "modelo_campana.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  async function exportCampaignCsv(id: string) {
    try {
      const r: any = await getOne({ data: { id } });
      const header = "numero,nome,status,enviado_em,entregue_em,lido_em,erro\n";
      const csvCell = (c: unknown) => {
        const raw = String(c ?? "").replace(/[\r\n]+/g, " ").trim();
        const safe = /^[=+@\t\r]/.test(raw) || (/^-/.test(raw) && !/^-[\d.,]/.test(raw)) ? `'${raw}` : raw;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const body = (r.targets ?? [])
        .map((tgt: any) => [
          csvCell(tgt.contato_numero ?? ""),
          csvCell(tgt.contato_nome ?? ""),
          csvCell(tgt.status ?? ""),
          csvCell(tgt.enviado_em ?? ""),
          csvCell(tgt.entregue_em ?? ""),
          csvCell(tgt.lido_em ?? ""),
          csvCell(tgt.erro ?? ""),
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
      setDetails({ campaign: r.campaign, targets: Array.isArray(r.targets) ? r.targets : [] });
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al cargar", "Erro ao carregar", "Failed to load"));
    }
  }

  const selectedConn = conns.find((c) => c.id === editing?.whatsapp_instance_id);
  const selectedProvider = selectedConn?.provider || selectedConn?.provider_type || "";
  const isOfficial = selectedProvider === "dapi_official" || selectedProvider === "oficial_meta" || selectedProvider === "official";
  const activeTpls = isOfficial ? hsmTpls : tpls;
  const selectedHsm = isOfficial
    ? hsmTpls.find((x) => x.id === (editing?.hsm_template_id || editing?.template_id)) ?? null
    : null;

  useEffect(() => {
    if (!editing?.whatsapp_instance_id || !isOfficial) {
      setHsmTpls([]);
      return;
    }
    void hsmFn({ data: { instanceId: editing.whatsapp_instance_id } })
      .then((r: any) => {
        const listMapped: HsmOption[] = (r ?? []).map((x: any) => ({
          ...x,
          id: x.id,
          atalho: `${x.nome} (${x.idioma || "es"})`,
          texto: x.corpo ?? "",
        }));
        setHsmTpls(listMapped);
      })
      .catch(() => setHsmTpls([]));
  }, [editing?.whatsapp_instance_id, isOfficial]);

  const hsmBodyVarIndices = useMemo(
    () => (selectedHsm ? extractTemplateVariableIndices(selectedHsm.corpo || "") : []),
    [selectedHsm],
  );
  const hsmHasHeaderTextVar = useMemo(
    () =>
      Boolean(
        selectedHsm &&
          String(selectedHsm.header_tipo || "").toUpperCase() === "TEXT" &&
          /\{\{\s*1\s*\}\}/.test(String(selectedHsm.header_conteudo || "")),
      ),
    [selectedHsm],
  );
  const hsmNeedsMediaHeader = useMemo(
    () =>
      Boolean(
        selectedHsm &&
          ["MEDIA", "IMAGE", "VIDEO", "DOCUMENT"].includes(String(selectedHsm.header_tipo || "").toUpperCase()),
      ),
    [selectedHsm],
  );
  const hsmDynamicUrlButtons = useMemo(() => {
    if (!selectedHsm || !Array.isArray(selectedHsm.botoes)) return [];
    return selectedHsm.botoes
      .map((btn, idx) => ({ btn, idx }))
      .filter(({ btn }) => {
        const kind = String(btn?.tipo || btn?.type || "").toUpperCase();
        const url = String(btn?.url || btn?.valor || "");
        return kind === "URL" && /\{\{\s*1\s*\}\}/.test(url);
      });
  }, [selectedHsm]);

  const hsmLivePreview = useMemo(() => {
    if (!selectedHsm) return "";
    return renderCampaignHsmPreview({
      template: selectedHsm,
      hsmVariables: editing?.hsm_variables ?? {},
      contactName: "María",
      contactPhone: "+584141234567",
    });
  }, [selectedHsm, editing?.hsm_variables]);

  async function handleSave() {
    if (saving || !editing) return;
    if (!editing.nome?.trim()) {
      toast.error(tr("Ingresa el nombre de la campaña", "Informe o nome da campanha", "Enter the campaign name"));
      return;
    }
    if (!editing.whatsapp_instance_id) {
      toast.error(tr("Selecciona una conexión", "Selecione uma conexão", "Select a connection"));
      return;
    }
    if (isOfficial && !editing.hsm_template_id) {
      toast.error(
        tr(
          "Las campañas por API Oficial de Meta requieren seleccionar una plantilla HSM aprobada.",
          "Campanhas pela API Oficial da Meta exigem selecionar um template HSM aprovado.",
          "Meta Official API campaigns require selecting an approved HSM template.",
        ),
      );
      return;
    }
    if (isOfficial && hsmNeedsMediaHeader && !String(editing.midia_url_v2 || selectedHsm?.header_conteudo || "").trim()) {
      toast.error(
        tr(
          "Esta plantilla HSM tiene encabezado multimedia. Sube un archivo o pega una URL pública antes de guardar.",
          "Este template HSM possui cabeçalho de mídia. Envie um arquivo ou cole uma URL pública antes de salvar.",
          "This HSM template has a media header. Upload a file or paste a public URL before saving.",
        ),
      );
      return;
    }
    if (editing.origem_destinatarios === "csv" && (!Array.isArray(editing.custom_targets) || editing.custom_targets.length === 0)) {
      toast.error(
        tr(
          "Importa un archivo CSV/Excel o agrega al menos un contacto puntual.",
          "Importe um arquivo CSV/Excel ou adicione pelo menos um contato específico.",
          "Import a CSV/Excel file or add at least one specific contact.",
        ),
      );
      return;
    }
    if (editing.agendado_para) {
      const schedDate = new Date(editing.agendado_para);
      if (Number.isNaN(schedDate.getTime()) || schedDate.getTime() < Date.now() - 30_000) {
        toast.error(
          tr(
            "La fecha de programación debe ser futura.",
            "A data de agendamento deve estar no futuro.",
            "Scheduled date must be in the future.",
          ),
        );
        return;
      }
    }

    const template = activeTpls.find((item) => item.id === (editing.hsm_template_id || editing.template_id));
    const mensagem = isOfficial
      ? (selectedHsm?.corpo?.trim() || editing.mensagem?.trim() || "")
      : (editing.mensagem?.trim() || template?.texto?.trim() || "");
    if (!mensagem) {
      toast.error(tr("Escribe un mensaje o selecciona una plantilla", "Escreva uma mensagem ou selecione um template", "Write a message or select a template"));
      return;
    }

    setSaving(true);
    try {
      await save({
        data: {
          id: editing.id,
          nome: editing.nome.trim(),
          descricao: editing.descricao?.trim() || null,
          mensagem,
          agendado_para: editing.agendado_para || null,
          filtro_tags: editing.origem_destinatarios === "crm" ? (editing.filtro_tags ?? []) : [],
          intervalo_min_seg: editing.intervalo_min_seg,
          intervalo_max_seg: editing.intervalo_max_seg,
          pausa_apos_envios: editing.pausa_apos_envios,
          pausa_duracao_min: editing.pausa_duracao_min,
          janela_dias: editing.use_send_window ? (editing.janela_dias ?? [1, 2, 3, 4, 5]) : [0, 1, 2, 3, 4, 5, 6],
          janela_hora_ini: editing.use_send_window ? (editing.janela_hora_ini || "09:00") : "00:00",
          janela_hora_fim: editing.use_send_window ? (editing.janela_hora_fim || "18:00") : "23:59",
          timezone: editing.timezone || getBrowserTimezone(),
          limite_diario: editing.limite_diario,
          aquecimento_ativo: editing.aquecimento_ativo,
          aquecimento_dia_inicio: editing.aquecimento_dia_inicio,
          simular_digitacao: editing.simular_digitacao,
          pular_ativos_dias: Math.max(0, Number(editing.pular_ativos_dias ?? 0)),
          midia_url_v2: editing.midia_url_v2 || null,
          midia_tipo: editing.midia_tipo || null,
          midia_nome: editing.midia_nome || null,
          origem_destinatarios: editing.origem_destinatarios === "csv" ? "csv" : "crm",
          custom_targets: editing.origem_destinatarios === "csv" ? (editing.custom_targets ?? []) : [],
          whatsapp_instance_id: editing.whatsapp_instance_id,
          hsm_template_id: isOfficial ? (editing.hsm_template_id || null) : null,
          hsm_variables: isOfficial ? (editing.hsm_variables ?? {}) : {},
          velocidade_msg_seg: Number(editing.velocidade_msg_seg) || 20,
        } as any,
      });
      toast.success(tr("Campaña guardada", "Campanha salva", "Campaign saved"));
      setOpen(false);
      await refresh();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  async function handleStart(id: string) {
    if (starting) return;
    setStarting(true);
    try {
      const r: any = await start({ data: { id } });
      const pulados = Number(r.pulados ?? 0);
      toast.success(
        tr(
          `Campaña iniciada — ${r.total} destinatarios${pulados ? ` (${pulados} excluidos por opt-out/bloqueo/pausa o actividad reciente)` : ""}`,
          `Campanha iniciada — ${r.total} destinatários${pulados ? ` (${pulados} excluídos por opt-out/bloqueio/pausa ou atividade recente)` : ""}`,
          `Campaign started — ${r.total} recipients${pulados ? ` (${pulados} excluded for opt-out/block/pause or recent activity)` : ""}`,
        ),
      );
      setConfirmStart(null);
      await refresh();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al iniciar", "Erro ao iniciar", "Failed to start"));
    } finally {
      setStarting(false);
    }
  }

  const confirmCampaign = confirmStart ? rows.find((c) => c.id === confirmStart) : null;
  const confirmIsScheduledFuture = Boolean(
    confirmCampaign?.agendado_para && new Date(confirmCampaign.agendado_para).getTime() > Date.now(),
  );

  const needsAllCrmConfirm = Boolean(
    editing?.origem_destinatarios === "crm" &&
      (!Array.isArray(editing?.filtro_tags) || editing.filtro_tags.length === 0),
  );

  const canSave = Boolean(
    editing?.nome?.trim() &&
      editing?.whatsapp_instance_id &&
      (isOfficial ? Boolean(editing?.hsm_template_id) : Boolean(editing?.mensagem?.trim())) &&
      (editing?.origem_destinatarios === "csv"
        ? Array.isArray(editing?.custom_targets) && editing.custom_targets.length > 0
        : !needsAllCrmConfirm || Boolean(editing?.confirm_all_crm)),
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("campaigns.title", undefined, tr("Campañas", "Campanhas", "Campaigns"))}</h1>
          <p className="text-sm text-muted-foreground">{t("campaigns.subtitle", undefined, tr("Gestiona campañas y plantillas de mensajes", "Gerencie campanhas e templates de mensagens", "Manage campaigns and message templates"))}</p>
        </div>
        <Button onClick={openNew} className="shrink-0"><Plus className="size-4 mr-1" /> {t("campaigns.new_campaign", undefined, tr("Nueva Campaña", "Nova Campanha", "New Campaign"))}</Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi icon={<Send className="size-4" />} value={kpis.total} label={t("campaigns.total", undefined, tr("Campañas", "Campanhas", "Campaigns"))} tint="violet" />
        <Kpi icon={<Play className="size-4" />} value={kpis.executando} label={t("campaigns.running", undefined, tr("En curso", "Executando", "Running"))} tint="emerald" />
        <Kpi icon={<MessageSquare className="size-4" />} value={kpis.enviadas} label={t("campaigns.sent", undefined, tr("Enviadas", "Enviadas", "Sent"))} tint="blue" />
        <Kpi icon={<CheckCircle2 className="size-4" />} value={kpis.entregues} label={t("campaigns.delivered", undefined, tr("Entregadas", "Entregues", "Delivered"))} tint="teal" />
        <Kpi icon={<BookOpen className="size-4" />} value={kpis.lidas} label={t("campaigns.read", undefined, tr("Leídas", "Lidas", "Read"))} tint="cyan" />
        <Kpi icon={<AlertTriangle className="size-4" />} value={kpis.falhas} label={t("campaigns.failed", undefined, tr("Fallos", "Falhas", "Failed"))} tint="red" />
      </div>

      {/* Filters */}
      <Card className="p-3 flex flex-col md:flex-row gap-2 md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder={t("campaigns.search_placeholder", undefined, tr("Buscar campañas...", "Buscar campanhas...", "Search campaigns..."))}
            className="pl-9 border-0 bg-transparent focus-visible:ring-0"
          />
        </div>
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full md:w-44"><SelectValue placeholder={t("campaigns.all_statuses", undefined, tr("Todos los estados", "Todos os status", "All statuses"))} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("campaigns.all_statuses", undefined, tr("Todos los estados", "Todos os status", "All statuses"))}</SelectItem>
            {Object.keys(STATUS_LABEL).map((k) => (
              <SelectItem key={k} value={k}>{getStatusLabel(k)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(perPage)} onValueChange={(v) => { setPerPage(Number(v)); setPage(1); }}>
          <SelectTrigger className="w-full md:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[10, 25, 50, 100].map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} {t("campaigns.per_page", undefined, tr("por página", "por página", "per page"))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="icon"
          title={tr("Actualizar", "Atualizar", "Refresh")}
          aria-label={tr("Actualizar", "Atualizar", "Refresh")}
          onClick={() => void refresh()}
        >
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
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
              <Button variant="outline" onClick={() => { setQ(""); setStatusFilter("all"); setPage(1); }}>
                <X className="size-4 mr-1" /> {tr("Limpiar filtros", "Limpar filtros", "Clear filters")}
              </Button>
            </>
          ) : (
            <>
              <p className="font-medium">{t("campaigns.no_campaigns", undefined, tr("No se encontraron campañas", "Nenhuma campanha encontrada", "No campaigns found"))}</p>
              <p className="text-sm text-muted-foreground mb-4">{t("campaigns.create_first", undefined, tr("Crea tu primera campaña para comenzar.", "Crie sua primeira campanha para começar.", "Create your first campaign to get started."))}</p>
              <Button onClick={openNew}><Plus className="size-4 mr-1" /> {t("campaigns.new_campaign", undefined, tr("Nueva Campaña", "Nova Campanha", "New Campaign"))}</Button>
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
                      {c.agendado_para && (
                        <Badge variant="outline" className="text-[10px] gap-1 text-blue-700 border-blue-200 bg-blue-50/70">
                          <Calendar className="size-2.5" />
                          {new Date(c.agendado_para).toLocaleString(localeCode, { dateStyle: "short", timeStyle: "short" })}
                        </Badge>
                      )}
                      {(c.filtro_tags ?? []).slice(0, 3).map((tag: string) => (
                        <Badge key={tag} variant="outline" className="text-[10px]">{tag}</Badge>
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
                      {c.total_falhas > 0 && (
                        <span className="text-red-600 flex items-center gap-1 whitespace-nowrap"><AlertTriangle className="size-3" /> {c.total_falhas}</span>
                      )}
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground flex items-center gap-3 flex-wrap">
                      <span>👥 {total || (c.custom_targets?.length ?? 0)} {t("campaigns.contacts", undefined, tr("contactos", "contatos", "contacts"))}</span>
                      {conn && <span>📡 {conn.display_name || conn.instance_name}</span>}
                      {c.hsm_template_id && <span>📋 HSM</span>}
                      {tpl && !c.hsm_template_id && <span>📄 {tpl.atalho}</span>}
                      <span>{relativeTime(c.created_at)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {c.status === "rascunho" && (
                      <Button size="sm" onClick={() => setConfirmStart(c.id)}>
                        <Play className="size-4 mr-1" /> {t("campaigns.start", undefined, tr("Iniciar", "Iniciar", "Start"))}
                      </Button>
                    )}
                    {c.status === "enviando" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title={tr("Pausar campaña", "Pausar campanha", "Pause campaign")}
                        aria-label={tr("Pausar campaña", "Pausar campanha", "Pause campaign")}
                        onClick={async () => {
                          try {
                            await pause({ data: { id: c.id, pause: true } });
                            await refresh();
                          } catch (e: any) {
                            toast.error(e?.message || t("campaigns.err_pause", undefined, tr("No se pudo pausar la campaña.", "Não foi possível pausar a campanha.", "Could not pause the campaign.")));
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
                        title={tr("Reanudar campaña", "Retomar campanha", "Resume campaign")}
                        aria-label={tr("Reanudar campaña", "Retomar campanha", "Resume campaign")}
                        onClick={async () => {
                          try {
                            await pause({ data: { id: c.id, pause: false } });
                            await refresh();
                          } catch (e: any) {
                            toast.error(e?.message || t("campaigns.err_resume", undefined, tr("No se pudo reanudar la campaña.", "Não foi possível retomar a campanha.", "Could not resume the campaign.")));
                          }
                        }}
                      >
                        <Play className="size-4" />
                      </Button>
                    )}
                    {(c.status === "rascunho" || c.status === "agendada" || c.status === "pausada") && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t("campaigns.edit", undefined, tr("Editar", "Editar", "Edit"))}
                        aria-label={t("campaigns.edit", undefined, tr("Editar", "Editar", "Edit"))}
                        onClick={() => openEdit(c)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    )}
                    {(c.status === "agendada" || c.status === "enviando" || c.status === "pausada") && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t("campaigns.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}
                        aria-label={t("campaigns.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: tr("¿Cancelar campaña?", "Cancelar campanha?", "Cancel campaign?"),
                            description: tr(`Se detendrá el envío de "${c.nome}".`, `O envio de "${c.nome}" será interrompido.`, `Sending for "${c.nome}" will stop.`),
                            confirmLabel: tr("Sí, cancelar", "Sim, cancelar", "Yes, cancel"),
                            destructive: true,
                          });
                          if (!ok) return;
                          try { await cancel({ data: { id: c.id } }); toast.success(tr("Campaña cancelada", "Campanha cancelada", "Campaign canceled")); await refresh(); }
                          catch (e: any) { toast.error(e?.message || tr("Error al cancelar", "Erro ao cancelar", "Failed to cancel")); }
                        }}
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-red-600"
                      title={t("campaigns.delete", undefined, tr("Eliminar", "Excluir", "Delete"))}
                      aria-label={t("campaigns.delete", undefined, tr("Eliminar", "Excluir", "Delete"))}
                      onClick={async () => {
                        const ok = await confirmDialog({
                          title: tr("¿Eliminar campaña?", "Excluir campanha?", "Delete campaign?"),
                          description: tr(`Esta acción eliminará permanentemente "${c.nome}".`, `Esta ação excluirá permanentemente "${c.nome}".`, `This will permanently delete "${c.nome}".`),
                          confirmLabel: tr("Eliminar", "Excluir", "Delete"),
                          destructive: true,
                        });
                        if (!ok) return;
                        try { await remove({ data: { id: c.id } }); toast.success(tr("Campaña eliminada", "Campanha excluída", "Campaign deleted")); await refresh(); }
                        catch (e: any) { toast.error(e?.message || tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title={tr("Exportar resultados CSV", "Exportar resultados CSV", "Export results CSV")}
                      aria-label={tr("Exportar resultados CSV", "Exportar resultados CSV", "Export results CSV")}
                      onClick={() => void exportCampaignCsv(c.id)}
                    >
                      <Download className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title={tr("Ver detalles y errores", "Ver detalhes e erros", "View details and errors")}
                      aria-label={tr("Ver detalles y errores", "Ver detalhes e erros", "View details and errors")}
                      onClick={() => void openDetails(c.id)}
                    >
                      <Eye className="size-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              <span>
                {tr(
                  `Mostrando ${(safePage - 1) * perPage + 1}–${Math.min(safePage * perPage, allFiltered.length)} de ${allFiltered.length}`,
                  `Mostrando ${(safePage - 1) * perPage + 1}–${Math.min(safePage * perPage, allFiltered.length)} de ${allFiltered.length}`,
                  `Showing ${(safePage - 1) * perPage + 1}–${Math.min(safePage * perPage, allFiltered.length)} of ${allFiltered.length}`,
                )}
              </span>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>
                  <ChevronLeft className="size-4 mr-1" /> {tr("Anterior", "Anterior", "Previous")}
                </Button>
                <span className="px-2 tabular-nums">{safePage} / {totalPages}</span>
                <Button size="sm" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>
                  {tr("Siguiente", "Próxima", "Next")} <ChevronRight className="size-4 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {ConfirmModal}

      {/* Create / Edit Campaign Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid place-items-center size-8 rounded-full bg-violet-100 text-violet-600"><Send className="size-4" /></span>
              {editing?.id
                ? t("campaigns.edit_campaign", undefined, tr("Editar Campaña", "Editar Campanha", "Edit Campaign"))
                : t("campaigns.new_campaign", undefined, tr("Nueva Campaña", "Nova Campanha", "New Campaign"))}
            </DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              {/* Name & Description */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.campaign_name", undefined, tr("Nombre de la campaña", "Nome da Campanha", "Campaign Name"))} *</Label>
                  <Input value={editing.nome} onChange={(e) => setEditing({ ...editing, nome: e.target.value })} placeholder={tr("Ej.: Promoción Black Friday", "Ex.: Promoção Black Friday", "E.g.: Black Friday Promo")} />
                </div>
                <div>
                  <Label>{t("campaigns.description", undefined, tr("Descripción", "Descrição", "Description"))}</Label>
                  <Input value={editing.descricao ?? ""} onChange={(e) => setEditing({ ...editing, descricao: e.target.value })} placeholder={tr("Opcional...", "Opcional...", "Optional...")} />
                </div>
              </div>

              {/* Connection & Template */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.whatsapp_connection", undefined, tr("Conexión de envío", "Conexão de envio", "Sending connection"))} *</Label>
                  <Select
                    value={editing.whatsapp_instance_id ?? ""}
                    onValueChange={(v) =>
                      setEditing({
                        ...editing,
                        whatsapp_instance_id: v,
                        template_id: "",
                        hsm_template_id: "",
                        hsm_variables: {},
                      })
                    }
                  >
                    <SelectTrigger><SelectValue placeholder={t("campaigns.select_connection", undefined, tr("Seleccionar conexión", "Selecionar conexão", "Select connection"))} /></SelectTrigger>
                    <SelectContent>
                      {conns.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("campaigns.no_active_connection", undefined, tr("Ninguna conexión activa", "Nenhuma conexão ativa", "No active connection"))}</div>}
                      {conns.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {(c.display_name || c.instance_name)} — {providerLabel(c.provider || c.provider_type)}{c.numero ? ` · ${c.numero}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>
                    {isOfficial
                      ? `${t("campaigns.template_hsm", undefined, tr("Plantilla HSM (aprobada por Meta)", "Template HSM (aprovado pela Meta)", "HSM Template (Meta approved)"))} *`
                      : t("campaigns.template", undefined, tr("Plantilla rápida", "Template rápido", "Quick template"))}
                  </Label>
                  <Select
                    value={isOfficial ? (editing.hsm_template_id || "") : (editing.template_id || "")}
                    onValueChange={(v) => {
                      if (isOfficial) {
                        const hsm = hsmTpls.find((x) => x.id === v);
                        if (!hsm) return;
                        setEditing({
                          ...editing,
                          template_id: hsm.id,
                          hsm_template_id: hsm.id,
                          mensagem: hsm.corpo || "",
                          hsm_variables: buildInitialHsmVars(hsm, editing.hsm_variables),
                        });
                      } else {
                        const tpl = tpls.find((x) => x.id === v);
                        setEditing({
                          ...editing,
                          template_id: v === "none" ? "" : v,
                          hsm_template_id: "",
                          mensagem: tpl?.texto ?? editing.mensagem,
                        });
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={
                          isOfficial
                            ? t("campaigns.select_template", undefined, tr("Selecciona una plantilla aprobada", "Selecione um template aprovado", "Select an approved template"))
                            : t("campaigns.none_use_message", undefined, tr("Ninguna (escribir mensaje)", "Nenhum (usar mensagem)", "None (write message)"))
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {!isOfficial && (
                        <SelectItem value="none">
                          {t("campaigns.none_use_message", undefined, tr("Ninguna (escribir mensaje)", "Nenhum (usar mensagem)", "None (write message)"))}
                        </SelectItem>
                      )}
                      {isOfficial && activeTpls.length === 0 && (
                        <div className="px-2 py-1.5 text-xs text-muted-foreground">
                          {t("campaigns.no_approved_templates", undefined, tr("Sin plantillas aprobadas — créalas o sincronízalas en Plantillas", "Nenhum template aprovado — crie ou sincronize em Templates", "No approved templates — create or sync in Templates"))}
                        </div>
                      )}
                      {activeTpls.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.id}>{tpl.atalho}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Message / Official HSM Variables & Live Preview */}
              {isOfficial ? (
                <div className="space-y-3">
                  {!selectedHsm ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          {tr("Plantilla HSM obligatoria para API Oficial de Meta", "Template HSM obrigatório para API Oficial da Meta", "HSM template required for Meta Official API")}
                        </p>
                        <p>
                          {tr(
                            "Meta exige enviar plantillas preaprobadas para campañas masivas. Selecciona una arriba o ",
                            "A Meta exige templates pré-aprovados para campanhas em massa. Selecione um acima ou ",
                            "Meta requires pre-approved templates for bulk campaigns. Select one above or ",
                          )}
                          <a href="/app/templates" className="underline font-medium">
                            {tr("administra tus plantillas aquí", "gerencie seus templates aqui", "manage your templates here")}
                          </a>.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Media Header Upload / URL */}
                      {hsmNeedsMediaHeader && (
                        <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold">
                              {tr(
                                `Encabezado multimedia (${selectedHsm.header_format || "MEDIA"}) *`,
                                `Cabeçalho de mídia (${selectedHsm.header_format || "MEDIA"}) *`,
                                `Media header (${selectedHsm.header_format || "MEDIA"}) *`,
                              )}
                            </Label>
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-primary cursor-pointer hover:underline">
                              {uploadingMedia ? <Loader2 className="size-3.5 animate-spin" /> : <FileUp className="size-3.5" />}
                              {tr("Subir archivo", "Enviar arquivo", "Upload file")}
                              <input
                                type="file"
                                className="hidden"
                                accept={
                                  selectedHsm.header_format === "VIDEO"
                                    ? "video/mp4,video/quicktime"
                                    : selectedHsm.header_format === "DOCUMENT"
                                      ? "application/pdf"
                                      : "image/jpeg,image/png,image/webp"
                                }
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) void handleHeaderMediaUpload(f);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          </div>
                          <Input
                            className="h-8 text-xs"
                            value={editing.midia_url_v2 ?? selectedHsm.header_conteudo ?? ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                midia_url_v2: e.target.value,
                                midia_tipo: (selectedHsm.header_format || "image").toLowerCase(),
                              })
                            }
                            placeholder={tr("https://... o sube un archivo arriba", "https://... ou envie um arquivo acima", "https://... or upload a file above")}
                          />
                          {editing.midia_nome && (
                            <p className="text-[11px] text-emerald-600">✓ {editing.midia_nome}</p>
                          )}
                        </div>
                      )}

                      {/* Variable Mapping */}
                      {(hsmHasHeaderTextVar || hsmBodyVarIndices.length > 0 || hsmDynamicUrlButtons.length > 0) && (
                        <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
                          <div className="flex items-center justify-between flex-wrap gap-1">
                            <Label className="text-xs font-semibold">
                              {tr("Variables de la plantilla", "Variáveis do template", "Template variables")}
                            </Label>
                            <span className="text-[11px] text-muted-foreground">
                              {tr("Tokens dinámicos: {{nombre}}, {{telefono}}", "Tokens dinâmicos: {{nombre}}, {{telefono}}", "Dynamic tokens: {{nombre}}, {{telefono}}")}
                            </span>
                          </div>

                          {hsmHasHeaderTextVar && (
                            <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                              <span className="text-xs font-mono text-muted-foreground">Header {`{{1}}`}</span>
                              <Input
                                className="h-8 text-xs"
                                value={editing.hsm_variables?.header_1 ?? ""}
                                onChange={(e) =>
                                  setEditing({
                                    ...editing,
                                    hsm_variables: { ...(editing.hsm_variables ?? {}), header_1: e.target.value },
                                  })
                                }
                                placeholder="{{nombre}}"
                              />
                            </div>
                          )}

                          {hsmBodyVarIndices.map((idx) => {
                            const key = String(idx);
                            return (
                              <div key={idx} className="grid grid-cols-[100px_1fr_auto] items-center gap-2">
                                <span className="text-xs font-mono text-muted-foreground">{`{{${idx}}}`}</span>
                                <Input
                                  className="h-8 text-xs"
                                  value={editing.hsm_variables?.[key] ?? ""}
                                  onChange={(e) =>
                                    setEditing({
                                      ...editing,
                                      hsm_variables: { ...(editing.hsm_variables ?? {}), [key]: e.target.value },
                                    })
                                  }
                                  placeholder={idx === 1 ? "{{nombre}}" : tr("Valor o token...", "Valor ou token...", "Value or token...")}
                                />
                                <div className="flex gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[10px]"
                                    onClick={() =>
                                      setEditing({
                                        ...editing,
                                        hsm_variables: { ...(editing.hsm_variables ?? {}), [key]: "{{nombre}}" },
                                      })
                                    }
                                  >
                                    {tr("Nombre", "Nome", "Name")}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[10px]"
                                    onClick={() =>
                                      setEditing({
                                        ...editing,
                                        hsm_variables: { ...(editing.hsm_variables ?? {}), [key]: "{{telefono}}" },
                                      })
                                    }
                                  >
                                    {tr("Tel.", "Tel.", "Phone")}
                                  </Button>
                                </div>
                              </div>
                            );
                          })}

                          {hsmDynamicUrlButtons.map(({ btn, idx }) => {
                            const key = `button_${idx}`;
                            return (
                              <div key={key} className="grid grid-cols-[100px_1fr] items-center gap-2">
                                <span className="text-xs font-mono text-muted-foreground truncate" title={btn.texto || `Botón ${idx + 1}`}>
                                  URL #{idx + 1}
                                </span>
                                <Input
                                  className="h-8 text-xs"
                                  value={editing.hsm_variables?.[key] ?? ""}
                                  onChange={(e) =>
                                    setEditing({
                                      ...editing,
                                      hsm_variables: { ...(editing.hsm_variables ?? {}), [key]: e.target.value },
                                    })
                                  }
                                  placeholder={tr("Sufijo dinámico para la URL ({{1}})", "Sufixo dinâmico da URL ({{1}})", "Dynamic URL suffix ({{1}})")}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Live WhatsApp Preview */}
                      <div>
                        <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1.5">
                          {tr("Vista previa real del mensaje (ejemplo: María)", "Prévia real da mensagem (exemplo: Maria)", "Live message preview (sample: Maria)")}
                        </p>
                        <div className="rounded-lg p-3" style={{ background: "#e5ddd5" }}>
                          <div className="bg-white rounded-lg p-2.5 max-w-[380px] shadow-sm">
                            {hsmNeedsMediaHeader && (
                              <div className="rounded bg-slate-100 h-16 grid place-items-center text-[11px] text-slate-500 mb-2">
                                📎 {selectedHsm.header_format || "MEDIA"}
                                {editing.midia_nome ? ` · ${editing.midia_nome}` : ""}
                              </div>
                            )}
                            {String(selectedHsm.header_tipo || "").toUpperCase() === "TEXT" && selectedHsm.header_conteudo && (
                              <p className="font-semibold text-sm text-slate-900 mb-1">
                                {String(selectedHsm.header_conteudo).replace(/\{\{\s*1\s*\}\}/g, editing.hsm_variables?.header_1?.replace(/\{\{\s*(?:nome|nombre|name)\s*\}\}/gi, "María") || "María")}
                              </p>
                            )}
                            <p className="text-sm whitespace-pre-wrap text-slate-800">{hsmLivePreview}</p>
                            <p className="text-[10px] text-slate-400 text-right mt-1">12:34</p>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div>
                  <Label>{t("campaigns.message", undefined, tr("Mensaje", "Mensagem", "Message"))} *</Label>
                  <Textarea
                    rows={4}
                    value={editing.mensagem}
                    onChange={(e) => setEditing({ ...editing, mensagem: e.target.value })}
                    placeholder={t("campaigns.type_message", undefined, tr("Escribe el mensaje... Puedes usar {{nombre}} y {{telefono}}", "Digite a mensagem... Você pode usar {{nombre}} e {{telefono}}", "Type your message... You can use {{nombre}} and {{telefono}}"))}
                  />
                </div>
              )}

              {/* Explicit 2-Mode Audience Selector (fixes split-brain crm vs csv bug) */}
              <div className="space-y-3 rounded-lg border p-3.5 bg-muted/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <Label className="text-sm font-semibold">
                    {tr("Audiencia de la campaña", "Audiência da campanha", "Campaign audience")}
                  </Label>
                  <div className="inline-flex rounded-lg border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, origem_destinatarios: "crm" })}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                        editing.origem_destinatarios === "crm"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <ListFilter className="size-3.5" />
                      {tr("Segmento CRM", "Segmento CRM", "CRM Segment")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, origem_destinatarios: "csv" })}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                        editing.origem_destinatarios === "csv"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Users className="size-3.5" />
                      {tr("Lista / Específicos", "Lista / Específicos", "List / Specific")}
                      {(editing.custom_targets?.length ?? 0) > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-background/20 text-[10px]">
                          {editing.custom_targets.length}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {editing.origem_destinatarios === "crm" ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-3">
                      <div>
                        <Label className="text-xs">{t("campaigns.filter_by_tags", undefined, tr("Segmentar por Etiquetas", "Segmentar por Tags", "Segment by Tags"))}</Label>
                        <Select
                          value=""
                          onValueChange={(v) => {
                            if (!v) return;
                            const cur = editing.filtro_tags ?? [];
                            if (cur.includes(v)) return;
                            setEditing({ ...editing, filtro_tags: [...cur, v] });
                          }}
                        >
                          <SelectTrigger className="mt-1">
                            <SelectValue placeholder={tags.length === 0 ? t("campaigns.no_tags", undefined, tr("Sin etiquetas creadas", "Nenhuma tag cadastrada", "No tags created")) : t("campaigns.select_tag", undefined, tr("Todas o elegir etiqueta...", "Todas ou selecionar tag...", "All or select tag..."))} />
                          </SelectTrigger>
                          <SelectContent>
                            {tags.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("campaigns.no_tags", undefined, tr("Sin etiquetas creadas", "Nenhuma tag cadastrada", "No tags created"))}</div>}
                            {tags
                              .filter((tag) => !(editing.filtro_tags ?? []).includes(tag))
                              .map((tag) => (
                                <SelectItem key={tag} value={tag}>{tag}</SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-xs">{tr("Omitir activos (días)", "Pular ativos (dias)", "Skip active (days)")}</Label>
                        <Input
                          type="number"
                          min={0}
                          max={90}
                          className="mt-1"
                          value={editing.pular_ativos_dias ?? 0}
                          onChange={(e) => setEditing({ ...editing, pular_ativos_dias: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })}
                        />
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          {tr("0 = incluir contactos recientes", "0 = incluir contatos recentes", "0 = include recent contacts")}
                        </p>
                      </div>
                    </div>

                    {(editing.filtro_tags ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(editing.filtro_tags as string[]).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              const next = (editing.filtro_tags as string[]).filter((x) => x !== tag);
                              setEditing({ ...editing, filtro_tags: next });
                            }}
                            className="text-xs px-2.5 py-1 rounded-full border bg-orange-100 text-orange-700 border-orange-300"
                          >
                            {tag} <span className="ml-1">×</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {needsAllCrmConfirm && (
                      <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-amber-600"
                          checked={Boolean(editing.confirm_all_crm)}
                          onChange={(e) => setEditing({ ...editing, confirm_all_crm: e.target.checked })}
                        />
                        <span>
                          {tr(
                            `Sin etiquetas seleccionadas: esta campaña se enviará a toda la base elegible (${audiencePreview?.total ?? "..."} contactos). Confirmo que deseo enviar a todos.`,
                            `Sem tags selecionadas: esta campanha será enviada para toda a base elegível (${audiencePreview?.total ?? "..."} contatos). Confirmo que desejo enviar para todos.`,
                            `No tags selected: this campaign will be sent to all eligible contacts (${audiencePreview?.total ?? "..."}). I confirm sending to everyone.`,
                          )}
                        </span>
                      </label>
                    )}

                    {/* Live CRM Audience Preview */}
                    <div className="rounded-lg border bg-background p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">
                          {tr("Vista previa de audiencia CRM (solo WhatsApp)", "Prévia da audiência CRM (apenas WhatsApp)", "CRM audience preview (WhatsApp only)")}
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
                                  className="px-2 py-0.5 rounded bg-muted/50 border text-[11px] text-muted-foreground"
                                >
                                  {s.nome ? `${s.nome} (${s.masked})` : s.masked}
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">
                          {tr("Calculando contactos elegibles...", "Calculando contatos elegíveis...", "Calculating eligible contacts...")}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* CSV / XLSX Upload */}
                    <div>
                      <label className="border-2 border-dashed rounded-md p-4 text-center cursor-pointer hover:bg-muted/40 block bg-background">
                        <Upload className="size-5 mx-auto mb-1.5 text-muted-foreground" />
                        <p className="text-sm">{t("campaigns.click_to_upload", undefined, tr("Haz clic para subir archivo CSV o Excel", "Clique para selecionar arquivo CSV ou Excel", "Click to upload CSV or Excel file"))}</p>
                        <p className="text-xs text-muted-foreground">{t("campaigns.file_formats", undefined, "CSV, TXT, XLSX, XLS")}</p>
                        <input
                          type="file"
                          className="hidden"
                          accept=".csv,.txt,.xlsx,.xls"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileUpload(f); e.target.value = ""; }}
                        />
                      </label>
                      <div className="flex items-center justify-between mt-1.5 text-xs">
                        <span className="text-muted-foreground">{t("campaigns.format_help", undefined, tr("¿No conoces el formato?", "Não sabe o formato?", "Need the format?"))}</span>
                        <button type="button" onClick={downloadTemplateCsv} className="text-primary hover:underline flex items-center gap-1">
                          <Download className="size-3" /> {t("campaigns.download_template", undefined, tr("Descargar modelo .csv", "Baixar modelo .csv", "Download .csv template"))}
                        </button>
                      </div>
                    </div>

                    {/* Search Individual Contacts */}
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        {tr("O buscar y agregar contactos del CRM", "Ou buscar e adicionar contatos do CRM", "Or search and add CRM contacts")}
                      </Label>
                      <div className="relative">
                        <Search className="size-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                        <Input
                          className="pl-8 bg-background"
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
                    </div>

                    {/* Selected custom targets chips */}
                    {Array.isArray(editing.custom_targets) && editing.custom_targets.length > 0 ? (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            ✓ {editing.custom_targets.length} {tr("destinatario(s) específico(s) listo(s)", "destinatário(s) específico(s) pronto(s)", "specific recipient(s) ready")}
                          </span>
                          <button
                            type="button"
                            className="text-[11px] text-red-600 hover:underline"
                            onClick={() => setEditing({ ...editing, custom_targets: [] })}
                          >
                            {tr("Limpiar lista", "Limpar lista", "Clear list")}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {editing.custom_targets.slice(0, 20).map((ct: any) => (
                            <button
                              key={ct.numero}
                              type="button"
                              onClick={() => {
                                const next = (editing.custom_targets as any[]).filter((x) => x.numero !== ct.numero);
                                setEditing({ ...editing, custom_targets: next });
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
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {tr("Sube un CSV/Excel o agrega contactos puntuales arriba.", "Envie um CSV/Excel ou adicione contatos pontuais acima.", "Upload a CSV/Excel or add specific contacts above.")}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Schedule & Speed */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label>{t("campaigns.schedule_for", undefined, tr("Programar para", "Agendar para", "Schedule for"))}</Label>
                  <Input
                    type="datetime-local"
                    min={toLocalDatetimeInput(new Date().toISOString())}
                    value={toLocalDatetimeInput(editing.agendado_para)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        setEditing({ ...editing, agendado_para: "" });
                        return;
                      }
                      const parsed = new Date(val);
                      if (!Number.isNaN(parsed.getTime())) {
                        setEditing({ ...editing, agendado_para: parsed.toISOString() });
                      }
                    }}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {t("campaigns.schedule_tip", undefined, tr("Deja vacío para iniciar manualmente", "Deixe vazio para iniciar manualmente", "Leave empty to start manually"))}
                  </p>
                </div>
                <div>
                  <Label>{t("campaigns.speed", undefined, tr("Velocidad (msg/seg)", "Velocidade (msg/seg)", "Speed (msg/sec)"))}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={editing.velocidade_msg_seg}
                    onChange={(e) => setEditing({ ...editing, velocidade_msg_seg: e.target.value })}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {t("campaigns.speed_tip", undefined, tr("Máximo recomendado: 20–30", "Máximo recomendado: 20–30", "Recommended max: 20–30"))}
                  </p>
                </div>
              </div>

              {/* Optional Sending Hours Window */}
              <div className="rounded-lg border p-3 space-y-2.5 bg-muted/10">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.use_send_window)}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        use_send_window: e.target.checked,
                        janela_hora_ini: e.target.checked ? (editing.janela_hora_ini === "00:00" ? "09:00" : editing.janela_hora_ini) : "00:00",
                        janela_hora_fim: e.target.checked ? (editing.janela_hora_fim === "23:59" ? "18:00" : editing.janela_hora_fim) : "23:59",
                      })
                    }
                    className="rounded border-input"
                  />
                  <span>
                    {tr(
                      `Restringir envíos a un horario laboral (${editing.timezone || getBrowserTimezone()})`,
                      `Restringir envios a um horário comercial (${editing.timezone || getBrowserTimezone()})`,
                      `Restrict sending to business hours (${editing.timezone || getBrowserTimezone()})`,
                    )}
                  </span>
                </label>
                {editing.use_send_window && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <Label className="text-xs">{tr("Desde", "Das", "From")}</Label>
                      <Input
                        type="time"
                        className="h-8 text-xs mt-1"
                        value={editing.janela_hora_ini || "09:00"}
                        onChange={(e) => setEditing({ ...editing, janela_hora_ini: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">{tr("Hasta", "Até", "Until")}</Label>
                      <Input
                        type="time"
                        className="h-8 text-xs mt-1"
                        value={editing.janela_hora_fim || "18:00"}
                        onChange={(e) => setEditing({ ...editing, janela_hora_fim: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              {t("common.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving || !canSave}>
              {saving ? <Loader2 className="size-4 animate-spin mr-1" /> : <Send className="size-4 mr-1" />}
              {editing?.id
                ? t("common.save", undefined, tr("Guardar", "Salvar", "Save"))
                : t("campaigns.new_campaign", undefined, tr("Crear Campaña", "Criar Campanha", "Create Campaign"))}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details Dialog */}
      <Dialog open={!!details} onOpenChange={(v) => !v && setDetails(null)}>
        <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="truncate">{details?.campaign?.nome}</DialogTitle>
          </DialogHeader>
          {details && (() => {
            const c = details.campaign;
            const total = c.total_destinatarios || 0;
            const enviados = c.total_enviados || 0;
            const entregues = c.total_entregues || 0;
            const lidas = c.total_lidas || 0;
            const falhas = c.total_falhas || 0;
            const pctEntrega = enviados > 0 ? Math.round((entregues / enviados) * 100) : 0;
            const pctLeitura = entregues > 0 ? Math.round((lidas / entregues) * 100) : 0;
            const failedTargets = details.targets.filter((tgt) => tgt.status === "falha" || tgt.erro);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <StatCard value={total} label={t("common.total", undefined, tr("Total", "Total", "Total"))} tint="slate" />
                  <StatCard value={enviados} label={t("campaigns.sent", undefined, tr("Enviadas", "Enviadas", "Sent"))} tint="emerald" />
                  <StatCard value={entregues} label={t("campaigns.delivered", undefined, tr("Entregadas", "Entregues", "Delivered"))} tint="blue" />
                  <StatCard value={lidas} label={t("campaigns.read", undefined, tr("Leídas", "Lidas", "Read"))} tint="violet" />
                </div>
                <div className="space-y-2">
                  <ProgressLine label={t("campaigns.delivery_rate", undefined, tr("Tasa de Entrega", "Taxa de Entrega", "Delivery Rate"))} pct={pctEntrega} color="bg-emerald-500" />
                  <ProgressLine label={t("campaigns.read_rate", undefined, tr("Tasa de Lectura", "Taxa de Leitura", "Read Rate"))} pct={pctLeitura} color="bg-blue-500" />
                </div>
                {(falhas > 0 || failedTargets.length > 0) && (
                  <div className="rounded-md bg-red-50 border border-red-200 text-red-800 text-xs p-3 space-y-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span className="flex items-center gap-1.5">
                        <AlertTriangle className="size-4" /> {falhas || failedTargets.length} {t("campaigns.failed", undefined, tr("fallo(s)", "falha(s)", "failure(s)"))}
                      </span>
                      <button
                        type="button"
                        onClick={() => void exportCampaignCsv(c.id)}
                        className="underline font-medium flex items-center gap-1"
                      >
                        <Download className="size-3" /> {tr("Descargar CSV", "Baixar CSV", "Download CSV")}
                      </button>
                    </div>
                    {failedTargets.length > 0 && (
                      <div className="max-h-40 overflow-y-auto divide-y divide-red-200/70 bg-white/80 rounded border border-red-200/70">
                        {failedTargets.slice(0, 10).map((ft: any) => (
                          <div key={ft.id || ft.contato_numero} className="px-2.5 py-1.5">
                            <div className="font-mono text-[11px] font-semibold">
                              {ft.contato_nome ? `${ft.contato_nome} · ` : ""}{ft.contato_numero}
                            </div>
                            <div className="text-[11px] text-red-700 break-words">
                              {ft.erro || tr("Error de entrega", "Erro de entrega", "Delivery error")}
                            </div>
                          </div>
                        ))}
                        {failedTargets.length > 10 && (
                          <div className="px-2.5 py-1 text-[11px] text-muted-foreground text-center">
                            +{failedTargets.length - 10} {tr("más en el archivo CSV", "mais no arquivo CSV", "more in CSV export")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Confirm Start Dialog */}
      <Dialog open={!!confirmStart} onOpenChange={(v) => !v && !starting && setConfirmStart(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid place-items-center size-8 rounded-full bg-emerald-100 text-emerald-600"><Play className="size-4" /></span>
              {confirmIsScheduledFuture
                ? tr("Programar campaña", "Agendar campanha", "Schedule campaign")
                : t("campaigns.confirm_start_title", undefined, tr("Iniciar Campaña", "Iniciar Campanha", "Start Campaign"))}
            </DialogTitle>
            <DialogDescription>
              {confirmIsScheduledFuture
                ? tr(
                    `La campaña "${confirmCampaign?.nome ?? ""}" quedará programada para ${new Date(confirmCampaign.agendado_para).toLocaleString(localeCode, { dateStyle: "short", timeStyle: "short" })}.`,
                    `A campanha "${confirmCampaign?.nome ?? ""}" ficará agendada para ${new Date(confirmCampaign.agendado_para).toLocaleString(localeCode, { dateStyle: "short", timeStyle: "short" })}.`,
                    `Campaign "${confirmCampaign?.nome ?? ""}" will be scheduled for ${new Date(confirmCampaign.agendado_para).toLocaleString(localeCode, { dateStyle: "short", timeStyle: "short" })}.`,
                  )
                : t(
                    "campaigns.confirm_start_desc",
                    undefined,
                    tr(
                      "¿Deseas iniciar el envío de esta campaña? Los mensajes comenzarán a enviarse de inmediato.",
                      "Deseja iniciar o disparo desta campanha? As mensagens começarão a ser enviadas imediatamente.",
                      "Do you want to start sending this campaign? Messages will begin sending immediately.",
                    ),
                  )}
            </DialogDescription>
          </DialogHeader>
          {confirmCampaign && (
            <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
              <div><b>{tr("Campaña:", "Campanha:", "Campaign:")}</b> {confirmCampaign.nome}</div>
              <div>
                <b>{tr("Modo:", "Modo:", "Mode:")}</b>{" "}
                {confirmCampaign.origem_destinatarios === "csv"
                  ? tr(`Lista específica (${confirmCampaign.custom_targets?.length ?? 0} contactos)`, `Lista específica (${confirmCampaign.custom_targets?.length ?? 0} contatos)`, `Specific list (${confirmCampaign.custom_targets?.length ?? 0} contacts)`)
                  : Array.isArray(confirmCampaign.filtro_tags) && confirmCampaign.filtro_tags.length > 0
                    ? tr(`Segmento CRM por etiquetas: ${confirmCampaign.filtro_tags.join(", ")}`, `Segmento CRM por tags: ${confirmCampaign.filtro_tags.join(", ")}`, `CRM Segment by tags: ${confirmCampaign.filtro_tags.join(", ")}`)
                    : tr("Segmento CRM — TODA la base elegible de WhatsApp (sin filtro de etiquetas)", "Segmento CRM — TODA a base elegível do WhatsApp (sem filtro de tags)", "CRM Segment — ALL eligible WhatsApp contacts (no tag filter)")}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={starting} onClick={() => setConfirmStart(null)}>
              {t("common.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}
            </Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700" disabled={starting} onClick={() => confirmStart && void handleStart(confirmStart)}>
              {starting && <Loader2 className="size-4 animate-spin mr-1.5" />}
              {t("common.confirm", undefined, tr("Confirmar", "Confirmar", "Confirm"))}
            </Button>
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
