import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useLanguage } from "@/lib/i18n/context";
import {
  listHsmTemplates, listHsmInstances, deleteHsmTemplate, syncHsmTemplatesFromMeta,
  type HsmListItem,
} from "@/lib/hsm-templates.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  Search, Plus, Download, MoreVertical, Loader2, FileText, RefreshCw,
} from "lucide-react";
import { brand } from "@/config/brand";
import { HelpTip } from "@/components/help-tip";
import { TemplateFormDialog } from "@/components/templates/template-form-dialog";
import { TemplateDetailDialog } from "@/components/templates/template-detail-dialog";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/templates")({
  beforeLoad: ({ context }) => requirePermission(context, "campanhas.manage"),
  head: () => ({
    meta: [
      { title: `${brand.name} — Plantillas` },
      { name: "description", content: "Plantillas HSM de Meta para uso en campañas." },
      { property: "og:title", content: `${brand.name} — Plantillas` },
      { property: "og:description", content: "Gestiona plantillas aprobadas por Meta para envíos masivos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TemplatesPage,
});

const STATUS_BADGE: Record<string, string> = {
  aprovado: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  pendente: "bg-amber-50 text-amber-700 border border-amber-200",
  reprovado: "bg-red-50 text-red-700 border border-red-200",
  rascunho: "bg-muted text-muted-foreground border border-border",
};

function TemplatesPage() {
  const { t, tr, localeCode } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const listFn = useServerFn(listHsmTemplates);
  const instancesFn = useServerFn(listHsmInstances);
  const deleteFn = useServerFn(deleteHsmTemplate);
  const syncFn = useServerFn(syncHsmTemplatesFromMeta);

  const STATUS_LABEL: Record<string, string> = {
    aprovado: t("templates.status_approved", undefined, "Aprovado"),
    pendente: t("templates.status_pending", undefined, "Pendente"),
    reprovado: t("templates.status_rejected", undefined, "Reprovado"),
    rascunho: t("templates.status_draft", undefined, "Rascunho"),
  };
  const CAT_LABEL: Record<string, string> = {
    MARKETING: t("templates.category_marketing", undefined, "Marketing"),
    UTILITY: t("templates.category_utility", undefined, "Utilidade"),
    AUTHENTICATION: t("templates.category_auth", undefined, "Autenticação"),
  };

  const [rows, setRows] = useState<HsmListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [aprovados, setAprovados] = useState(0);
  const [instances, setInstances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [instanceId, setInstanceId] = useState("all");
  const [categoria, setCategoria] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<HsmListItem> | null>(null);
  const [detail, setDetail] = useState<HsmListItem | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const res: any = await listFn({ data: { search, status, instanceId, categoria, page, pageSize } });
      setRows(res.items); setTotal(res.total); setAprovados(res.aprovados);
    } catch (e: any) { toast.error(e?.message ?? tr("Error al cargar plantillas", "Erro ao carregar templates", "Failed to load templates")); }
    finally { setLoading(false); }
  }

  useEffect(() => { void reload(); /* eslint-disable-next-line */ }, [search, status, instanceId, categoria, page, pageSize]);
  useEffect(() => {
    void instancesFn()
      .then((list: any) => {
        const arr = Array.isArray(list) ? list : [];
        setInstances(arr);
        if (arr.length > 0 && typeof window !== "undefined") {
          const key = "capiversa_hsm_autosync_at";
          const last = Number(sessionStorage.getItem(key) || 0);
          if (Date.now() - last > 3 * 60_000) {
            sessionStorage.setItem(key, String(Date.now()));
            void syncFn({ data: {} })
              .then((r: any) => {
                if (r?.ok && Number(r.imported) > 0) void reload();
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});
  }, []);

  async function handleDelete(id: string) {
    const ok = await confirmDialog({ title: t("templates.delete_confirm", undefined, tr("¿Eliminar esta plantilla?", "Excluir este template?", "Delete this template?")), confirmLabel: tr("Eliminar", "Excluir", "Delete"), destructive: true });
    if (!ok) return;
    try { await deleteFn({ data: { id } }); toast.success(t("common.deleted", undefined, tr("Eliminada", "Excluído", "Deleted"))); setDetail(null); void reload(); }
    catch (e: any) { toast.error(e?.message ?? tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
  }

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    try {
      const r: any = await syncFn({ data: { instanceId: instanceId === "all" ? undefined : instanceId } });
      if (r.ok) {
        toast.success(
          tr(
            `${r.imported} plantilla(s) sincronizada(s)`,
            `${r.imported} template(s) sincronizado(s)`,
            `${r.imported} template(s) synced`,
          ),
        );
        if (Array.isArray(r.errors) && r.errors.length > 0) {
          toast.warning(r.errors[0]);
        }
        void reload();
      } else {
        toast.info(r.reason ?? tr("Sincronización no disponible", "Sincronização indisponível", "Sync unavailable"));
      }
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al sincronizar con Meta", "Erro ao sincronizar com a Meta", "Failed to sync with Meta"));
    } finally {
      setSyncing(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const hasOfficial = instances.length > 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="font-display text-[20px] sm:text-[26px] font-extrabold tracking-tight flex items-center gap-2">
            {t("templates.title", undefined, "Templates")} <HelpTip text={t("templates.help_tip", undefined, "Mensagens HSM pré-aprovadas pela Meta. Necessárias para iniciar conversas em campanhas via API Oficial do WhatsApp.")} />
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">{t("templates.subtitle", undefined, "Mensagens pré-aprovadas pela Meta para campanhas.")}</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            className="h-9 flex-1 sm:flex-none"
            disabled={!hasOfficial || syncing}
            title={
              !hasOfficial
                ? tr(
                    "Conecta WhatsApp Oficial (Meta Cloud API) en Conexiones para sincronizar plantillas.",
                    "Conecte o WhatsApp Oficial (Meta Cloud API) em Conexões para sincronizar templates.",
                    "Connect Official WhatsApp (Meta Cloud API) in Connections to sync templates.",
                  )
                : undefined
            }
            onClick={() => void handleSync()}
          >
            {syncing ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <Download className="size-4 mr-1.5" />} <span className="sm:hidden">{t("templates.sync", undefined, tr("Sincronizar", "Sincronizar", "Sync"))}</span><span className="hidden sm:inline">{t("templates.sync_meta", undefined, tr("Sincronizar con Meta", "Sincronizar com a Meta", "Sync with Meta"))}</span>
          </Button>
          <Button
            size="sm"
            variant={hasOfficial ? "default" : "secondary"}
            className={`h-9 flex-1 sm:flex-none ${
              !hasOfficial ? "opacity-60 bg-muted text-muted-foreground border border-border cursor-not-allowed" : ""
            }`}
            title={
              !hasOfficial
                ? tr(
                    "Conecta WhatsApp Oficial (Meta Cloud API) en Conexiones para crear plantillas HSM.",
                    "Conecte o WhatsApp Oficial (Meta Cloud API) em Conexões para criar templates HSM.",
                    "Connect Official WhatsApp (Meta Cloud API) in Connections to create HSM templates."
                  )
                : undefined
            }
            onClick={() => {
              if (!hasOfficial) return;
              setEditing({});
              setFormOpen(true);
            }}
            disabled={!hasOfficial}
          >
            <Plus className="size-4 mr-1.5" /> {t("templates.new_template", undefined, tr("Nueva plantilla", "Novo template", "New template"))}
          </Button>
        </div>
      </div>

      {!hasOfficial && (
        <Card className="p-3 sm:p-4 bg-amber-50 border-amber-200 text-amber-900 text-[13px] sm:text-sm">
          {t("templates.no_official_alert", undefined, "Nenhuma conexão API Oficial encontrada. Templates HSM só funcionam com a WhatsApp Cloud API da Meta.")}{" "}
          <a className="underline font-medium" href="/app/conexao">{t("templates.register_connection", undefined, "Cadastre uma conexão em Conexões.")}</a>
        </Card>
      )}

      <div className="flex flex-wrap md:flex-nowrap gap-2 items-center">
        <div className="relative w-full md:flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder={t("templates.search_placeholder", undefined, "Buscar template...")} className="pl-9 h-9 md:h-10 bg-background" />
        </div>
        <Select value={instanceId} onValueChange={(v) => { setPage(1); setInstanceId(v); }}>
          <SelectTrigger className="h-9 md:h-10 flex-1 min-w-0 md:flex-none md:w-48"><SelectValue placeholder={t("templates.connections_filter", undefined, "Conexões")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("templates.all_connections", undefined, "Todas as conexões")}</SelectItem>
            {instances.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.display_name || c.instance_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setPage(1); setStatus(v); }}>
          <SelectTrigger className="h-9 md:h-10 flex-1 min-w-0 md:flex-none md:w-36"><SelectValue placeholder={t("templates.status_filter", undefined, "Status")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("templates.all_statuses", undefined, "Todos status")}</SelectItem>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={categoria} onValueChange={(v) => { setPage(1); setCategoria(v); }}>
          <SelectTrigger className="h-9 md:h-10 flex-1 min-w-0 md:flex-none md:w-40"><SelectValue placeholder={t("templates.categories_filter", undefined, "Categorias")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("templates.all_categories", undefined, "Todas categorias")}</SelectItem>
            {Object.entries(CAT_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" className="size-9 md:size-10 shrink-0" aria-label={t("templates.refresh", undefined, "Atualizar")} onClick={() => void reload()}>
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </div>

      <Card className="overflow-hidden p-0">
        {/* Desktop table */}
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_name", undefined, "Nome")}</TableHead>
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_connection", undefined, "Conexão")}</TableHead>
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_status", undefined, "Status")}</TableHead>
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_category", undefined, "Categoria")}</TableHead>
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_body", undefined, "Corpo")}</TableHead>
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{t("templates.col_created", undefined, "Criado")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-10">
                <Loader2 className="size-5 animate-spin inline text-muted-foreground" />
              </TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-16 text-muted-foreground text-sm">
                <FileText className="size-8 mx-auto mb-2 opacity-40" />
                {hasOfficial ? (
                  t("templates.empty_title", undefined, tr("Ninguna plantilla todavía. Haz clic en Nueva plantilla para crear.", "Nenhum template ainda. Clique em Novo template para criar.", "No templates yet. Click New template to create one."))
                ) : (
                  <div className="space-y-2">
                    <p>{tr("Conecta WhatsApp Oficial (Meta Cloud API) para crear y sincronizar plantillas HSM.", "Conecte o WhatsApp Oficial (Meta Cloud API) para criar e sincronizar templates HSM.", "Connect Official WhatsApp (Meta Cloud API) to create and sync HSM templates.")}</p>
                    <a href="/app/conexao" className="inline-flex items-center px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90">
                      {tr("Ir a Conexiones", "Ir para Conexões", "Go to Connections")}
                    </a>
                  </div>
                )}
              </TableCell></TableRow>
            ) : rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setDetail(r)}>
                <TableCell className="font-medium py-3.5">{r.nome}</TableCell>
                <TableCell className="text-sm">{r.instance_display_name || r.instance_name || "—"}</TableCell>
                <TableCell>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${STATUS_BADGE[r.status]}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </TableCell>
                <TableCell className="text-sm">{CAT_LABEL[r.categoria] ?? r.categoria}</TableCell>
                <TableCell className="text-sm text-muted-foreground max-w-[320px] truncate">{r.corpo}</TableCell>
                <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                  {new Date(r.created_at).toLocaleDateString(localeCode)}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" aria-label={t("templates.actions", undefined, "Ações")}><MoreVertical className="size-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setDetail(r)}>{t("templates.view_details", undefined, "Ver detalhes")}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { setEditing(r); setFormOpen(true); }}>{t("templates.edit", undefined, "Editar")}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void handleDelete(r.id)} className="text-red-600">{t("templates.delete", undefined, "Excluir")}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden divide-y">
          {loading ? (
            <div className="py-10 text-center"><Loader2 className="size-5 animate-spin inline text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground text-sm px-4">
              <FileText className="size-8 mx-auto mb-2 opacity-40" />
              {hasOfficial ? (
                t("templates.empty_mobile", undefined, tr("Ninguna plantilla todavía. Toca Nueva plantilla para crear.", "Nenhum template ainda. Toque em Novo template para criar.", "No templates yet. Tap New template to create one."))
              ) : (
                <div className="space-y-2">
                  <p>{tr("Conecta WhatsApp Oficial (Meta Cloud API) para crear y sincronizar plantillas HSM.", "Conecte o WhatsApp Oficial (Meta Cloud API) para criar e sincronizar templates HSM.", "Connect Official WhatsApp (Meta Cloud API) to create and sync HSM templates.")}</p>
                  <a href="/app/conexao" className="inline-flex items-center px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90">
                    {tr("Ir a Conexiones", "Ir para Conexões", "Go to Connections")}
                  </a>
                </div>
              )}
            </div>
          ) : rows.map((r) => (
            <div key={r.id} className="flex items-start gap-2 px-3 py-3" onClick={() => setDetail(r)}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-[14px] truncate">{r.nome}</span>
                  <span className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium ${STATUS_BADGE[r.status]}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </div>
                <div className="text-[12px] text-muted-foreground line-clamp-2 mt-0.5">{r.corpo}</div>
                <div className="text-[11px] text-muted-foreground mt-1 truncate">
                  {CAT_LABEL[r.categoria] ?? r.categoria} · {r.instance_display_name || r.instance_name || "—"} · {new Date(r.created_at).toLocaleDateString(localeCode)}
                </div>
              </div>
              <div onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" className="size-8" aria-label={t("templates.actions", undefined, "Ações")}><MoreVertical className="size-4" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setDetail(r)}>{t("templates.view_details", undefined, "Ver detalhes")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setEditing(r); setFormOpen(true); }}>{t("templates.edit", undefined, "Editar")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void handleDelete(r.id)} className="text-red-600">{t("templates.delete", undefined, "Excluir")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 border-t text-xs text-muted-foreground">
          <div>{aprovados} {t("templates.approved_summary", undefined, "aprovado(s)")} · {total} {t("templates.in_total", undefined, "no total")}</div>
          <div className="flex items-center gap-2">
            <Select value={String(pageSize)} onValueChange={(v) => { setPage(1); setPageSize(Number(v)); }}>
              <SelectTrigger className="h-8 w-[92px] sm:w-[110px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10 {t("templates.per_page", undefined, "/ página")}</SelectItem>
                <SelectItem value="25">25 {t("templates.per_page", undefined, "/ página")}</SelectItem>
                <SelectItem value="50">50 {t("templates.per_page", undefined, "/ página")}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" className="px-2" onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}>{t("templates.previous", undefined, "Anterior")}</Button>
            <span className="whitespace-nowrap">{page}/{pages}</span>
            <Button size="sm" variant="outline" className="px-2" onClick={() => setPage(Math.min(pages, page + 1))} disabled={page >= pages}>{t("templates.next", undefined, "Próxima")}</Button>
          </div>
        </div>
      </Card>



      {formOpen && (
        <TemplateFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          initial={editing}
          instances={instances}
          onSaved={() => void reload()}
        />
      )}

      <TemplateDetailDialog
        open={!!detail}
        onOpenChange={(o) => !o && setDetail(null)}
        template={detail}
        onEdit={() => { setEditing(detail); setDetail(null); setFormOpen(true); }}
        onDelete={() => detail && void handleDelete(detail.id)}
      />
          {ConfirmModal}
    </div>
  );
}
