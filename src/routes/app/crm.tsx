import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HelpTip } from "@/components/help-tip";
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, useDroppable, useDraggable, useSensor, useSensors,
  closestCorners, defaultDropAnimationSideEffects,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { supabase } from "@/integrations/supabase/client";
import { subscribeCompanyTable } from "@/lib/company-realtime-hub";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { toast } from "sonner";
import {
  Plus, MoreHorizontal, Sparkles, Pencil, Trash2, Palette, Zap, Clock, ChevronDown, Lock,
  Users, Loader2, Wand2, Search, SlidersHorizontal, RefreshCw, User as UserIcon,
  TrendingUp, MessageSquare, ArrowRightLeft, Columns3, Calendar, Bot, Star, Coins, CalendarPlus, UserPlus, Eye, EyeOff, Forward,
  Upload, X, FileText, Image as ImageIcon, Video, Mic, Target, Pause
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { generateAutomacaoMessage } from "@/lib/automacao-ai.functions";
import { registerSale } from "@/lib/comercial.functions";
import { listProdutos } from "@/lib/produtos.functions";
import { listServicos } from "@/lib/servicos.functions";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { brand } from "@/config/brand";
import { type LeadCard, type Stage, type Member } from "@/components/crm/lead-drawer";
import { CANAL_LABEL, CANAL_COLOR, CANAIS_MANUAIS, type CanalEntrada } from "@/lib/tracking-utils";
import { useFeatureEnabled } from "@/hooks/use-feature-flags";
import { resolveStageAiMeta, packStageAiMeta, DEFAULT_CRM_MASTER_PROMPT } from "@/lib/crm-stage-meta";
import { applyStageMovement, syncPendingLeadsAnalysis, getBackgroundReanalysisStatusFn, pauseBackgroundReanalysisFn } from "@/lib/crm-lead-analyzer.functions";
import { fetchKanbanBoard, fetchKanbanStageMore, type StageStatRow, type KanbanDateField } from "@/lib/crm-kanban.functions";

const LeadDrawer = lazy(() =>
  import("@/components/crm/lead-drawer").then((m) => ({ default: m.LeadDrawer })),
);
const QuickScheduleDialog = lazy(() =>
  import("@/components/agenda/quick-schedule-dialog").then((m) => ({ default: m.QuickScheduleDialog })),
);
const EncaminharDialog = lazy(() =>
  import("@/components/chat/encaminhar-dialog").then((m) => ({ default: m.EncaminharDialog })),
);
const CrmCopilotSheet = lazy(() =>
  import("@/components/crm/crm-copilot-sheet").then((m) => ({ default: m.CrmCopilotSheet })),
);
const CrmBulkAnalyzerDialog = lazy(() =>
  import("@/components/crm/crm-bulk-analyzer-dialog").then((m) => ({ default: m.CrmBulkAnalyzerDialog })),
);
import { useLanguage, translateDefaultStageName, translateDefaultPipelineName } from "@/lib/i18n/context";
import { hasPermission } from "@/lib/permissions";


import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/crm")({
  beforeLoad: ({ context }) => requirePermission(context, "crm.view"),
  head: () => ({ meta: [{ title: `${brand.name} — CRM Kanban` }] }),
  component: KanbanPage,
});

import { Column, KCard, CardBody } from "@/components/crm/crm-kanban-column";
import {
  type Pipeline,
  type KanbanStage,
  type KanbanCard,
  type AgentOpt,
  type DistQueue,
  type DatePreset,
} from "@/components/crm/crm-kanban-types";

const AutomacaoDialog = lazy(() =>
  import("@/components/crm/crm-stage-automation-dialog").then((m) => ({ default: m.AutomacaoDialog })),
);
const LimparColunaDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.LimparColunaDialog })),
);
const RotaRetornoDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.RotaRetornoDialog })),
);
const StageDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.StageDialog })),
);
const AddFromWhatsappDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.AddFromWhatsappDialog })),
);
const ManualLeadDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.ManualLeadDialog })),
);
const PipelineDialog = lazy(() =>
  import("@/components/crm/crm-kanban-dialogs").then((m) => ({ default: m.PipelineDialog })),
);

function parseLocalDayInput(value: string, endOfDay: boolean): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Converts a Kanban date preset or custom YYYY-MM-DD pair into local-day ISO bounds. */
function resolveKanbanDateBounds(preset: DatePreset, customFrom: string, customTo: string): { dateFromIso: string | null; dateToIso: string | null } {
  if (preset === "all") return { dateFromIso: null, dateToIso: null };
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (preset === "today") {
    return { dateFromIso: startOfDay(now).toISOString(), dateToIso: endOfDay(now).toISOString() };
  }
  if (preset === "yesterday") {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return { dateFromIso: startOfDay(y).toISOString(), dateToIso: endOfDay(y).toISOString() };
  }
  if (preset === "7d") {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { dateFromIso: startOfDay(from).toISOString(), dateToIso: endOfDay(now).toISOString() };
  }
  if (preset === "30d") {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    return { dateFromIso: startOfDay(from).toISOString(), dateToIso: endOfDay(now).toISOString() };
  }
  if (preset === "month") {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { dateFromIso: startOfDay(first).toISOString(), dateToIso: endOfDay(now).toISOString() };
  }
  const fromDt = parseLocalDayInput(customFrom, false);
  const toDt = parseLocalDayInput(customTo, true);
  if (fromDt && toDt && fromDt.getTime() > toDt.getTime()) {
    return {
      dateFromIso: startOfDay(toDt).toISOString(),
      dateToIso: endOfDay(fromDt).toISOString(),
    };
  }
  return {
    dateFromIso: fromDt ? fromDt.toISOString() : null,
    dateToIso: toDt ? toDt.toISOString() : null,
  };
}

function getCardDateRaw(card: KanbanCard, field: KanbanDateField): string | null {
  const c = card as any;
  if (field === "entrou_stage_em") return c.entrou_stage_em ?? null;
  if (field === "primeiro_contato_em") return c.primeiro_contato_em ?? c.entrou_stage_em ?? null;
  return c.ultima_em ?? null;
}


// Cache em memória entre navegações: evita tela vazia ao voltar ao CRM.
let crmCache: {
  cid: string;
  pipelineId: string | null;
  pipelines: any[]; stages: any[]; cards: any[];
  stageStats: Record<string, StageStatRow>;
  allStageCounts: Record<string, number>;
  pauses: Record<string, boolean>;
  members: any[]; agents: any[]; queues: any[];
} | null = null;

registerTenantCacheReset(() => {
  crmCache = null;
});

function KanbanPage() {
  const { t, tr, localeCode, translateDefaultStageName, translateDefaultPipelineName, formatDate, formatTime, formatCurrency } = useLanguage();
  const ctx = Route.useRouteContext();
  const companyId = ctx.company?.id ?? "";
  const userId = ctx.user.id;
  const role = (ctx as any).membership?.role as string | undefined;
  const canViewAllLeads =
    role === "owner" || role === "admin" || Boolean((ctx as any).isSuperAdmin) || hasPermission(ctx.permissions, "crm.view_all");
  const canFilterByOwner = canViewAllLeads;
  const canGerenciarEtapas =
    role === "owner" || role === "admin" || Boolean((ctx as any).isSuperAdmin) || hasPermission(ctx.permissions, "crm.edit_stages");
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [activePipelineId, setActivePipelineId] = useState<string | null>(null);
  const [allStages, setAllStages] = useState<KanbanStage[]>([]);
  const [allCards, setAllCards] = useState<KanbanCard[]>([]);
  const [stageStats, setStageStats] = useState<Record<string, StageStatRow>>({});
  const [allStageCounts, setAllStageCounts] = useState<Record<string, number>>({});
  const [loadingMoreStage, setLoadingMoreStage] = useState<Record<string, boolean>>({});
  const [members, setMembers] = useState<Member[]>([]);
  const [agents, setAgents] = useState<AgentOpt[]>([]);
  const [queues, setQueues] = useState<DistQueue[]>([]);
  const [pauses, setPauses] = useState<Record<string, boolean>>({});
  // Funis liberados para o usuário (vazio = todos) e setores dele
  const [myPipelineIds, setMyPipelineIds] = useState<string[]>([]);
  const [myDeptIds, setMyDeptIds] = useState<string[]>([]);
  const [myDeptNames, setMyDeptNames] = useState<string[]>([]);

  const [ownerFilter, setOwnerFilter] = useState<string>("all");
  const [canalFilter, setCanalFilter] = useState<string>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateField, setDateField] = useState<KanbanDateField>("ultima_em");
  const [customDateFrom, setCustomDateFrom] = useState<string>("");
  const [customDateTo, setCustomDateTo] = useState<string>("");
  const { dateFromIso, dateToIso } = useMemo(
    () => resolveKanbanDateBounds(datePreset, customDateFrom, customDateTo),
    [datePreset, customDateFrom, customDateTo],
  );
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<LeadCard | null>(null);
  const [newStageOpen, setNewStageOpen] = useState(false);
  const [editingStage, setEditingStage] = useState<Stage | null>(null);
  const [adding, setAdding] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [crmCopilotOpen, setCrmCopilotOpen] = useState(false);
  const [initialLoading, setInitialLoading] = useState(!crmCache || crmCache.cid !== companyId);
  const [stageToDelete, setStageToDelete] = useState<KanbanStage | null>(null);
  const [pipelineToDelete, setPipelineToDelete] = useState<Pipeline | null>(null);
  const [crmCopilotPrompt, setCrmCopilotPrompt] = useState<string | null>(null);
  const [automacaoStage, setAutomacaoStage] = useState<KanbanStage | null>(null);
  const [limparStage, setLimparStage] = useState<KanbanStage | null>(null);
  const [retornoStage, setRetornoStage] = useState<KanbanStage | null>(null);
  const [pipelineDialog, setPipelineDialog] = useState<{ mode: "new" } | { mode: "edit"; pipeline: Pipeline } | null>(null);
  const [pendingSale, setPendingSale] = useState<{ cardId: string; stageId: string; cardNome: string | null; ownerId: string | null } | null>(null);
  const [pendingLoss, setPendingLoss] = useState<{ cardId: string; stageId: string; cardNome: string | null; ownerId: string | null; currentValue: number | null } | null>(null);
  const [saleValor, setSaleValor] = useState("");
  const [saleDescricao, setSaleDescricao] = useState("");
  const [saleOwnerId, setSaleOwnerId] = useState<string>("");
  const [saleCanal, setSaleCanal] = useState<string>("manual");
  const [saleMetodo, setSaleMetodo] = useState<string>("Pix");
  const [saleItemTipo, setSaleItemTipo] = useState<"produto" | "servico">("produto");
  const [saleSelectedItemId, setSaleSelectedItemId] = useState<string>("");
  const [saleAvailableItems, setSaleAvailableItems] = useState<any[]>([]);
  const [saleSaving, setSaleSaving] = useState(false);
  const [bulkAnalyzerOpen, setBulkAnalyzerOpen] = useState(false);
  const [bulkStage, setBulkStage] = useState<{ id: string; nome: string } | null>(null);
  const [lossValor, setLossValor] = useState("");
  const [lossMotivo, setLossMotivo] = useState("");
  const [lossAgendarRetorno, setLossAgendarRetorno] = useState(false);
  const [lossReturnDate, setLossReturnDate] = useState("");
  const [lossReturnStage, setLossReturnStage] = useState("");
  const [lossRetornoStage, setLossRetornoStage] = useState("");
  const [lossSaving, setLossSaving] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const registerSaleFn = useServerFn(registerSale);
  const moveStageServerFn = useServerFn(applyStageMovement);
  const syncPendingAnalysisFn = useServerFn(syncPendingLeadsAnalysis);
  const getWorkerStatusFn = useServerFn(getBackgroundReanalysisStatusFn);
  const pauseWorkerFn = useServerFn(pauseBackgroundReanalysisFn);
  const fetchKanbanBoardFn = useServerFn(fetchKanbanBoard);
  const fetchKanbanStageMoreFn = useServerFn(fetchKanbanStageMore);
  const [serverWorkerStatus, setServerWorkerStatus] = useState<any>(null);
  const listProdutosFn = useServerFn(listProdutos);
  const listServicosFn = useServerFn(listServicos);
  const autoAuditedCidRef = useRef<string>("");
  const initialMountLoadedRef = useRef<boolean>(false);
  const loadSeqRef = useRef<number>(0);

  async function loadAll(
    cid: string,
    skipOrOpts: boolean | { skipAutoAudit?: boolean; includeMeta?: boolean; pipelineId?: string | null } = false,
  ) {
    const opts =
      typeof skipOrOpts === "boolean"
        ? { skipAutoAudit: skipOrOpts, includeMeta: true }
        : skipOrOpts;
    const skipAutoAudit = Boolean(opts.skipAutoAudit);
    const includeMeta = opts.includeMeta !== false;
    const targetPipelineId = opts.pipelineId !== undefined ? opts.pipelineId : activePipelineId;
    const seq = ++loadSeqRef.current;

    try {
      const res: any = await fetchKanbanBoardFn({
        data: {
          pipelineId: targetPipelineId,
          ownerFilter,
          canalFilter,
          showArchived,
          search: debouncedSearch,
          dateField,
          dateFrom: dateFromIso,
          dateTo: dateToIso,
          includeMeta,
          stageLimits: visibleByStage,
          defaultLimit: VISIBLE_PER_COL,
        },
      });
      if (seq !== loadSeqRef.current) return;

      const resolvedPid = res.resolvedPipelineId ?? targetPipelineId ?? null;
      if (includeMeta) {
        if (Array.isArray(res.myPipelineIds)) setMyPipelineIds(res.myPipelineIds);
        if (Array.isArray(res.myDeptIds)) setMyDeptIds(res.myDeptIds);
        if (Array.isArray(res.myDeptNames)) setMyDeptNames(res.myDeptNames);
        if (Array.isArray(res.pipelines)) setPipelines(res.pipelines as Pipeline[]);
        if (Array.isArray(res.stages)) setAllStages(res.stages as KanbanStage[]);
        if (Array.isArray(res.members)) setMembers(res.members as Member[]);
        if (Array.isArray(res.agents)) setAgents(res.agents as AgentOpt[]);
        if (Array.isArray(res.queues)) setQueues(res.queues as DistQueue[]);
        if (resolvedPid && resolvedPid !== activePipelineId) {
          setActivePipelineId(resolvedPid);
        }
      }

      const nextCards = (res.cards ?? []) as KanbanCard[];
      const nextStageStats = (res.stageStats ?? {}) as Record<string, StageStatRow>;
      const nextAllStageCounts = (res.allStageCounts ?? {}) as Record<string, number>;
      const nextPauses = (res.pauses ?? {}) as Record<string, boolean>;

      setAllCards(nextCards);
      setStageStats(nextStageStats);
      setAllStageCounts(nextAllStageCounts);
      setPauses(nextPauses);

      crmCache = {
        cid,
        pipelineId: resolvedPid,
        pipelines: includeMeta && res.pipelines ? res.pipelines : (crmCache?.cid === cid ? crmCache.pipelines : pipelines),
        stages: includeMeta && res.stages ? res.stages : (crmCache?.cid === cid ? crmCache.stages : allStages),
        cards: nextCards,
        stageStats: nextStageStats,
        allStageCounts: nextAllStageCounts,
        pauses: nextPauses,
        members: includeMeta && res.members ? res.members : (crmCache?.cid === cid ? crmCache.members : members),
        agents: includeMeta && res.agents ? res.agents : (crmCache?.cid === cid ? crmCache.agents : agents),
        queues: includeMeta && res.queues ? res.queues : (crmCache?.cid === cid ? crmCache.queues : queues),
      };

      filterKeyRef.current = `${cid}|${resolvedPid ?? ""}|${ownerFilter}|${canalFilter}|${showArchived ? "1" : "0"}|${debouncedSearch}|${dateField}|${dateFromIso ?? ""}|${dateToIso ?? ""}`;
      initialMountLoadedRef.current = true;

      if (!skipAutoAudit && autoAuditedCidRef.current !== cid) {
        autoAuditedCidRef.current = cid;
        void syncPendingAnalysisFn({ data: { limit: 15 } })
          .then((auditRes: any) => {
            if (auditRes?.analyzed > 0) {
              void loadAll(cid, { skipAutoAudit: true, includeMeta: false, pipelineId: resolvedPid });
            }
          })
          .catch(() => null);
      }
    } finally {
      setInitialLoading(false);
    }
  }

  // Monitoreo del Worker Autónomo en Servidor
  useEffect(() => {
    if (!companyId) return;
    let timer: any = null;
    let isMounted = true;

    const checkWorkerStatus = async () => {
      try {
        const s = await getWorkerStatusFn();
        if (!isMounted) return;
        setServerWorkerStatus(s);
        if (s?.status === "running") {
          timer = setTimeout(checkWorkerStatus, 5000);
        } else if (s?.status === "completed" && serverWorkerStatus?.status === "running") {
          toast.success("Subtarea en servidor completada exitosamente.");
          void loadAll(companyId, true);
        }
      } catch {}
    };

    void checkWorkerStatus();
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    // Pinta na hora com o que já foi carregado antes (troca de módulo instantânea).
    if (crmCache && crmCache.cid === companyId) {
      setPipelines(crmCache.pipelines);
      setAllStages(crmCache.stages);
      setAllCards(crmCache.cards);
      setStageStats(crmCache.stageStats);
      setAllStageCounts(crmCache.allStageCounts);
      setPauses(crmCache.pauses);
      setMembers(crmCache.members);
      setAgents(crmCache.agents);
      setQueues(crmCache.queues);
      if (crmCache.pipelineId) setActivePipelineId(crmCache.pipelineId);
    }
    void loadAll(companyId, { includeMeta: true });
    let t: any = null;
    const reloadBoard = () => { clearTimeout(t); t = setTimeout(() => void loadAll(companyId, { skipAutoAudit: true, includeMeta: false }), 1200); };
    const reloadMeta = () => { clearTimeout(t); t = setTimeout(() => void loadAll(companyId, { skipAutoAudit: true, includeMeta: true }), 1200); };
    const unsubCards = subscribeCompanyTable(companyId, "crm_cards", (ev) => {
      if (ev.eventType === "UPDATE" && (ev.new as any)?.id) {
        const nextCard = ev.new as any;
        const prevCard = ev.old as any;
        setAllCards((prev) => prev.map((c) => c.id === nextCard.id ? { ...c, ...nextCard } : c));
        if (prevCard?.stage_id && nextCard?.stage_id && prevCard.stage_id !== nextCard.stage_id) {
          const val = Number(nextCard.valor ?? prevCard.valor ?? 0) || 0;
          setStageStats((st) => {
            const copy = { ...st };
            if (copy[prevCard.stage_id]) {
              copy[prevCard.stage_id] = {
                ...copy[prevCard.stage_id],
                count: Math.max(0, copy[prevCard.stage_id].count - 1),
                total_valor: Math.max(0, copy[prevCard.stage_id].total_valor - val),
              };
            }
            if (copy[nextCard.stage_id]) {
              copy[nextCard.stage_id] = {
                ...copy[nextCard.stage_id],
                count: copy[nextCard.stage_id].count + 1,
                total_valor: copy[nextCard.stage_id].total_valor + val,
              };
            }
            return copy;
          });
        }
        if (nextCard.stage_id && !allStagesRef.current.some((s) => s.id === nextCard.stage_id)) {
          reloadMeta();
        }
        return;
      }
      if (ev.eventType === "INSERT" && (ev.new as any)?.id) {
        const nextCard = ev.new as any;
        if (nextCard.tipo_contato === "interno" || !nextCard.stage_id) return;
        setAllCards((prev) => {
          if (prev.some((c) => c.id === nextCard.id)) return prev;
          return [nextCard, ...prev];
        });
        setStageStats((st) => {
          const sid = nextCard.stage_id;
          if (!sid || !st[sid]) return st;
          return {
            ...st,
            [sid]: {
              ...st[sid],
              count: st[sid].count + 1,
              total_valor: st[sid].total_valor + (Number(nextCard.valor) || 0),
            },
          };
        });
        if (nextCard.stage_id && !allStagesRef.current.some((s) => s.id === nextCard.stage_id)) {
          reloadMeta();
        }
        return;
      }
      if (ev.eventType === "DELETE" && (ev.old as any)?.id) {
        const oldId = (ev.old as any).id;
        const oldStage = (ev.old as any).stage_id;
        const oldVal = Number((ev.old as any).valor) || 0;
        setAllCards((prev) => prev.filter((c) => c.id !== oldId));
        setSelected((cur) => (cur?.id === oldId ? null : cur));
        if (oldStage) {
          setStageStats((st) => {
            if (!st[oldStage]) return st;
            return {
              ...st,
              [oldStage]: {
                ...st[oldStage],
                count: Math.max(0, st[oldStage].count - 1),
                total_valor: Math.max(0, st[oldStage].total_valor - oldVal),
              },
            };
          });
        }
        return;
      }
      reloadBoard();
    });
    const unsubStage = subscribeCompanyTable(companyId, "crm_stage", reloadMeta);
    const unsubPause = subscribeCompanyTable(companyId, "contact_pause", (ev) => {
      const row = (ev.new || ev.old) as any;
      if (!row?.numero) return;
      const paused = ev.eventType === "DELETE" ? false : Boolean(row.pausado);
      setPauses((prev) => ({ ...prev, [row.numero]: paused }));
    });
    return () => {
      clearTimeout(t);
      unsubCards();
      unsubStage();
      unsubPause();
    };
  }, [companyId]);

  const filterKeyRef = useRef<string>("");
  useEffect(() => {
    if (!companyId || !initialMountLoadedRef.current) return;
    const key = `${companyId}|${activePipelineId ?? ""}|${ownerFilter}|${canalFilter}|${showArchived ? "1" : "0"}|${debouncedSearch}|${dateField}|${dateFromIso ?? ""}|${dateToIso ?? ""}`;
    if (!filterKeyRef.current) {
      filterKeyRef.current = key;
      return;
    }
    if (filterKeyRef.current === key) return;
    filterKeyRef.current = key;
    setVisibleByStage({});
    void loadAll(companyId, { skipAutoAudit: true, includeMeta: false, pipelineId: activePipelineId });
  }, [companyId, activePipelineId, ownerFilter, canalFilter, showArchived, debouncedSearch, dateField, dateFromIso, dateToIso]);


  const activePipeline = useMemo(
    () => pipelines.find((p) => p.id === activePipelineId) ?? null,
    [pipelines, activePipelineId],
  );

  const allStagesRef = useRef(allStages);
  useEffect(() => {
    allStagesRef.current = allStages;
  }, [allStages]);

  const membersById = useMemo(
    () => Object.fromEntries(members.map((m) => [m.user_id, m])),
    [members],
  );

  const VISIBLE_PER_COL = 40;
  const [visibleByStage, setVisibleByStage] = useState<Record<string, number>>({});
  useEffect(() => {
    setVisibleByStage({});
  }, [activePipelineId, search]);

  const handleSelectCard = useCallback((c: LeadCard) => setSelected(c), []);
  const handleMoveCard = useCallback((c: LeadCard) => setMovingCard(c), []);

  const visiblePipelines = useMemo(
    () => pipelines.filter((p) => !(p as any).oculto),
    [pipelines],
  );
  const hiddenPipelines = useMemo(
    () => pipelines.filter((p) => !!(p as any).oculto),
    [pipelines],
  );


  const stages = useMemo(() => (
    activePipelineId
      ? allStages.filter((s) => s.pipeline_id === activePipelineId)
      : allStages
  ), [allStages, activePipelineId]);

  const cards = useMemo(() => {
    let list = allCards;

    if (activePipelineId) {
      const visibleStageIds = new Set(stages.map((s) => s.id));
      list = list.filter((c) => (
        c.pipeline_id === activePipelineId || (!c.pipeline_id && !!c.stage_id && visibleStageIds.has(c.stage_id))
      ));
    }

    // Restrição de visibilidade no Kanban apenas para quem NÃO possui 'crm.view_all':
    const modoOperacional = (ctx.company as any)?.atendimento_operacional === true;
    if (!canViewAllLeads && modoOperacional) {
      // SevyCon: funil inteiro visível; só cards designados ao departamento do atendente, em qualquer etapa.
      list = list.filter((c) => {
        const dep = (c as any).department_id as string | null;
        return !!dep && myDeptIds.includes(dep);
      });
    } else if (!canViewAllLeads) {
      list = list.filter((c) => {
        const ownerId = (c as any).owner_id;
        if (!ownerId || ownerId === userId) return true;
        // Com funis por usuário, o atendente também vê os cards dos setores dele
        const dep = (c as any).department_id as string | null;
        return myPipelineIds.length > 0 && !!dep && myDeptIds.includes(dep);
      });
    }

    if (ownerFilter !== "all") {
      list = ownerFilter === "_none"
        ? list.filter((c) => !(c as any).owner_id)
        : list.filter((c) => (c as any).owner_id === ownerFilter);
    }
    if (canalFilter !== "all") {
      list = canalFilter === "_none"
        ? list.filter((c) => !(c as any).canal_entrada)
        : list.filter((c) => (c as any).canal_entrada === canalFilter);
    }
    // Arquivamento automático da coluna de Perda (o card some do kanban,
    // mas continua no banco, nas conversas, nos contatos e nos relatórios).
    if (!showArchived) {
      const prazoPorEtapa = new Map<string, number>();
      allStages.forEach((s) => {
        const dias = Number((s as any).arquivar_perdidos_dias) || 0;
        if ((s as any).tipo === "perda" && dias > 0) prazoPorEtapa.set(s.id, dias);
      });
      if (prazoPorEtapa.size > 0) {
        const agora = Date.now();
        list = list.filter((c) => {
          const dias = c.stage_id ? prazoPorEtapa.get(c.stage_id) : undefined;
          if (!dias) return true;
          const ref = (c as any).perdido_em ?? (c as any).stage_entrou_em ?? (c as any).entrou_stage_em ?? (c as any).updated_at;
          if (!ref) return true;
          return agora - new Date(ref as string).getTime() < dias * 86400000;
        });
      }
    }

    if (dateFromIso || dateToIso) {
      const fromMs = dateFromIso ? Date.parse(dateFromIso) : null;
      const toMs = dateToIso ? Date.parse(dateToIso) : null;
      list = list.filter((c) => {
        const raw = getCardDateRaw(c, dateField);
        if (!raw) return false;
        const ms = Date.parse(raw);
        if (Number.isNaN(ms)) return false;
        if (fromMs !== null && ms < fromMs) return false;
        if (toMs !== null && ms > toMs) return false;
        return true;
      });
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((c) => {
        const nome = (c.nome || "").toLowerCase();
        const numero = (c.numero || "").toLowerCase();
        const tagsArr = ((c as any).tags as string[] | null) ?? [];
        const tags = tagsArr.join(" ").toLowerCase();
        return nome.includes(q) || numero.includes(q) || tags.includes(q);
      });
    }
    return list;
  }, [allCards, activePipelineId, stages, allStages, showArchived, ownerFilter, canalFilter, dateField, dateFromIso, dateToIso, search, role, userId, ctx, myPipelineIds, myDeptIds, myDeptNames]);


  const byStage = useMemo(() => {
    const m: Record<string, LeadCard[]> = {};
    stages.forEach((s) => (m[s.id] = []));
    cards.forEach((c) => {
      const sid = c.stage_id && m[c.stage_id] ? c.stage_id : null;
      if (sid && m[sid]) (m[sid] ||= []).push(c);
    });
    return m;
  }, [cards, stages]);

  async function moveCard(id: string, stageId: string) {
    const stage = stages.find((s) => s.id === stageId);
    if (!stage) return;
    const card = allCards.find((c) => c.id === id);
    const previousStageId = card?.stage_id;

    // Intercepta drop em "Ganho"
    if (stage.tipo === "ganho" && previousStageId !== stageId) {
      setPendingSale({ cardId: id, stageId, cardNome: card?.nome ?? null, ownerId: (card as any)?.owner_id ?? null });
      setSaleValor(card?.valor ? String(card.valor).replace(".", ",") : "");
      setSaleDescricao(card?.nome ? `Venda: ${card.nome}` : "");
      setSaleOwnerId((card as any)?.owner_id || userId);
      setSaleCanal("manual");
      setSaleMetodo("Pix");
      setSaleItemTipo("produto");
      setSaleSelectedItemId("");
      void loadSaleItems("produto");
      return;
    }

    // Intercepta drop em "Perda"
    if (stage.tipo === "perda" && previousStageId !== stageId) {
      setPendingLoss({ cardId: id, stageId, cardNome: card?.nome ?? null, ownerId: (card as any)?.owner_id ?? null, currentValue: card?.valor ?? 0 });
      setLossValor(card?.valor ? String(card.valor).replace(".", ",") : "");
      setLossMotivo("");
      setLossAgendarRetorno(false);
      setLossRetornoStage(((stage as any).retorno_stage_id as string) || "");
      return;
    }

  const prevCards = allCards;
    const prevStats = stageStats;
    const cardVal = Number((card as any)?.valor ?? 0) || 0;
    const pipelineId = stage.pipeline_id ?? activePipelineId;
    setAllCards((cs) => cs.map((c) => (c.id === id ? { ...c, stage_id: stageId, status: stage.nome, pipeline_id: pipelineId } : c)));
    if (previousStageId && previousStageId !== stageId) {
      setStageStats((st) => {
        const copy = { ...st };
        if (copy[previousStageId]) {
          copy[previousStageId] = {
            ...copy[previousStageId],
            count: Math.max(0, copy[previousStageId].count - 1),
            total_valor: Math.max(0, copy[previousStageId].total_valor - cardVal),
          };
        }
        if (copy[stageId]) {
          copy[stageId] = {
            ...copy[stageId],
            count: copy[stageId].count + 1,
            total_valor: copy[stageId].total_valor + cardVal,
          };
        }
        return copy;
      });
    }
    try {
      const res = await moveStageServerFn({
        data: {
          cardId: id,
          stageId,
          reason: `Movido manualmente en el tablero a "${stage.nome}"`,
        },
      });
      if (res?.ownerId) {
        setAllCards((cs) => cs.map((c) => (c.id === id ? { ...c, owner_id: res.ownerId } : c)));
      }
    } catch (err: any) {
      setAllCards(prevCards);
      setStageStats(prevStats);
      toast.error(err?.message || "No se pudo mover el lead");
    }
  }

  async function loadSaleItems(tipo: "produto" | "servico") {
    try {
      if (tipo === "produto") {
        const p = await listProdutosFn();
        setSaleAvailableItems(p.filter(x => x.ativo).map(x => ({ id: x.id, nome: x.nome, preco: x.preco })));
      } else {
        const s = await listServicosFn();
        setSaleAvailableItems(s.filter((x: any) => x.ativo).map((x: any) => ({ id: x.id, nome: x.nome, preco: (x.valor_cents || 0) / 100 })));
      }
    } catch (e) {
      console.error("Erro ao carregar itens", e);
    }
  }

  async function confirmSale() {
    if (!pendingSale) return;
    const stage = stages.find((s) => s.id === pendingSale.stageId);
    if (!stage) return;
    const valorNum = Number((saleValor || "0").replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(valorNum) || valorNum < 0) return toast.error("Informe um valor válido");
    if (!saleOwnerId) return toast.error("Selecione o vendedor");

    setSaleSaving(true);
    try {
      const card = allCards.find(c => c.id === pendingSale.cardId);
      const item = saleAvailableItems.find(i => i.id === saleSelectedItemId);
      const cents = Math.round(valorNum * 100);

      await registerSaleFn({
        data: {
          contato_nome: card?.nome || card?.numero || "Lead",
          contato_numero: card?.numero || "",
          descricao: saleDescricao.trim() || undefined,
          valor_cents: cents,
          vendido_em: new Date().toISOString(),
          owner_id: saleOwnerId,
          canal: saleCanal,
          metodo_pagamento: saleMetodo,
          item_tipo: saleItemTipo,
          item_id: saleSelectedItemId || undefined,
          item_nome: item?.nome || undefined,
        }
      });

      // Atualizar o card no CRM
      const pipelineId = stage.pipeline_id ?? activePipelineId;
      await supabase
        .from("crm_cards")
        .update({
          stage_id: pendingSale.stageId,
          status: stage.nome,
          pipeline_id: pipelineId,
          valor: valorNum,
          owner_id: saleOwnerId
        })
        .eq("id", pendingSale.cardId);

      await supabase.from("lead_evento").insert({
        company_id: companyId, card_id: pendingSale.cardId, tipo: "venda",
        descricao: `Venta registrada: ${formatCurrency(valorNum)}`,
      });

      // Disparar reglas de etapa en servidor (CAPI Purchase, pipeline destino, etc.)
      try {
        await moveStageServerFn({
          data: {
            cardId: pendingSale.cardId,
            stageId: pendingSale.stageId,
            reason: "Venta registrada",
          },
        });
      } catch (e) {
        console.warn("[confirmSale] moveStageServerFn error:", e);
      }

      // CSAT opcional
      try {
        const { data: comp } = await supabase.from("company").select("csat_auto_ganho,csat_ativo").eq("id", companyId).maybeSingle();
        if (comp?.csat_auto_ganho && comp?.csat_ativo !== false && card?.numero) {
          const { sendCsat } = await import("@/lib/csat.functions");
          await sendCsat({ data: { numero: card.numero, contatoNome: card.nome ?? null } });
        }
      } catch {}

      toast.success(t("sales.sale_registered", undefined, "Venda registrada"));
      setPendingSale(null);
      setSaleValor("");
      setSaleDescricao("");
      setSaleOwnerId("");
      await loadAll(companyId);
    } catch (e: any) {
      toast.error(e?.message ?? t("sales.err_save_sale", undefined, "Erro ao salvar venda"));
    } finally {
      setSaleSaving(false);
    }
  }


  async function confirmLoss() {
    if (!pendingLoss) return;
    const stage = stages.find((s) => s.id === pendingLoss.stageId);
    if (!stage) return;
    const valorNum = Number((lossValor || "0").replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(valorNum) || valorNum < 0) return toast.error("Informe um valor válido");
    
    setLossSaving(true);
    try {
      const pipelineId = stage.pipeline_id ?? activePipelineId;
      const { error } = await supabase
        .from("crm_cards")
        .update({
          stage_id: pendingLoss.stageId,
          status: stage.nome,
          pipeline_id: pipelineId,
          valor: valorNum,
          perdido_em: new Date().toISOString(),
          retorno_stage_id: lossRetornoStage || null,
          regua_status: "pausada",
          updated_at: new Date().toISOString()
        })
        .eq("id", pendingLoss.cardId);
      if (error) throw error;

      await supabase.from("lead_evento").insert({
        company_id: companyId, card_id: pendingLoss.cardId, tipo: "perda",
        descricao: `Negocio perdido: ${formatCurrency(valorNum)} ${lossMotivo ? `- Motivo: ${lossMotivo}` : ""}`,
      });

      if (lossAgendarRetorno && lossReturnDate && lossReturnStage) {
        const agendadoPara = new Date(lossReturnDate).toISOString();
        const card = allCards.find(c => c.id === pendingLoss.cardId);
        await supabase.from("mensagem_agendada").insert({
          company_id: companyId,
          card_id: pendingLoss.cardId,
          created_by: userId,
          tipo: "compromisso",
          status: "pendente",
          agendado_para: agendadoPara,
          mensagem: `Retornar contato com o lead (movido automaticamente para ${stages.find(s => s.id === lossReturnStage)?.nome})`,
          numero: card?.numero || "",
        });

        await supabase.from("lead_evento").insert({
          company_id: companyId, card_id: pendingLoss.cardId, tipo: "agendamento",
          descricao: tr(
            `Seguimiento programado para ${new Date(lossReturnDate).toLocaleString(localeCode)} en la etapa ${stages.find(s => s.id === lossReturnStage)?.nome}`,
            `Retorno agendado para ${new Date(lossReturnDate).toLocaleString(localeCode)} na etapa ${stages.find(s => s.id === lossReturnStage)?.nome}`,
            `Follow-up scheduled for ${new Date(lossReturnDate).toLocaleString(localeCode)} in stage ${stages.find(s => s.id === lossReturnStage)?.nome}`,
          ),
        });
      }

      toast.success(tr("Lead movido a perdido", "Lead movido para perda", "Lead moved to lost"));
      setPendingLoss(null);
      await loadAll(companyId);
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao registrar perda");
    } finally {
      setLossSaving(false);
    }
  }

  async function createStage(nome: string, cor: string, slaHoras?: number | null) {
    if (!activePipelineId) return toast.error("Selecione um funil");
    const ordem = stages.length;
    const { error } = await supabase.from("crm_stage").insert({ company_id: companyId, pipeline_id: activePipelineId, nome, cor, ordem, tipo: "normal", sla_horas: slaHoras ?? null } as any);
    if (error) toast.error(error.message); else toast.success("Etapa criada");
  }

  async function updateStage(id: string, patch: any) {
    const { error } = await supabase.from("crm_stage").update(patch).eq("id", id);
    if (error) toast.error(error.message);
  }
  async function confirmDeleteStage(stage: KanbanStage) {
    if (stages.length <= 1) return toast.error("Debes mantener al menos una etapa en el embudo");
    const first = stages.find((s) => s.id !== stage.id);
    if (!first) return;
    const cardsInThisStage = stageStats[stage.id]?.count ?? allStageCounts[stage.id] ?? allCards.filter((card) => card.stage_id === stage.id).length;
    const { error: moveErr } = await supabase.from("crm_cards").update({
      stage_id: first.id,
      status: first.nome,
      pipeline_id: first.pipeline_id ?? activePipelineId,
    }).eq("stage_id", stage.id);
    if (moveErr) return toast.error(`Error al reasignar tarjetas: ${moveErr.message}`);
    const { error } = await supabase.from("crm_stage").delete().eq("id", stage.id);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(cardsInThisStage > 0
        ? `Etapa eliminada. Se movieron ${cardsInThisStage} tarjeta(s) a "${first.nome}".`
        : "Etapa eliminada correctamente");
      await loadAll(companyId);
    }
  }
  async function deleteStage(id: string) {
    const s = stages.find((x) => x.id === id);
    if (s) setStageToDelete(s);
  }
  async function reorderStages(orderedIds: string[]) {
    const results = await Promise.all(orderedIds.map((sid, i) => supabase.from("crm_stage").update({ ordem: i }).eq("id", sid)));
    const firstErr = results.find((r) => r.error)?.error;
    if (firstErr) {
      toast.error(firstErr.message || "Não foi possível reordenar as etapas.");
      if (companyId) await loadAll(companyId);
    }
  }

  async function setStageTipo(stageId: string, tipo: "normal" | "ganho" | "perda" | "formulario" | "sem-formulario") {
    const stage = stages.find((s) => s.id === stageId);
    if (!stage) return;

    if (tipo === "sem-formulario") {
      const { error } = await supabase.from("crm_stage").update({ entrada_formulario: false } as any).eq("id", stageId);
      if (error) return toast.error(error.message);
      toast.success("Marcação de Formulário removida");
      await loadAll(companyId);
      return;
    }


    // "Formulário" é uma marcação à parte (não altera o tipo ganho/perda).
    if (tipo === "formulario") {
      const conflicts = stages.filter((s) => s.id !== stageId && (s as any).entrada_formulario).map((s) => s.id);
      if (conflicts.length) {
        await supabase.from("crm_stage").update({ entrada_formulario: false } as any).in("id", conflicts);
      }
      const { error } = await supabase.from("crm_stage").update({ entrada_formulario: true } as any).eq("id", stageId);
      if (error) return toast.error(error.message);
      toast.success("Etapa marcada como Formulário — novos leads de formulário entram aqui");
      await loadAll(companyId);
      return;
    }

    // Só pode existir uma "ganho" e uma "perda" por funil — reseta as outras.
    if (tipo === "ganho" || tipo === "perda") {
      const conflicts = stages.filter((s) => s.id !== stageId && (s as any).tipo === tipo).map((s) => s.id);
      if (conflicts.length) {
        await supabase.from("crm_stage").update({ tipo: "normal" }).in("id", conflicts);
      }
    }
    const patch: any = { tipo };
    if (tipo === "normal" && (stage as any).entrada_formulario) patch.entrada_formulario = false;
    const { error } = await supabase.from("crm_stage").update(patch).eq("id", stageId);
    if (error) return toast.error(error.message);
    toast.success(tipo === "ganho" ? "Etapa marcada como Ganho" : tipo === "perda" ? "Etapa marcada como Perda" : "Etapa marcada como Normal");
    await loadAll(companyId);
  }

  async function toggleStageValor(stageId: string, mostrar: boolean) {
    const { error } = await supabase.from("crm_stage").update({ mostrar_valor: mostrar } as any).eq("id", stageId);
    if (error) return toast.error(error.message);
    setAllStages((prev) => prev.map((s) => (s.id === stageId ? { ...s, mostrar_valor: mostrar } : s)));
  }




  async function createPipeline(nome: string, queueId?: string | null, agentId?: string | null, crmMasterPrompt?: string | null) {
    const ordem = pipelines.length;
    const { data, error } = await supabase.from("crm_pipeline")
      .insert({
        company_id: companyId,
        nome,
        tipo: "custom",
        ordem,
        sistema: false,
        distribution_queue_id: queueId || null,
        agent_id: agentId || null,
        crm_master_prompt: crmMasterPrompt?.trim() || null,
      } as any)
      .select("id").maybeSingle();
    if (error || !data) return toast.error(error?.message ?? "Falha ao criar funil");
    // Cria etapas iniciais
    const { error: stagesErr } = await supabase.from("crm_stage").insert([
      { company_id: companyId, pipeline_id: data.id, nome: "A fazer", ordem: 0, cor: "#8AA89A", tipo: "normal" },
      { company_id: companyId, pipeline_id: data.id, nome: "Em andamento", ordem: 1, cor: "#FFB020", tipo: "normal" },
      { company_id: companyId, pipeline_id: data.id, nome: "Concluído", ordem: 2, cor: "#22B85F", tipo: "ganho" },
    ]);
    if (stagesErr) toast.error(stagesErr.message || "Funil criado, mas houve erro ao criar as etapas iniciais.");
    toast.success("Funil criado");
    setActivePipelineId(data.id);
    await loadAll(companyId);
  }

  async function renamePipeline(id: string, nome: string, queueId?: string | null, agentId?: string | null, crmMasterPrompt?: string | null) {
    const updatePayload: Record<string, any> = {
      nome,
      distribution_queue_id: queueId || null,
      agent_id: agentId || null,
    };
    if (crmMasterPrompt !== undefined) {
      updatePayload.crm_master_prompt = crmMasterPrompt?.trim() || null;
    }
    const { error } = await supabase.from("crm_pipeline").update(updatePayload as any).eq("id", id);
    if (error) return toast.error(error.message);

    toast.success("Funil atualizado");
  }

  async function deletePipeline(id: string) {
    const pipe = pipelines.find((p) => p.id === id);
    if (!pipe) return;
    if (pipe.sistema) return toast.error("Este embudo es del sistema y está protegido contra eliminación.");
    const pipeStageIds = allStages.filter((s) => s.pipeline_id === id).map((s) => s.id);
    const cardsInPipe = pipeStageIds.reduce((sum, sid) => sum + (allStageCounts[sid] ?? stageStats[sid]?.count ?? 0), 0) || allCards.filter((card) => card.pipeline_id === id).length;
    if (cardsInPipe > 0) {
      return toast.error(`No puedes eliminar el embudo "${pipe.nome}" porque contiene ${cardsInPipe} oportunidad(es) activa(s). Reasígnalas primero.`);
    }
    setPipelineToDelete(pipe);
  }

  async function executeDeletePipeline(id: string) {
    await supabase.from("crm_stage").delete().eq("pipeline_id", id);
    const { error } = await supabase.from("crm_pipeline").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Embudo eliminado exitosamente");
    setActivePipelineId(pipelines.find((p) => p.id !== id)?.id ?? null);
    await loadAll(companyId);
  }

  async function togglePipelineHidden(id: string, oculto: boolean) {
    const { error } = await supabase.from("crm_pipeline").update({ oculto } as any).eq("id", id);
    if (error) return toast.error(error.message);
    setPipelines((prev) => prev.map((p) => (p.id === id ? ({ ...p, oculto } as any) : p)));
    if (oculto && activePipelineId === id) {
      setActivePipelineId(pipelines.find((p) => p.id !== id && !(p as any).oculto)?.id ?? null);
    } else if (!oculto) {
      setActivePipelineId(id);
    }
    toast.success(oculto ? "Funil ocultado" : "Funil reativado");
  }


  const [movingCard, setMovingCard] = useState<LeadCard | null>(null);

  function onDragStart(e: DragStartEvent) { setActiveId(String(e.active.id)); }
  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const aId = String(active.id);
    const oId = String(over.id);
    // stage reorder (drop on another stage header or on any column area)
    if (aId.startsWith("stage:")) {
      const from = aId.replace("stage:", "");
      let to: string | null = null;
      if (oId.startsWith("stage:")) to = oId.replace("stage:", "");
      else if (oId.startsWith("col:")) to = oId.replace("col:", "");
      if (!to || from === to) return;
      const ids = stages.map((s) => s.id);
      const fi = ids.indexOf(from), ti = ids.indexOf(to);
      if (fi < 0 || ti < 0) return;
      ids.splice(fi, 1); ids.splice(ti, 0, from);
      setAllStages((ss) => ss.map((stage) => {
        const nextIndex = ids.indexOf(stage.id);
        return nextIndex >= 0 ? { ...stage, ordem: nextIndex } : stage;
      }));
      void reorderStages(ids);
      return;
    }
    // card drop on stage
    const stageId = oId.startsWith("col:") ? oId.replace("col:", "") : null;
    if (!stageId) return;
    const card = cards.find((c) => c.id === aId);
    if (!card || card.stage_id === stageId) return;
    void moveCard(aId, stageId);
  }

  const activeCard = activeId ? cards.find((c) => c.id === activeId) : null;

  // Contagens por etapa e total (para toolbar e legenda)
  // Cuando hay búsqueda activa, mostramos el conteo real de las tarjetas filtradas (no el total histórico).
  const hasSearchActive = search.trim().length > 0;
  const stageCounts = useMemo(() => {
    const m: Record<string, number> = {};
    stages.forEach((s) => {
      m[s.id] = hasSearchActive
        ? (byStage[s.id] ?? []).length
        : (stageStats[s.id]?.count ?? (byStage[s.id] ?? []).length);
    });
    return m;
  }, [stages, stageStats, byStage, hasSearchActive]);

  const stageTotals = useMemo(() => {
    const m: Record<string, number> = {};
    stages.forEach((s) => {
      m[s.id] = hasSearchActive
        ? (byStage[s.id] ?? []).reduce((acc, c) => acc + (Number((c as any).valor) || 0), 0)
        : (stageStats[s.id]?.total_valor ?? (byStage[s.id] ?? []).reduce((acc, c) => acc + (Number((c as any).valor) || 0), 0));
    });
    return m;
  }, [stages, stageStats, byStage, hasSearchActive]);

  const totalContatos = useMemo(
    () => stages.reduce((acc, s) => acc + (stageCounts[s.id] ?? 0), 0),
    [stages, stageCounts],
  );

  async function loadMoreForStage(stageId: string) {
    if (!companyId || loadingMoreStage[stageId]) return;
    const colCards = byStage[stageId] ?? [];
    const curLimit = visibleByStage[stageId] ?? VISIBLE_PER_COL;
    if (colCards.length > curLimit) {
      setVisibleByStage((prev) => ({ ...prev, [stageId]: curLimit + VISIBLE_PER_COL }));
      return;
    }
    setLoadingMoreStage((prev) => ({ ...prev, [stageId]: true }));
    try {
      const res: any = await fetchKanbanStageMoreFn({
        data: {
          pipelineId: activePipelineId,
          stageId,
          offset: colCards.length,
          limit: VISIBLE_PER_COL,
          ownerFilter,
          canalFilter,
          showArchived,
          search: debouncedSearch,
          dateField,
          dateFrom: dateFromIso,
          dateTo: dateToIso,
        },
      });
      const moreCards = (res?.cards ?? []) as KanbanCard[];
      if (moreCards.length > 0) {
        setAllCards((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          const merged = [...prev];
          for (const mc of moreCards) {
            if (!seen.has(mc.id)) {
              seen.add(mc.id);
              merged.push(mc);
            }
          }
          return merged;
        });
      }
      if (res?.pauses) {
        setPauses((prev) => ({ ...prev, ...res.pauses }));
      }
      setVisibleByStage((prev) => ({ ...prev, [stageId]: colCards.length + Math.max(moreCards.length, VISIBLE_PER_COL) }));
    } catch (err: any) {
      toast.error(err?.message || "No se pudieron cargar más leads");
    } finally {
      setLoadingMoreStage((prev) => ({ ...prev, [stageId]: false }));
    }
  }

  async function handleRefresh() {
    if (!companyId || refreshing) return;
    setRefreshing(true);
    try { await loadAll(companyId); } finally { setTimeout(() => setRefreshing(false), 350); }
  }

  function scrollToStage(stageId: string) {
    const el = document.getElementById(`kcol-${stageId}`);
    el?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  }

  const hasDateFilter = Boolean(dateFromIso || dateToIso);
  const hasActiveFilters = ownerFilter !== "all" || canalFilter !== "all" || showArchived || hasDateFilter;

  function clearDateFilter() {
    setDatePreset("all");
    setCustomDateFrom("");
    setCustomDateTo("");
  }

  function clearAllFilters() {
    setOwnerFilter("all");
    setCanalFilter("all");
    setShowArchived(false);
    setDateField("ultima_em");
    clearDateFilter();
  }

  const activeDateSummary = useMemo(() => {
    if (!hasDateFilter) return "";
    const presetLabels: Record<Exclude<DatePreset, "all" | "custom">, string> = {
      today: t("crm.date_today", undefined, "Hoy"),
      yesterday: t("crm.date_yesterday", undefined, "Ayer"),
      "7d": t("crm.date_7d", undefined, "7 días"),
      "30d": t("crm.date_30d", undefined, "30 días"),
      month: t("crm.date_month", undefined, "Este mes"),
    };
    let periodLabel = "";
    if (datePreset === "custom") {
      const fmtDay = (v: string) => {
        const dt = parseLocalDayInput(v, false);
        return dt ? formatDate(dt, { day: "2-digit", month: "short" }) : "";
      };
      const f = customDateFrom ? fmtDay(customDateFrom) : "";
      const to = customDateTo ? fmtDay(customDateTo) : "";
      periodLabel = f && to ? `${f} – ${to}` : f ? `${t("crm.date_from", undefined, "Desde")} ${f}` : `${t("crm.date_to", undefined, "Hasta")} ${to}`;
    } else if (datePreset !== "all") {
      periodLabel = presetLabels[datePreset];
    }
    const fieldLabel =
      dateField === "entrou_stage_em"
        ? t("crm.date_field_stage", undefined, "Entrada a la etapa")
        : dateField === "primeiro_contato_em"
          ? t("crm.date_field_first", undefined, "Primer contacto")
          : t("crm.date_field_ultima", undefined, "Última actividad");
    return `${periodLabel} · ${fieldLabel}`;
  }, [hasDateFilter, datePreset, customDateFrom, customDateTo, dateField, t, formatDate]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      {/* Título mínimo (padrão do sistema) */}
      <div className="shrink-0">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
          {t("crm.title", undefined, "CRM Kanban")}
          <HelpTip text={t("crm.pipeline_tip", undefined, "Funil visual de vendas. Arraste cards entre etapas para acompanhar cada contato.")} />
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground">
          {activePipeline?.tipo === "pos_venda" ? t("crm.after_sales_funnel", undefined, "Funil de pós-venda") : t("crm.manage_opportunities", undefined, "Gerencie oportunidades por etapa")}
        </p>
      </div>

      {/* Toolbar */}
      <div className="shrink-0 rounded-2xl border border-[color:var(--hairline)] bg-card px-2 sm:px-3 py-1.5 sm:py-2.5 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
        {/* Linha 1 (mobile): funil + adicionar lead */}
        <div className="flex items-center gap-1.5 min-w-0 sm:contents">
        {/* Seletor de pipeline */}
        {pipelines.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] hover:bg-[color:var(--panel-2)]/80 px-2 sm:px-3 py-1 sm:py-1.5 text-left transition-colors flex-1 min-w-0 sm:w-auto sm:min-w-[180px] sm:flex-none"
              >

                <span className="grid place-items-center size-7 sm:size-8 rounded-lg bg-[var(--brand)]/10 text-[var(--brand)] shrink-0">
                  <TrendingUp className="size-4" />
                </span>
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="text-[13px] font-bold leading-tight truncate">{translateDefaultPipelineName(activePipeline?.nome ?? "Funil")}</span>
                  <span className="text-[10.5px] text-muted-foreground leading-tight">
                    {stages.length}{" "}
                    {stages.length === 1
                      ? tr("columna", "coluna", "column")
                      : tr("columnas", "colunas", "columns")}{" "}
                    · {totalContatos}{" "}
                    {totalContatos === 1
                      ? tr("contacto", "contato", "contact")
                      : tr("contactos", "contatos", "contacts")}
                  </span>
                </span>
                <ChevronDown className="size-4 text-muted-foreground shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {visiblePipelines.map((pipeline) => (
                <DropdownMenuItem
                  key={pipeline.id}
                  onClick={() => setActivePipelineId(pipeline.id)}
                  className="gap-2"
                >
                  <span className="size-2.5 rounded-full bg-[var(--brand)]" />
                  <span className="flex-1">{translateDefaultPipelineName(pipeline.nome)}</span>
                  {pipeline.sistema && <span className="text-[10px] uppercase text-muted-foreground">sistema</span>}
                </DropdownMenuItem>
              ))}
              {canGerenciarEtapas && (
                <DropdownMenuItem onClick={() => setPipelineDialog({ mode: "new" })} className="gap-2 border-t border-[var(--border)] mt-1 pt-2 text-[var(--brand-text)] font-semibold">
                  <Plus className="size-3.5" /> {t("crm.new_pipeline", undefined, "Novo funil")}
                </DropdownMenuItem>
              )}
              {canGerenciarEtapas && activePipeline && (
                <DropdownMenuItem onClick={() => setPipelineDialog({ mode: "edit", pipeline: activePipeline })} className="gap-2">
                  <Pencil className="size-3.5" /> {t("crm.rename_pipeline", undefined, "Renomear funil atual")}
                </DropdownMenuItem>
              )}
              {activePipeline && (
                <DropdownMenuItem onClick={() => togglePipelineHidden(activePipeline.id, true)} className="gap-2">
                  <EyeOff className="size-3.5" /> {t("crm.hide_pipeline", undefined, "Ocultar funil atual")}
                </DropdownMenuItem>
              )}
              {canGerenciarEtapas && activePipeline && !activePipeline.sistema && (
                <DropdownMenuItem onClick={() => deletePipeline(activePipeline.id)} className="gap-2 text-destructive">
                  <Trash2 className="size-3.5" /> {t("crm.delete_pipeline", undefined, "Excluir funil atual")}
                </DropdownMenuItem>
              )}
              {hiddenPipelines.length > 0 && (
                <>
                  <div className="border-t border-[var(--border)] mt-1 pt-2 px-2 pb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Ocultos</div>
                  {hiddenPipelines.map((p) => (
                    <DropdownMenuItem key={p.id} onClick={() => togglePipelineHidden(p.id, false)} className="gap-2">
                      <Eye className="size-3.5" />
                      <span className="flex-1 truncate">{translateDefaultPipelineName(p.nome)}</span>
                      <span className="text-[10px] uppercase text-muted-foreground">reativar</span>
                    </DropdownMenuItem>
                  ))}
                </>
              )}

            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Píldora de estado de Subtarea en Servidor */}
        {serverWorkerStatus?.status === "running" && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold animate-pulse shadow-sm">
            <Loader2 className="size-3.5 animate-spin text-blue-600" />
            <span className="hidden sm:inline">Subtarea Servidor:</span>
            <span>{serverWorkerStatus.processed}/{serverWorkerStatus.total} ({Math.round((serverWorkerStatus.processed / (serverWorkerStatus.total || 1)) * 100)}%)</span>
            <Button
              size="icon"
              variant="ghost"
              className="size-4 p-0 text-blue-600 hover:bg-blue-100 rounded-full ml-0.5"
              title="Pausar subtarea en servidor"
              onClick={async () => {
                try {
                  await pauseWorkerFn();
                  toast.info("Subtarea en servidor pausada.");
                  setServerWorkerStatus((prev: any) => prev ? { ...prev, status: "paused" } : null);
                } catch (e: any) {
                  toast.error(e?.message || "No se pudo pausar la subtarea.");
                }
              }}
            >
              <Pause className="size-3" />
            </Button>
          </div>
        )}

        {/* Reanálisis masivo IA & Meta CAPI */}
        <Button
          size="sm"
          variant="outline"
          title="Reanálisis masivo con IA y tracking Meta"
          className="size-8 p-0 shrink-0 sm:size-auto sm:h-9 sm:px-3 rounded-full text-[13px] border-primary/30 text-primary hover:bg-primary/5 font-semibold"
          disabled={!activePipelineId || stages.length === 0}
          onClick={() => {
            setBulkStage(null);
            setBulkAnalyzerOpen(true);
          }}
        >
          <Sparkles className="size-4 sm:mr-1.5 text-primary" /> <span className="hidden sm:inline">Reanálisis IA & Meta</span>
        </Button>

        {/* Agregar lead */}
        <Button
          size="sm"
          variant="outline"
          title={tr("Agregar lead", "Adicionar lead", "Add lead")}
          aria-label={tr("Agregar lead", "Adicionar lead", "Add lead")}
          className="size-8 p-0 shrink-0 sm:size-auto sm:h-9 sm:px-3 rounded-full text-[13px]"
          disabled={!activePipelineId || stages.length === 0}
          onClick={() => setAdding(true)}
        >
          <Plus className="size-4 sm:mr-1" /> <span className="hidden sm:inline">{t("crm.from_whatsapp", undefined, tr("Desde WhatsApp", "Do WhatsApp", "From WhatsApp"))}</span>
        </Button>

        {/* Nuevo lead manual */}
        <Button
          size="sm"
          variant="outline"
          title={tr("Nuevo lead", "Novo lead", "New lead")}
          aria-label={tr("Nuevo lead", "Novo lead", "New lead")}
          className="size-8 p-0 shrink-0 sm:size-auto sm:h-9 sm:px-3 rounded-full text-[13px]"
          disabled={!activePipelineId || stages.length === 0}
          onClick={() => setManualOpen(true)}
        >
          <UserPlus className="size-4 sm:mr-1" /> <span className="hidden sm:inline">{t("crm.new_lead", undefined, tr("Nuevo lead", "Novo lead", "New lead"))}</span>
        </Button>

        {/* Copilot del Embudo CRM */}
        <Button
          size="sm"
          title={t("crm.pipeline_copilot", undefined, "Copilot IA de Leads")}
          className="size-8 p-0 shrink-0 sm:size-auto sm:h-9 sm:px-3.5 rounded-full text-[13px] bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-700 hover:to-indigo-700 text-white font-medium gap-2 shadow-sm border border-white/20 transition-all hover:shadow cursor-pointer"
          disabled={!activePipelineId}
          onClick={() => {
            setCrmCopilotPrompt(null);
            setCrmCopilotOpen(true);
          }}
        >
          <Sparkles className="size-4 text-amber-300 animate-pulse" />
          <span className="hidden sm:inline">{t("crm.pipeline_copilot", undefined, "Copilot IA de Leads")}</span>
        </Button>

        <span className="text-[12px] text-muted-foreground font-medium hidden md:inline">
          {totalContatos}{" "}
          {totalContatos === 1
            ? tr("contacto", "contato", "contact")
            : tr("contactos", "contatos", "contacts")}
        </span>

        <div className="hidden sm:block sm:flex-1" />

        {/* Busca (desktop) */}
        <div className="relative hidden sm:block sm:flex-none">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("common.search", undefined, "Buscar...")}
            className="h-8 sm:h-9 w-full sm:w-[200px] pl-9 rounded-full bg-[color:var(--panel-2)] border-[color:var(--hairline)] text-[13px]"
          />
        </div>


        {/* Filtros (popover) */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className={`h-8 w-8 sm:h-9 sm:w-auto p-0 sm:px-3 rounded-full text-[13px] gap-1.5 ${hasActiveFilters ? "border-[var(--brand)] text-[var(--brand-text)]" : ""}`}
            >
              <SlidersHorizontal className="size-4" /> <span className="hidden sm:inline">{t("common.filter", undefined, "Filtros")}</span>
              {hasActiveFilters && <span className="ml-1 size-1.5 rounded-full bg-[var(--brand)]" />}
            </Button>

          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-3.5 space-y-3">
            {canFilterByOwner && (
              <div className="space-y-1.5">
                <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("crm.responsible", undefined, "Responsável")}</Label>
                <Select value={ownerFilter} onValueChange={setOwnerFilter}>
                  <SelectTrigger className="h-9 rounded-lg text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("crm.all_attendants", undefined, "Todos los agentes")}</SelectItem>
                    <SelectItem value="_none">{t("crm.unassigned", undefined, "Sin responsable")}</SelectItem>
                    {members.map((m) => (
                      <SelectItem key={m.user_id} value={m.user_id}>
                        {m.nome || m.email || m.user_id.slice(0, 8)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("crm.entry_channel", undefined, "Canal de entrada")}</Label>
              <Select value={canalFilter} onValueChange={setCanalFilter}>
                <SelectTrigger className="h-9 rounded-lg text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("crm.all_channels", undefined, "Todos los canales")}</SelectItem>
                  <SelectItem value="_none">{t("crm.no_origin", undefined, "Sin origen")}</SelectItem>
                  <SelectItem value="whatsapp_direto">WhatsApp directo</SelectItem>
                  <SelectItem value="wa_link_utm">Enlace con UTM</SelectItem>
                  <SelectItem value="ads_meta">Anuncio Meta</SelectItem>
                  <SelectItem value="ads_google">Anuncio Google</SelectItem>
                  <SelectItem value="formulario">Formulario</SelectItem>
                  <SelectItem value="organico">Orgánico</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 rounded-lg border border-[var(--border)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="size-3.5" />
                  {t("crm.date_period", undefined, "Período")}
                </Label>
                {hasDateFilter && (
                  <button
                    type="button"
                    onClick={clearDateFilter}
                    className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    {t("crm.date_all", undefined, "Todo")}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "all", label: t("crm.date_all", undefined, "Todo") },
                    { id: "today", label: t("crm.date_today", undefined, "Hoy") },
                    { id: "yesterday", label: t("crm.date_yesterday", undefined, "Ayer") },
                    { id: "7d", label: t("crm.date_7d", undefined, "7 días") },
                    { id: "30d", label: t("crm.date_30d", undefined, "30 días") },
                    { id: "month", label: t("crm.date_month", undefined, "Este mes") },
                    { id: "custom", label: t("crm.date_custom", undefined, "Rango") },
                  ] as const
                ).map((opt) => {
                  const active = datePreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDatePreset(opt.id)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        active
                          ? "border-[var(--brand)] bg-[var(--brand)]/12 text-[var(--brand-text)] font-semibold"
                          : "border-[var(--border)] bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {datePreset === "custom" && (
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">{t("crm.date_from", undefined, "Desde")}</Label>
                    <Input
                      type="date"
                      value={customDateFrom}
                      onChange={(e) => setCustomDateFrom(e.target.value)}
                      className="h-8 rounded-lg px-2 text-[12px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">{t("crm.date_to", undefined, "Hasta")}</Label>
                    <Input
                      type="date"
                      value={customDateTo}
                      onChange={(e) => setCustomDateTo(e.target.value)}
                      className="h-8 rounded-lg px-2 text-[12px]"
                    />
                  </div>
                </div>
              )}
              <div className="space-y-1 pt-0.5">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  {t("crm.date_field_label", undefined, "Basado en")}
                </Label>
                <Select value={dateField} onValueChange={(v) => setDateField(v as KanbanDateField)}>
                  <SelectTrigger className="h-8 rounded-lg text-[12px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ultima_em">{t("crm.date_field_ultima", undefined, "Última actividad")}</SelectItem>
                    <SelectItem value="entrou_stage_em">{t("crm.date_field_stage", undefined, "Entrada a la etapa")}</SelectItem>
                    <SelectItem value="primeiro_contato_em">{t("crm.date_field_first", undefined, "Primer contacto")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-2.5 py-2">
              <div className="space-y-0.5">
                <Label className="text-[12px] font-semibold">{t("crm.show_archived", undefined, "Mostrar archivados")}</Label>
                <p className="text-[10px] leading-tight text-muted-foreground">
                  {t("crm.show_archived_hint", undefined, "Muestra los leads perdidos que ya pasaron del plazo.")}
                </p>
              </div>
              <Switch checked={showArchived} onCheckedChange={setShowArchived} />
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[12px] font-semibold text-[var(--brand-text)] hover:underline"
              >
                {t("crm.clear_filters", undefined, "Limpiar filtros")}
              </button>
            )}
          </PopoverContent>
        </Popover>






        {/* Nova coluna (mobile: só ícone) */}
        <button
          type="button"
          title="Nova coluna"
          disabled={!activePipelineId}
          onClick={() => setNewStageOpen(true)}
          className="sm:hidden grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[color:var(--hairline)] text-muted-foreground disabled:opacity-50"
        >
          <Columns3 className="size-4" />
        </button>

        {/* Nova coluna (CTA primário, desktop) */}
        <Button
          size="sm"
          className="hidden sm:inline-flex h-8 sm:h-9 rounded-full text-[12.5px] sm:text-[13px] px-2 sm:px-3 bg-[var(--brand)] hover:bg-[var(--brand)]/90 text-primary-foreground"
          disabled={!activePipelineId}
          onClick={() => setNewStageOpen(true)}
        >
          <Plus className="size-3.5 mr-1" /> <span>{t("crm.new_stage", undefined, "Nova Coluna")}</span>
        </Button>

        </div>
      </div>

      {/* Legenda de etapas + chip de fecha activo */}
      {(stages.length > 0 || hasDateFilter) && (
        <div className={cn("shrink-0 items-center gap-3 flex-wrap overflow-x-auto no-scrollbar px-1", hasDateFilter ? "flex" : "hidden sm:flex")}>
          {hasDateFilter && (
            <button
              type="button"
              onClick={clearDateFilter}
              title={t("crm.clear_filters", undefined, "Limpiar filtros")}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--brand)]/40 bg-[var(--brand)]/10 px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand)]/15 transition-colors"
            >
              <Calendar className="size-3" />
              <span>{activeDateSummary}</span>
              <X className="size-3 opacity-80" />
            </button>
          )}
          {stages.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => scrollToStage(s.id)}
              className="hidden sm:inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <span className="size-2 rounded-full" style={{ background: s.cor || "#9ca3af" }} />
              <span className="whitespace-nowrap">{translateDefaultStageName(s.nome)}: <b className="text-foreground">{stageCounts[s.id] ?? 0}</b></span>
            </button>
          ))}
        </div>
      )}




      {initialLoading ? (
        <div className="flex flex-1 min-h-0 gap-3.5 overflow-x-auto p-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex flex-col w-[85vw] max-w-[320px] sm:w-[320px] shrink-0 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)]/60 p-3.5 gap-3 animate-pulse">
              <div className="flex items-center justify-between pb-2 border-b border-[color:var(--hairline)]">
                <div className="flex items-center gap-2">
                  <div className="size-3 rounded-full bg-muted" />
                  <div className="h-4 w-28 bg-muted rounded" />
                </div>
                <div className="h-5 w-7 bg-muted rounded-full" />
              </div>
              <div className="space-y-2.5 flex-1">
                <div className="h-24 bg-card/80 border border-border/60 rounded-xl" />
                <div className="h-24 bg-card/80 border border-border/60 rounded-xl" />
                <div className="h-24 bg-card/80 border border-border/60 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      ) : stages.length === 0 ? (
        <div className="flex flex-1 min-h-0 items-center justify-center p-6">
          <div className="flex flex-col items-center max-w-md text-center p-8 rounded-2xl border border-dashed border-[color:var(--hairline)] bg-card shadow-sm">
            <div className="grid place-items-center size-14 rounded-2xl bg-primary/10 text-primary mb-4">
              <Columns3 className="size-7" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-foreground">
              Este embudo aún no tiene etapas
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1.5 mb-6">
              Crea tus etapas manualmente para organizar a tus leads o deja que el Copilot IA analista las diseñe y configure por ti.
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full justify-center">
              {canGerenciarEtapas && (
                <Button
                  onClick={() => setNewStageOpen(true)}
                  className="w-full sm:w-auto rounded-full bg-[var(--brand)] hover:bg-[var(--brand)]/90 text-primary-foreground font-medium text-xs sm:text-sm"
                >
                  <Plus className="size-4 mr-1.5" />
                  Crear primera etapa
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  setCrmCopilotPrompt("Quiero estructurar y diseñar las etapas ideales para este embudo...");
                  setCrmCopilotOpen(true);
                }}
                className="w-full sm:w-auto rounded-full border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 font-medium text-xs sm:text-sm"
              >
                <Sparkles className="size-4 mr-1.5 text-blue-600 dark:text-blue-400" />
                Diseñar con Copilot IA
              </Button>
            </div>
          </div>
        </div>
      ) : (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        autoScroll={{ threshold: { x: 0.15, y: 0.2 }, acceleration: 12 }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div
          ref={(el) => {
            if (!el || (el as any).__dragBound) return;
            (el as any).__dragBound = true;
            let isDown = false, startX = 0, startLeft = 0;
            el.addEventListener("pointerdown", (e: PointerEvent) => {
              const target = e.target as HTMLElement;
              if (target.closest("[data-kanban-card],[data-kanban-header],button,a,input,textarea,[role='menu'],[data-radix-popper-content-wrapper]")) return;
              isDown = true;
              startX = e.clientX; startLeft = el.scrollLeft;
            });
            el.addEventListener("pointermove", (e: PointerEvent) => {
              if (!isDown) return;
              el.scrollLeft = startLeft - (e.clientX - startX);
            });
            const end = () => { isDown = false; };
            el.addEventListener("pointerup", end);
            el.addEventListener("pointerleave", end);
            el.addEventListener("wheel", (e: WheelEvent) => {
              if (e.deltaY === 0 || e.deltaX !== 0) return;
              // Se o mouse estiver sobre uma etapa com scroll vertical disponível, deixa rolar a etapa
              const list = (e.target as HTMLElement)?.closest?.("[data-kanban-list]") as HTMLElement | null;
              if (list && list.scrollHeight > list.clientHeight) {
                const atTop = list.scrollTop <= 0;
                const atBottom = Math.ceil(list.scrollTop + list.clientHeight) >= list.scrollHeight;
                if (!(e.deltaY < 0 && atTop) && !(e.deltaY > 0 && atBottom)) return;
              }
              // Sem scroll vertical: não converte em horizontal (board é manual)
            }, { passive: true });
          }}
          className="kanban-board flex flex-1 min-h-0 gap-2.5 sm:gap-3.5 overflow-x-auto overflow-y-hidden pb-2 cursor-grab active:cursor-grabbing p-1.5 sm:p-3 snap-x snap-mandatory sm:snap-none"
        >
          {stages.map((col, idx) => (
            <Column key={col.id} stage={col} count={stageCounts[col.id] ?? 0}
              total={stageTotals[col.id] ?? 0}
              onToggleValor={(v) => toggleStageValor(col.id, v)}
              onEdit={() => setEditingStage(col)} onDelete={() => deleteStage(col.id)}
              onAutomacao={() => setAutomacaoStage(col)}
              onSetTipo={(t) => setStageTipo(col.id, t)}
              onLimpar={() => setLimparStage(col)}
              onRetorno={() => setRetornoStage(col)}
              onReanalisar={() => {
                setBulkStage({ id: col.id, nome: col.nome });
                setBulkAnalyzerOpen(true);
              }}
              onOpenCopilot={() => {
                setCrmCopilotPrompt(`Quiero revisar, optimizar y entrenar las reglas de IA y los criterios de entrada para la etapa "${col.nome}". ¿Qué sugerencias tienes según las conversaciones de los leads?`);
                setCrmCopilotOpen(true);
              }}

              allowAutomacao={canGerenciarEtapas}
              onAdd={() => setAdding(true)}
              isDefault={idx === 0}
              isEmpty={(stageCounts[col.id] ?? 0) === 0}>
              {(() => {
                const colCards = byStage[col.id] ?? [];
                const colLimit = visibleByStage[col.id] ?? VISIBLE_PER_COL;
                const visibleCards = colCards.slice(0, colLimit);
                const totalInCol = stageCounts[col.id] ?? colCards.length;
                const hasMoreCards = visibleCards.length < totalInCol && (colCards.length > colLimit || colCards.length < totalInCol);
                return (
                  <>
                    {visibleCards.map((c) => (
                      <KCard
                        key={c.id}
                        card={c}
                        isPaused={Boolean(pauses[c.numero])}
                        owner={membersById[(c as any).owner_id]}
                        slaHoras={(col as any).sla_horas ?? null}
                        onSelect={handleSelectCard}
                        onMove={handleMoveCard}
                      />
                    ))}
                    {hasMoreCards && (
                      <button
                        type="button"
                        disabled={Boolean(loadingMoreStage[col.id])}
                        onClick={() => void loadMoreForStage(col.id)}
                        className="w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground rounded-md border border-dashed border-[color:var(--hairline)] hover:bg-muted/40 transition-colors disabled:opacity-50"
                      >
                        {loadingMoreStage[col.id]
                          ? tr("Cargando...", "Carregando...", "Loading...")
                          : tr(`Cargar más (+${VISIBLE_PER_COL})`, `Carregar mais (+${VISIBLE_PER_COL})`, `Load more (+${VISIBLE_PER_COL})`)}
                      </button>
                    )}
                  </>
                );
              })()}

            </Column>
          ))}

        </div>
        <DragOverlay
          dropAnimation={{
            duration: 180,
            easing: "cubic-bezier(0.18, 0.67, 0.6, 1.22)",
            sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.4" } } }),
          }}
        >
          {activeCard ? (
            <div className="w-[85vw] max-w-[300px] sm:w-[300px] pointer-events-none">
              <CardBody
                card={activeCard}
                isPaused={Boolean(pauses[activeCard.numero])}
                owner={membersById[(activeCard as any).owner_id]}
                dragging
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      )}

      <Sheet open={!!movingCard} onOpenChange={(o) => !o && setMovingCard(null)}>
        <SheetContent side="bottom" className="lg:hidden rounded-t-2xl max-h-[80vh] overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="text-left">
            <SheetTitle className="truncate">Mover {movingCard?.nome || movingCard?.numero}</SheetTitle>
          </SheetHeader>
          <div className="mt-3 space-y-1.5">
            {stages.map((s) => {
              const atual = movingCard?.stage_id === s.id;
              return (
                <button
                  key={s.id}
                  disabled={atual}
                  onClick={() => { if (movingCard) void moveCard(movingCard.id, s.id); setMovingCard(null); }}
                  className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-[13.5px] font-medium transition-colors ${
                    atual ? "opacity-50 border-[var(--border)]" : "border-[var(--border)] active:scale-[.99] hover:bg-[var(--panel-2)]"
                  }`}
                >
                  <span className="size-2.5 rounded-full shrink-0" style={{ background: s.cor || "#94a3b8" }} />
                  <span className="flex-1 truncate">{s.nome}</span>
                  {atual && <span className="text-[11px] text-muted-foreground">atual</span>}
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {(newStageOpen || !!editingStage) && (
        <Suspense fallback={null}>
          {newStageOpen && (
            <StageDialog open={newStageOpen} onClose={() => setNewStageOpen(false)}
              onSave={(n, c, sla) => { createStage(n, c, sla); setNewStageOpen(false); }} />
          )}
          {!!editingStage && (
            <StageDialog open={!!editingStage} onClose={() => setEditingStage(null)}
              initial={editingStage ?? undefined}
              onSave={(n, c, sla) => { if (editingStage) updateStage(editingStage.id, { nome: n, cor: c, sla_horas: sla }); setEditingStage(null); }} />
          )}
        </Suspense>
      )}

      {!!automacaoStage && (
        <Suspense fallback={null}>
          <AutomacaoDialog companyId={companyId} stage={automacaoStage} stages={stages} allStages={allStages} pipelines={pipelines} agents={agents} queues={queues}
            members={members}
            onClose={() => setAutomacaoStage(null)}
            onSaved={() => { setAutomacaoStage(null); loadAll(companyId); }} />
        </Suspense>
      )}

      {!!limparStage && (
        <Suspense fallback={null}>
          <LimparColunaDialog
            stage={limparStage}
            onClose={() => setLimparStage(null)}
            onSave={async (dias) => {
              const id = limparStage!.id;
              const { error } = await supabase.from("crm_stage").update({ arquivar_perdidos_dias: dias || null } as any).eq("id", id);
              if (error) { toast.error(error.message); return; }
              setLimparStage(null);
              toast.success(dias > 0 ? `Leads somem da coluna ${dias} dias após entrarem nela` : "Limpeza automática desligada");
              await loadAll(companyId);
            }}
          />
        </Suspense>
      )}

      {bulkAnalyzerOpen && (
        <Suspense fallback={null}>
          <CrmBulkAnalyzerDialog
            open={bulkAnalyzerOpen}
            onOpenChange={setBulkAnalyzerOpen}
            initialStageId={bulkStage?.id}
            pipelineId={activePipelineId}
            pipelineName={activePipeline?.nome}
            stages={stages.map((s) => ({
              id: s.id,
              nome: s.nome,
              cor: s.cor,
              count: stageCounts[s.id] ?? allStageCounts[s.id] ?? allCards.filter((c) => c.stage_id === s.id).length,
            }))}
            onCompleted={() => {
              if (companyId) void loadAll(companyId);
            }}
          />
        </Suspense>
      )}

      {!!retornoStage && (
        <Suspense fallback={null}>
          <RotaRetornoDialog
            stage={retornoStage}
            allStages={allStages}
            pipelines={pipelines}
            members={members}
            onClose={() => setRetornoStage(null)}
            onSave={async (patch) => {
              const id = retornoStage!.id;
              const { error } = await supabase.from("crm_stage").update(patch as any).eq("id", id);
              if (error) { toast.error(error.message); return; }
              setRetornoStage(null);
              toast.success("Ruta de retorno guardada");
              await loadAll(companyId);
            }}
          />
        </Suspense>
      )}


            {/* Diálogo de confirmación para eliminar etapa */}
      <AlertDialog open={!!stageToDelete} onOpenChange={(o) => !o && setStageToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar etapa "{stageToDelete?.nome}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const count = (stageToDelete?.id ? (stageStats[stageToDelete.id]?.count ?? allStageCounts[stageToDelete.id]) : undefined) ?? allCards.filter(c => c.stage_id === stageToDelete?.id).length;
                const dest = stages.find(s => s.id !== stageToDelete?.id)?.nome ?? "la primera etapa";
                if (count > 0) {
                  return `Esta etapa contiene ${count} tarjeta(s). Si continúas, todas las tarjetas se moverán automáticamente a la etapa "${dest}". Esta acción no se puede deshacer.`;
                }
                return "Esta etapa está vacía y será eliminada permanentemente del embudo.";
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setStageToDelete(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (stageToDelete) {
                  const s = stageToDelete;
                  setStageToDelete(null);
                  await confirmDeleteStage(s);
                }
              }}
            >
              Eliminar etapa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Diálogo de confirmación para eliminar embudo */}
      <AlertDialog open={!!pipelineToDelete} onOpenChange={(o) => !o && setPipelineToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar embudo "{pipelineToDelete?.nome}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción eliminará el embudo y sus columnas. Asegúrate de que no haya configuraciones dependientes. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPipelineToDelete(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (pipelineToDelete) {
                  const pId = pipelineToDelete.id;
                  setPipelineToDelete(null);
                  await executeDeletePipeline(pId);
                }
              }}
            >
              Eliminar embudo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {!!pipelineDialog && (
        <Suspense fallback={null}>
          <PipelineDialog
            state={pipelineDialog}
            queues={queues}
            agents={agents}
            onClose={() => setPipelineDialog(null)}
            onCreate={(nome, qId, aId) => { void createPipeline(nome, qId, aId); setPipelineDialog(null); }}
            onRename={(id, nome, qId, aId) => { void renamePipeline(id, nome, qId, aId).then(() => loadAll(companyId)); setPipelineDialog(null); }}
          />
        </Suspense>
      )}


      {selected && (
        <Suspense fallback={null}>
          <LeadDrawer card={selected} stages={stages} members={members} companyId={companyId}
            onClose={() => setSelected(null)} onChanged={() => loadAll(companyId)} />
        </Suspense>
      )}

      {crmCopilotOpen && (
        <Suspense fallback={null}>
          <CrmCopilotSheet
            open={crmCopilotOpen}
            onOpenChange={setCrmCopilotOpen}
            pipelineId={activePipelineId}
            pipelineName={activePipeline?.nome}
            initialPrompt={crmCopilotPrompt}
            onStageUpdated={() => loadAll(companyId)}
            onLeadMoved={() => loadAll(companyId)}
          />
        </Suspense>
      )}

      <Dialog open={!!pendingSale} onOpenChange={(o) => { if (!o && !saleSaving) { setPendingSale(null); setSaleValor(""); setSaleDescricao(""); setSaleOwnerId(""); } }}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Registrar Venta (Ganado)</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">
              Estás moviendo <span className="font-medium text-foreground">{pendingSale?.cardNome ?? "este lead"}</span> a una etapa de <span className="font-medium text-foreground font-semibold text-emerald-600">Ganado</span>.
            </p>

            <div className="space-y-1.5">
              <Label>Vendedor responsable</Label>
              <Select value={saleOwnerId} onValueChange={setSaleOwnerId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona el vendedor..." />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {m.nome || m.email?.split("@")[0] || "Usuário"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo de Artículo</Label>
                <Select value={saleItemTipo} onValueChange={(v: any) => { setSaleItemTipo(v); setSaleSelectedItemId(""); void loadSaleItems(v); }}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="produto">Producto</SelectItem>
                    <SelectItem value="servico">Servicio</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Artículo Vendido</Label>
                <Select value={saleSelectedItemId} onValueChange={(v) => {
                  setSaleSelectedItemId(v);
                  const item = saleAvailableItems.find(i => i.id === v);
                  if (item) setSaleValor(String(item.preco));
                }}>
                  <SelectTrigger>
                    <SelectValue placeholder={`Elige el ${saleItemTipo === "produto" ? "producto" : "servicio"}...`} />
                  </SelectTrigger>
                  <SelectContent>
                    {saleAvailableItems.map((i) => (
                      <SelectItem key={i.id} value={i.id}>{i.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Observaciones (opcional)</Label>
              <Input placeholder="Detalles adicionales de la venta..." value={saleDescricao} onChange={e => setSaleDescricao(e.target.value)} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Canal</Label>
                <Select value={saleCanal} onValueChange={setSaleCanal}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="whatsapp">WhatsApp</SelectItem>
                    <SelectItem value="instagram">Instagram</SelectItem>
                    <SelectItem value="facebook">Facebook</SelectItem>
                    <SelectItem value="site">Site/Checkout</SelectItem>
                    <SelectItem value="anuncio">Anúncio</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Método de Pago</Label>
                <Select value={saleMetodo} onValueChange={setSaleMetodo}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Pix">Pix</SelectItem>
                    <SelectItem value="Cartão de Crédito">Tarjeta de Crédito</SelectItem>
                    <SelectItem value="Boleto">Boleto</SelectItem>
                    <SelectItem value="Transferência">Transferencia</SelectItem>
                    <SelectItem value="Dinheiro">Efectivo</SelectItem>
                    <SelectItem value="Outro">Otro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Valor Total ($)</Label>
              <Input type="number" step="0.01" placeholder="0,00" value={saleValor} onChange={(e) => setSaleValor(e.target.value)} />
            </div>
            
            <p className="text-[10px] text-muted-foreground">
              💡 La tarjeta permanece en el embudo actual. El mismo lead puede registrar nuevas ventas moviéndose entre etapas.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setPendingSale(null); setSaleValor(""); setSaleDescricao(""); setSaleOwnerId(""); }} disabled={saleSaving}>Cancelar</Button>
            <Button onClick={confirmSale} disabled={saleSaving}>
              {saleSaving ? "Guardando..." : "Confirmar Venta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Botón flotante Copilot IA de Leads */}
      <div className="fixed bottom-6 right-6 z-40 hidden sm:block">
        <Button
          size="sm"
          className="h-11 px-4 rounded-full shadow-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold gap-2 border border-white/20 transition-all hover:scale-105 active:scale-95 cursor-pointer"
          disabled={!activePipelineId}
          onClick={() => {
            setCrmCopilotPrompt(null);
            setCrmCopilotOpen(true);
          }}
        >
          <Sparkles className="size-4 text-amber-300 animate-pulse" />
          <span>{t("crm.pipeline_copilot", undefined, "Copilot IA de Leads")}</span>
        </Button>
      </div>


      {manualOpen && (
        <Suspense fallback={null}>
          <ManualLeadDialog open={manualOpen} onClose={() => setManualOpen(false)}
            companyId={companyId} userId={userId} pipelineId={activePipelineId}
            stages={stages} members={members} onAdded={() => loadAll(companyId)} />
        </Suspense>
      )}

      {adding && (
        <Suspense fallback={null}>
          <AddFromWhatsappDialog open={adding} onClose={() => setAdding(false)}
            companyId={companyId} userId={userId} pipelineId={activePipelineId} firstStageId={stages[0]?.id ?? null}
            firstStageNome={stages[0]?.nome ?? "Conversas"}
            onAdded={() => loadAll(companyId)}
            existingNumbers={new Set(allCards.map((c) => c.numero))} />
        </Suspense>
      )}

      <Dialog open={!!pendingLoss} onOpenChange={(o) => { if (!o && !lossSaving) setPendingLoss(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Pérdida</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Estás moviendo <span className="font-medium text-foreground">{pendingLoss?.cardNome ?? "este lead"}</span> a una etapa de <span className="font-medium text-foreground font-semibold text-rose-600">Pérdida</span>.
            </p>
            
            <div className="space-y-2">
              <Label htmlFor="loss-valor">Valor de la negociación perdida ($)</Label>
              <Input
                id="loss-valor"
                inputMode="decimal"
                placeholder="0,00"
                value={lossValor}
                onChange={(e) => setLossValor(e.target.value.replace(/[^\d,.]/g, ""))}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="loss-motivo">Motivo de la pérdida (opcional)</Label>
              <Input
                id="loss-motivo"
                placeholder="Ej: Precio alto, compró con la competencia, sin presupuesto..."
                value={lossMotivo}
                onChange={(e) => setLossMotivo(e.target.value)}
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between">
                <Label className="text-[13px] font-semibold text-foreground flex items-center gap-1.5 cursor-pointer" htmlFor="loss-agendar">
                  <Calendar className="size-3.5 text-muted-foreground" />
                  ¿Programar contacto de retorno automático?
                </Label>
                <Switch id="loss-agendar" checked={lossAgendarRetorno} onCheckedChange={setLossAgendarRetorno} />
              </div>
              
              {lossAgendarRetorno && (
                <div className="space-y-3 animate-in fade-in slide-in-from-top-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="loss-date" className="text-[11px] uppercase text-muted-foreground">¿Cuándo?</Label>
                    <Input
                      id="loss-date"
                      type="datetime-local"
                      value={lossReturnDate}
                      onChange={(e) => setLossReturnDate(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  
                  <div className="space-y-1.5">
                    <Label htmlFor="loss-stage" className="text-[11px] uppercase text-muted-foreground">¿Mover a cuál etapa?</Label>
                    <Select value={lossReturnStage} onValueChange={setLossReturnStage}>
                      <SelectTrigger id="loss-stage" className="h-9">
                        <SelectValue placeholder="Selecciona la etapa de retorno..." />
                      </SelectTrigger>
                      <SelectContent>
                        {stages.filter(s => s.tipo !== "perda" && s.tipo !== "ganho").map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-border/50">
              <Label htmlFor="loss-retorno" className="text-[13px] font-semibold text-foreground">
                Si el lead vuelve a escribir, mover a:
              </Label>
              <Select value={lossRetornoStage || "_none"} onValueChange={(v) => setLossRetornoStage(v === "_none" ? "" : v)}>
                <SelectTrigger id="loss-retorno" className="h-9">
                  <SelectValue placeholder="Usar la ruta configurada en la etapa" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">Usar la ruta configurada en la etapa</SelectItem>
                  {allStages.filter((s) => s.tipo !== "perda" && s.tipo !== "ganho").map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nome}{s.pipeline_id !== activePipelineId ? ` (${pipelines.find(p => p.id === s.pipeline_id)?.nome ?? "outro funil"})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Vale só para este lead. A regra padrão fica na automação da etapa de perda.
              </p>
            </div>

            <p className="text-[11px] text-muted-foreground bg-muted/30 p-2 rounded-lg leading-relaxed">
              💡 O valor informado será contabilizado para métricas de perda no dashboard.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingLoss(null)} disabled={lossSaving}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmLoss} disabled={lossSaving}>
              {lossSaving ? "Guardando..." : "Confirmar Pérdida"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

