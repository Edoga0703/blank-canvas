// src/routes/app/automacoes.index.tsx
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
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
import { WorkflowTemplatesGallery } from "@/components/automacoes/workflow-templates-gallery";

const QuickRulesModal = lazy(() =>
  import("@/components/automacoes/quick-rules-modal").then((m) => ({ default: m.QuickRulesModal })),
);
const TemplateConfigModal = lazy(() =>
  import("@/components/automacoes/template-config-modal").then((m) => ({ default: m.TemplateConfigModal })),
);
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

      {/* Modal Assistente de Regras Rápidas (lazy-loaded al abrir) */}
      {quickRuleOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {/* Modal de Configuração de Plantilla (lazy-loaded al abrir) */}
      {selectedTemplate && templateModalOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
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

