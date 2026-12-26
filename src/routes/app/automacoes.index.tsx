// src/routes/app/automacoes.index.tsx
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useMemo } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listWorkflowsFn,
  getWorkflowFn,
  createWorkflowFn,
  publishWorkflowFn,
  saveWorkflowDraftFn,
  toggleWorkflowStatusFn,
  deleteWorkflowFn,
  duplicateWorkflowFn,
  getAvailableChannelsAndConnectionsFn,
  listMetaPostsForInstanceFn,
  uploadAutomationMediaFn,
} from "@/lib/automations/functions";
import { useLanguage } from "@/lib/i18n/context";
import { AiWorkflowGeneratorModal } from "@/components/automations/ai/AiWorkflowGeneratorModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  Workflow,
  Plus,
  Copy,
  Play,
  Pause,
  Trash2,
  MoreVertical,
  Loader2,
  Clock,
  Sparkles,
  ArrowRight,
  GitBranch,
  Layers,
  Zap,
  MessageSquare,
  MessageSquareQuote,
  Send,
  UserPlus,
  Bot,
  Tag,
  AlertTriangle,
  CheckCircle2,
  Check,
  X,
  ExternalLink,
  Image,
  ListChecks,
  FormInput,
  FileCheck2,
  Upload,
  UserCheck,
  Search,
} from "lucide-react";

export const Route = createFileRoute("/app/automacoes/")({
  component: AutomacoesPage,
});

export function AutomacoesPage() {
  const navigate = useNavigate();
  const { t, tr } = useLanguage();

  const listWorkflows = useServerFn(listWorkflowsFn);
  const getWorkflow = useServerFn(getWorkflowFn);
  const createWorkflow = useServerFn(createWorkflowFn);
  const toggleStatus = useServerFn(toggleWorkflowStatusFn);
  const deleteWorkflow = useServerFn(deleteWorkflowFn);
  const duplicateWorkflow = useServerFn(duplicateWorkflowFn);
  const getConnections = useServerFn(getAvailableChannelsAndConnectionsFn);

  const [workflows, setWorkflows] = useState<any[]>([]);
  const [connections, setConnections] = useState<{
    instances: any[];
    stages: any[];
    pipelines: any[];
    owners: any[];
  }>({
    instances: [],
    stages: [],
    pipelines: [],
    owners: [],
  });

  const [loading, setLoading] = useState(true);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  // Quick Rules Modal State
  const [quickRuleOpen, setQuickRuleOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<any | null>(null);

  // Template Modal State
  const [selectedTemplate, setSelectedTemplate] = useState<any | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const [wfData, connData] = await Promise.all([
        listWorkflows(),
        getConnections().catch(() => ({ instances: [], stages: [], pipelines: [], owners: [] })),
      ]);
      setWorkflows(wfData || []);
      if (connData) {
        setConnections(connData);
      }
    } catch (e: any) {
      toast.error(e?.message || t("automations.loading_error", undefined, "Erro ao carregar automações"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleCreateManual() {
    if (!newTitle.trim()) {
      toast.error(t("automations.name_required", undefined, "Informe um nome para o fluxo"));
      return;
    }
    setCreating(true);
    try {
      const res = await createWorkflow({
        data: {
          name: newTitle.trim(),
          description: newDesc.trim() || undefined,
          ui_mode: "canvas",
        },
      });
      toast.success(t("automations.create_success", undefined, "Fluxo criado com sucesso!"));
      setCreateDialogOpen(false);
      setNewTitle("");
      setNewDesc("");
      await loadData();
      navigate({
        to: "/app/automacoes/$workflowId",
        params: { workflowId: res.id },
      });
    } catch (e: any) {
      toast.error(e?.message || t("automations.create_error", undefined, "Erro ao criar fluxo"));
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleStatus(wf: any) {
    if (wf.status === "draft" && !wf.active_version_id) {
      toast.info(t("automations.open_to_publish", undefined, "Abra o fluxo no editor e clique em 'Publicar Fluxo' para ativá-lo pela primeira vez."));
      navigate({
        to: "/app/automacoes/$workflowId",
        params: { workflowId: wf.id },
      });
      return;
    }

    const nextStatus = wf.status === "published" ? "paused" : "published";
    try {
      await toggleStatus({
        data: { workflowId: wf.id, status: nextStatus },
      });
      toast.success(
        nextStatus === "published"
          ? t("automations.activated_success", undefined, "Fluxo ativado com sucesso")
          : t("automations.paused_success", undefined, "Fluxo pausado com sucesso")
      );
      loadData();
    } catch (e: any) {
      toast.error(e?.message || t("automations.status_change_error", undefined, "Erro ao alterar status"));
    }
  }

  const [workflowToDelete, setWorkflowToDelete] = useState<any | null>(null);
  const [deletingWorkflow, setDeletingWorkflow] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft" | "paused">("all");
  const [modeFilter, setModeFilter] = useState<"all" | "canvas" | "quick_rule">("all");

  const filteredWorkflows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workflows.filter((wf) => {
      if (statusFilter !== "all" && wf.status !== statusFilter) return false;
      const mode = wf.ui_mode || "canvas";
      if (modeFilter !== "all" && mode !== modeFilter) return false;
      if (q) {
        const hay = `${wf.name || ""} ${wf.description || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workflows, searchQuery, statusFilter, modeFilter]);

  const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== "all" || modeFilter !== "all";

  function handleDelete(wf: any) {
    setWorkflowToDelete(wf);
  }

  async function confirmDeleteWorkflow() {
    if (!workflowToDelete || deletingWorkflow) return;
    setDeletingWorkflow(true);
    try {
      await deleteWorkflow({ data: { workflowId: workflowToDelete.id } });
      toast.success(t("automations.delete_success", undefined, "Fluxo excluído com sucesso."));
      setWorkflowToDelete(null);
      await loadData();
    } catch (e: any) {
      toast.error(e?.message || t("automations.delete_error", undefined, "Erro ao excluir fluxo"));
    } finally {
      setDeletingWorkflow(false);
    }
  }

  async function handleDuplicate(wf: any) {
    try {
      await duplicateWorkflow({ data: { workflowId: wf.id } });
      toast.success(t("automations.duplicated_success", undefined, "Fluxo duplicado com sucesso!"));
      await loadData();
    } catch (e: any) {
      toast.error(e?.message || "Erro ao duplicar fluxo");
    }
  }

  async function handleOpenEditRule(wf: any) {
    if (wf.ui_mode === "canvas") {
      navigate({
        to: "/app/automacoes/$workflowId",
        params: { workflowId: wf.id },
      });
      return;
    }
    try {
      const res = await getWorkflow({ data: { workflowId: wf.id } });
      setEditingWorkflow({
        ...wf,
        ...(res?.workflow || {}),
        graph: res?.graph,
        active_version: res?.activeVersion,
      });
      setQuickRuleOpen(true);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar los detalles del flujo", "Erro ao carregar detalhes do fluxo", "Failed to load workflow details"));
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-8 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[var(--brand)]/10 text-[var(--brand)] rounded-xl">
              <Zap className="size-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("automations.title", undefined, "Automações & Workflows")}
            </h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("automations.subtitle", undefined, "Crie salesbots e fluxos visuais automáticos multicanal (WhatsApp, Instagram, Telegram e CRM).")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              setEditingWorkflow(null);
              setQuickRuleOpen(true);
            }}
            variant="outline"
            className="gap-2 border-[var(--brand)]/40 text-[var(--brand)] hover:bg-[var(--brand)]/5"
          >
            <Sparkles className="size-4" />
            {t("automations.create_quick_rule", undefined, "Nova Regra Rápida")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAiModalOpen(true)}
            className="gap-1.5"
          >
            <Sparkles className="size-4 text-[var(--brand)]" />
            {t("automations.create_with_ai", undefined, "Crear con IA")}
          </Button>
          <Button
            onClick={() => setCreateDialogOpen(true)}
            className="gap-2 bg-[var(--brand)] text-white hover:bg-[var(--brand)]/90"
          >
            <Plus className="size-4" />
            {t("automations.new_flow", undefined, "Novo Fluxo")}
          </Button>
        </div>
      </div>

      {/* Galeria de Modelos Prontos (WorkflowTemplatesGallery) */}
      <WorkflowTemplatesGallery
        connections={connections}
        onSelectTemplate={(tpl) => {
          setSelectedTemplate(tpl);
          setTemplateModalOpen(true);
        }}
      />

      {/* Lista de Flujos */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("automations.workflows_list_title", undefined, "Seus Fluxos Ativos e Rascunhos")}
          </h2>
          <span className="text-xs text-muted-foreground">
            {loading
              ? tr("Cargando flujos...", "Carregando fluxos...", "Loading workflows...")
              : hasActiveFilters
                ? `${filteredWorkflows.length} / ${workflows.length}`
                : `${workflows.length} ${
                    workflows.length === 1
                      ? tr("flujo", "fluxo", "workflow")
                      : tr("flujos", "fluxos", "workflows")
                  }`}
          </span>
        </div>

        {workflows.length > 0 && (
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 p-3 rounded-2xl border bg-card/70">
            <div className="relative flex-1 min-w-0">
              <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("automations.filter_search_placeholder", undefined, "Buscar fluxo por nome ou descrição...")}
                className="pl-9 pr-8 h-9 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("automations.filter_clear_search", undefined, "Limpar busca")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                <SelectTrigger className="w-[150px] h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("automations.filter_status_all", undefined, "Todos os status")}</SelectItem>
                  <SelectItem value="published">{t("automations.filter_status_published", undefined, "Publicados")}</SelectItem>
                  <SelectItem value="draft">{t("automations.filter_status_draft", undefined, "Rascunhos")}</SelectItem>
                  <SelectItem value="paused">{t("automations.filter_status_paused", undefined, "Pausados")}</SelectItem>
                </SelectContent>
              </Select>

              <Select value={modeFilter} onValueChange={(v: any) => setModeFilter(v)}>
                <SelectTrigger className="w-[155px] h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("automations.filter_mode_all", undefined, "Todos os modos")}</SelectItem>
                  <SelectItem value="canvas">{t("automations.filter_mode_canvas", undefined, "Editor Visual")}</SelectItem>
                  <SelectItem value="quick_rule">{t("automations.filter_mode_quick_rule", undefined, "Regra Rápida")}</SelectItem>
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 text-xs text-muted-foreground"
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("all");
                    setModeFilter("all");
                  }}
                >
                  <X className="size-3.5 mr-1" />
                  {t("automations.filter_clear_all", undefined, "Limpar filtros")}
                </Button>
              )}
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex flex-col items-center justify-center p-16 space-y-3">
            <Loader2 className="size-8 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {t("automations.loading", undefined, "Carregando automações...")}
            </p>
          </div>
        ) : workflows.length === 0 ? (
          <div className="border border-dashed rounded-2xl p-12 text-center space-y-4 bg-muted/20">
            <div className="size-12 rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center mx-auto">
              <Workflow className="size-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                {t("automations.no_workflows", undefined, "Nenhum fluxo criado")}
              </h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                {t("automations.no_workflows_desc", undefined, "Comece desenhando o primeiro fluxo de atendimento, triagem por IA ou cadência de vendas da sua empresa.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button
                onClick={() => {
                  setEditingWorkflow(null);
                  setQuickRuleOpen(true);
                }}
                variant="outline"
                className="gap-2"
              >
                <Sparkles className="size-4 text-[var(--brand)]" />
                {t("automations.create_quick_rule", undefined, "Criar Regra Rápida")}
              </Button>
              <Button onClick={() => setCreateDialogOpen(true)} className="gap-2 bg-[var(--brand)] text-white">
                <Plus className="size-4" />
                {t("automations.create_first", undefined, "Criar no Canvas")}
              </Button>
            </div>
          </div>
        ) : filteredWorkflows.length === 0 ? (
          <div className="border border-dashed rounded-2xl p-10 text-center space-y-3 bg-muted/20">
            <p className="text-sm font-medium text-foreground">
              {t("automations.filter_empty_title", undefined, "Nenhum fluxo encontrado com os filtros atuais.")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setModeFilter("all");
              }}
            >
              {t("automations.filter_clear_all", undefined, "Limpar filtros")}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredWorkflows.map((wf) => {
              const isPublished = wf.status === "published";
              const isQuickRule = wf.ui_mode === "quick_rule";

              return (
                <div
                  key={wf.id}
                  className="group border rounded-2xl p-5 bg-card hover:border-[var(--brand)] transition-all shadow-sm flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full inline-block ${
                            wf.status === "published"
                              ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                              : wf.status === "paused"
                                ? "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                                : "bg-muted text-muted-foreground border"
                          }`}
                        >
                          {wf.status === "published"
                            ? t("automations.status_published", undefined, "Publicado (Ativo)")
                            : wf.status === "paused"
                              ? t("automations.status_paused", undefined, "Pausado")
                              : t("automations.status_draft", undefined, "Rascunho")}
                        </span>

                        {isQuickRule ? (
                          <Badge variant="outline" className="text-[10px] bg-purple-500/10 text-purple-700 border-purple-200">
                            <Sparkles className="size-2.5 mr-1" />
                            {t("automations.quick_rule_badge", undefined, "Regra Rápida")}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] bg-sky-500/10 text-sky-700 border-sky-200">
                            <GitBranch className="size-2.5 mr-1" />
                            {t("automations.canvas_badge", undefined, "Canvas")}
                          </Badge>
                        )}
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-7 text-muted-foreground">
                            <MoreVertical className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleToggleStatus(wf)} className="gap-2">
                            {isPublished ? <Pause className="size-4" /> : <Play className="size-4" />}
                            {isPublished
                              ? t("automations.pause", undefined, "Pausar fluxo")
                              : t("automations.activate", undefined, "Ativar fluxo")}
                          </DropdownMenuItem>
                          {isQuickRule && (
                            <DropdownMenuItem onClick={() => handleOpenEditRule(wf)} className="gap-2">
                              <Sparkles className="size-4 text-purple-600" />
                              {t("automations.edit_quick_rule", undefined, "Editar Regra Rápida")}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => handleDuplicate(wf)} className="gap-2">
                            <Copy className="size-4" />
                            {t("automations.duplicate", undefined, "Duplicar")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handleDelete(wf)}
                            className="gap-2 text-destructive focus:text-destructive"
                          >
                            <Trash2 className="size-4" />
                            {t("automations.delete", undefined, "Excluir")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <Link
                      to="/app/automacoes/$workflowId"
                      params={{ workflowId: wf.id }}
                      className="block group-hover:text-[var(--brand)] transition-colors"
                    >
                      <h3 className="font-semibold text-base leading-tight">
                        {wf.name}
                      </h3>
                    </Link>

                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {wf.description || t("common.no_description", undefined, "Sem descrição")}
                    </p>
                  </div>

                  <div className="pt-3 border-t flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="size-3.5" />
                      {new Date(wf.created_at).toLocaleDateString()}
                    </span>
                    <Link
                      to="/app/automacoes/$workflowId"
                      params={{ workflowId: wf.id }}
                      className="text-xs font-semibold text-[var(--brand)] flex items-center gap-1 hover:underline ml-auto"
                    >
                      {t("automations.edit_canvas", undefined, "Editar no Canvas")} <ArrowRight className="size-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Criação Manual Canvas */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("automations.new_flow", undefined, tr("Nuevo Flujo de Automatización", "Novo Fluxo de Automação", "New Automation Workflow"))}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="wf-name">
                {t("automations.rule_name", undefined, tr("Nombre del Flujo", "Nome do Fluxo", "Workflow Name"))} *
              </Label>
              <Input
                id="wf-name"
                placeholder={tr("Ej: Calificación de Leads de Anuncios", "Ex: Qualificação de Leads de Anúncios", "e.g. Ad Lead Qualification")}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wf-desc">
                {t("common.description", undefined, tr("Descripción (opcional)", "Descrição (opcional)", "Description (optional)"))}
              </Label>
              <Textarea
                id="wf-desc"
                placeholder={tr("Describe el objetivo de esta secuencia automática...", "Descreva o objetivo desta sequência automática...", "Describe the goal of this automated sequence...")}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)} disabled={creating}>
              {t("common.cancel", undefined, "Cancelar")}
            </Button>
            <Button onClick={handleCreateManual} disabled={creating} className="bg-[var(--brand)] text-white">
              {creating ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
              {t("automations.create_first", undefined, tr("Crear y Abrir Canvas", "Criar e Abrir Canvas", "Create & Open Canvas"))}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Assistente de Regras Rápidas (3 passos sem código) */}
      <QuickRulesModal
        open={quickRuleOpen}
        onOpenChange={(isOpen) => {
          setQuickRuleOpen(isOpen);
          if (!isOpen) setEditingWorkflow(null);
        }}
        connections={connections}
        editingWorkflow={editingWorkflow}
        onCreated={async () => {
          await loadData();
        }}
      />

      {/* Modal de Configuração de Plantilla (WorkflowTemplatesGallery) */}
      {selectedTemplate && (
        <TemplateConfigModal
          key={selectedTemplate.id}
          open={templateModalOpen}
          onOpenChange={setTemplateModalOpen}
          template={selectedTemplate}
          connections={connections}
          onCreated={async (workflowId) => {
            await loadData();
            navigate({
              to: "/app/automacoes/$workflowId",
              params: { workflowId },
            });
          }}
        />
      )}

      {/* Diálogo controlado de confirmação de exclusão */}
      <AlertDialog
        open={Boolean(workflowToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingWorkflow) setWorkflowToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("automations.delete_title", undefined, "Excluir fluxo de automação?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr(
                `¿Seguro que deseas eliminar "${workflowToDelete?.name || ""}"? El flujo será archivado y dejará de ejecutarse.`,
                `Tem certeza que deseja excluir "${workflowToDelete?.name || ""}"? O fluxo será arquivado e deixará de executar.`,
                `Are you sure you want to delete "${workflowToDelete?.name || ""}"? The workflow will be archived and stop running.`,
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingWorkflow}>
              {t("common.cancel", undefined, "Cancelar")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteWorkflow();
              }}
              disabled={deletingWorkflow}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingWorkflow ? (
                <Loader2 className="size-4 mr-2 animate-spin" />
              ) : (
                <Trash2 className="size-4 mr-2" />
              )}
              {t("common.delete", undefined, "Excluir")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AiWorkflowGeneratorModal
        open={aiModalOpen}
        onOpenChange={setAiModalOpen}
        onCreated={(wfId) => navigate({ to: "/app/automacoes/$workflowId", params: { workflowId: wfId } })}
      />
    </div>
  );
}

// ============================================================================
// WORKFLOW TEMPLATES GALLERY (Modelos Prontos em 1 Clique)
// ============================================================================

interface WorkflowTemplatesGalleryProps {
  connections: { instances: any[]; stages: any[]; pipelines: any[] };
  onSelectTemplate: (tpl: any) => void;
}

function WorkflowTemplatesGallery({ connections, onSelectTemplate }: WorkflowTemplatesGalleryProps) {
  const { t, tr } = useLanguage();

  const templates = [
    {
      id: "comment_to_dm",
      title: t("automations.tpl_comment_to_dm_title", undefined, "Comment-to-DM Instagram/Facebook"),
      description: t(
        "automations.tpl_comment_to_dm_desc",
        undefined,
        "Converta comentários em vendas: envie DM privado instantâneo e responda publicamente com retardo humano."
      ),
      icon: MessageSquareQuote,
      channelRequired: "meta",
      channelLabel: "Instagram & Facebook",
      color: "from-fuchsia-500/10 via-pink-500/10 to-rose-500/10 border-pink-200/60 dark:border-pink-900/40",
      badgeColor: "bg-pink-500/10 text-pink-700 dark:text-pink-400 border-pink-200",
      badge: tr("Alta conversión", "Alta Conversão", "High Conversion"),
    },
    {
      id: "keyword_responder",
      title: t("automations.tpl_keyword_title", undefined, "Auto-resposta por Palavra-Chave"),
      description: t(
        "automations.tpl_keyword_desc",
        undefined,
        "Detecte palavras como 'preço', 'catálogo' ou 'info' no WhatsApp/Direct e envie resposta imediata."
      ),
      icon: MessageSquare,
      channelRequired: "whatsapp_or_meta",
      channelLabel: "WhatsApp & Instagram",
      color: "from-emerald-500/10 via-teal-500/10 to-cyan-500/10 border-emerald-200/60 dark:border-emerald-900/40",
      badgeColor: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200",
      badge: "Inbound 24/7",
    },
    {
      id: "welcome_triage",
      title: t("automations.tpl_welcome_title", undefined, "Boas-vindas e Triagem de Leads"),
      description: t(
        "automations.tpl_welcome_desc",
        undefined,
        "Receba novos contatos cordialmente, cadastre no CRM e transfira o atendimento ao Agente de IA."
      ),
      icon: Bot,
      channelRequired: "any",
      channelLabel: tr("Todos los canales", "Todos os Canais", "All Channels"),
      color: "from-blue-500/10 via-indigo-500/10 to-violet-500/10 border-blue-200/60 dark:border-blue-900/40",
      badgeColor: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-200",
      badge: tr("Triaje inteligente", "Triagem Inteligente", "Smart Triage"),
    },
    {
      id: "followup_24h",
      title: t("automations.tpl_followup_title", undefined, "Follow-up 24h de Propostas"),
      description: t(
        "automations.tpl_followup_desc",
        undefined,
        "Envie um lembrete automático 24h após enviar orçamento para reaquecer negociações frias."
      ),
      icon: Clock,
      channelRequired: "whatsapp_or_meta",
      channelLabel: "CRM & WhatsApp",
      color: "from-amber-500/10 via-orange-500/10 to-amber-600/10 border-amber-200/60 dark:border-amber-900/40",
      badgeColor: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200",
      badge: tr("Cierre", "Fechamento", "Closing"),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Sparkles className="size-5 text-[var(--brand)]" />
            {t("automations.templates_gallery", undefined, "Modelos Prontos em 1 Clique")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("automations.templates_desc", undefined, "Inicie com automações validadas para vendas, resposta a comentários e triagem.")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {templates.map((tpl) => {
          const Icon = tpl.icon;
          return (
            <div
              key={tpl.id}
              className={`rounded-2xl border p-4 bg-gradient-to-b ${tpl.color} flex flex-col justify-between space-y-4 hover:shadow-md transition-all`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-card shadow-xs">
                    <Icon className="size-5 text-foreground" />
                  </div>
                  <Badge variant="outline" className={`text-[10px] font-semibold ${tpl.badgeColor}`}>
                    {tpl.badge}
                  </Badge>
                </div>

                <div>
                  <h3 className="font-semibold text-sm leading-snug">{tpl.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {tpl.description}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-border/40 flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {tpl.channelLabel}
                </span>
                <Button
                  size="sm"
                  onClick={() => onSelectTemplate(tpl)}
                  className="h-8 text-xs font-semibold bg-[var(--brand)] text-white hover:bg-[var(--brand)]/90 gap-1.5"
                >
                  {t("automations.use_template", undefined, "Usar")}
                  <ArrowRight className="size-3" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// MODAL DE REGLAS RÁPIDAS (Quick Rules - 3 Passos sem Código)
// Compila a: meta.comment_received -> crm.ensure_lead -> meta.send_private_reply -> meta.reply_comment
// ============================================================================

interface QuickRulesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connections: { instances: any[]; stages: any[]; pipelines: any[] };
  onCreated: (workflowId: string) => Promise<void>;
  editingWorkflow?: any | null;
}

function deriveChannelsForInstance(inst?: any): string[] {
  if (!inst) return ["whatsapp", "instagram_dm", "facebook_messenger", "telegram"];
  const p = String(inst.provider || "").toLowerCase();
  if (p === "meta_instagram" || p === "instagram") return ["instagram_dm"];
  if (p === "meta_messenger" || p === "messenger" || p === "facebook") return ["facebook_messenger"];
  if (p === "telegram") return ["telegram"];
  return ["whatsapp"];
}

function detectMediaTypeFromFile(fileName?: string, mimeType?: string): "image" | "document" | "video" | "audio" {
  const mime = String(mimeType || "").toLowerCase();
  const name = String(fileName || "").toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)(\?|$)/.test(name)) return "image";
  if (mime.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi)(\?|$)/.test(name)) return "video";
  if (mime.startsWith("audio/") || /\.(mp3|ogg|wav|m4a|opus|aac)(\?|$)/.test(name)) return "audio";
  return "document";
}

function QuickRulesModal({ open, onOpenChange, connections, onCreated, editingWorkflow }: QuickRulesModalProps) {
  const { t, tr } = useLanguage();
  const navigate = useNavigate();
  const createWorkflow = useServerFn(createWorkflowFn);
  const publishWorkflow = useServerFn(publishWorkflowFn);
  const saveDraft = useServerFn(saveWorkflowDraftFn);
  const listMetaPosts = useServerFn(listMetaPostsForInstanceFn);
  const uploadMedia = useServerFn(uploadAutomationMediaFn);

  const defaultDmText = tr(
    "¡Hola {{lead_name}}! Aquí tienes el material que solicitaste: https://",
    "Olá {{lead_name}}! Aqui está o material que você solicitou no post: https://",
    "Hi {{lead_name}}! Here is the material you requested: https://"
  );
  const defaultVariants = [
    tr("¡Te envié un mensaje por privado! Revisa tu bandeja 🚀", "Te enviei uma mensagem no direct! Dá uma olhada 🚀", "I just sent you a DM! Check your inbox 🚀"),
    tr("¡Acabo de responderte por mensaje privado! 📩", "Acabei de te responder por privado! 📩", "Just replied to you via DM! 📩"),
    tr("¡Listo! Revisa tus mensajes privados ✨", "Prontinho! Dá uma olhada no seu direct ✨", "All set! Check your direct messages ✨"),
  ];
  const defaultWmOptions = (): Array<{
    id: string;
    label: string;
    actionType: "text" | "ai" | "human";
    replyText?: string;
  }> => [
    {
      id: "opt_1",
      label: tr("Precios y planes", "Preços e planos", "Pricing & plans"),
      actionType: "text",
      replyText: tr(
        "Nuestros planes comienzan desde $97/mes con soporte incluido.",
        "Nossos planos começam a partir de $97/mês com suporte incluso.",
        "Our plans start at $97/mo with support included."
      ),
    },
    { id: "opt_2", label: tr("Hablar con un asesor", "Falar com atendente", "Talk to an agent"), actionType: "human", replyText: "" },
    { id: "opt_3", label: tr("Resolver dudas con IA", "Tirar dúvidas com IA", "Ask AI assistant"), actionType: "ai", replyText: "" },
  ];

  // Modo de Regla Rápida (3 Modos)
  const [ruleMode, setRuleMode] = useState<"comment_to_dm" | "keyword_reply" | "welcome_menu">("comment_to_dm");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [ruleName, setRuleName] = useState("");

  // Estado para búsqueda visual de posts Meta
  const [loadingMetaPosts, setLoadingMetaPosts] = useState(false);
  const [metaPostsList, setMetaPostsList] = useState<any[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // MODO 1: Comment-to-DM (Meta)
  const [selectedInstanceId, setSelectedInstanceId] = useState("");
  const [postMode, setPostMode] = useState<"all" | "specific">("all");
  const [specificPostId, setSpecificPostId] = useState("");
  const [keywordsInput, setKeywordsInput] = useState("");
  const [ignoreNestedReplies, setIgnoreNestedReplies] = useState(true);
  const [oncePerUserPerPost, setOncePerUserPerPost] = useState(true);
  const [dmText, setDmText] = useState(defaultDmText);
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [selectedStageId, setSelectedStageId] = useState("");
  const [leadTag, setLeadTag] = useState("lead-comentario");
  const [variants, setVariants] = useState<string[]>(defaultVariants);
  const [newVariantInput, setNewVariantInput] = useState("");
  const [minJitter, setMinJitter] = useState(5);
  const [maxJitter, setMaxJitter] = useState(25);

  // MODO 2: Palabra clave en WhatsApp / Direct / Telegram
  const [kwChannels, setKwChannels] = useState<string[]>(["whatsapp"]);
  const [kwInstanceId, setKwInstanceId] = useState("");
  const [kwKeywords, setKwKeywords] = useState(tr("precio, valor, catálogo, info", "preco, valor, catalogo, proposta", "price, pricing, catalog, info"));
  const [kwReplyText, setKwReplyText] = useState(tr("¡Hola! Aquí tienes los detalles solicitados:", "Olá! Seguem os detalhes solicitados:", "Hi! Here are the details you requested:"));
  const [kwMediaType, setKwMediaType] = useState<"image" | "document" | "video" | "audio">("image");
  const [kwMediaUrl, setKwMediaUrl] = useState("");
  const [kwTag, setKwTag] = useState(tr("interesado", "interessado", "interested"));
  const [kwPipelineId, setKwPipelineId] = useState("");
  const [kwStageId, setKwStageId] = useState("");

  // MODO 3: Menú Interactivo de Bienvenida
  const [wmChannels, setWmChannels] = useState<string[]>(["whatsapp"]);
  const [wmInstanceId, setWmInstanceId] = useState("");
  const [wmBodyText, setWmBodyText] = useState(tr("¡Hola! Bienvenido a nuestra atención. ¿Cómo podemos ayudarte hoy?", "Olá! Seja bem-vindo ao nosso atendimento. Como podemos te ajudar hoje?", "Hi! Welcome to our support. How can we help you today?"));
  const [wmFooterText, setWmFooterText] = useState(tr("Selecciona una opción escribiendo el número:", "Selecione uma opção digitando o número:", "Select an option by typing its number:"));
  const [wmOptions, setWmOptions] = useState(defaultWmOptions);

  // Precargar y detectar modo al editar o reiniciar todo al crear
  useEffect(() => {
    if (editingWorkflow && open) {
      setStep(1);
      setRuleName(editingWorkflow.name || "");
      const activeGraph = editingWorkflow.active_version?.graph || editingWorkflow.graph;
      if (activeGraph?.nodes) {
        if (activeGraph.nodes.some((n: any) => n.type === "meta.comment_received")) {
          // Detectado MODO 1: comment_to_dm
          setRuleMode("comment_to_dm");
          const triggerNode = activeGraph.nodes.find((n: any) => n.type === "meta.comment_received");
          if (triggerNode?.config) {
            const preselectedInstId =
              (Array.isArray(triggerNode.config.instanceIds) && triggerNode.config.instanceIds[0]) ||
              triggerNode.config.instanceId ||
              "";
            setSelectedInstanceId(preselectedInstId);
            if (triggerNode.config.postId) {
              setPostMode("specific");
              setSpecificPostId(triggerNode.config.postId);
            } else {
              setPostMode("all");
              setSpecificPostId("");
            }
            setKeywordsInput(Array.isArray(triggerNode.config.keywords) ? triggerNode.config.keywords.join(", ") : "");
            setIgnoreNestedReplies(triggerNode.config.ignoreNestedReplies !== false);
            setOncePerUserPerPost(triggerNode.config.oncePerUserPerPost !== false);
          }

          const leadNode = activeGraph.nodes.find((n: any) => n.type === "crm.ensure_lead");
          if (leadNode?.config) {
            setSelectedPipelineId(leadNode.config.pipelineId || "");
            setSelectedStageId(leadNode.config.stageId || "");
            setLeadTag(leadNode.config.tag || "");
          }

          const dmNode = activeGraph.nodes.find((n: any) => n.type === "meta.send_private_reply");
          if (dmNode?.config?.message) {
            setDmText(dmNode.config.message);
          }

          const replyNode = activeGraph.nodes.find((n: any) => n.type === "meta.reply_comment");
          if (replyNode?.config) {
            if (Array.isArray(replyNode.config.variants) && replyNode.config.variants.length > 0) {
              setVariants(replyNode.config.variants);
            } else if (replyNode.config.message) {
              setVariants([replyNode.config.message]);
            }
            if (replyNode.config.minDelaySeconds !== undefined) setMinJitter(replyNode.config.minDelaySeconds);
            if (replyNode.config.maxDelaySeconds !== undefined) setMaxJitter(replyNode.config.maxDelaySeconds);
          }
        } else if (activeGraph.nodes.some((n: any) => n.type === "messaging.send_interactive")) {
          // Detectado MODO 3: welcome_menu
          setRuleMode("welcome_menu");
          const trig = activeGraph.nodes.find((n: any) => n.type === "messaging.inbound_received");
          if (trig?.config) {
            const instId = trig.config.instanceIds?.[0] || "";
            setWmInstanceId(instId);
            if (Array.isArray(trig.config.channels) && trig.config.channels.length > 0) {
              setWmChannels(trig.config.channels);
            }
          }
          const inter = activeGraph.nodes.find((n: any) => n.type === "messaging.send_interactive");
          if (inter?.config) {
            if (inter.config.bodyText) setWmBodyText(inter.config.bodyText);
            setWmFooterText(inter.config.footerText || "");
            if (Array.isArray(inter.config.options)) {
              const optsWithActions = inter.config.options.map((opt: any) => {
                const edge = (activeGraph.edges || []).find(
                  (e: any) => e.source === inter.id && (e.sourcePort || e.sourceHandle) === opt.id
                );
                const targetNode = edge ? activeGraph.nodes.find((n: any) => n.id === edge.target) : null;
                let actionType: "text" | "ai" | "human" = "text";
                let replyText = "";
                if (targetNode?.type === "messaging.handoff_to_ai") actionType = "ai";
                else if (targetNode?.type === "messaging.route_to_human") actionType = "human";
                else if (targetNode?.type === "messaging.send_text") {
                  actionType = "text";
                  replyText = targetNode.config?.text || "";
                }
                return {
                  id: opt.id,
                  label: String(opt.label || tr("Opción", "Opção", "Option")).slice(0, 24),
                  actionType,
                  replyText,
                };
              });
              setWmOptions(optsWithActions);
            }
          }
        } else {
          // Detectado MODO 2: keyword_reply
          setRuleMode("keyword_reply");
          const trig = activeGraph.nodes.find((n: any) => n.type === "messaging.inbound_received");
          if (trig?.config) {
            setKwInstanceId(trig.config.instanceIds?.[0] || "");
            if (Array.isArray(trig.config.channels) && trig.config.channels.length > 0) {
              setKwChannels(trig.config.channels);
            }
            setKwKeywords(Array.isArray(trig.config.keywords) ? trig.config.keywords.join(", ") : "");
          }
          const textNode = activeGraph.nodes.find((n: any) => n.type === "messaging.send_text");
          setKwReplyText(textNode?.config?.text || "");
          const mediaNode = activeGraph.nodes.find((n: any) => n.type === "messaging.send_media");
          setKwMediaUrl(mediaNode?.config?.mediaUrl || "");
          setKwMediaType((mediaNode?.config?.mediaType as any) || "image");
          const tagNode = activeGraph.nodes.find((n: any) => n.type === "crm.add_tag");
          setKwTag(tagNode?.config?.tag || "");
          const stageNode = activeGraph.nodes.find((n: any) => n.type === "crm.move_card_to_stage");
          const savedStageId = stageNode?.config?.stageId || "";
          setKwStageId(savedStageId);
          if (savedStageId) {
            const matchedStage = (connections.stages || []).find((s: any) => s.id === savedStageId);
            setKwPipelineId(matchedStage?.pipeline_id || "");
          } else {
            setKwPipelineId("");
          }
        }
      }
    } else if (!editingWorkflow && open) {
      setRuleMode("comment_to_dm");
      setRuleName("");
      setPostMode("all");
      setSpecificPostId("");
      setMetaPostsList([]);
      setKeywordsInput("");
      setIgnoreNestedReplies(true);
      setOncePerUserPerPost(true);
      setDmText(defaultDmText);
      setLeadTag("lead-comentario");
      setVariants(defaultVariants);
      setNewVariantInput("");
      setMinJitter(5);
      setMaxJitter(25);
      setKwKeywords(tr("precio, valor, catálogo, info", "preco, valor, catalogo, proposta", "price, pricing, catalog, info"));
      setKwReplyText(tr("¡Hola! Aquí tienes los detalles solicitados:", "Olá! Seguem os detalhes solicitados:", "Hi! Here are the details you requested:"));
      setKwMediaUrl("");
      setKwMediaType("image");
      setKwTag(tr("interesado", "interessado", "interested"));
      setKwStageId("");
      setKwPipelineId("");
      setWmBodyText(tr("¡Hola! Bienvenido a nuestra atención. ¿Cómo podemos ayudarte hoy?", "Olá! Seja bem-vindo ao nosso atendimento. Como podemos te ajudar hoje?", "Hi! Welcome to our support. How can we help you today?"));
      setWmFooterText(tr("Selecciona una opción escribiendo el número:", "Selecione uma opção digitando o número:", "Select an option by typing its number:"));
      setWmOptions(defaultWmOptions());
      setStep(1);
    }
  }, [editingWorkflow, open]);

  // Instâncias Meta
  const metaInstances = useMemo(() => {
    return (connections.instances || []).filter((i: any) => {
      const p = String(i.provider || "").toLowerCase();
      const isMeta = p === "meta_instagram" || p === "meta_messenger" || p === "instagram" || p === "messenger";
      const isConnected = !i.status || ["connected", "open", "ativo", "ready"].includes(String(i.status).toLowerCase());
      return isMeta && isConnected;
    });
  }, [connections.instances]);

  // Todas as conexões
  const allInstances = useMemo(() => {
    return (connections.instances || []).filter((i: any) => {
      return !i.status || ["connected", "open", "ativo", "ready"].includes(String(i.status).toLowerCase());
    });
  }, [connections.instances]);

  // Etapas disponíveis
  const availableStages = useMemo(() => {
    const pipeId = ruleMode === "comment_to_dm" ? selectedPipelineId : kwPipelineId;
    if (!pipeId) return connections.stages || [];
    return (connections.stages || []).filter((s: any) => s.pipeline_id === pipeId);
  }, [connections.stages, selectedPipelineId, kwPipelineId, ruleMode]);

  // Defaults iniciais (solo al crear, sin forzar etapa en keyword_reply)
  useEffect(() => {
    if (metaInstances.length > 0 && !selectedInstanceId) {
      setSelectedInstanceId(metaInstances[0].id);
    }
    if (allInstances.length > 0) {
      if (!kwInstanceId) {
        setKwInstanceId(allInstances[0].id);
        setKwChannels(deriveChannelsForInstance(allInstances[0]));
      }
      if (!wmInstanceId) {
        setWmInstanceId(allInstances[0].id);
        setWmChannels(deriveChannelsForInstance(allInstances[0]));
      }
    }
    if (connections.pipelines.length > 0 && !selectedPipelineId) {
      setSelectedPipelineId(connections.pipelines[0].id);
    }
  }, [metaInstances, allInstances, connections.pipelines]);

  useEffect(() => {
    if (availableStages.length > 0 && ruleMode === "comment_to_dm" && !selectedStageId) {
      setSelectedStageId(availableStages[0].id);
    }
  }, [availableStages, ruleMode]);

  function handleAddVariant() {
    if (!newVariantInput.trim()) return;
    setVariants([...variants, newVariantInput.trim()]);
    setNewVariantInput("");
  }

  function handleRemoveVariant(idx: number) {
    if (variants.length <= 1) {
      toast.error(tr("Mantén al menos 1 variación de respuesta.", "Mantenha ao menos 1 variação de resposta.", "Keep at least 1 reply variation."));
      return;
    }
    setVariants(variants.filter((_, i) => i !== idx));
  }

  // Compilación y Publicación
  async function handleCompileAndPublish() {
    if (!ruleName.trim()) {
      toast.error(t("automations.name_required", undefined, tr("Ingresa un nombre para la regla", "Informe um nome para a regra", "Enter a rule name")));
      setStep(1);
      return;
    }

    setSubmitting(true);
    try {
      let compiledGraph: any;

      if (ruleMode === "comment_to_dm") {
        if (!selectedStageId) {
          toast.error(t("automations.select_stage", undefined, tr("Selecciona una etapa del CRM", "Selecione uma etapa do CRM", "Select a CRM stage")));
          setStep(2);
          setSubmitting(false);
          return;
        }
        if (!dmText.trim()) {
          toast.error(tr("Ingresa el mensaje del DM privado.", "Informe a mensagem do DM privado.", "Enter the private DM message."));
          setStep(2);
          setSubmitting(false);
          return;
        }
        if (variants.length === 0 || !variants.some((v) => v.trim())) {
          toast.error(tr("Ingresa al menos una variación de respuesta pública.", "Informe ao menos uma variação de resposta pública.", "Enter at least one public reply variation."));
          setStep(3);
          setSubmitting(false);
          return;
        }

        const keywords = keywordsInput
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);

        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const isInstagram = selectedInst?.provider === "meta_instagram" || selectedInst?.provider === "instagram";
        const isFacebook = selectedInst?.provider === "meta_messenger" || selectedInst?.provider === "facebook";
        const channels = isInstagram ? ["instagram"] : isFacebook ? ["facebook"] : ["instagram", "facebook"];

        compiledGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "node_trigger_comment",
              type: "meta.comment_received",
              name: tr("Comentario en Instagram/Facebook", "Comentário no Instagram/Facebook", "Instagram/Facebook Comment"),
              version: 1,
              position: { x: 250, y: 50 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                channels,
                postId: postMode === "specific" ? specificPostId.trim() || undefined : undefined,
                keywords,
                ignoreNestedReplies,
                oncePerUserPerPost,
              },
            },
            {
              id: "node_crm_ensure_lead",
              type: "crm.ensure_lead",
              name: tr("Asegurar Lead en CRM", "Garantir Lead no CRM", "Ensure CRM Lead"),
              version: 1,
              position: { x: 250, y: 200 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                stageId: selectedStageId || undefined,
                tag: leadTag.trim() || undefined,
              },
            },
            {
              id: "node_meta_send_dm",
              type: "meta.send_private_reply",
              name: tr("Enviar Respuesta Privada (DM Meta)", "Enviar Resposta Privada (DM Meta)", "Send Private Reply (Meta DM)"),
              version: 1,
              position: { x: 250, y: 350 },
              config: {
                message: dmText.trim(),
              },
            },
            {
              id: "node_meta_reply_public",
              type: "meta.reply_comment",
              name: tr("Responder Comentario Público", "Responder Comentário Público", "Reply Public Comment"),
              version: 1,
              position: { x: 250, y: 500 },
              config: {
                message: variants[0] || "",
                variants: variants.filter((v) => v.trim()),
                delaySeconds: 0,
                minDelaySeconds: Number(minJitter) || 5,
                maxDelaySeconds: Number(maxJitter) || 25,
              },
            },
          ],
          edges: [
            {
              id: "edge_trigger_to_lead",
              source: "node_trigger_comment",
              sourcePort: "next",
              target: "node_crm_ensure_lead",
              targetPort: "input",
            },
            {
              id: "edge_lead_to_dm",
              source: "node_crm_ensure_lead",
              sourcePort: "next",
              target: "node_meta_send_dm",
              targetPort: "input",
            },
            {
              id: "edge_dm_to_reply",
              source: "node_meta_send_dm",
              sourcePort: "next",
              target: "node_meta_reply_public",
              targetPort: "input",
            },
          ],
          settings: {
            reentry: "allow",
            maxRuntimeSeconds: 86400 * 7,
            maxSteps: 100,
            ui_mode: "quick_rule",
          },
        };
      } else if (ruleMode === "keyword_reply") {
        const keywords = kwKeywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);

        if (keywords.length === 0) {
          toast.error(tr("Ingresa al menos una palabra clave disparadora.", "Informe ao menos uma palavra-chave disparadora.", "Enter at least one trigger keyword."));
          setStep(1);
          setSubmitting(false);
          return;
        }

        if (!kwReplyText.trim()) {
          toast.error(tr("Ingresa el mensaje de respuesta.", "Informe a mensagem de resposta.", "Enter the reply message."));
          setStep(2);
          setSubmitting(false);
          return;
        }

        const selectedKwInst = (connections.instances || []).find((i: any) => i.id === kwInstanceId);
        const resolvedKwChannels = selectedKwInst ? deriveChannelsForInstance(selectedKwInst) : kwChannels;

        const nodes: any[] = [
          {
            id: "node_trigger_inbound",
            type: "messaging.inbound_received",
            name: tr("Mensaje Recibido", "Mensagem Recebida", "Inbound Message"),
            version: 1,
            position: { x: 250, y: 50 },
            config: {
              channels: resolvedKwChannels,
              connectionMode: kwInstanceId ? "selected" : "any",
              instanceIds: kwInstanceId ? [kwInstanceId] : [],
              keywords,
            },
          },
          {
            id: "node_send_text",
            type: "messaging.send_text",
            name: tr("Enviar Mensaje de Texto", "Enviar Mensagem de Texto", "Send Text Message"),
            version: 1,
            position: { x: 250, y: 200 },
            config: {
              text: kwReplyText.trim(),
              connectionPolicy: "same_as_trigger",
            },
          },
        ];

        const edges: any[] = [
          {
            id: "edge_trig_to_text",
            source: "node_trigger_inbound",
            sourcePort: "next",
            target: "node_send_text",
            targetPort: "input",
          },
        ];

        let lastNodeId = "node_send_text";
        let currY = 350;

        if (kwMediaUrl.trim()) {
          const mediaNodeId = "node_send_media";
          nodes.push({
            id: mediaNodeId,
            type: "messaging.send_media",
            name: tr("Enviar Multimedia Adjunta", "Enviar Mídia Anexa", "Send Attached Media"),
            version: 1,
            position: { x: 250, y: currY },
            config: {
              mediaType: kwMediaType,
              mediaUrl: kwMediaUrl.trim(),
              connectionPolicy: "same_as_trigger",
            },
          });
          edges.push({
            id: `edge_${lastNodeId}_to_${mediaNodeId}`,
            source: lastNodeId,
            sourcePort: "next",
            target: mediaNodeId,
            targetPort: "input",
          });
          lastNodeId = mediaNodeId;
          currY += 150;
        }

        if (kwTag.trim()) {
          const tagNodeId = "node_add_tag";
          nodes.push({
            id: tagNodeId,
            type: "crm.add_tag",
            name: `Tag: ${kwTag.trim()}`,
            version: 1,
            position: { x: 250, y: currY },
            config: {
              tag: kwTag.trim(),
            },
          });
          edges.push({
            id: `edge_${lastNodeId}_to_${tagNodeId}`,
            source: lastNodeId,
            sourcePort: "next",
            target: tagNodeId,
            targetPort: "input",
          });
          lastNodeId = tagNodeId;
          currY += 150;
        }

        if (kwStageId && kwStageId !== "__none__") {
          const stageNodeId = "node_move_stage";
          nodes.push({
            id: stageNodeId,
            type: "crm.move_card_to_stage",
            name: tr("Mover Etapa CRM", "Mover Etapa CRM", "Move CRM Stage"),
            version: 1,
            position: { x: 250, y: currY },
            config: {
              stageId: kwStageId,
            },
          });
          edges.push({
            id: `edge_${lastNodeId}_to_${stageNodeId}`,
            source: lastNodeId,
            sourcePort: "next",
            target: stageNodeId,
            targetPort: "input",
          });
        }

        compiledGraph = {
          schemaVersion: 1,
          nodes,
          edges,
          settings: {
            reentry: "allow",
            maxRuntimeSeconds: 86400 * 7,
            maxSteps: 100,
            ui_mode: "quick_rule",
          },
        };
      } else {
        // MODO 3: welcome_menu
        if (!wmBodyText.trim()) {
          toast.error(tr("Ingresa el mensaje del menú.", "Informe a mensagem do menu.", "Enter the menu message."));
          setStep(2);
          setSubmitting(false);
          return;
        }
        if (wmOptions.length < 2) {
          toast.error(tr("Agrega al menos 2 opciones en el menú interactivo.", "Adicione ao menos 2 opções no menu interativo.", "Add at least 2 options to the interactive menu."));
          setStep(2);
          setSubmitting(false);
          return;
        }
        const invalidOpt = wmOptions.find((o) => !o.label.trim() || o.label.trim().length > 24);
        if (invalidOpt) {
          toast.error(
            tr(
              "Cada opción del menú debe tener entre 1 y 24 caracteres.",
              "Cada opção do menu deve ter entre 1 e 24 caracteres.",
              "Each menu option must be between 1 and 24 characters."
            )
          );
          setStep(2);
          setSubmitting(false);
          return;
        }

        const selectedWmInst = (connections.instances || []).find((i: any) => i.id === wmInstanceId);
        const resolvedWmChannels = selectedWmInst ? deriveChannelsForInstance(selectedWmInst) : wmChannels;

        const nodes: any[] = [
          {
            id: "node_trigger_inbound",
            type: "messaging.inbound_received",
            name: tr("Primer Mensaje Recibido", "Primeira Mensagem Recebida", "First Inbound Message"),
            version: 1,
            position: { x: 250, y: 50 },
            config: {
              channels: resolvedWmChannels,
              connectionMode: wmInstanceId ? "selected" : "any",
              instanceIds: wmInstanceId ? [wmInstanceId] : [],
              keywords: [],
            },
          },
          {
            id: "node_menu_interactive",
            type: "messaging.send_interactive",
            name: tr("Menú de Bienvenida", "Menu de Boas-Vindas", "Welcome Menu"),
            version: 1,
            position: { x: 250, y: 200 },
            config: {
              bodyText: wmBodyText.trim(),
              footerText: wmFooterText.trim() || undefined,
              options: wmOptions.map((opt) => ({ id: opt.id, label: opt.label.trim().slice(0, 24) })),
              invalidReplyText: tr(
                "Por favor, escribe el número de una de las opciones válidas.",
                "Por favor, digite o número de uma das opções válidas.",
                "Please reply with the number of one of the valid options."
              ),
              maxInvalidRetries: 2,
              timeoutMinutes: 60,
            },
          },
        ];

        const edges: any[] = [
          {
            id: "edge_trig_to_menu",
            source: "node_trigger_inbound",
            sourcePort: "next",
            target: "node_menu_interactive",
            targetPort: "input",
          },
        ];

        wmOptions.forEach((opt, idx) => {
          const actNodeId = `node_act_${opt.id}`;
          const posX = 100 + idx * 220;
          const posY = 400;

          if (opt.actionType === "ai") {
            nodes.push({
              id: actNodeId,
              type: "messaging.handoff_to_ai",
              name: `IA: ${opt.label}`,
              version: 1,
              position: { x: posX, y: posY },
              config: { promptOverride: "" },
            });
          } else if (opt.actionType === "human") {
            nodes.push({
              id: actNodeId,
              type: "messaging.route_to_human",
              name: `${tr("Humano", "Humano", "Human")}: ${opt.label}`,
              version: 1,
              position: { x: posX, y: posY },
              config: { queue: "default" },
            });
          } else {
            nodes.push({
              id: actNodeId,
              type: "messaging.send_text",
              name: `${tr("Respuesta", "Resposta", "Reply")}: ${opt.label}`,
              version: 1,
              position: { x: posX, y: posY },
              config: {
                text:
                  opt.replyText?.trim() ||
                  tr(
                    `Elegiste: ${opt.label}. En breve te responderemos.`,
                    `Você escolheu: ${opt.label}. Em breve te responderemos.`,
                    `You selected: ${opt.label}. We will reply shortly.`
                  ),
                connectionPolicy: "same_as_trigger",
              },
            });
          }

          edges.push({
            id: `edge_menu_${opt.id}_to_act`,
            source: "node_menu_interactive",
            sourcePort: opt.id,
            target: actNodeId,
            targetPort: "input",
          });
        });

        compiledGraph = {
          schemaVersion: 1,
          nodes,
          edges,
          settings: {
            reentry: "deny_while_active",
            maxRuntimeSeconds: 86400 * 7,
            maxSteps: 100,
            ui_mode: "quick_rule",
          },
        };
      }

      let workflowIdToReturn = "";
      let savedAsDraftFallback = false;
      if (editingWorkflow?.id) {
        if (editingWorkflow.status === "published") {
          await publishWorkflow({
            data: {
              workflowId: editingWorkflow.id,
              graph: compiledGraph,
              name: ruleName.trim(),
              expectedUpdatedAt: editingWorkflow.updated_at ?? null,
            },
          });
          toast.success(t("automations.update_success", undefined, tr("¡Regla rápida actualizada!", "Regra rápida atualizada com sucesso!", "Quick rule updated!")));
        } else {
          // Respetar estado pausado/borrador sin reactivar silenciosamente
          await saveDraft({
            data: {
              workflowId: editingWorkflow.id,
              graph: compiledGraph,
              name: ruleName.trim(),
              switchUiModeToCanvas: false,
              expectedUpdatedAt: editingWorkflow.updated_at ?? null,
            },
          });
          toast.success(
            tr(
              "Cambios guardados. La regla permanece pausada hasta que la actives.",
              "Alterações salvas. A regra continua pausada até você ativá-la.",
              "Changes saved. The rule remains paused until you activate it."
            )
          );
        }
        workflowIdToReturn = editingWorkflow.id;
      } else {
        try {
          const res = await createWorkflow({
            data: {
              name: ruleName.trim(),
              description: `${tr("Regla Rápida", "Regra Rápida", "Quick Rule")} (${ruleMode})`,
              initialGraph: compiledGraph,
              ui_mode: "quick_rule",
              publishImmediately: true,
            },
          });
          toast.success(t("automations.create_success", undefined, tr("¡Regla rápida activada con éxito!", "Regra rápida ativada com sucesso!", "Quick rule activated!")));
          workflowIdToReturn = res.id;
        } catch (pubErr: any) {
          const draftRes = await createWorkflow({
            data: {
              name: ruleName.trim(),
              description: `${tr("Regla Rápida", "Regra Rápida", "Quick Rule")} (${ruleMode})`,
              initialGraph: compiledGraph,
              ui_mode: "quick_rule",
              publishImmediately: false,
            },
          });
          savedAsDraftFallback = true;
          workflowIdToReturn = draftRes.id;
          toast.warning(
            tr(
              "Guardado como borrador para completar la configuración.",
              "Salvo como rascunho para concluir a configuração.",
              "Saved as draft to finish configuration.",
            ),
          );
        }
      }

      onOpenChange(false);
      await onCreated(workflowIdToReturn);
      if (savedAsDraftFallback && workflowIdToReturn) {
        navigate({ to: "/app/automacoes/$workflowId", params: { workflowId: workflowIdToReturn } });
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al guardar la regla rápida", "Erro ao salvar regra rápida", "Failed to save quick rule"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 text-purple-600 mb-1">
            <Sparkles className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              {t("automations.quick_rules", undefined, "Regras Rápidas")}
            </span>
          </div>
          <DialogTitle className="text-xl">
            {editingWorkflow
              ? t("automations.edit_quick_rule", undefined, tr("Editar Regla Rápida", "Editar Regra Rápida", "Edit Quick Rule"))
              : tr("Crear Regla Rápida en 3 Pasos", "Criar Regra Rápida em 3 Passos", "Create Quick Rule in 3 Steps")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Configura automatizaciones profesionales sin complicaciones con pasos guiados.",
              "Configure automações profissionais sem complicação com passos guiados.",
              "Configure professional automations effortlessly with guided steps."
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Seletor de Modo de Regra Rápida */}
        {!editingWorkflow ? (
          <div className="grid grid-cols-3 gap-2 p-1.5 bg-muted/60 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => {
                setRuleMode("comment_to_dm");
                setStep(1);
              }}
              className={`p-2 rounded-lg flex items-center justify-center gap-1.5 font-medium transition-all ${
                ruleMode === "comment_to_dm"
                  ? "bg-card text-purple-700 dark:text-purple-300 shadow font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageSquareQuote className="size-4" />
              <span>Comment-to-DM</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRuleMode("keyword_reply");
                setStep(1);
              }}
              className={`p-2 rounded-lg flex items-center justify-center gap-1.5 font-medium transition-all ${
                ruleMode === "keyword_reply"
                  ? "bg-card text-purple-700 dark:text-purple-300 shadow font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageSquare className="size-4" />
              <span>{tr("Palabra Clave", "Palavra-Chave", "Keyword")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRuleMode("welcome_menu");
                setStep(1);
              }}
              className={`p-2 rounded-lg flex items-center justify-center gap-1.5 font-medium transition-all ${
                ruleMode === "welcome_menu"
                  ? "bg-card text-purple-700 dark:text-purple-300 shadow font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ListChecks className="size-4" />
              <span>{tr("Menú Bienvenida", "Menu Boas-Vindas", "Welcome Menu")}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 p-2 rounded-xl bg-purple-500/10 text-purple-700 dark:text-purple-300 text-xs font-semibold">
            <Sparkles className="size-4" />
            <span>
              {tr("Tipo de Regla:", "Tipo de Regra:", "Rule Type:")}{" "}
              {ruleMode === "comment_to_dm"
                ? "Comment-to-DM (Instagram / Facebook)"
                : ruleMode === "welcome_menu"
                  ? tr("Menú Interactivo de Bienvenida", "Menu Interativo de Boas-Vindas", "Interactive Welcome Menu")
                  : tr("Auto-Respuesta por Palabra Clave", "Auto-Resposta por Palavra-Chave", "Keyword Auto-Reply")}
            </span>
          </div>
        )}

        {/* Stepper Header */}
        <div className="grid grid-cols-3 gap-2 py-3 border-y text-xs font-medium">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`p-2 rounded-xl text-center transition-all ${
              step === 1 ? "bg-purple-500/10 text-purple-700 dark:text-purple-300 font-bold border border-purple-300" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {tr("1. Disparador", "1. Disparador", "1. Trigger")}
          </button>
          <button
            type="button"
            onClick={() => setStep(2)}
            className={`p-2 rounded-xl text-center transition-all ${
              step === 2 ? "bg-purple-500/10 text-purple-700 dark:text-purple-300 font-bold border border-purple-300" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {tr("2. Respuesta Principal", "2. Resposta Principal", "2. Main Reply")}
          </button>
          <button
            type="button"
            onClick={() => setStep(3)}
            className={`p-2 rounded-xl text-center transition-all ${
              step === 3 ? "bg-purple-500/10 text-purple-700 dark:text-purple-300 font-bold border border-purple-300" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {ruleMode === "comment_to_dm"
              ? tr("3. Respuesta Pública", "3. Resposta Pública", "3. Public Reply")
              : ruleMode === "welcome_menu"
                ? tr("3. Acciones por Opción", "3. Ações por Opção", "3. Option Actions")
                : tr("3. Etiquetas y CRM", "3. Tags & CRM", "3. Tags & CRM")}
          </button>
        </div>

        {/* CONTEÚDO DOS PASSOS */}
        <div className="py-3 space-y-4">
          {/* PASSO 1 */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="qr-name">{t("automations.rule_name", undefined, tr("Nombre de la Regla", "Nome da Regra", "Rule Name"))} *</Label>
                <Input
                  id="qr-name"
                  placeholder={
                    ruleMode === "comment_to_dm"
                      ? tr("Ej: Respuesta Automática en Post de Lanzamiento", "Ex: Resposta Automática no Post de Lançamento", "e.g. Launch Post Auto-Reply")
                      : ruleMode === "welcome_menu"
                        ? tr("Ej: Menú Inicial de Atención en WhatsApp", "Ex: Menu Inicial de Atendimento no WhatsApp", "e.g. WhatsApp Welcome Menu")
                        : tr("Ej: Lista de Precios en WhatsApp", "Ex: Tabela de Preços no WhatsApp", "e.g. WhatsApp Pricing List")
                  }
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                />
              </div>

              {/* MODO 1: Comment-to-DM Gatilho */}
              {ruleMode === "comment_to_dm" && (
                <>
                  <div className="space-y-2">
                    <Label>{t("automations.select_meta_account", undefined, tr("Cuenta de Meta (Instagram / Facebook)", "Conta de Meta (Instagram / Facebook)", "Meta Account (Instagram / Facebook)"))}</Label>
                    {metaInstances.length === 0 ? (
                      <div className="p-3 bg-amber-500/10 border border-amber-300 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-2">
                        <p className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="size-4" />
                          {t("automations.channel_not_connected", undefined, tr("Ninguna cuenta de Instagram/Facebook conectada.", "Nenhuma conta de Instagram/Facebook conectada.", "No Instagram/Facebook account connected."))}
                        </p>
                      </div>
                    ) : (
                      <Select value={selectedInstanceId} onValueChange={setSelectedInstanceId}>
                        <SelectTrigger>
                          <SelectValue placeholder={tr("Selecciona la cuenta", "Selecione a conta", "Select account")} />
                        </SelectTrigger>
                        <SelectContent>
                          {metaInstances.map((inst: any) => (
                            <SelectItem key={inst.id} value={inst.id}>
                              {inst.display_name || inst.instance_name} ({inst.provider})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>{t("automations.post_target", undefined, tr("Publicación Objetivo", "Publicação Alvo", "Target Post"))}</Label>
                      {postMode === "specific" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={loadingMetaPosts || !selectedInstanceId}
                          onClick={async () => {
                            if (!selectedInstanceId) {
                              toast.error(tr("Selecciona una cuenta Meta primero.", "Selecione uma conta Meta primeiro.", "Select a Meta account first."));
                              return;
                            }
                            setLoadingMetaPosts(true);
                            try {
                              const res = await listMetaPosts({ data: { instanceId: selectedInstanceId, limit: 12 } });
                              setMetaPostsList(res.posts || []);
                              if (!res.posts?.length) toast.info(tr("No se encontraron publicaciones recientes.", "Nenhuma publicação recente encontrada.", "No recent posts found."));
                              else toast.success(tr(`${res.posts.length} publicaciones cargadas.`, `${res.posts.length} posts carregados!`, `${res.posts.length} posts loaded!`));
                            } catch (e: any) {
                              toast.error(e?.message || tr("Error al cargar publicaciones.", "Erro ao carregar posts.", "Failed to load posts."));
                            } finally {
                              setLoadingMetaPosts(false);
                            }
                          }}
                          className="text-xs gap-1 h-7"
                        >
                          {loadingMetaPosts ? <Loader2 className="size-3 animate-spin" /> : <Image className="size-3" />}
                          {tr("Cargar Posts Recientes", "Carregar Posts Recentes", "Load Recent Posts")}
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="postMode"
                          checked={postMode === "all"}
                          onChange={() => {
                            setPostMode("all");
                            setSpecificPostId("");
                          }}
                        />
                        {t("automations.all_posts", undefined, tr("Cualquier publicación", "Qualquer publicação", "Any post"))}
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="postMode"
                          checked={postMode === "specific"}
                          onChange={() => setPostMode("specific")}
                        />
                        {t("automations.specific_post", undefined, tr("Publicación específica", "Publicação específica", "Specific post"))}
                      </label>
                    </div>

                    {postMode === "specific" && (
                      <div className="space-y-2">
                        <Input
                          placeholder={tr("Pega el ID del post o selecciónalo abajo", "Cole o ID do post ou selecione na lista abaixo", "Paste post ID or pick from the list below")}
                          value={specificPostId}
                          onChange={(e) => setSpecificPostId(e.target.value)}
                        />
                        {metaPostsList.length > 0 && (
                          <div className="grid grid-cols-4 gap-2 border rounded-xl p-2 bg-muted/20 max-h-40 overflow-y-auto">
                            {metaPostsList.map((p) => {
                              const isSel = specificPostId === p.id;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => setSpecificPostId(p.id)}
                                  className={`p-1 border rounded-lg text-left transition-all relative ${
                                    isSel ? "border-primary ring-2 ring-primary/40 bg-primary/10" : "hover:border-primary/50 bg-card"
                                  }`}
                                >
                                  {p.thumbnailUrl ? (
                                    <img src={p.thumbnailUrl} alt="Thumbnail" className="w-full h-12 object-cover rounded" />
                                  ) : (
                                    <div className="w-full h-12 bg-muted flex items-center justify-center rounded">
                                      <Image className="size-4 text-muted-foreground" />
                                    </div>
                                  )}
                                  <span className="text-[9px] line-clamp-1 block mt-1">{p.caption || "Post"}</span>
                                  {isSel && (
                                    <span className="absolute top-1 right-1 bg-primary text-white rounded-full p-0.5">
                                      <Check className="size-2.5" />
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="qr-keywords">{t("automations.keywords_label", undefined, tr("Palabras clave (opcional)", "Palavras-chave (opcional)", "Keywords (optional)"))}</Label>
                    <Input
                      id="qr-keywords"
                      placeholder={tr("Ej: precio, valor, link, info (separadas por coma)", "Ex: preço, valor, link, info (separadas por vírgula)", "e.g. price, link, info (comma-separated)")}
                      value={keywordsInput}
                      onChange={(e) => setKeywordsInput(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {tr(
                        "Déjalo vacío para disparar con cualquier comentario.",
                        "Deixe em branco para disparar com qualquer texto de comentário.",
                        "Leave blank to trigger on any comment text."
                      )}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t">
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border bg-muted/20">
                      <div className="space-y-0.5">
                        <Label className="text-xs">{tr("Ignorar respuestas anidadas", "Ignorar respostas aninhadas", "Ignore nested replies")}</Label>
                        <p className="text-[10px] text-muted-foreground">
                          {tr("Solo comentarios principales del post", "Apenas comentários principais do post", "Only top-level post comments")}
                        </p>
                      </div>
                      <Switch checked={ignoreNestedReplies} onCheckedChange={setIgnoreNestedReplies} />
                    </div>
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border bg-muted/20">
                      <div className="space-y-0.5">
                        <Label className="text-xs">{tr("1 vez por usuario y post", "1 vez por usuário e post", "Once per user per post")}</Label>
                        <p className="text-[10px] text-muted-foreground">
                          {tr("Evita enviar DMs duplicados", "Evita enviar DMs duplicados", "Avoids sending duplicate DMs")}
                        </p>
                      </div>
                      <Switch checked={oncePerUserPerPost} onCheckedChange={setOncePerUserPerPost} />
                    </div>
                  </div>
                </>
              )}

              {/* MODO 2: Palavra-chave no WhatsApp/Direct */}
              {ruleMode === "keyword_reply" && (
                <>
                  <div className="space-y-2">
                    <Label>{tr("Línea / Conexión de Envío", "Linha / Conexão de Envio", "Sending Line / Connection")}</Label>
                    <Select
                      value={kwInstanceId}
                      onValueChange={(val) => {
                        setKwInstanceId(val);
                        const inst = allInstances.find((i: any) => i.id === val);
                        setKwChannels(deriveChannelsForInstance(inst));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tr("Selecciona la conexión", "Selecione a conexão", "Select connection")} />
                      </SelectTrigger>
                      <SelectContent>
                        {allInstances.map((inst: any) => (
                          <SelectItem key={inst.id} value={inst.id}>
                            {inst.display_name || inst.instance_name} ({inst.provider})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>{tr("Palabras Clave Disparadoras *", "Palavras-chave Disparadoras *", "Trigger Keywords *")}</Label>
                    <Input
                      placeholder={tr("Ej: precio, presupuesto, comprar, catálogo, soporte", "Ex: preco, orcamento, comprar, catalogo, suporte", "e.g. price, quote, buy, catalog, support")}
                      value={kwKeywords}
                      onChange={(e) => setKwKeywords(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {tr(
                        "Separadas por coma. Si el contacto escribe cualquiera de estas palabras, se enviará la respuesta.",
                        "Separadas por vírgula. Se o contato digitar qualquer uma dessas palavras, a resposta será enviada.",
                        "Comma-separated. If the contact types any of these words, the reply is sent."
                      )}
                    </p>
                  </div>
                </>
              )}

              {/* MODO 3: Menu de Boas-Vindas */}
              {ruleMode === "welcome_menu" && (
                <>
                  <div className="space-y-2">
                    <Label>{tr("Línea / Conexión del Menú", "Linha / Conexão do Menu", "Menu Line / Connection")}</Label>
                    <Select
                      value={wmInstanceId}
                      onValueChange={(val) => {
                        setWmInstanceId(val);
                        const inst = allInstances.find((i: any) => i.id === val);
                        setWmChannels(deriveChannelsForInstance(inst));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tr("Selecciona la conexión", "Selecione a conexão", "Select connection")} />
                      </SelectTrigger>
                      <SelectContent>
                        {allInstances.map((inst: any) => (
                          <SelectItem key={inst.id} value={inst.id}>
                            {inst.display_name || inst.instance_name} ({inst.provider})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {tr(
                      "El menú interactivo se enviará como bienvenida en el primer mensaje del contacto.",
                      "O menu interativo será apresentado como boas-vindas na primeira mensagem do contato.",
                      "The interactive menu will be sent as a welcome on the contact's first message."
                    )}
                  </p>
                </>
              )}
            </div>
          )}

          {/* PASSO 2 */}
          {step === 2 && (
            <div className="space-y-4">
              {/* MODO 1: DM + Funil CRM */}
              {ruleMode === "comment_to_dm" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="qr-dm">{t("automations.dm_text_label", undefined, tr("Mensaje Privado a Enviar (DM)", "Mensagem Privada a Enviar (DM)", "Private Message to Send (DM)"))} *</Label>
                    <Textarea
                      id="qr-dm"
                      rows={4}
                      value={dmText}
                      onChange={(e) => setDmText(e.target.value)}
                    />
                    <span className="text-[11px] text-muted-foreground block">
                      {tr("Variables disponibles:", "Variáveis disponíveis:", "Available variables:")}{" "}
                      <code className="bg-muted px-1 rounded">{"{{lead_name}}"}</code>,{" "}
                      <code className="bg-muted px-1 rounded">{"{{sender_id}}"}</code>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t">
                    <div className="space-y-2">
                      <Label>{t("automations.select_pipeline", undefined, tr("Embudo de Ventas", "Funil de Vendas", "Sales Pipeline"))} *</Label>
                      <Select value={selectedPipelineId} onValueChange={(val) => {
                        setSelectedPipelineId(val);
                        setSelectedStageId("");
                      }}>
                        <SelectTrigger>
                          <SelectValue placeholder={tr("Selecciona el embudo", "Selecione o funil", "Select pipeline")} />
                        </SelectTrigger>
                        <SelectContent>
                          {(connections.pipelines || []).map((pipe: any) => (
                            <SelectItem key={pipe.id} value={pipe.id}>
                              {pipe.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>{t("automations.select_stage", undefined, tr("Etapa de Entrada en CRM", "Etapa de Entrada no CRM", "CRM Entry Stage"))} *</Label>
                      <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                        <SelectTrigger>
                          <SelectValue placeholder={tr("Selecciona la etapa", "Selecione a etapa", "Select stage")} />
                        </SelectTrigger>
                        <SelectContent>
                          {availableStages.map((stage: any) => (
                            <SelectItem key={stage.id} value={stage.id}>
                              {stage.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="qr-tag">{tr("Etiqueta del Lead (Tag CRM)", "Etiqueta do Lead (Tag CRM)", "Lead Tag (CRM)")}</Label>
                    <Input
                      id="qr-tag"
                      value={leadTag}
                      onChange={(e) => setLeadTag(e.target.value)}
                      placeholder={tr("Ej: lead-comentario, promo-instagram", "Ex: lead-comentario, promo-instagram", "e.g. comment-lead, ig-promo")}
                    />
                  </div>
                </>
              )}

              {/* MODO 2: Resposta de Texto & Mídia */}
              {ruleMode === "keyword_reply" && (
                <>
                  <div className="space-y-2">
                    <Label>{tr("Texto de la Respuesta *", "Texto da Resposta *", "Reply Text *")}</Label>
                    <Textarea
                      rows={4}
                      value={kwReplyText}
                      onChange={(e) => setKwReplyText(e.target.value)}
                      placeholder={tr("Escribe la respuesta que se enviará automáticamente...", "Digite a resposta que será enviada automaticamente...", "Type the automatic reply message...")}
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    <div className="flex items-center justify-between gap-2">
                      <Label>{tr("Archivo Adjunto (Opcional - R2 / URL)", "Mídia Anexa (Opcional - Cloudflare R2 / URL)", "Attached Media (Optional - R2 / URL)")}</Label>
                      <Select value={kwMediaType} onValueChange={(v: any) => setKwMediaType(v)}>
                        <SelectTrigger className="h-7 w-32 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="image">{tr("Imagen", "Imagem", "Image")}</SelectItem>
                          <SelectItem value="document">{tr("Documento / PDF", "Documento / PDF", "Document / PDF")}</SelectItem>
                          <SelectItem value="video">{tr("Video", "Vídeo", "Video")}</SelectItem>
                          <SelectItem value="audio">{tr("Audio", "Áudio", "Audio")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder={tr("https://... o sube un archivo", "https://... ou faça upload", "https://... or upload a file")}
                        value={kwMediaUrl}
                        onChange={(e) => {
                          const v = e.target.value;
                          setKwMediaUrl(v);
                          if (v.trim()) setKwMediaType(detectMediaTypeFromFile(v));
                        }}
                      />
                      <label className="cursor-pointer shrink-0">
                        <input
                          type="file"
                          className="hidden"
                          disabled={uploadingMedia}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (file.size > 15 * 1024 * 1024) {
                              toast.error(tr("El archivo supera el límite máximo de 15 MB.", "O arquivo excede o limite máximo de 15 MB.", "File exceeds the 15 MB limit."));
                              return;
                            }
                            setUploadingMedia(true);
                            try {
                              const reader = new FileReader();
                              reader.onload = async () => {
                                try {
                                  const base64 = (reader.result as string)?.split(",")?.[1] || "";
                                  const res = await uploadMedia({
                                    data: {
                                      fileName: file.name,
                                      base64,
                                      mimeType: file.type || "application/octet-stream",
                                    },
                                  });
                                  setKwMediaUrl(res.url);
                                  setKwMediaType(detectMediaTypeFromFile(file.name, file.type));
                                  toast.success(tr("¡Archivo subido con éxito!", "Arquivo enviado com sucesso!", "File uploaded successfully!"));
                                } catch (err: any) {
                                  toast.error(err?.message || tr("Error al subir el archivo.", "Erro no upload.", "Upload error."));
                                } finally {
                                  setUploadingMedia(false);
                                }
                              };
                              reader.readAsDataURL(file);
                            } catch {
                              setUploadingMedia(false);
                              toast.error(tr("No se pudo leer el archivo.", "Falha ao ler arquivo.", "Failed to read file."));
                            }
                          }}
                        />
                        <Button type="button" variant="outline" size="sm" asChild disabled={uploadingMedia} className="gap-1 text-xs">
                          <span>
                            {uploadingMedia ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
                            {tr("Subir", "Upload", "Upload")}
                          </span>
                        </Button>
                      </label>
                    </div>
                  </div>
                </>
              )}

              {/* MODO 3: Pergunta e Opções do Menu */}
              {ruleMode === "welcome_menu" && (
                <>
                  <div className="space-y-2">
                    <Label>{tr("Texto de Bienvenida / Pregunta Principal *", "Texto de Boas-Vindas / Pergunta Principal *", "Welcome Text / Main Question *")}</Label>
                    <Textarea
                      rows={3}
                      value={wmBodyText}
                      onChange={(e) => setWmBodyText(e.target.value)}
                      placeholder={tr("¡Hola! ¿Cómo podemos ayudarte?", "Olá! Como podemos te ajudar?", "Hi! How can we help you?")}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>{tr("Pie de página (Opcional)", "Rodapé (Opcional)", "Footer (Optional)")}</Label>
                    <Input
                      value={wmFooterText}
                      onChange={(e) => setWmFooterText(e.target.value)}
                      placeholder={tr("Selecciona una opción escribiendo el número:", "Selecione uma opção digitando o número:", "Select an option by typing its number:")}
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    <div className="flex items-center justify-between">
                      <Label className="font-semibold">{tr("Opciones del Menú (2 a 4)", "Opções do Menu (2 a 4)", "Menu Options (2 to 4)")}</Label>
                      <span className="text-[10px] text-muted-foreground">{wmOptions.length} / 4 · máx. 24 car.</span>
                    </div>

                    <div className="space-y-2">
                      {wmOptions.map((opt, idx) => (
                        <div key={opt.id} className="flex items-center gap-2 bg-muted/40 p-2 rounded-xl border">
                          <span className="size-5 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                            {idx + 1}
                          </span>
                          <Input
                            value={opt.label}
                            maxLength={24}
                            placeholder={`${tr("Opción", "Opção", "Option")} ${idx + 1}`}
                            onChange={(e) => {
                              const updated = [...wmOptions];
                              updated[idx] = { ...updated[idx], label: e.target.value.slice(0, 24) };
                              setWmOptions(updated);
                            }}
                            className="h-8 text-xs flex-1"
                          />
                          <span className={`text-[10px] font-mono shrink-0 ${opt.label.length >= 24 ? "text-amber-600 font-semibold" : "text-muted-foreground"}`}>
                            {opt.label.length}/24
                          </span>
                          {wmOptions.length > 2 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setWmOptions(wmOptions.filter((_, i) => i !== idx))}
                              className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                            >
                              <X className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>

                    {wmOptions.length < 4 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const n = wmOptions.length + 1;
                          const uid = `opt_${Date.now().toString(36).slice(-5)}`;
                          setWmOptions([
                            ...wmOptions,
                            { id: uid, label: `${tr("Opción", "Opção", "Option")} ${n}`, actionType: "text", replyText: "" },
                          ]);
                        }}
                        className="w-full text-xs gap-1 mt-1"
                      >
                        <Plus className="size-3" /> {tr("Agregar Opción al Menú", "Adicionar Opção ao Menu", "Add Menu Option")}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* PASSO 3 */}
          {step === 3 && (
            <div className="space-y-4">
              {/* MODO 1: Variações de Comentário Público & Jitter */}
              {ruleMode === "comment_to_dm" && (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>{t("automations.public_reply_label", undefined, tr("Variaciones de Respuesta Pública", "Variações de Resposta Pública", "Public Reply Variations"))}</Label>
                      <span className="text-[11px] text-muted-foreground">{tr("Rotación aleatoria", "Rotação aleatória", "Random rotation")}</span>
                    </div>

                    <div className="space-y-2">
                      {variants.map((v, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <Input
                            value={v}
                            onChange={(e) => {
                              const updated = [...variants];
                              updated[i] = e.target.value;
                              setVariants(updated);
                            }}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveVariant(i)}
                            className="text-muted-foreground hover:text-destructive shrink-0 size-8"
                          >
                            <X className="size-4" />
                          </Button>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <Input
                        placeholder={tr("Nueva variación...", "Nova variação...", "New variation...")}
                        value={newVariantInput}
                        onChange={(e) => setNewVariantInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddVariant();
                          }
                        }}
                      />
                      <Button type="button" variant="outline" onClick={handleAddVariant} className="shrink-0 gap-1 text-xs">
                        <Plus className="size-3.5" /> {tr("Agregar", "Adicionar", "Add")}
                      </Button>
                    </div>
                  </div>

                  <div className="p-3 bg-muted/40 rounded-xl space-y-3 border">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold flex items-center gap-1.5">
                        <Clock className="size-3.5 text-purple-600" />
                        {t("automations.jitter_label", undefined, tr("Retardo Humano Aleatorio (Segundos)", "Retardo Humano Aleatório (Segundos)", "Random Human Delay (Seconds)"))}
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        {tr(
                          "Simula tiempo real de escritura entre el envío del DM y la respuesta pública.",
                          "Simula tempo real de digitação entre o envio do direct e a resposta pública.",
                          "Simulates realistic typing delay between the private DM and the public reply."
                        )}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-[11px]">{tr("Mínimo (seg)", "Mínimo (seg)", "Minimum (sec)")}</Label>
                        <Input
                          type="number"
                          min={1}
                          max={60}
                          value={minJitter}
                          onChange={(e) => setMinJitter(Number(e.target.value))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">{tr("Máximo (seg)", "Máximo (seg)", "Maximum (sec)")}</Label>
                        <Input
                          type="number"
                          min={minJitter}
                          max={120}
                          value={maxJitter}
                          onChange={(e) => setMaxJitter(Number(e.target.value))}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* MODO 2: Ações de CRM (Tags e Etapa) */}
              {ruleMode === "keyword_reply" && (
                <>
                  <div className="space-y-2">
                    <Label>{tr("Agregar Etiqueta CRM al Contacto (Opcional)", "Adicionar Tag CRM ao Contato (Opcional)", "Add CRM Tag to Contact (Optional)")}</Label>
                    <Input
                      placeholder={tr("Ej: interesado, pidio-precio", "Ex: interessado, pediu-preco", "e.g. interested, asked-price")}
                      value={kwTag}
                      onChange={(e) => setKwTag(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t">
                    <div className="space-y-2">
                      <Label>{tr("Embudo de Ventas (Opcional)", "Funil de Vendas (Opcional)", "Sales Pipeline (Optional)")}</Label>
                      <Select
                        value={kwPipelineId || "__none__"}
                        onValueChange={(val) => {
                          const nextPipe = val === "__none__" ? "" : val;
                          setKwPipelineId(nextPipe);
                          setKwStageId("");
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={tr("No mover etapa", "Não alterar etapa", "Do not move stage")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">{tr("No cambiar etapa", "Não alterar etapa", "Do not change stage")}</SelectItem>
                          {(connections.pipelines || []).map((pipe: any) => (
                            <SelectItem key={pipe.id} value={pipe.id}>
                              {pipe.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>{tr("Mover a Etapa (Opcional)", "Mover para Etapa (Opcional)", "Move to Stage (Optional)")}</Label>
                      <Select
                        value={kwStageId || "__none__"}
                        onValueChange={(val) => setKwStageId(val === "__none__" ? "" : val)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={tr("No cambiar etapa", "Não alterar etapa", "Do not change stage")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">{tr("No cambiar etapa", "Não alterar etapa", "Do not change stage")}</SelectItem>
                          {availableStages.map((stage: any) => (
                            <SelectItem key={stage.id} value={stage.id}>
                              {stage.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </>
              )}

              {/* MODO 3: Configurar Ação para Cada Opção */}
              {ruleMode === "welcome_menu" && (
                <div className="space-y-3">
                  <span className="text-xs font-semibold block">
                    {tr(
                      "¿Qué sucede cuando el lead elige cada opción?",
                      "O que acontece quando o lead escolhe cada opção?",
                      "What happens when the lead chooses each option?"
                    )}
                  </span>
                  {wmOptions.map((opt, idx) => (
                    <div key={opt.id} className="p-3 bg-muted/40 rounded-xl border space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs flex items-center gap-2 min-w-0">
                          <span className="size-4 rounded-full bg-purple-600 text-white text-[9px] flex items-center justify-center font-bold shrink-0">
                            {idx + 1}
                          </span>
                          <span className="truncate">&quot;{opt.label}&quot;</span>
                        </span>
                        <Select
                          value={opt.actionType}
                          onValueChange={(val: any) => {
                            const updated = [...wmOptions];
                            updated[idx] = { ...updated[idx], actionType: val };
                            setWmOptions(updated);
                          }}
                        >
                          <SelectTrigger className="h-7 text-xs w-48 shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="text">{tr("Enviar Mensaje", "Enviar Mensagem", "Send Message")}</SelectItem>
                            <SelectItem value="ai">{tr("Transferir a IA", "Transferir para IA", "Transfer to AI")}</SelectItem>
                            <SelectItem value="human">{tr("Transferir a Humano", "Transferir para Humano", "Transfer to Human")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {opt.actionType === "text" && (
                        <Textarea
                          rows={2}
                          placeholder={tr(
                            `Texto enviado si el lead elige "${opt.label}"...`,
                            `Texto enviado se o lead escolher "${opt.label}"...`,
                            `Message sent if lead picks "${opt.label}"...`
                          )}
                          value={opt.replyText || ""}
                          onChange={(e) => {
                            const updated = [...wmOptions];
                            updated[idx] = { ...updated[idx], replyText: e.target.value };
                            setWmOptions(updated);
                          }}
                          className="text-xs"
                        />
                      )}

                      {opt.actionType === "ai" && (
                        <p className="text-[11px] text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 p-2 rounded-lg flex items-center gap-1.5">
                          <Bot className="size-3.5 shrink-0" />
                          {tr(
                            "El Agente IA asumirá la conversación y responderá usando tu base de conocimiento.",
                            "O Agente IA assumirá a conversa e responderá com base na base de conhecimento.",
                            "The AI Agent will take over and answer using your knowledge base."
                          )}
                        </p>
                      )}

                      {opt.actionType === "human" && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-lg flex items-center gap-1.5">
                          <UserCheck className="size-3.5 shrink-0" />
                          {tr(
                            "La automatización se pausa y el equipo de asesores recibe alerta en Conversaciones.",
                            "A automação é pausada e a equipe de atendentes é notificada na central de conversas.",
                            "Automation pauses and your support team is notified in Conversations."
                          )}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <DialogFooter className="flex items-center justify-between sm:justify-between w-full border-t pt-3">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep((step - 1) as any)}
              disabled={submitting}
            >
              {tr("Atrás", "Voltar", "Back")}
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </Button>
          )}

          {step < 3 ? (
            <Button
              type="button"
              onClick={() => setStep((step + 1) as any)}
              className="bg-purple-600 text-white hover:bg-purple-700"
            >
              {tr("Siguiente Paso", "Próximo Passo", "Next Step")} <ArrowRight className="size-4 ml-1" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleCompileAndPublish}
              disabled={submitting}
              className="bg-purple-600 text-white hover:bg-purple-700"
            >
              {submitting ? <Loader2 className="size-4 animate-spin mr-2" /> : <CheckCircle2 className="size-4 mr-2" />}
              {editingWorkflow && editingWorkflow.status !== "published"
                ? tr("Guardar Cambios", "Salvar Alterações", "Save Changes")
                : t("automations.save_and_activate", undefined, tr("Guardar y Activar Regla", "Salvar e Ativar Regra", "Save & Activate Rule"))}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// MODAL DE CONFIGURAÇÃO DE MODELO (WorkflowTemplatesGallery Config Modal)
// ============================================================================

interface TemplateConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: any;
  connections: { instances: any[]; stages: any[]; pipelines: any[] };
  onCreated: (workflowId: string) => Promise<void>;
}

function TemplateConfigModal({
  open,
  onOpenChange,
  template,
  connections,
  onCreated,
}: TemplateConfigModalProps) {
  const { t, tr } = useLanguage();
  const createWorkflow = useServerFn(createWorkflowFn);

  const navigate = useNavigate();
  const [title, setTitle] = useState(template.title);
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [selectedStageId, setSelectedStageId] = useState("");
  const [selectedInstanceId, setSelectedInstanceId] = useState("");
  const [customText, setCustomText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Validar canal conectado
  const availableInstances = useMemo(() => {
    const isConn = (i: any) => !i.status || ["connected", "open", "ativo", "ready"].includes(String(i.status).toLowerCase());
    if (template.channelRequired === "meta") {
      return (connections.instances || []).filter((i: any) => {
        const p = String(i.provider || "").toLowerCase();
        return (p === "meta_instagram" || p === "meta_messenger" || p === "instagram" || p === "messenger") && isConn(i);
      });
    }
    if (template.channelRequired === "whatsapp_or_meta") {
      return (connections.instances || []).filter((i: any) => {
        const p = String(i.provider || "").toLowerCase();
        return p !== "telegram" && isConn(i);
      });
    }
    return (connections.instances || []).filter(isConn);
  }, [connections.instances, template.channelRequired]);

  const availableStages = useMemo(() => {
    if (!selectedPipelineId) return connections.stages || [];
    return (connections.stages || []).filter((s: any) => s.pipeline_id === selectedPipelineId);
  }, [connections.stages, selectedPipelineId]);

  useEffect(() => {
    setTitle(template.title);
    setCustomText("");
    setSelectedInstanceId(availableInstances[0]?.id || "");
    setSelectedPipelineId(connections.pipelines[0]?.id || "");
    setSelectedStageId("");
  }, [template.id]);

  useEffect(() => {
    if (availableInstances.length > 0 && !selectedInstanceId) {
      setSelectedInstanceId(availableInstances[0].id);
    }
    if (connections.pipelines.length > 0 && !selectedPipelineId) {
      setSelectedPipelineId(connections.pipelines[0].id);
    }
  }, [availableInstances, connections.pipelines, selectedInstanceId, selectedPipelineId]);

  useEffect(() => {
    if (availableStages.length > 0 && !selectedStageId) {
      setSelectedStageId(availableStages[0].id);
    }
  }, [availableStages, selectedStageId]);

  const channelMissing = availableInstances.length === 0 && template.channelRequired !== "any";

  async function handleApplyTemplate() {
    if (channelMissing) {
      toast.error(t("automations.channel_not_connected", undefined, tr("Conecta una cuenta para este canal antes de publicar.", "Conecte uma conta para este canal antes de publicar.", "Connect an account for this channel before publishing.")));
      return;
    }
    const needsStage = template.id !== "keyword_responder";
    if (needsStage && !selectedStageId) {
      toast.error(t("automations.select_stage", undefined, tr("Selecciona una etapa del CRM", "Selecione uma etapa do CRM", "Select a CRM stage")));
      return;
    }

    setSubmitting(true);
    try {
      let initialGraph: any = null;

      if (template.id === "comment_to_dm") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const isInstagram = selectedInst?.provider === "meta_instagram" || selectedInst?.provider === "instagram";
        const isFacebook = selectedInst?.provider === "meta_messenger" || selectedInst?.provider === "facebook";
        const channels = isInstagram ? ["instagram"] : isFacebook ? ["facebook"] : ["instagram", "facebook"];

        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_comment",
              type: "meta.comment_received",
              name: tr("Comentario en Instagram/Facebook", "Comentário no Instagram/Facebook", "Instagram/Facebook Comment"),
              version: 1,
              position: { x: 250, y: 50 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                channels,
                ignoreNestedReplies: true,
                oncePerUserPerPost: true,
              },
            },
            {
              id: "crm_ensure",
              type: "crm.ensure_lead",
              name: tr("Asegurar Lead en CRM", "Garantir Lead no CRM", "Ensure CRM Lead"),
              version: 1,
              position: { x: 250, y: 200 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                stageId: selectedStageId || undefined,
                tag: "lead-comentario",
              },
            },
            {
              id: "meta_dm",
              type: "meta.send_private_reply",
              name: tr("Enviar Respuesta Privada (DM Meta)", "Enviar Resposta Privada (DM Meta)", "Send Private Reply (Meta DM)"),
              version: 1,
              position: { x: 250, y: 350 },
              config: {
                message:
                  customText.trim() ||
                  tr(
                    "¡Hola {{lead_name}}! Vi tu comentario y te envié toda la información por aquí.",
                    "Olá {{lead_name}}! Vi seu comentário e te mandei as informações por aqui.",
                    "Hi {{lead_name}}! I saw your comment and sent the details right here."
                  ),
              },
            },
            {
              id: "meta_reply",
              type: "meta.reply_comment",
              name: tr("Responder Comentario Público", "Responder Comentário Público", "Reply Public Comment"),
              version: 1,
              position: { x: 250, y: 500 },
              config: {
                message: tr("¡Te envié los detalles por privado! 🚀", "Te enviei os detalhes no seu direct! 🚀", "I sent you the details via DM! 🚀"),
                variants: [
                  tr("¡Te envié los detalles por privado! 🚀", "Te enviei os detalhes no seu direct! 🚀", "I sent you the details via DM! 🚀"),
                  tr("¡Acabo de escribirte por mensaje privado! 📩", "Acabei de te chamar por mensagem privada! 📩", "Just sent you a private message! 📩"),
                  tr("¡Listo! Revisa tus mensajes privados ✨", "Prontinho! Dá uma olhada no seu direct ✨", "All set! Check your direct messages ✨"),
                ],
                minDelaySeconds: 5,
                maxDelaySeconds: 25,
                delaySeconds: 0,
              },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_comment", sourcePort: "next", target: "crm_ensure", targetPort: "input" },
            { id: "e2", source: "crm_ensure", sourcePort: "next", target: "meta_dm", targetPort: "input" },
            { id: "e3", source: "meta_dm", sourcePort: "next", target: "meta_reply", targetPort: "input" },
          ],
          settings: { reentry: "allow", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "quick_rule" },
        };
      } else if (template.id === "keyword_responder") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const channels = selectedInst ? deriveChannelsForInstance(selectedInst) : ["whatsapp", "instagram_dm", "facebook_messenger"];
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_kw",
              type: "messaging.inbound_received",
              name: tr("Mensaje Recibido (Palabra Clave)", "Mensagem Recebida (Palavra-Chave)", "Inbound Message (Keyword)"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                keywords: tr("precio, catalogo, catálogo, valor, info", "preço, preco, catalogo, catálogo, valor, info", "price, pricing, catalog, info").split(",").map((s) => s.trim()),
                channels,
                conversationType: "direct",
              },
            },
            {
              id: "send_kw_reply",
              type: "messaging.send_text",
              name: tr("Enviar Respuesta Inmediata", "Enviar Resposta Imediata", "Send Immediate Reply"),
              version: 1,
              position: { x: 250, y: 240 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola! Aquí tienes nuestro catálogo con valores y detalles: https://",
                    "Olá! Segue nosso catálogo com valores e detalhes: https://",
                    "Hi! Here is our catalog with pricing and details: https://"
                  ),
                connectionPolicy: "same_as_trigger",
              },
            },
            {
              id: "add_kw_tag",
              type: "crm.add_tag",
              name: tr("Agregar Etiqueta de Interés", "Adicionar Tag de Interesse", "Add Interest Tag"),
              version: 1,
              position: { x: 250, y: 400 },
              config: { tag: tr("interes-catalogo", "interesse-catalogo", "catalog-interest") },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_kw", sourcePort: "next", target: "send_kw_reply", targetPort: "input" },
            { id: "e2", source: "send_kw_reply", sourcePort: "next", target: "add_kw_tag", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "canvas" },
        };
      } else if (template.id === "welcome_triage") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const channels = selectedInst ? deriveChannelsForInstance(selectedInst) : ["whatsapp", "instagram_dm", "facebook_messenger", "telegram"];
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_inbound",
              type: "messaging.inbound_received",
              name: tr("Mensaje Recibido", "Mensagem Recebida", "Inbound Message"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                channels,
                conversationType: "direct",
              },
            },
            {
              id: "welcome_msg",
              type: "messaging.send_text",
              name: tr("Bienvenida", "Boas-vindas", "Welcome"),
              version: 1,
              position: { x: 250, y: 220 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola! Bienvenido a nuestra empresa. ¿Cómo podemos ayudarte hoy?",
                    "Olá! Seja bem-vindo à nossa empresa. Como podemos te ajudar hoje?",
                    "Hi! Welcome to our company. How can we help you today?"
                  ),
                connectionPolicy: "same_as_trigger",
              },
            },
            {
              id: "move_stage",
              type: "crm.move_card_to_stage",
              name: tr("Mover a Triaje", "Mover para Triagem", "Move to Triage"),
              version: 1,
              position: { x: 250, y: 360 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                stageId: selectedStageId || undefined,
              },
            },
            {
              id: "handoff_ai",
              type: "messaging.handoff_to_ai",
              name: tr("Derivar a IA", "Derivar para IA", "Handoff to AI"),
              version: 1,
              position: { x: 250, y: 500 },
              config: {},
            },
          ],
          edges: [
            { id: "e1", source: "trigger_inbound", sourcePort: "next", target: "welcome_msg", targetPort: "input" },
            { id: "e2", source: "welcome_msg", sourcePort: "next", target: "move_stage", targetPort: "input" },
            { id: "e3", source: "move_stage", sourcePort: "next", target: "handoff_ai", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "canvas" },
        };
      } else {
        // followup_24h — usa conexión específica si el usuario eligió una
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_stage_changed",
              type: "crm.card_stage_changed",
              name: tr("Lead Entró en Propuesta", "Lead Entrou em Proposta", "Lead Entered Proposal"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                toStageId: selectedStageId || undefined,
              },
            },
            {
              id: "wait_24h",
              type: "control.wait_duration",
              name: tr("Esperar 24 Horas", "Aguardar 24 Horas", "Wait 24 Hours"),
              version: 1,
              position: { x: 250, y: 220 },
              config: {
                unit: "hours",
                amount: 24,
              },
            },
            {
              id: "followup_msg",
              type: "messaging.send_text",
              name: tr("Mensaje de Follow-up 24h", "Mensagem de Follow-up 24h", "24h Follow-up Message"),
              version: 1,
              position: { x: 250, y: 360 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola {{lead_name}}! ¿Todo bien? Paso por aquí para saber si pudiste revisar nuestra propuesta comercial.",
                    "Olá {{lead_name}}! Tudo bem? Passando para saber se conseguiu avaliar nossa proposta comercial.",
                    "Hi {{lead_name}}! Just checking in to see if you had a chance to review our proposal."
                  ),
                connectionPolicy: selectedInstanceId ? "specific" : "same_as_trigger",
                ...(selectedInstanceId ? { specificInstanceId: selectedInstanceId } : {}),
              },
            },
            {
              id: "add_followup_tag",
              type: "crm.add_tag",
              name: tr("Marcar Follow-up", "Marcar Follow-up", "Tag Follow-up"),
              version: 1,
              position: { x: 250, y: 500 },
              config: { tag: "followup-enviado" },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_stage_changed", sourcePort: "next", target: "wait_24h", targetPort: "input" },
            { id: "e2", source: "wait_24h", sourcePort: "next", target: "followup_msg", targetPort: "input" },
            { id: "e3", source: "followup_msg", sourcePort: "next", target: "add_followup_tag", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", stopOnContactReply: true, maxRuntimeSeconds: 86400 * 3, maxSteps: 100, ui_mode: "canvas" },
        };
      }

      let createdId = "";
      let savedAsDraftFallback = false;
      try {
        const res = await createWorkflow({
          data: {
            name: title.trim(),
            description: template.description,
            initialGraph,
            ui_mode: initialGraph.settings.ui_mode || "canvas",
            publishImmediately: true,
          },
        });
        createdId = res.id;
        toast.success(t("automations.create_success", undefined, tr("¡Plantilla activada con éxito!", "Modelo ativado com sucesso!", "Template activated!")));
      } catch {
        const draftRes = await createWorkflow({
          data: {
            name: title.trim(),
            description: template.description,
            initialGraph,
            ui_mode: initialGraph.settings.ui_mode || "canvas",
            publishImmediately: false,
          },
        });
        createdId = draftRes.id;
        savedAsDraftFallback = true;
        toast.warning(
          tr(
            "Guardado como borrador para completar la configuración.",
            "Salvo como rascunho para concluir a configuração.",
            "Saved as draft to finish configuration.",
          ),
        );
      }

      onOpenChange(false);
      await onCreated(createdId);
      if (savedAsDraftFallback && createdId) {
        navigate({ to: "/app/automacoes/$workflowId", params: { workflowId: createdId } });
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al configurar la plantilla", "Erro ao configurar modelo", "Failed to configure template"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <template.icon className="size-5 text-[var(--brand)]" />
            <span className="text-xs font-semibold text-[var(--brand)] uppercase tracking-wider">
              {template.badge}
            </span>
          </div>
          <DialogTitle>{template.title}</DialogTitle>
          <DialogDescription>{template.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {channelMissing && (
            <div className="p-3 bg-rose-500/10 border border-rose-300 rounded-xl text-xs text-rose-800 dark:text-rose-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="size-4" />
                {t("automations.channel_required", undefined, tr("Canal Requerido", "Canal Necessário", "Channel Required"))}
              </p>
              <p>{t("automations.channel_not_connected", undefined, tr("Ninguna cuenta conectada para este canal.", "Nenhuma conta conectada para este canal.", "No account connected for this channel."))}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tpl-name">{t("automations.rule_name", undefined, tr("Nombre del Flujo", "Nome do Fluxo", "Workflow Name"))}</Label>
            <Input id="tpl-name" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          {availableInstances.length > 0 && (
            <div className="space-y-2">
              <Label>{t("automations.select_channel", undefined, tr("Selecciona la Conexión", "Selecione a Conexão", "Select Connection"))}</Label>
              <Select value={selectedInstanceId} onValueChange={setSelectedInstanceId}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Selecciona la conexión", "Selecione a conexão", "Select connection")} />
                </SelectTrigger>
                <SelectContent>
                  {availableInstances.map((inst: any) => (
                    <SelectItem key={inst.id} value={inst.id}>
                      {inst.display_name || inst.instance_name} ({inst.provider})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {template.id !== "keyword_responder" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{t("automations.select_pipeline", undefined, tr("Embudo de Ventas", "Funil de Vendas", "Sales Pipeline"))}</Label>
                <Select value={selectedPipelineId} onValueChange={(v) => {
                  setSelectedPipelineId(v);
                  setSelectedStageId("");
                }}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Embudo", "Funil", "Pipeline")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(connections.pipelines || []).map((pipe: any) => (
                      <SelectItem key={pipe.id} value={pipe.id}>
                        {pipe.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>{t("automations.select_stage", undefined, tr("Etapa en CRM", "Etapa no CRM", "CRM Stage"))}</Label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Etapa", "Etapa", "Stage")} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableStages.map((stage: any) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tpl-text">{tr("Texto del Mensaje Principal", "Texto da Mensagem Principal", "Main Message Text")}</Label>
            <Textarea
              id="tpl-text"
              rows={3}
              placeholder={tr("Escribe el mensaje que se enviará automáticamente...", "Digite a mensagem que será enviada automaticamente...", "Type the automatic message...")}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t("common.cancel", undefined, "Cancelar")}
          </Button>
          <Button
            onClick={handleApplyTemplate}
            disabled={submitting || channelMissing}
            className="bg-[var(--brand)] text-white hover:bg-[var(--brand)]/90"
          >
            {submitting ? <Loader2 className="size-4 animate-spin mr-2" /> : <Check className="size-4 mr-2" />}
            {t("automations.publish_template", undefined, tr("Publicar Automatización", "Publicar Automação", "Publish Automation"))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
