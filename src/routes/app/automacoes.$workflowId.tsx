// src/routes/app/automacoes.$workflowId.tsx
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  addEdge,
  reconnectEdge,
  type Connection,
  type Edge,
  type Node,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { DeletableEdge } from "@/components/automations/deletable-edge";
import { AutomationPalette } from "@/components/automations/palette/AutomationPalette";
import {
  AutomationSecretsDialog,
  type AutomationSecretSummary,
} from "@/components/automations/secrets/AutomationSecretsDialog";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  ExtendedNodeInspectors,
  EXTENDED_INSPECTOR_TYPES,
} from "@/components/automations/inspector/ExtendedNodeInspectors";
import { CoreNodeInspectors } from "@/components/automations/inspector/CoreNodeInspectors";
import {
  AUTOMATION_NODE_CATALOG,
  getDefaultNodeConfig,
  getLocalizedNodeLabel,
  type AutomationLang,
} from "@/lib/automations/node-catalog";
import { PhonePreviewSimulator } from "@/components/automations/preview/PhonePreviewSimulator";
import { WorkflowAnalyticsBar } from "@/components/automations/analytics/WorkflowAnalyticsBar";
import {
  WORKFLOW_NODE_TYPES,
  computeAutoLayout,
  resolveReactFlowNodeType,
} from "@/components/automations/canvas/WorkflowNodeCards";
import { validateCanvasWorkflow } from "@/components/automations/canvas/workflow-validation";
import { ExecutionHistoryTab } from "@/components/automations/history/ExecutionHistoryTab";
import { WorkflowVersionsDialog } from "@/components/automations/versions/WorkflowVersionsDialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const edgeTypes = { deletable: DeletableEdge };

import {
  getWorkflowFn,
  saveWorkflowDraftFn,
  publishWorkflowFn,
  duplicateWorkflowFn,
  listExecutionsFn,
  getExecutionDetailFn,
  getAvailableChannelsAndConnectionsFn,
  getWorkflowWebhookEndpointsFn,
  getWorkflowNodeStatsFn,
  getWorkflowAnalyticsFn,
  retryExecutionFn,
  cancelExecutionFn,
  listApprovedHsmTemplatesFn,
  listAutomationSecretsFn,
  renameWorkflowFn,
} from "@/lib/automations/functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage, pickText } from "@/lib/i18n/context";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { toast } from "sonner";
import {
  ArrowLeft,
  Save,
  Rocket,
  Layers,
  History,
  X,
  Loader2,
  Plus,
  Check,
  Copy,
  KeyRound,
  Flame,
  Smartphone,
  Settings,
  Edit,
  AlertTriangle,
  Undo2,
  Redo2,
  LayoutGrid,
  RefreshCw,
  MoreHorizontal,
} from "lucide-react";

export const Route = createFileRoute("/app/automacoes/$workflowId")({
  component: AutomacaoCanvasPage,
});

function AutomacaoCanvasPage() {
  return (
    <ReactFlowProvider>
      <AutomacaoCanvasInner />
    </ReactFlowProvider>
  );
}

function AutomacaoCanvasInner() {
  const { currency, tr, language } = useLanguage();
  const autoLang: AutomationLang = language === "pt" ? "pt" : language === "en" ? "en" : "es";
  const { screenToFlowPosition, setCenter } = useReactFlow();
  const { workflowId } = Route.useParams();
  const getWorkflow = useServerFn(getWorkflowFn);
  const saveDraft = useServerFn(saveWorkflowDraftFn);
  const publishWf = useServerFn(publishWorkflowFn);
  const duplicateWf = useServerFn(duplicateWorkflowFn);
  const listExecutions = useServerFn(listExecutionsFn);
  const getExecutionDetail = useServerFn(getExecutionDetailFn);
  const getAuxData = useServerFn(getAvailableChannelsAndConnectionsFn);
  const getNodeStats = useServerFn(getWorkflowNodeStatsFn);
  const retryExec = useServerFn(retryExecutionFn);
  const cancelExec = useServerFn(cancelExecutionFn);
  const renameWf = useServerFn(renameWorkflowFn);
  const navigate = useNavigate();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();

  const [lastKnownUpdatedAt, setLastKnownUpdatedAt] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [versionsDialogOpen, setVersionsDialogOpen] = useState(false);

  const [nodeStats, setNodeStats] = useState<Record<string, { succeeded: number; waiting: number; failed: number }>>({});
  const [loadingStats, setLoadingStats] = useState(false);
  const [history, setHistory] = useState<Array<{ nodes: Node[]; edges: Edge[] }>>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  const [simVisitedNodes, setSimVisitedNodes] = useState<Set<string>>(new Set());
  const [simVisitedEdges, setSimVisitedEdges] = useState<Set<string>>(new Set());

  const [workflow, setWorkflow] = useState<any>(null);
  const [versionNumber, setVersionNumber] = useState(1);
  const [activeVersionNumber, setActiveVersionNumber] = useState<number | null>(null);
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [activeTab, setActiveTab] = useState<"canvas" | "history">("canvas");

  const [workflowSettings, setWorkflowSettings] = useState<{
    reentry: "allow" | "deny_while_active" | "replace_active";
    maxRuntimeSeconds: number;
    maxSteps: number;
    ui_mode: "quick_rule" | "canvas";
    stopOnContactReply: boolean;
    stopOnStageIds: string[];
    timezone: string;
    cooldownMinutes: number;
  }>({
    reentry: "deny_while_active",
    maxRuntimeSeconds: 604800,
    maxSteps: 100,
    ui_mode: "canvas",
    stopOnContactReply: false,
    stopOnStageIds: [],
    timezone: "America/Sao_Paulo",
    cooldownMinutes: 0,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [auxData, setAuxData] = useState<{
    instances: any[];
    stages: any[];
    pipelines: any[];
    owners?: any[];
    departments?: any[];
    products?: any[];
    quickReplies?: any[];
  }>({
    instances: [],
    stages: [],
    pipelines: [],
    owners: [],
    departments: [],
    products: [],
    quickReplies: [],
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [executions, setExecutions] = useState<any[]>([]);
  // F6: una sola acción (reintentar/cancelar) en curso; el ref bloquea el
  // doble clic en el mismo tick y el estado deshabilita los botones.
  const [execActionId, setExecActionId] = useState<string | null>(null);
  const execActionRef = useRef<string | null>(null);
  const [selectedExecDetail, setSelectedExecDetail] = useState<{ execution?: any; exec?: any; steps: any[] } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [quickPicker, setQuickPicker] = useState<{ sourceId: string; sourcePort: string } | null>(null);
  const getWebhookEndpoints = useServerFn(getWorkflowWebhookEndpointsFn);
  const [webhookEndpoints, setWebhookEndpoints] = useState<any[]>([]);
  const listApprovedHsmTemplates = useServerFn(listApprovedHsmTemplatesFn);
  const [approvedHsmTemplates, setApprovedHsmTemplates] = useState<
    Array<{ id: string; nome: string; idioma: string | null; categoria: string | null; status: string | null }>
  >([]);
  // F3: distinguir "error al cargar" de "no hay plantillas aprobadas".
  const [hsmLoadError, setHsmLoadError] = useState(false);
  const listAutomationSecrets = useServerFn(listAutomationSecretsFn);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [secretsDialogOpen, setSecretsDialogOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const getWorkflowAnalytics = useServerFn(getWorkflowAnalyticsFn);
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30 | 90>(30);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<{ summary: any; nodes: Record<string, any> } | null>(null);

  useEffect(() => {
    if (!heatmapEnabled || !workflowId) return;
    let cancelled = false;
    setAnalyticsLoading(true);
    getWorkflowAnalytics({ data: { workflowId, days: analyticsDays } })
      .then((res) => { if (!cancelled) setAnalyticsData(res); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setAnalyticsLoading(false); });
    return () => { cancelled = true; };
  }, [heatmapEnabled, analyticsDays, workflowId, getWorkflowAnalytics]);
  const [automationSecrets, setAutomationSecrets] = useState<AutomationSecretSummary[]>([]);

  useEffect(() => {
    listAutomationSecrets()
      .then((rows) => setAutomationSecrets(rows || []))
      .catch(() => {});
  }, [listAutomationSecrets]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const updateNodeConfig = useCallback((nodeId: string, key: string, value: unknown) => {
    setIsDirty(true);
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            config: {
              ...((n.data.config as Record<string, any>) || {}),
              [key]: value,
            },
          },
        };
      })
    );
  }, [setNodes]);

  const patchNodeConfig = useCallback((nodeId: string, patch: Record<string, unknown>) => {
    setIsDirty(true);
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            config: {
              ...((n.data.config as Record<string, any>) || {}),
              ...patch,
            },
          },
        };
      })
    );
  }, [setNodes]);

  // P1.9: Conexão rápida com botão '+' abre o seletor modal de tipo de nó em vez de forçar mensagem de texto fixa
  const pushSnapshot = useCallback((newNodes: Node[], newEdges: Edge[]) => {
    setHistory((prev) => {
      const next = prev.slice(0, historyIndex + 1);
      next.push({ nodes: newNodes, edges: newEdges });
      if (next.length > 25) next.shift();
      return next;
    });
    setHistoryIndex((prev) => Math.min(prev + 1, 24));
  }, [historyIndex]);

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      const target = history[historyIndex - 1];
      setNodes(target.nodes);
      setEdges(target.edges);
      setHistoryIndex(historyIndex - 1);
      setIsDirty(true);
      toast.info(tr("Deshecho", "Desfeito", "Undone"));
    }
  }, [history, historyIndex, setNodes, setEdges, tr]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const target = history[historyIndex + 1];
      setNodes(target.nodes);
      setEdges(target.edges);
      setHistoryIndex(historyIndex + 1);
      setIsDirty(true);
      toast.info(tr("Rehecho", "Refeito", "Redone"));
    }
  }, [history, historyIndex, setNodes, setEdges, tr]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleAutoLayout = useCallback(() => {
    const layouted = computeAutoLayout(nodes, edges);
    setNodes(layouted);
    setIsDirty(true);
    pushSnapshot(layouted, edges);
    toast.success(tr("¡Nodos organizados automáticamente!", "Nós organizados em ordem topológica!", "Nodes auto-arranged!"));
  }, [nodes, edges, pushSnapshot, setNodes, tr]);

  const loadNodeStats = useCallback(async () => {
    if (!workflowId) return;
    setLoadingStats(true);
    try {
      const statsRes = await getNodeStats({ data: { workflowId, days: 30 } });
      const resolvedStats = (statsRes as any)?.nodeStats ?? statsRes;
      if (resolvedStats && typeof resolvedStats === "object" && !Array.isArray(resolvedStats)) {
        setNodeStats(resolvedStats);
      }
    } catch {
      // Ignora error de estadísticas
    } finally {
      setLoadingStats(false);
    }
  }, [workflowId, getNodeStats]);

  const handleRetryExecution = async (executionId: string) => {
    if (execActionRef.current) return;
    execActionRef.current = executionId;
    setExecActionId(executionId);
    try {
      await retryExec({ data: { executionId } });
      toast.success(tr("Ejecución reencolada para reintento.", "Execução reenfileirada para reprocessamento.", "Execution queued for retry."));
      await loadExecutions();
      if (selectedExecDetail) {
        viewExecutionTrace(executionId);
      }
    } catch (err: any) {
      toast.error(err?.message || tr("Error al reintentar ejecución", "Erro ao reprocessar execução", "Failed to retry execution"));
    } finally {
      execActionRef.current = null;
      setExecActionId(null);
    }
  };

  const handleCancelExecution = async (executionId: string) => {
    if (execActionRef.current) return;
    execActionRef.current = executionId;
    setExecActionId(executionId);
    try {
      await cancelExec({ data: { executionId } });
      toast.success(tr("Ejecución cancelada con éxito.", "Execução cancelada com sucesso.", "Execution cancelled."));
      await loadExecutions();
      if (selectedExecDetail) {
        viewExecutionTrace(executionId);
      }
    } catch (err: any) {
      toast.error(err?.message || tr("Error al cancelar ejecución", "Erro ao cancelar execução", "Failed to cancel execution"));
    } finally {
      execActionRef.current = null;
      setExecActionId(null);
    }
  };

  // Sin dependencia en [nodes]: evita re-render de todos los nodos en cada píxel de drag
  const handleAddNextNode = useCallback((sourceId: string, sourcePort: string) => {
    setQuickPicker({ sourceId, sourcePort });
  }, []);

  const handlePortRemoved = useCallback(
    (nodeId: string, portId: string) => {
      setEdges((eds) => eds.filter((e) => !(e.source === nodeId && (e.sourceHandle || "next") === portId)));
    },
    [setEdges]
  );

  const handleAddSpecificNode = useCallback(
    (sourceId: string, sourcePort: string, rawTypeKey: string) => {
      const sourceNode = nodes.find((n) => n.id === sourceId);
      if (!sourceNode) return;

      const typeKey =
        rawTypeKey === "flow.condition"
          ? "condition.if_else"
          : rawTypeKey === "crm.move_card_stage"
            ? "crm.move_card_to_stage"
            : rawTypeKey;

      const newId = `node_${crypto.randomUUID().slice(0, 8)}`;
      const newPos = {
        x: sourceNode.position.x + (sourcePort === "false" || sourcePort === "timeout" ? 180 : 0),
        y: sourceNode.position.y + 210,
      };

      const nodeType = resolveReactFlowNodeType(typeKey);
      const nodeName = getLocalizedNodeLabel(typeKey, autoLang);
      const initialConfig = getDefaultNodeConfig(typeKey, autoLang);
      if (typeKey === "meta.capi_event" && !initialConfig.currency) {
        initialConfig.currency = currency || "USD";
      }

      const newNode: Node = {
        id: newId,
        type: nodeType,
        position: newPos,
        data: {
          id: newId,
          type: typeKey,
          version: 1,
          name: nodeName,
          config: initialConfig,
        },
      };

      const newEdge: Edge = {
        id: `edge_${sourceId}_${sourcePort}_to_${newId}`,
        source: sourceId,
        sourceHandle: sourcePort,
        target: newId,
        targetHandle: "input",
        markerEnd: { type: MarkerType.ArrowClosed },
        animated: true,
      };

      const existingEdge = edges.find(
        (e) => e.source === sourceId && (e.sourceHandle || "next") === sourcePort
      );

      const hasOutputPort =
        nodeType !== "endNode" &&
        typeKey !== "messaging.route_to_human" &&
        typeKey !== "telegram.route_to_human";
      let chainedEdge: Edge | null = null;

      if (existingEdge && hasOutputPort) {
        const outHandle =
          nodeType === "conditionNode"
            ? "true"
            : nodeType === "routerNode"
              ? (initialConfig.branches?.[0]?.id || "branch_1")
              : nodeType === "splitNode"
                ? (initialConfig.variants?.[0]?.id || "variant_a")
                : nodeType === "businessHoursNode"
                  ? (initialConfig.mode === "wait_until_open" ? "next" : "open")
                  : nodeType === "aiClassifierNode"
                    ? (initialConfig.intents?.[0]?.id || "intent_1")
                    : typeKey === "messaging.wait_for_reply"
                      ? "reply"
                      : typeKey === "messaging.send_interactive"
                        ? (initialConfig.options?.[0]?.id || "opt_1")
                        : typeKey === "messaging.collect_input"
                          ? "valid"
                          : "next";

        chainedEdge = {
          id: `edge_${newId}_${outHandle}_to_${existingEdge.target}`,
          source: newId,
          sourceHandle: outHandle,
          target: existingEdge.target,
          targetHandle: existingEdge.targetHandle || "input",
          markerEnd: { type: MarkerType.ArrowClosed },
          animated: true,
        };
      }

      const filteredEdges = edges.filter(
        (e) => !(e.source === sourceId && (e.sourceHandle || "next") === sourcePort)
      );
      const nextEdges = [...filteredEdges, newEdge];
      if (chainedEdge) nextEdges.push(chainedEdge);
      const nextNodes = [...nodes, newNode];

      setEdges(nextEdges);
      setNodes(nextNodes);
      setSelectedNodeId(newId);
      setIsDirty(true);
      setQuickPicker(null);
      pushSnapshot(nextNodes, nextEdges);

      if (existingEdge && !hasOutputPort) {
        toast.info(tr("Nodo terminal agregado; la conexión anterior fue desvinculada.", "Nó terminal adicionado; conexão anterior desvinculada.", "Terminal node added; previous connection removed."));
      } else if (existingEdge && chainedEdge) {
        toast.success(tr(`Paso "${nodeName}" insertado entre los nodos existentes.`, `Passo "${nodeName}" inserido entre os passos existentes!`, `Step "${nodeName}" inserted between existing nodes.`));
      } else {
        toast.success(tr(`Paso "${nodeName}" agregado y conectado.`, `Passo "${nodeName}" adicionado e conectado!`, `Step "${nodeName}" added and connected.`));
      }
    },
    [nodes, edges, autoLang, currency, setNodes, setEdges, pushSnapshot, tr]
  );

  // Validación en vivo del grafo (firma estructural sin coordenadas x/y para no recalcular en cada frame al arrastrar)
  const validationStructureKey = useMemo(
    () =>
      JSON.stringify({
        n: nodes.map((n) => [n.id, n.data?.type, n.data?.name, n.data?.config]),
        e: edges.map((e) => [e.id, e.source, e.sourceHandle || "next", e.target]),
      }),
    [nodes, edges]
  );

  const validationReport = useMemo(
    () => validateCanvasWorkflow(nodes, edges, autoLang),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [validationStructureKey, autoLang]
  );

  const nodeNameMap = useMemo(() => {
    const map: Record<string, { name: string; type: string }> = {};
    for (const n of nodes) {
      map[n.id] = {
        name: String(n.data?.name || n.data?.type || n.id),
        type: String(n.data?.type || ""),
      };
    }
    return map;
  }, [nodes]);

  const decoratedNodes = useMemo(() => {
    return nodes.map((n) => {
      const heatmap = heatmapEnabled ? (analyticsData?.nodes?.[n.id] || null) : null;
      const heatClass = heatmap
        ? heatmap.heatLevel === "critical"
          ? "!ring-2 !ring-rose-500/70 !rounded-2xl"
          : heatmap.heatLevel === "warning"
            ? "!ring-2 !ring-amber-500/60 !rounded-2xl"
            : "!ring-2 !ring-emerald-500/50 !rounded-2xl"
        : "";
      const simClass = simVisitedNodes.has(n.id)
        ? "!ring-4 !ring-amber-500 !ring-offset-2 !rounded-2xl transition-all"
        : heatClass;
      return {
        ...n,
        className: simClass || undefined,
        data: {
          ...n.data,
          onAddNext: handleAddNextNode,
          stats: nodeStats[n.id] || null,
          heatmap,
          validationErrors: validationReport.nodeErrors[n.id],
        },
      };
    });
  }, [nodes, handleAddNextNode, nodeStats, simVisitedNodes, heatmapEnabled, analyticsData, validationReport.nodeErrors]);

  const decoratedEdges = useMemo(() => {
    return edges.map((e) => ({
      ...e,
      animated: simVisitedEdges.has(e.id) ? true : e.animated,
      style: simVisitedEdges.has(e.id)
        ? { stroke: "#f59e0b", strokeWidth: 3.5 }
        : e.style,
    }));
  }, [edges, simVisitedEdges]);

  // Carga inicial del flujo
  async function loadData() {
    if (!workflowId) return;
    setLoading(true);
    try {
      const [resWfRaw, resAux, resEndpoints, resHsm] = await Promise.all([
        getWorkflow({ data: { workflowId } }),
        getAuxData(),
        getWebhookEndpoints({ data: { workflowId } }).catch(() => []),
        listApprovedHsmTemplates().catch(() => null),
      ]);
      setHsmLoadError(resHsm === null);
      setApprovedHsmTemplates(Array.isArray(resHsm) ? resHsm : []);

      const resWf = resWfRaw as any;
      setWorkflow(resWf.workflow);
      setLastKnownUpdatedAt(resWf.workflow?.updated_at ?? null);
      setDraftName(resWf.workflow?.name || "");
      setVersionNumber(resWf.versionNumber);
      setActiveVersionNumber(resWf.activeVersionNumber || null);
      setHasUnpublishedChanges(resWf.hasUnpublishedChanges);
      setAuxData(resAux as any);
      setWebhookEndpoints((resEndpoints as any[]) || []);
      setIsDirty(false);

      if (resWf.graph?.settings) {
        setWorkflowSettings((prev) => ({
          ...prev,
          ...resWf.graph.settings,
        }));
      }

      const flowNodes: Node[] = (resWf.graph?.nodes || []).map((n: any) => ({
        id: n.id,
        type: resolveReactFlowNodeType(String(n.type || "")),
        position: n.position || { x: 250, y: 100 },
        data: {
          ...n,
          name: n.name || n.type,
        },
      }));

      const flowEdges: Edge[] = (resWf.graph?.edges || []).map((e: any) => ({
        id: e.id,
        source: e.source,
        sourceHandle: e.sourcePort || "next",
        target: e.target,
        targetHandle: e.targetPort || "input",
        markerEnd: { type: MarkerType.ArrowClosed },
        animated: true,
      }));

      setNodes(flowNodes);
      setEdges(flowEdges);
      setHistory([{ nodes: flowNodes, edges: flowEdges }]);
      setHistoryIndex(0);
      loadNodeStats();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar datos del editor", "Erro ao carregar dados do canvas", "Failed to load canvas data"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [workflowId]);

  // F2: avisar antes de cerrar/recargar con cambios sin guardar.
  // Solo cubre salida del navegador; la navegación SPA se cubre en el
  // botón atrás (confirmación) y el resto de rutas queda fuera.
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // A03: Validação de conexões estritas no motor sequencial v1
  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      if (!connection.source || !connection.target) return false;
      if (connection.source === connection.target) return false;

      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);
      if (!sourceNode || !targetNode) return false;

      // Triggers não podem receber conexões de entrada
      if (targetNode.type === "triggerNode") return false;

      // Nodos terminais não podem ter conexões de saída
      if (
        sourceNode.type === "endNode" ||
        sourceNode.data?.type === "messaging.route_to_human" ||
        sourceNode.data?.type === "telegram.route_to_human"
      ) {
        return false;
      }

      // P1: Permite que onConnect substitua a conexão daquela porta para o novo destino.
      // Bloqueia apenas conexões idênticas duplicadas (mesmo source, porta e target).
      const port = connection.sourceHandle || "next";
      const isDuplicate = edges.some(
        (e) =>
          e.source === connection.source &&
          (e.sourceHandle || "next") === port &&
          e.target === connection.target
      );
      if (isDuplicate) {
        return false;
      }

      return true;
    },
    [nodes, edges]
  );

  const onConnect = useCallback(
    (params: Connection) => {
      const port = params.sourceHandle || "next";
      const existingIndex = edges.findIndex(
        (e) => e.source === params.source && (e.sourceHandle || "next") === port
      );

      setIsDirty(true);

      // Se já existia aresta daquela porta, substitui a anterior
      if (existingIndex >= 0) {
        const filtered = edges.filter((_, idx) => idx !== existingIndex);
        const nextEdges = addEdge(
          { ...params, markerEnd: { type: MarkerType.ArrowClosed }, animated: true },
          filtered
        );
        setEdges(nextEdges);
        pushSnapshot(nodes, nextEdges);
        toast.info(tr("Conexión anterior reemplazada.", "Conexão anterior substituída.", "Previous connection replaced."));
      } else {
        const nextEdges = addEdge(
          { ...params, markerEnd: { type: MarkerType.ArrowClosed }, animated: true },
          edges
        );
        setEdges(nextEdges);
        pushSnapshot(nodes, nextEdges);
      }
    },
    [nodes, edges, setEdges, pushSnapshot]
  );

  const onNodeClick = useCallback((_: any, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  // Agregar nuevo nodo desde la paleta lateral (fuente única: node-catalog.ts)
  function addNodeFromPalette(type: string, label: string, customPos?: { x: number; y: number }) {
    const id = `node_${crypto.randomUUID().slice(0, 8)}`;
    const nType = resolveReactFlowNodeType(type);
    const initialConfig = getDefaultNodeConfig(type, autoLang);
    if (type === "meta.capi_event" && !initialConfig.currency) {
      initialConfig.currency = currency || "USD";
    }

    const maxY = nodes.length > 0 ? Math.max(...nodes.map((n) => n.position.y)) : 50;
    const posX = nodes.length > 0 ? nodes[0].position.x : 250;

    const newNode: Node = {
      id,
      type: nType,
      position: customPos ?? { x: posX, y: maxY + 210 },
      data: {
        id,
        type,
        version: 1,
        name: label || getLocalizedNodeLabel(type, autoLang),
        config: initialConfig,
      },
    };

    const nextNodes = [...nodes, newNode];
    setNodes(nextNodes);
    setSelectedNodeId(newNode.id);
    setIsDirty(true);
    pushSnapshot(nextNodes, edges);
    if (!customPos) {
      setCenter(newNode.position.x + 140, newNode.position.y + 80, { zoom: 0.9, duration: 350 });
    }
    toast.success(tr(`Nodo "${newNode.data.name}" agregado al canvas`, `Nó "${newNode.data.name}" adicionado ao canvas`, `Node "${newNode.data.name}" added to canvas`));
  }

  function handlePaletteDragStart(e: React.DragEvent, type: string, label: string) {
    e.dataTransfer.setData("application/capiversa-node", JSON.stringify({ type, label }));
    e.dataTransfer.effectAllowed = "move";
  }

  // Empacotar grafo atual preservando nome e propriedades
  function buildCurrentGraph() {
    return {
      schemaVersion: 1,
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.data.type as string,
        version: (n.data.version as number) || 1,
        name: (n.data.name as string) || n.data.type,
        position: n.position,
        config: (n.data.config as Record<string, any>) || {},
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        sourcePort: e.sourceHandle || "next",
        target: e.target,
        targetPort: e.targetHandle || "input",
      })),
      settings: {
        ...workflowSettings,
        ui_mode: "canvas" as const,
      },
    };
  }

  async function handleCommitRename() {
    const clean = draftName.trim();
    const currentName = String(workflow?.name || "").trim();
    if (!clean || clean === currentName) {
      setDraftName(currentName);
      setEditingName(false);
      return;
    }
    setRenaming(true);
    try {
      const res = await renameWf({ data: { workflowId, name: clean } });
      setWorkflow((prev: any) => (prev ? { ...prev, name: res.name, updated_at: res.updatedAt } : prev));
      setLastKnownUpdatedAt(res.updatedAt ?? null);
      setDraftName(res.name);
      setEditingName(false);
      toast.success(
        tr("Nombre del flujo actualizado.", "Nome do fluxo atualizado.", "Workflow name updated."),
      );
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr("Error al renombrar flujo.", "Erro ao renomear fluxo.", "Failed to rename workflow."),
      );
    } finally {
      setRenaming(false);
    }
  }

  async function handleSaveDraft() {
    setSaving(true);
    try {
      const graph = buildCurrentGraph();
      const res = await saveDraft({
        data: {
          workflowId,
          graph,
          name: (draftName.trim() || workflow?.name || undefined) as string | undefined,
          switchUiModeToCanvas: true,
          expectedUpdatedAt: lastKnownUpdatedAt,
        },
      });
      toast.success(tr(`Borrador guardado con éxito (v${res.versionNumber})`, `Rascunho salvo com sucesso (v${res.versionNumber})`, `Draft saved (v${res.versionNumber})`));
      setVersionNumber(res.versionNumber);
      setHasUnpublishedChanges(true);
      setIsDirty(false);
      if ((res as any).updatedAt) {
        setLastKnownUpdatedAt((res as any).updatedAt);
      }
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg.includes("CONFLICT_STALE_WORKFLOW")) {
        toast.error(
          tr(
            "Este flujo fue modificado en otra pestaña o por otro usuario. Recarga la página antes de guardar para no sobrescribir cambios.",
            "Este fluxo foi modificado em outra aba ou por outro usuário. Recarregue a página antes de salvar para não sobrescrever alterações.",
            "This workflow was modified in another tab or by another user. Reload the page before saving to avoid overwriting changes.",
          ),
          { duration: 9000 },
        );
      } else {
        toast.error(msg || tr("Error al guardar borrador", "Erro ao salvar rascunho", "Failed to save draft"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    try {
      const graph = buildCurrentGraph();
      const res = await publishWf({
        data: {
          workflowId,
          graph,
          name: (draftName.trim() || workflow?.name || undefined) as string | undefined,
          expectedUpdatedAt: lastKnownUpdatedAt,
        },
      });
      toast.success(tr(`¡Flujo publicado! Versión ${res.versionNumber} activa en producción.`, `Fluxo publicado! Versão ${res.versionNumber} ativa em produção.`, `Workflow published! Version ${res.versionNumber} is now live.`));
      setVersionNumber(res.versionNumber);
      setActiveVersionNumber(res.versionNumber);
      setHasUnpublishedChanges(false);
      setIsDirty(false);
      setPublishConfirmOpen(false);
      if ((res as any).updatedAt) {
        setLastKnownUpdatedAt((res as any).updatedAt);
      }
      setWorkflow((prev: any) => ({ ...prev, status: "published", updated_at: (res as any).updatedAt || prev?.updated_at }));
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg.includes("CONFLICT_STALE_WORKFLOW")) {
        toast.error(
          tr(
            "Este flujo fue modificado en otra pestaña o por otro usuario. Recarga la página antes de publicar para no sobrescribir cambios.",
            "Este fluxo foi modificado em outra aba ou por outro usuário. Recarregue a página antes de publicar para não sobrescrever alterações.",
            "This workflow was modified in another tab or by another user. Reload the page before publishing to avoid overwriting changes.",
          ),
          { duration: 9000 },
        );
      } else {
        toast.error(msg || tr("Error al publicar flujo", "Erro ao publicar fluxo", "Failed to publish workflow"));
      }
    } finally {
      setPublishing(false);
    }
  }

  async function loadExecutions() {
    try {
      const list = await listExecutions({ data: { workflowId, limit: 40 } });
      setExecutions(list || []);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar ejecuciones", "Erro ao carregar execuções", "Failed to load executions"));
    }
  }

  async function viewExecutionTrace(execId: string) {
    setLoadingDetail(true);
    try {
      const detail = await getExecutionDetail({ data: { executionId: execId } });
      setSelectedExecDetail(detail as any);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar detalles de la ejecución", "Erro ao carregar detalhes da execução", "Failed to load execution details"));
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleDuplicate() {
    setDuplicating(true);
    try {
      const res = await duplicateWf({ data: { workflowId } });
      toast.success(tr("¡Flujo duplicado con éxito!", "Fluxo duplicado com sucesso!", "Workflow duplicated!"));
      navigate({
        to: "/app/automacoes/$workflowId",
        params: { workflowId: res.workflowId },
      });
    } catch (e: any) {
      toast.error(e?.message || tr("Error al duplicar flujo", "Erro ao duplicar fluxo", "Failed to duplicate workflow"));
    } finally {
      setDuplicating(false);
    }
  }

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-background">
      {/* Top Bar de 3 zonas sin recorte a 1280px */}
      <div className="h-14 border-b bg-card/85 backdrop-blur px-3 sm:px-4 flex items-center justify-between gap-2 z-10 shrink-0">
        {/* Zona izquierda: Volver + Título + Estado */}
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/app/automacoes"
            onClick={(e) => {
              if (!isDirty) return;
              e.preventDefault();
              void confirmDialog({
                title: tr("Cambios sin guardar", "Alterações não salvas", "Unsaved changes"),
                description: tr(
                  "Tienes cambios sin guardar. ¿Salir del editor y perderlos?",
                  "Você tem alterações não salvas. Sair do editor e perdê-las?",
                  "You have unsaved changes. Leave the editor and lose them?",
                ),
                confirmLabel: tr("Salir sin guardar", "Sair sem salvar", "Leave without saving"),
                destructive: true,
              }).then((ok) => {
                if (ok) navigate({ to: "/app/automacoes" });
              });
            }}
            className="p-2 hover:bg-muted rounded-xl transition-colors text-muted-foreground hover:text-foreground shrink-0"
          >
            <ArrowLeft className="size-4" />
          </Link>

          <div className="flex items-center gap-1.5 min-w-0">
            {editingName ? (
              <div className="flex items-center gap-1">
                <Input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  disabled={renaming}
                  autoFocus
                  maxLength={120}
                  className="h-7 w-48 sm:w-56 text-sm font-semibold px-2"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCommitRename();
                    } else if (e.key === "Escape") {
                      setDraftName(workflow?.name || "");
                      setEditingName(false);
                    }
                  }}
                  onBlur={() => {
                    void handleCommitRename();
                  }}
                />
                {renaming && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(workflow?.name || "");
                  setEditingName(true);
                }}
                title={tr("Haz clic para renombrar", "Clique para renomear", "Click to rename")}
                className="group/title inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-muted transition-colors min-w-0 max-w-[200px] lg:max-w-[260px]"
              >
                <h2 className="font-semibold text-sm truncate">{workflow?.name || tr("Editor de Flujo", "Editor de Fluxo", "Workflow Editor")}</h2>
                <Edit className="size-3 text-muted-foreground opacity-60 group-hover/title:opacity-100 shrink-0" />
              </button>
            )}

            {workflow?.status === "published" ? (
              hasUnpublishedChanges ? (
                <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-300 gap-1 font-medium shrink-0 hidden md:inline-flex">
                  <span className="size-1.5 rounded-full bg-amber-500 inline-block animate-pulse" />
                  v{activeVersionNumber} · {tr("Cambios sin publicar", "Não publicado", "Unpublished")}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-300 gap-1 font-medium shrink-0 hidden md:inline-flex">
                  <Check className="size-3" />
                  {tr("Publicado", "Publicado", "Live")} v{activeVersionNumber}
                </Badge>
              )
            ) : workflow?.status === "paused" ? (
              <Badge variant="outline" className="text-[10px] bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-300 shrink-0 hidden md:inline-flex">
                {tr("Pausado", "Pausado", "Paused")} v{activeVersionNumber || versionNumber}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] bg-muted text-muted-foreground border shrink-0 hidden md:inline-flex">
                {tr("Borrador", "Rascunho", "Draft")} v{versionNumber}
              </Badge>
            )}

            {isDirty && (
              <span
                title={tr("Tienes cambios sin guardar", "Você tem alterações não salvas", "Unsaved changes")}
                className="size-2 rounded-full bg-amber-500 shrink-0"
              />
            )}
          </div>
        </div>

        {/* Zona central: Tabs Canvas / Historial */}
        <div className="flex items-center shrink-0">
          <Tabs
            value={activeTab}
            onValueChange={(v: any) => {
              setActiveTab(v);
              if (v === "history") loadExecutions();
            }}
          >
            <TabsList className="h-8">
              <TabsTrigger value="canvas" className="text-xs gap-1.5 px-2.5 h-7">
                <Layers className="size-3.5" /> {tr("Canvas", "Canvas", "Canvas")}
              </TabsTrigger>
              <TabsTrigger value="history" className="text-xs gap-1.5 px-2.5 h-7">
                <History className="size-3.5" /> {tr("Historial", "Histórico", "History")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Zona derecha: Herramientas compactas + Acciones principales + Menú ⋯ */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden xl:flex items-center gap-0.5 border-r pr-1.5 mr-0.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="h-8 w-8 p-0"
              title={tr("Deshacer (Ctrl+Z)", "Desfazer (Ctrl+Z)", "Undo (Ctrl+Z)")}
            >
              <Undo2 className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRedo}
              disabled={historyIndex >= history.length - 1}
              className="h-8 w-8 p-0"
              title={tr("Rehacer (Ctrl+Y)", "Refazer (Ctrl+Y)", "Redo (Ctrl+Y)")}
            >
              <Redo2 className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleAutoLayout}
              className="h-8 w-8 p-0"
              title={tr("Organizar nodos automáticamente", "Organizar nós automaticamente", "Auto-arrange nodes")}
            >
              <LayoutGrid className="size-3.5" />
            </Button>
            <Button
              variant={heatmapEnabled ? "default" : "ghost"}
              size="sm"
              onClick={() => setHeatmapEnabled((v) => !v)}
              className="h-8 w-8 p-0"
              title={pickText(language, "Mapa de calor", "Mapa de calor", "Heatmap")}
            >
              <Flame className="size-3.5" />
            </Button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setPreviewOpen(true)}
            className="h-8 gap-1.5 text-xs"
            title={tr("Simulador y Vista Previa", "Simulador e Prévia", "Simulator & Preview")}
          >
            <Smartphone className="size-3.5 text-amber-600" />
            <span className="hidden sm:inline">{tr("Simular", "Simular", "Simulate")}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleSaveDraft}
            disabled={saving || publishing}
            className="h-8 gap-1.5 text-xs"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span className="hidden sm:inline">{tr("Guardar", "Salvar", "Save")}</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setPublishConfirmOpen(true)}
            disabled={saving || publishing}
            className="h-8 bg-[var(--brand)] hover:bg-[var(--brand)]/90 text-white gap-1.5 text-xs shadow-sm relative"
          >
            {publishing ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
            <span>{tr("Publicar", "Publicar", "Publish")}</span>
            {!validationReport.valid && (
              <span className="size-2 rounded-full bg-rose-300 border border-white" />
            )}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 text-xs">
              <DropdownMenuItem onClick={() => setSettingsOpen(true)} className="gap-2">
                <Settings className="size-3.5" />
                {tr("Configuración del flujo", "Configurações do fluxo", "Workflow settings")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setVersionsDialogOpen(true)} className="gap-2">
                <History className="size-3.5" />
                {tr("Versiones y Rollback", "Versões e Rollback", "Versions & Rollback")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSecretsDialogOpen(true)} className="gap-2">
                <KeyRound className="size-3.5" />
                {tr("Secretos y API Keys", "Segredos e API Keys", "Secrets & API Keys")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleAutoLayout} className="gap-2 xl:hidden">
                <LayoutGrid className="size-3.5" />
                {tr("Organizar nodos", "Organizar nós", "Auto-arrange nodes")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setHeatmapEnabled((v) => !v)} className="gap-2 xl:hidden">
                <Flame className="size-3.5" />
                {tr("Mapa de calor", "Mapa de calor", "Heatmap")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={loadNodeStats} disabled={loadingStats} className="gap-2">
                <RefreshCw className={`size-3.5 ${loadingStats ? "animate-spin" : ""}`} />
                {tr("Actualizar métricas", "Atualizar métricas", "Refresh metrics")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDuplicate} disabled={duplicating || saving || publishing} className="gap-2">
                <Copy className="size-3.5" />
                {tr("Duplicar flujo", "Duplicar fluxo", "Duplicate workflow")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Main Area */}
      {activeTab === "canvas" ? (
        <div className="flex-1 flex overflow-hidden relative">
          <AutomationPalette
            lang={autoLang}
            onAddNode={(type, label) => addNodeFromPalette(type, label)}
            collapsed={paletteCollapsed}
            onToggleCollapse={() => setPaletteCollapsed((v) => !v)}
          />

          <main className="flex-1 h-full w-full bg-slate-50 dark:bg-slate-950 relative">
            {loading ? (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="size-8 animate-spin text-[var(--brand)]" />
              </div>
            ) : (
              <ReactFlow
                nodes={decoratedNodes}
                edges={decoratedEdges}
                nodeTypes={WORKFLOW_NODE_TYPES}
                edgeTypes={edgeTypes}
                defaultEdgeOptions={{
                  type: "deletable",
                  animated: true,
                  markerEnd: { type: MarkerType.ArrowClosed },
                }}
                connectionRadius={32}
                snapToGrid
                snapGrid={[16, 16]}
                deleteKeyCode={["Delete", "Backspace"]}
                edgesReconnectable
                onReconnect={(oldEdge, newConnection) => {
                  if (!isValidConnection(newConnection)) return;
                  const nextEdges = reconnectEdge(oldEdge, newConnection, edges);
                  setEdges(nextEdges);
                  setIsDirty(true);
                  pushSnapshot(nodes, nextEdges);
                }}
                onNodeDragStop={() => {
                  pushSnapshot(nodes, edges);
                }}
                onNodesDelete={(deletedNodes) => {
                  const deletedIds = new Set(deletedNodes.map((n) => n.id));
                  const nextNodes = nodes.filter((n) => !deletedIds.has(n.id));
                  const nextEdges = edges.filter(
                    (e) => !deletedIds.has(e.source) && !deletedIds.has(e.target)
                  );
                  pushSnapshot(nextNodes, nextEdges);
                }}
                onEdgesDelete={(deletedEdges) => {
                  const deletedIds = new Set(deletedEdges.map((e) => e.id));
                  const nextEdges = edges.filter((e) => !deletedIds.has(e.id));
                  pushSnapshot(nodes, nextEdges);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const raw = e.dataTransfer.getData("application/capiversa-node");
                  if (!raw) return;
                  try {
                    const parsed = JSON.parse(raw);
                    if (parsed?.type && parsed?.label) {
                      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
                      addNodeFromPalette(parsed.type, parsed.label, pos);
                    }
                  } catch {
                    // ignore invalid payload
                  }
                }}
                onNodesChange={(changes) => {
                  if (changes.some((c) => c.type === "remove" || c.type === "add" || (c.type === "position" && c.dragging === false))) {
                    setIsDirty(true);
                  }
                  onNodesChange(changes);
                }}
                onEdgesChange={(changes) => {
                  const removedIds = changes
                    .filter((c): c is { id: string; type: "remove" } => c.type === "remove")
                    .map((c) => c.id);
                  if (removedIds.length > 0 || changes.some((c) => c.type === "add")) {
                    setIsDirty(true);
                  }
                  onEdgesChange(changes);
                  if (removedIds.length > 0) {
                    const removedSet = new Set(removedIds);
                    pushSnapshot(nodes, edges.filter((e) => !removedSet.has(e.id)));
                  }
                }}
                onConnect={onConnect}
                isValidConnection={isValidConnection}
                onNodeClick={onNodeClick}
                fitView
              >
                <Background gap={16} size={1} />
                <Controls />
                <MiniMap
                  className="bg-card border rounded-xl overflow-hidden shadow-sm"
                  nodeColor={(n) => {
                    if (n.type === "triggerNode") return "#6366f1";
                    if (n.type === "actionNode") return "#10b981";
                    if (n.type === "conditionNode") return "#f59e0b";
                    if (n.type === "waitNode") return "#0ea5e9";
                    return "#64748b";
                  }}
                />
              </ReactFlow>
            )}
            {heatmapEnabled && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[92%]">
                <WorkflowAnalyticsBar
                  days={analyticsDays}
                  onChangeDays={setAnalyticsDays}
                  loading={analyticsLoading}
                  summary={analyticsData?.summary || null}
                />
              </div>
            )}
          </main>

          {/* Inspector lateral derecho */}
          {selectedNode && (
            <aside className="w-80 md:w-96 border-l bg-card flex flex-col shrink-0 overflow-y-auto z-20 shadow-lg animate-in slide-in-from-right duration-200">
              <div className="p-4 border-b flex items-center justify-between bg-muted/20">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-xs truncate max-w-[200px]">
                    {(selectedNode.data.name as string) || tr("Configurar Nodo", "Configurar Nó", "Configure Node")}
                  </span>
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {getLocalizedNodeLabel(String(selectedNode.data.type || ""), autoLang)}
                  </Badge>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-foreground shrink-0"
                  onClick={() => setSelectedNodeId(null)}
                >
                  <X className="size-4" />
                </Button>
              </div>

              <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
                {validationReport.nodeErrors[selectedNode.id]?.length ? (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-300/70 text-rose-700 dark:text-rose-300 space-y-1">
                    <p className="font-semibold text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      {tr("Pendiente antes de publicar:", "Pendência antes de publicar:", "Required before publishing:")}
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {validationReport.nodeErrors[selectedNode.id].map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* 1. Nombre del nodo */}
                <div className="space-y-1.5">
                  <Label>{tr("Nombre del Paso", "Rótulo / Nome do Passo", "Step Name")}</Label>
                  <Input
                    value={(selectedNode.data.name as string) || ""}
                    onChange={(e) => {
                      const newName = e.target.value;
                      setIsDirty(true);
                      setNodes((nds) =>
                        nds.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, data: { ...n.data, name: newName } }
                            : n
                        )
                      );
                    }}
                  />
                </div>

                {/* 2. Inspectores extendidos */}
                {EXTENDED_INSPECTOR_TYPES.has(selectedNode.data.type as string) && (
                  <ExtendedNodeInspectors
                    node={{
                      id: selectedNode.id,
                      data: {
                        type: selectedNode.data.type as string,
                        config: (selectedNode.data.config as Record<string, any>) || {},
                      },
                    }}
                    lang={autoLang}
                    updateNodeConfig={(nodeId, patch) => {
                      Object.entries(patch).forEach(([k, v]) => updateNodeConfig(nodeId, k, v));
                    }}
                    onPortRemoved={handlePortRemoved}
                    webhookEndpoints={webhookEndpoints}
                    secrets={automationSecrets}
                    onOpenSecrets={() => setSecretsDialogOpen(true)}
                    stages={auxData.stages}
                    departments={auxData.departments || []}
                  />
                )}

                {!EXTENDED_INSPECTOR_TYPES.has(selectedNode.data.type as string) && (
                  <CoreNodeInspectors
                    node={{
                      id: selectedNode.id,
                      data: {
                        type: selectedNode.data.type as string,
                        config: (selectedNode.data.config as Record<string, any>) || {},
                      },
                    }}
                    auxData={auxData}
                    approvedHsmTemplates={approvedHsmTemplates}
                    hsmLoadError={hsmLoadError}
                    onHsmReloaded={(tpls, failed) => {
                      setApprovedHsmTemplates(tpls);
                      setHsmLoadError(failed);
                    }}
                    updateNodeConfig={updateNodeConfig}
                    patchNodeConfig={patchNodeConfig}
                    onPortRemoved={handlePortRemoved}
                  />
                )}

                <div className="pt-4 border-t flex justify-between gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      const nextNodes = nodes.filter((n) => n.id !== selectedNode.id);
                      const nextEdges = edges.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id);
                      setNodes(nextNodes);
                      setEdges(nextEdges);
                      setSelectedNodeId(null);
                      setIsDirty(true);
                      pushSnapshot(nextNodes, nextEdges);
                      toast.success(tr("Nodo eliminado del canvas", "Nó removido do canvas", "Node removed from canvas"));
                    }}
                    className="text-xs"
                  >
                    {tr("Eliminar Nodo", "Excluir Nó", "Delete Node")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setSelectedNodeId(null)}
                    className="text-xs"
                  >
                    {tr("Listo", "Concluir", "Done")}
                  </Button>
                </div>
              </div>
            </aside>
          )}
        </div>
      ) : (
        <ExecutionHistoryTab
          executions={executions}
          nodeNameMap={nodeNameMap}
          execActionId={execActionId}
          selectedExecDetail={selectedExecDetail}
          loadingDetail={loadingDetail}
          onRefresh={loadExecutions}
          onViewTrace={viewExecutionTrace}
          onCloseDetail={() => setSelectedExecDetail(null)}
          onRetry={handleRetryExecution}
          onCancel={handleCancelExecution}
        />
      )}

      {/* Modal Selector de Próximo Paso (alimentado desde node-catalog.ts) */}
      <Dialog open={Boolean(quickPicker)} onOpenChange={(o) => !o && setQuickPicker(null)}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <Plus className="size-5 text-primary" />
              <span>{tr("Elige el Siguiente Paso del Flujo", "Escolha o Próximo Passo do Fluxo", "Choose Next Workflow Step")}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            {(
              [
                { group: "actions_messaging", title: tr("Mensajes y Atención", "Mensagens e Atendimento", "Messaging & Support") },
                { group: "logic_control", title: tr("Lógica y Control", "Lógica e Controle", "Logic & Control") },
                { group: "actions_crm", title: tr("Acciones de CRM y Leads", "Ações de CRM e Leads", "CRM & Lead Actions") },
                { group: "actions_ai_integrations", title: tr("IA, Meta e Integraciones", "IA, Meta e Integrações", "AI, Meta & Integrations") },
              ] as const
            ).map((section) => {
              const items = AUTOMATION_NODE_CATALOG.filter((item) => item.group === section.group);
              return (
                <div key={section.group}>
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wider">
                    {section.title}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() =>
                          quickPicker && handleAddSpecificNode(quickPicker.sourceId, quickPicker.sourcePort, item.type)
                        }
                        className="p-2.5 text-left border rounded-xl hover:border-primary hover:bg-primary/5 transition-colors flex flex-col gap-0.5"
                      >
                        <span className="font-semibold text-xs text-foreground">
                          {item.label[autoLang] || item.label.es}
                        </span>
                        <span className="text-[11px] text-muted-foreground line-clamp-2">
                          {item.description[autoLang] || item.description.es}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Configuración del Flujo */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <Settings className="size-4 text-primary" />
              <span>{tr("Configuración General del Flujo", "Configurações Gerais do Fluxo", "Workflow Settings")}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-2 text-xs">
            <div className="space-y-1.5">
              <Label>{tr("Política de Reentrada", "Política de Reentrada", "Re-entry Policy")}</Label>
              <Select
                value={workflowSettings.reentry}
                onValueChange={(val: any) => {
                  setIsDirty(true);
                  setWorkflowSettings((prev) => ({ ...prev, reentry: val }));
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="deny_while_active">
                    {tr("No reiniciar si ya está activo (Recomendado)", "Negar nova execução se já estiver ativo (Padrão)", "Deny while active (Default)")}
                  </SelectItem>
                  <SelectItem value="replace_active">
                    {tr("Cancelar ejecución activa y reiniciar con el nuevo evento", "Cancelar execução ativa e reiniciar com o novo evento", "Cancel active run and restart")}
                  </SelectItem>
                  <SelectItem value="allow">
                    {tr("Permitir ejecuciones simultáneas", "Permitir execuções concorrentes simultâneas", "Allow concurrent runs")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tr("Tiempo Máximo (horas)", "Tempo Máximo de Execução (horas)", "Max Runtime (hours)")}</Label>
                <Input
                  type="number"
                  min={1}
                  max={720}
                  value={Math.round(workflowSettings.maxRuntimeSeconds / 3600)}
                  onChange={(e) => {
                    setIsDirty(true);
                    setWorkflowSettings((prev) => ({
                      ...prev,
                      maxRuntimeSeconds: Math.max(60, Number(e.target.value) * 3600),
                    }));
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{tr("Límite Máximo de Pasos", "Limite Máximo de Passos", "Max Steps")}</Label>
                <Input
                  type="number"
                  min={10}
                  max={500}
                  value={workflowSettings.maxSteps}
                  onChange={(e) => {
                    setIsDirty(true);
                    setWorkflowSettings((prev) => ({
                      ...prev,
                      maxSteps: Math.min(500, Math.max(1, Number(e.target.value))),
                    }));
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>{tr("Cooldown por contacto (minutos)", "Cooldown por contato (minutos)", "Per-contact cooldown (minutes)")}</Label>
              <Input
                type="number"
                min={0}
                max={43200}
                value={workflowSettings.cooldownMinutes || 0}
                onChange={(e) => {
                  setIsDirty(true);
                  setWorkflowSettings((prev) => ({
                    ...prev,
                    cooldownMinutes: Math.min(43200, Math.max(0, Math.floor(Number(e.target.value) || 0))),
                  }));
                }}
              />
              <p className="text-[10px] text-muted-foreground">
                {tr(
                  "0 = sin enfriamiento. Evita que el mismo contacto vuelva a disparar este flujo antes de que pase ese tiempo (ej. 1440 = 24h).",
                  "0 = sem cooldown. Evita que o mesmo contato dispare este fluxo novamente antes desse tempo (ex: 1440 = 24h).",
                  "0 = no cooldown. Prevents the same contact from re-triggering this workflow until the window elapses (e.g. 1440 = 24h)."
                )}
              </p>
            </div>

            <div className="pt-2 border-t space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <Label className="text-xs">{tr("Detener al responder el cliente", "Parar ao responder (Stop on reply)", "Stop on contact reply")}</Label>
                  <p className="text-[10px] text-muted-foreground">
                    {tr(
                      "Finaliza el flujo con éxito si el cliente responde durante una espera programada.",
                      "Encerra automaticamente o fluxo com sucesso se o contato responder durante uma espera.",
                      "Completes the workflow if the contact replies during a scheduled wait."
                    )}
                  </p>
                </div>
                <Switch
                  checked={workflowSettings.stopOnContactReply}
                  onCheckedChange={(checked) => {
                    setIsDirty(true);
                    setWorkflowSettings((prev) => ({ ...prev, stopOnContactReply: checked }));
                  }}
                />
              </div>

              <div className="space-y-1.5 pt-1">
                <Label className="text-xs">{tr("Detener al alcanzar Etapas", "Parar ao alcançar Etapas", "Stop on Stages")}</Label>
                <p className="text-[10px] text-muted-foreground">
                  {tr(
                    "Si el lead pasa a alguna de estas etapas, el flujo se detiene inmediatamente.",
                    "Se o lead for movido para uma dessas etapas, o fluxo é encerrado imediatamente.",
                    "If the lead moves to any of these stages, the workflow stops immediately."
                  )}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1 max-h-36 overflow-y-auto">
                  {(auxData.stages || []).map((stage: any) => {
                    const isChecked = workflowSettings.stopOnStageIds.includes(stage.id);
                    return (
                      <label key={stage.id} className="flex items-center gap-2 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          className="rounded border-gray-300 text-primary"
                          checked={isChecked}
                          onChange={(e) => {
                            setIsDirty(true);
                            setWorkflowSettings((prev) => ({
                              ...prev,
                              stopOnStageIds: e.target.checked
                                ? [...prev.stopOnStageIds, stage.id]
                                : prev.stopOnStageIds.filter((s) => s !== stage.id),
                            }));
                          }}
                        />
                        <span className="truncate">{stage.nome}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t flex justify-end">
              <Button size="sm" onClick={() => setSettingsOpen(false)}>
                {tr("Listo", "Concluído", "Done")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Resumen, validación pre-publicación y confirmación antes de publicar */}
      <AlertDialog
        open={publishConfirmOpen}
        onOpenChange={(open) => {
          if (!publishing) setPublishConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Rocket className="size-4 text-[var(--brand)]" />
              {tr(
                "Confirmar publicación del flujo",
                "Confirmar publicação do fluxo",
                "Confirm workflow publication",
              )}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-1 text-xs text-muted-foreground">
                {!validationReport.valid ? (
                  <div className="rounded-xl border border-rose-300 bg-rose-500/10 p-3 space-y-2 text-rose-800 dark:text-rose-200">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="size-4 shrink-0" />
                      {tr(
                        "Corrige estos problemas antes de publicar:",
                        "Corrija estes problemas antes de publicar:",
                        "Fix these issues before publishing:"
                      )}
                    </p>
                    <ul className="space-y-1">
                      {validationReport.globalErrors.map((err, i) => (
                        <li key={`g-${i}`} className="text-[11px]">• {err}</li>
                      ))}
                      {Object.entries(validationReport.nodeErrors).map(([nId, errs]) => (
                        <li key={nId} className="text-[11px] flex items-start justify-between gap-2">
                          <span>
                            • <strong>{nodeNameMap[nId]?.name || nId}:</strong> {errs.join(" · ")}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPublishConfirmOpen(false);
                              setSelectedNodeId(nId);
                              const target = nodes.find((n) => n.id === nId);
                              if (target) setCenter(target.position.x + 140, target.position.y + 80, { zoom: 0.95, duration: 300 });
                            }}
                            className="underline font-semibold shrink-0"
                          >
                            {tr("Ir al nodo", "Ir ao nó", "Go to node")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p>
                    {tr(
                      "Al publicar, este flujo quedará activo inmediatamente para los contactos reales que cumplan el disparador.",
                      "Ao publicar, este fluxo ficará ativo imediatamente para contatos reais que acionarem o gatilho.",
                      "Once published, this workflow becomes active immediately for real contacts matching the trigger.",
                    )}
                  </p>
                )}

                <div className="rounded-xl border bg-muted/30 p-3 space-y-2 text-foreground">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{tr("Flujo", "Fluxo", "Workflow")}</span>
                    <span className="font-semibold truncate max-w-[220px]">{workflow?.name || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{tr("Estructura", "Estrutura", "Structure")}</span>
                    <span className="font-medium">
                      {nodes.length} {tr("nodos", "nós", "nodes")} · {edges.length} {tr("conexiones", "conexões", "edges")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t">
                    <span className="text-muted-foreground">
                      {tr("Detener al responder el cliente", "Parar se o cliente responder", "Stop on contact reply")}
                    </span>
                    {workflowSettings.stopOnContactReply ? (
                      <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-300">
                        {tr("Activo", "Ativo", "Enabled")}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 border-amber-300">
                        {tr("Desactivado", "Desativado", "Disabled")}
                      </Badge>
                    )}
                  </div>
                </div>

                {validationReport.valid && !workflowSettings.stopOnContactReply && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200">
                    <span>
                      {tr(
                        "El flujo continuará aunque el cliente responda en el chat.",
                        "O fluxo continuará mesmo se o cliente responder no chat.",
                        "The workflow will continue even if the contact replies.",
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs font-semibold text-amber-900 dark:text-amber-200 underline shrink-0"
                      onClick={() => {
                        setPublishConfirmOpen(false);
                        setSettingsOpen(true);
                      }}
                    >
                      {tr("Configurar", "Configurar", "Configure")}
                    </Button>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={publishing}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={publishing || !validationReport.valid}
              onClick={(e) => {
                e.preventDefault();
                void handlePublish();
              }}
              className="bg-[var(--brand)] hover:bg-[var(--brand)]/90 text-white"
            >
              {publishing ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Rocket className="size-4 mr-2" />}
              {tr("Publicar ahora", "Publicar agora", "Publish now")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AutomationSecretsDialog
        open={secretsDialogOpen}
        onOpenChange={setSecretsDialogOpen}
        lang={autoLang}
        onSecretsChanged={setAutomationSecrets}
      />

      <WorkflowVersionsDialog
        open={versionsDialogOpen}
        onOpenChange={setVersionsDialogOpen}
        workflowId={workflowId}
        onRestored={loadData}
      />

      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2 text-sm">
              <Smartphone className="size-4 text-primary" />
              {tr("Vista previa y Simulador", "Prévia e Simulador", "Preview & Simulator")}
            </SheetTitle>
          </SheetHeader>
          <PhonePreviewSimulator
            workflowId={workflowId}
            graph={buildCurrentGraph()}
            lang={autoLang}
            availableInstances={auxData.instances}
            onVisitedNodesChange={(ids) => setSimVisitedNodes(new Set(ids))}
            onVisitedEdgesChange={(ids) => setSimVisitedEdges(new Set(ids))}
          />
        </SheetContent>
      </Sheet>
      {ConfirmModal}
    </div>
  );
}
