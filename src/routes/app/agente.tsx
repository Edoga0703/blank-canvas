import { createFileRoute, redirect, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { startGoogleOAuth, disconnectGoogle } from "@/lib/google.functions";
import { saveDepartmentMenu } from "@/lib/department-menu.functions";
import { Calendar, Sliders, ShieldAlert, Cpu } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { HelpTip } from "@/components/help-tip";
import { useEffect, useRef, useState, useMemo, useCallback, useReducer } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Bot, Loader2, Save, Send, Sparkles, Wand2, ChevronDown, Settings2, RefreshCcw, HelpCircle, ArrowLeft, CheckCircle2, Plus, Trash2, LayoutGrid, Search, UserCircle2, Eye, History, FileText, ShoppingBag, Zap, Share2, BarChart3, Database, Camera, Image as ImageIcon, Globe, Wrench, Phone, RotateCcw, Cpu as CpuIcon, Rocket, X, MessageSquareText } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { brand } from "@/config/brand";
import { buildSystemPrompt } from "@/lib/ai-prompt";
import { enqueueAgentPlaygroundJob } from "@/lib/whatsapp.functions";
import { getAgentAsyncJobFn } from "@/lib/agent-async-jobs.functions";
import { pollAgentAsyncJob } from "@/lib/agent-async-jobs-poll";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";

import { generateAgentConfig, analyzeBusinessBrief, addAgentExample, listAgents, deleteAgent, generateAgentAvatar, updateAgentKnowledgeFiles, saveAgentConfig, updateAgentChannels, createAgent, indexAgentKnowledge, listAgentSuggestions, applyAgentSuggestion, dismissAgentSuggestion, simulateSuggestionFix, runAutoRegressionTests, setAgentStudioMode, getAgentPlanCapabilities, publishAgentDraft, discardAgentDraft, type BriefQuestion, type AgentPromptSuggestionItem } from "@/lib/agent-ai.functions";
import { saveSecretaryConfig } from "@/lib/agent-secretary.functions";
import { ensureSession, mensagemErroSessao } from "@/lib/ensure-session";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { MicDictateButton } from "@/components/mic-dictate-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Pencil } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AvatarBuilder } from "@/components/agente/avatar-builder";
import { AgentAvatar } from "@/components/agente/agent-avatar";
import { AgentCopilotSheet } from "@/components/agente/agent-copilot-sheet";
import { AgentSimpleMode } from "@/components/agente/agent-simple-mode";
import { AgentToolsPanel } from "@/components/agente/agent-tools-panel";
import { AgentSecretaryPanel } from "@/components/agente/agent-secretary-panel";
import { AgentAnalyticsPanel } from "@/components/agente/agent-analytics-panel";
import { AgentVersionsDialog } from "@/components/agente/agent-versions-dialog";
import { AgentChatTrainerDialog } from "@/components/agente/agent-chat-trainer-dialog";
import { useLanguage } from "@/lib/i18n/context";

import { cn } from "@/lib/utils";
import { requirePermission } from "@/lib/route-guards";

const searchSchema = z.object({
  id: z.string().optional(),
  tab: z.string().optional(),
});

export const Route = createFileRoute("/app/agente")({
  beforeLoad: ({ context }) => requirePermission(context, "agente.manage"),
  head: () => ({ meta: [{ title: `${brand.name} — Agente IA Studio` }] }),
  validateSearch: (search: Record<string, unknown>) => searchSchema.parse(search),
  component: AgentePage,
});


type AgentTipo = "qualificacao" | "followup" | "posvenda";

function AgentePage() {
  const { t, tr, language, localeCode } = useLanguage();
  const briefPlaceholder = t(
    "ai.brief_placeholder",
    undefined,
    "Ej: Tengo una panadería artesanal en el centro, abierta de lun a sáb de 6:00 a 20:00. Vendo panes de masa madre, dulces, pasteles por encargo y cestas de desayuno. Hago envíos hasta 5 km. Quiero que la IA atienda en WhatsApp: salude, descubra qué busca el cliente, sugiera combos, confirme la dirección y envíe el enlace de pago. Puede ofrecer el cupón PAN10 cuando tenga sentido.",
  );
  const TIPO_LABELS: Record<AgentTipo, { label: string; sub: string }> = {
    qualificacao: {
      label: t("ai.type_qualificacao_label", undefined, "Calificación"),
      sub: t("ai.type_qualificacao_sub", undefined, "Atiende leads en el embudo de Ventas"),
    },
    followup: {
      label: t("ai.type_followup_label", undefined, "Follow-up"),
      sub: t("ai.type_followup_sub", undefined, "Reengancha leads sin respuesta"),
    },
    posvenda: {
      label: t("ai.type_posvenda_label", undefined, "Postventa"),
      sub: t("ai.type_posvenda_sub", undefined, "Acompaña clientes después de la compra"),
    },
  };
  const ctx = Route.useRouteContext();
  const search = Route.useSearch();
  const searchAgentId = search?.id;
  const searchTab = search?.tab;
  const navigate = useNavigate();
  const companyId = ctx.company?.id;
  const fetchAgents = useServerFn(listAgents);
  const removeAgent = useServerFn(deleteAgent);
  const saveMenu = useServerFn(saveDepartmentMenu);
  const gStart = useServerFn(startGoogleOAuth);
  const gDisc = useServerFn(disconnectGoogle);

  const [activeTab, setActiveTab] = useState<string>(searchTab || "conhecimento");
  const [aiProvider, setAiProvider] = useState("drael");
  const [aiModel, setAiModel] = useState("drael-v1");
  const [temperatura, setTemperatura] = useState(0.5);
  const [agendamentoAtivo, setAgendamentoAtivo] = useState(false);
  const [servicosAgendaveis, setServicosAgendaveis] = useState("");
  const [duracaoPadrao, setDuracaoPadrao] = useState("30 min");
  const [horariosDisponiveis, setHorariosDisponiveis] = useState("");
  const [antecedenciaMin, setAntecedenciaMin] = useState("2 horas");
  const [menuSetoresAtivo, setMenuSetoresAtivo] = useState(false);
  const [menuSetoresTexto, setMenuSetoresTexto] = useState("");
  const [menuSetoresOpcoes, setMenuSetoresOpcoes] = useState<{ numero: string; department_id: string; label: string }[]>([]);
  const [olistCatalogo, setOlistCatalogo] = useState(false);
  const [departments, setDepartments] = useState<{ id: string; nome: string }[]>([]);
  const [produtos, setProdutos] = useState<any[]>([]);
  const [stages, setStages] = useState<any[]>([]);
  const [googleIntegration, setGoogleIntegration] = useState<any>(null);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const generate = useServerFn(generateAgentConfig);
  const analyze = useServerFn(analyzeBusinessBrief);
  const enqueuePlayground = useServerFn(enqueueAgentPlaygroundJob);
  const fetchAsyncJob = useServerFn(getAgentAsyncJobFn);
  const saveExample = useServerFn(addAgentExample);
  const generateAvatar = useServerFn(generateAgentAvatar);
  const persistAgent = useServerFn(saveAgentConfig);
  const persistChannels = useServerFn(updateAgentChannels);
  const addAgent = useServerFn(createAgent);
  const fetchSuggestions = useServerFn(listAgentSuggestions);
  const applySuggestion = useServerFn(applyAgentSuggestion);
  const dismissSuggestion = useServerFn(dismissAgentSuggestion);
  const simulateFix = useServerFn(simulateSuggestionFix);
  const autoTestAll = useServerFn(runAutoRegressionTests);
  const updateStudioMode = useServerFn(setAgentStudioMode);
  const fetchPlanCaps = useServerFn(getAgentPlanCapabilities);
  const persistQuickSecretary = useServerFn(saveSecretaryConfig);
  const publishDraftFn = useServerFn(publishAgentDraft);
  const discardDraftFn = useServerFn(discardAgentDraft);

  const [studioMode, setStudioMode] = useState<"simple" | "advanced">("simple");
  const [confirmSimpleOpen, setConfirmSimpleOpen] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [showXray, setShowXray] = useState(true);
  const [ragChunksCount, setRagChunksCount] = useState<number>(0);
  const [planCaps, setPlanCaps] = useState<{ slug: string; nome: string; modules: Record<string, boolean> }>({
    slug: "business",
    nome: "Business",
    modules: {
      agente_simples: true,
      rag_conhecimento: true,
      secretario_ia: true,
      analises_ia: true,
      agente_avancado: true,
      ferramentas_verificadas: true,
    },
  });

  const [avatarLoading, setAvatarLoading] = useState(false);

  const [agents, setAgents] = useState<any[]>([]);
  const [tipo, setTipo] = useState<AgentTipo>("qualificacao");
  const [loading, setLoading] = useState(true);
  const [hasConfig, setHasConfig] = useState(false);
  const [cfg, setCfg] = useState<any>(null);
  const [liveCfg, setLiveCfg] = useState<any>(null);
  const [testTarget, setTestTarget] = useState<"draft" | "live">("draft");
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const [chatTrainerOpen, setChatTrainerOpen] = useState(false);
  const hasDraft = Boolean(
    liveCfg?.draft_config &&
    typeof liveCfg.draft_config === "object" &&
    Object.keys(liveCfg.draft_config).length > 0,
  );
  const [descricao, setDescricao] = useState("");
  const [generating, setGenerating] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [promptPreview, setPromptPreview] = useState("");
  const [previewDialogOpen, setPreviewDialogOpen] = useState(false);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [togglingChannels, setTogglingChannels] = useState(false);
  const [channelStatus, setChannelStatus] = useState<Record<string, any>>({ enabled: true, whatsapp: true, instagram: true, messenger: true, telegram: true });

  useEffect(() => {
    if (searchTab && ["visao", "conhecimento", "comportamento", "fluxo", "ferramentas", "secretario", "canais", "avancado", "analises"].includes(searchTab)) {
      setActiveTab(searchTab);
    }
  }, [searchTab]);

  useEffect(() => {
    if (!companyId) return;
    void (async () => {
      try {
        const res: any = await fetchPlanCaps({});
        if (res?.modules) setPlanCaps(res);
      } catch {}
    })();
  }, [companyId, fetchPlanCaps]);

  useEffect(() => {
    if (!companyId) return;
    void (async () => {
      try {
        const [{ data: deps }, { data: prods }, { data: stgs }, { data: g }] = await Promise.all([
          supabase.from("department").select("id,nome").eq("company_id", companyId).eq("ativo", true).order("nome"),
          supabase.from("produto").select("id,nome,preco,ativo").eq("company_id", companyId).order("ordem", { ascending: true }),
          supabase.from("crm_stage").select("id,nome,cor,ordem").eq("company_id", companyId).order("ordem", { ascending: true }),
          supabase.from("google_integration").select("company_id,email,conectado,calendar_id,expiry,updated_at").eq("company_id", companyId).maybeSingle(),
        ]);
        if (deps) setDepartments(deps);
        if (prods) setProdutos(prods);
        if (stgs) setStages(stgs);
        setGoogleIntegration(g || null);
      } catch (err) {
        console.warn("[agente] Erro ao carregar dados auxiliares:", err);
      }
    })();
  }, [companyId]);

  async function handleConnectGoogle() {
    setConnectingGoogle(true);
    try {
      const r: any = await gStart({});
      if (!r.ok) return toast.error(r.error || "Falha ao conectar Google");
      window.location.href = r.url;
    } catch (e: any) {
      toast.error(e?.message || "Falha ao conectar Google Agenda");
    } finally {
      setConnectingGoogle(false);
    }
  }

  async function handleDisconnectGoogle() {
    setConnectingGoogle(true);
    try {
      await gDisc({});
      toast.success("Google Agenda desconectado.");
      setGoogleIntegration(null);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao desconectar Google Agenda");
    } finally {
      setConnectingGoogle(false);
    }
  }

  const loadHistory = async () => {
    setLoadingAuditLogs(true);
    try {
      let q = supabase
        .from("audit_log")
        .select("*")
        .in("acao", ["ai_response", "copilot_rule_applied", "agent_config_saved", "agent_teach_saved"])
        .order("created_at", { ascending: false })
        .limit(25);
      if (companyId) q = q.eq("company_id", companyId);
      const { data: logs } = await q;
      setAuditLogs(logs || []);
    } catch (e: any) {
      console.warn("Erro ao buscar histórico:", e);
    } finally {
      setLoadingAuditLogs(false);
    }
  };

  // PRD interview flow
  type Step = "descrever" | "entrevista" | "pronto";
  const [step, setStep] = useState<Step>("descrever");
  const [perguntas, setPerguntas] = useState<BriefQuestion[]>([]);
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [resumoIA, setResumoIA] = useState("");
  const [cobertura, setCobertura] = useState(0);

  // Ajustes finos
  const [tamanhoResposta, setTamanhoResposta] = useState<"curtas" | "medias" | "longas">("curtas");
  const [telefone, setTelefone] = useState("");
  const [palavraPausar, setPalavraPausar] = useState("/pausar");
  const [palavraDespausar, setPalavraDespausar] = useState("/despausar");
  const [responderEmPartes, setResponderEmPartes] = useState(true);
  const [segundosBuffer, setSegundosBuffer] = useState<number>(3);

  // Sugestões de treinamento da IA (Fase B + Regression Replay)
  const [suggestions, setSuggestions] = useState<AgentPromptSuggestionItem[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [simulatingId, setSimulatingId] = useState<string | null>(null);
  const [runningBatchTest, setRunningBatchTest] = useState(false);
  const [simulationDiffs, setSimulationDiffs] = useState<Record<string, {
    new_reply: string;
    previous_reply?: string;
    doubt_resolved: boolean;
    simulated_at: string;
  }>>({});

  const [regrasRigidas, setRegrasRigidas] = useState("");
  const [livre, setLivre] = useState("");
  const [editingLivre, setEditingLivre] = useState(false);

  // Sidebar / Studio state
  const [searchDraft, setSearchDraft] = useState("");
  const searchTerm = useDebounce(searchDraft, 300);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const lastLoadedAgentIdRef = useRef<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentTipo, setNewAgentTipo] = useState<AgentTipo>("qualificacao");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [testInput, setTestInput] = useState("");
  const [testing, setTesting] = useState(false);

  // Correção inline (few-shot)
  const [correctOpen, setCorrectOpen] = useState(false);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [correctIdeal, setCorrectIdeal] = useState("");
  const [correctSaving, setCorrectSaving] = useState(false);

  // Ensinar IA (append direto na base de conhecimento)
  const [teachOpen, setTeachOpen] = useState(false);
  const [teachText, setTeachText] = useState("");
  const [teachSaving, setTeachSaving] = useState(false);
  const [avatarBuilderOpen, setAvatarBuilderOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotInitialPrompt, setCopilotInitialPrompt] = useState<string | null>(null);
  const [justGeneratedFromWizard, setJustGeneratedFromWizard] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const saveKnowledgeFiles = useServerFn(updateAgentKnowledgeFiles);
  const indexKnowledge = useServerFn(indexAgentKnowledge);
  const [indexingKnowledge, setIndexingKnowledge] = useState(false);


  // Auto-scroll do playground

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [chat, testing]);



  const loadSuggestions = useCallback(async (agentId?: string | null) => {
    try {
      setLoadingSuggestions(true);
      const res = await fetchSuggestions({ data: { agentId } });
      setSuggestions(res || []);
    } catch (e: any) {
      console.warn("[agente] Falha ao carregar sugestões:", e?.message);
    } finally {
      setLoadingSuggestions(false);
    }
  }, [fetchSuggestions]);

  const loadRagChunksCount = useCallback(async (agentId?: string | null) => {
    if (!agentId) {
      setRagChunksCount(0);
      return;
    }
    try {
      const { count } = await (supabase as any)
        .from("agent_knowledge_chunks")
        .select("id", { count: "exact", head: true })
        .eq("agent_id", agentId)
        .eq("active", true);
      setRagChunksCount(Number(count || 0));
    } catch {
      setRagChunksCount(0);
    }
  }, []);

  function applyAgentData(rawRow: any) {
    setLiveCfg(rawRow || null);
    const data =
      rawRow?.draft_config && typeof rawRow.draft_config === "object" && !Array.isArray(rawRow.draft_config)
        ? { ...rawRow, ...rawRow.draft_config }
        : rawRow;
    if (data && data.nome_agente && data.nome_agente.trim() && (data.sobre_empresa || data.descricao_negocio)) {
      setHasConfig(true);
      setStep("pronto");
      setCfg(data);
        if (data?.canais_ativos) setChannelStatus({ enabled: true, whatsapp: true, instagram: true, messenger: true, telegram: true, ...data.canais_ativos });
      setStudioMode(data?.studio_mode === "advanced" ? "advanced" : "simple");
      setActiveAgentId(data.id);
      setTipo(data.tipo as AgentTipo);
      setTamanhoResposta((data.tamanho_resposta as any) || "curtas");
      setTelefone(data.telefone_transferencia || "");
      setPalavraPausar(data.palavra_pausar || "/pausar");
      setPalavraDespausar(data.palavra_despausar || "/despausar");
      setResponderEmPartes(data.responder_em_partes ?? true);
      setSegundosBuffer(typeof data.segundos_buffer === "number" ? data.segundos_buffer : 3);
      setRegrasRigidas(data.regras_rigidas || "");
      setPromptPreview(buildSystemPrompt(data as any, { responderEmPartes: data.responder_em_partes ?? true, produtos: [] }));
      setLivre(composeKnowledge(data));
      setAiProvider(data.ai_provider || "gemini");
      const normalizedModel = !data.ai_model || data.ai_model.includes("2.0") || data.ai_model.includes("1.5") || data.ai_model.includes("2.5") ? "gemini-3.5-flash-lite" : data.ai_model.replace(/^google\//, "");
      setAiModel(normalizedModel);
      setTemperatura(typeof data.temperatura === "number" ? data.temperatura : 0.5);
      setAgendamentoAtivo(Boolean(data.agendamento_ativo));
      setServicosAgendaveis(data.servicos_agendaveis || "");
      setDuracaoPadrao(data.duracao_padrao || "30 min");
      setHorariosDisponiveis(data.horarios_disponiveis || "");
      setAntecedenciaMin(data.antecedencia_min || "2 horas");
      setMenuSetoresAtivo(Boolean(data.menu_setores_ativo));
      setMenuSetoresTexto(data.menu_setores_texto || "");
      setMenuSetoresOpcoes(Array.isArray(data.menu_setores_opcoes) ? data.menu_setores_opcoes : []);
      setOlistCatalogo(Boolean(data.olist_catalogo));
      loadSuggestions(data.id);
      void loadRagChunksCount(data.id);
    } else if (data) {
      setAiProvider(data.ai_provider || "gemini");
      const normalizedModel = !data.ai_model || data.ai_model.includes("2.0") || data.ai_model.includes("1.5") || data.ai_model.includes("2.5") ? "gemini-3.5-flash-lite" : data.ai_model.replace(/^google\//, "");
      setAiModel(normalizedModel);
      setTemperatura(typeof data.temperatura === "number" ? data.temperatura : 0.5);
      setAgendamentoAtivo(Boolean(data.agendamento_ativo));
      setServicosAgendaveis(data.servicos_agendaveis || "");
      setDuracaoPadrao(data.duracao_padrao || "30 min");
      setHorariosDisponiveis(data.horarios_disponiveis || "");
      setAntecedenciaMin(data.antecedencia_min || "2 horas");
      setMenuSetoresAtivo(Boolean(data.menu_setores_ativo));
      setMenuSetoresTexto(data.menu_setores_texto || "");
      setMenuSetoresOpcoes(Array.isArray(data.menu_setores_opcoes) ? data.menu_setores_opcoes : []);
      setOlistCatalogo(Boolean(data.olist_catalogo));
      setCfg(data);
      if (data?.canais_ativos) setChannelStatus({ enabled: true, whatsapp: true, instagram: true, messenger: true, telegram: true, ...data.canais_ativos });
      setStudioMode(data?.studio_mode === "advanced" ? "advanced" : "simple");
      setActiveAgentId(data.id);
      setSegundosBuffer(typeof data.segundos_buffer === "number" ? data.segundos_buffer : 3);
      setRegrasRigidas(data.regras_rigidas || "");
      setLivre(composeKnowledge(data));
      // Garante que o prompt preview seja atualizado se a config mudar
      setPromptPreview(buildSystemPrompt(data as any, { responderEmPartes: data.responder_em_partes ?? true, produtos: [] }));
      loadSuggestions(data.id);
      void loadRagChunksCount(data.id);
    } else {
      setHasConfig(false);
      setCfg(null);
      setLivre("");
      setSuggestions([]);
    }
  }

  // Hook local useDebounce para busca
  function useDebounce<T>(value: T, delay: number): T {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);
    useEffect(() => {
      const handler = setTimeout(() => {
        setDebouncedValue(value);
      }, delay);
      return () => {
        clearTimeout(handler);
      };
    }, [value, delay]);
    return debouncedValue;
  }




  async function loadAgents(targetIdToSelect?: string) {
    if (!companyId) return;
    try {
      const { data, error } = await supabase
        .from("agent_config")
        .select("*")
        .eq("company_id", companyId)
        .order("updated_at", { ascending: false });

      if (error) throw error;
      
      setAgents(data || []);
      
      // Se não tem agente ativo selecionado, tenta selecionar o target ou o default ou o primeiro
      if ((targetIdToSelect || !activeAgentId) && data && data.length > 0) {
        const def = targetIdToSelect 
          ? data.find(a => a.id === targetIdToSelect) 
          : (data.find(a => a.is_default) || data[0]);
        
        if (def) {
          lastLoadedAgentIdRef.current = def.id;
          setActiveAgentId(def.id);
          setTipo(def.tipo as AgentTipo);
          void reload(def.id);
        }
      }

    } catch (e: any) {
      toast.error(t("ai.error_loading_agents", undefined, "Error al cargar los agentes"));
    } finally {
      setLoading(false);
    }
  }

  async function reload(agentId?: string | null) {
    if (!companyId) {
      setLoading(false);
      return;
    }

    const targetId = agentId || activeAgentId;
    if (!targetId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Sempre busca do banco para evitar dados obsoletos
      const { data, error } = await supabase
        .from("agent_config")
        .select("*")
        .eq("id", targetId)
        .maybeSingle();

      if (error) throw error;
      
      if (data) {
        applyAgentData(data);
        // Atualiza o item na lista de agentes se ele já existir
        setAgents(prev => prev.map(a => a.id === data.id ? data : a));
      } else {
        setHasConfig(false);
        setCfg(null);
      }

      if (agentId && agentId !== activeAgentId) {
        setChat([]);
        setTestInput("");
      }
      setAvatarLoading(false);
    } catch (e: any) {
      toast.error(e?.message || t("ai.error_loading_agent", undefined, "Error al cargar el agente"));
    } finally {
      setLoading(false);
    }
  }



  async function handleGenerateAvatar() {
    if (!activeAgentId) return;
    setAvatarLoading(true);
    try {
      const r = await generateAvatar({ data: { agentId: activeAgentId } });
      setCfg((prev: any) => ({ ...prev, avatar_url: r.avatarUrl }));
      // Invalida o cache local da lista para que a mudança apareça na barra lateral
      setAgents(prev => prev.map(a => a.id === activeAgentId ? { ...a, avatar_url: r.avatarUrl } : a));
      toast.success("Avatar gerado com sucesso!");
    } catch (e: any) {
      toast.error(e?.message || "Erro ao gerar avatar");
    } finally {
      setAvatarLoading(false);
    }
  }



  useEffect(() => { 
    if (searchAgentId) {
      void loadAgents(searchAgentId);
    } else if (activeAgentId) {
      if (lastLoadedAgentIdRef.current !== activeAgentId) {
        lastLoadedAgentIdRef.current = activeAgentId;
        void reload(activeAgentId);
      }
    } else if (companyId) {
      void loadAgents();
    }
  }, [companyId, searchAgentId, activeAgentId]);



  async function runAnalyze() {
    if (descricao.trim().length < 20) {
      return toast.error(
        t("ai.brief_too_short", undefined, "Cuéntanos un poco más sobre el negocio (mínimo ~20 caracteres)."),
      );
    }
    setAnalyzing(true);
    try {
      const a: any = await analyze({ data: { descricao, respostas: {}, language, agentId: activeAgentId } });
      setResumoIA(a.resumo || "");
      setCobertura(a.cobertura || 0);
      setPerguntas(a.perguntas || []);
      if (a.pronto || !a.perguntas?.length) {
        // já dá pra gerar direto
        await runGenerate({});
      } else {
        setStep("entrevista");
      }
    } catch (e: any) {
      toast.error(e?.message || t("ai.analyze_failed", undefined, "Error al analizar"));
    } finally {
      setAnalyzing(false);
    }
  }

  async function runGenerate(extraRespostas: Record<string, string>) {
    setGenerating(true);
    try {
      const merged = { ...respostas, ...extraRespostas };
      const r: any = await generate({ data: { descricao, respostas: merged, language, agentId: activeAgentId } });
      setCfg((prev: any) => ({
        ...(prev || {}),
        ...r.config,
        idioma: prev?.idioma || r.language || language,
      }));
      setPromptPreview(r.promptPreview);
      setHasConfig(true);
      setStep("pronto");
      setJustGeneratedFromWizard(true);
      toast.success(
        t("ai.generated_success", undefined, "¡Listo! La base de tu agente IA fue generada según tu negocio."),
      );
    } catch (e: any) {
      toast.error(e?.message || t("ai.generate_failed", undefined, "Error al generar la configuración"));
    } finally {
      setGenerating(false);
    }
  }

  async function submitEntrevista() {
    // valida obrigatórias
    const faltando = perguntas.filter((q) => q.obrigatoria && !(respostas[q.id] || "").trim());
    if (faltando.length) {
      return toast.error(`${t("ai.missing_answer_prefix", undefined, "Faltó responder:")} ${faltando[0].pergunta}`);
    }
    await runGenerate(respostas);
  }


  async function handleToggleChannel(
    key: "enabled" | "whatsapp" | "instagram" | "messenger" | "telegram",
    val: boolean,
  ) {
    const prevStatus = { ...channelStatus };
    const nextStatus = { ...channelStatus, [key]: val };
    setChannelStatus(nextStatus);
    setCfg((prev: any) =>
      prev
        ? {
            ...prev,
            canais_ativos: {
              ...(prev.canais_ativos && typeof prev.canais_ativos === "object" ? prev.canais_ativos : {}),
              ...nextStatus,
            },
          }
        : prev,
    );

    if (!activeAgentId) return;
    setTogglingChannels(true);
    try {
      await ensureSession();
      const res: any = await persistChannels({
        data: { agentId: activeAgentId, patch: { [key]: val } },
      });
      if (res?.canais_ativos) {
        setChannelStatus(res.canais_ativos);
        setCfg((prev: any) => (prev ? { ...prev, canais_ativos: res.canais_ativos } : prev));
        setAgents((prev) =>
          prev.map((a) => (a.id === activeAgentId ? { ...a, canais_ativos: res.canais_ativos } : a)),
        );
      }
      if (key === "enabled") {
        toast.success(
          val
            ? tr("Agente IA encendido", "Agente IA ligado", "AI Agent enabled")
            : tr("Agente IA apagado (no responderá en ningún canal)", "Agente IA desligado (não responderá em nenhum canal)", "AI Agent disabled (will not reply on any channel)"),
        );
      } else {
        const labels: Record<string, string> = {
          whatsapp: "WhatsApp",
          instagram: "Instagram Direct",
          messenger: "Messenger",
          telegram: "Telegram",
        };
        toast.success(
          val
            ? `${labels[key]} ${tr("activado para este agente", "ativado para este agente", "enabled for this agent")}`
            : `${labels[key]} ${tr("desactivado para este agente", "desativado para este agente", "disabled for this agent")}`,
        );
      }
    } catch (e: any) {
      setChannelStatus(prevStatus);
      setCfg((prev: any) =>
        prev
          ? {
              ...prev,
              canais_ativos: {
                ...(prev.canais_ativos && typeof prev.canais_ativos === "object" ? prev.canais_ativos : {}),
                ...prevStatus,
              },
            }
          : prev,
      );
      toast.error(mensagemErroSessao(e, tr("No se pudo cambiar el estado del canal", "Falha ao atualizar canal", "Failed to update channel")));
    } finally {
      setTogglingChannels(false);
    }
  }

  async function save() {
    if (!companyId || !cfg) return;
    setSaving(true);
    const payload = {
      ...cfg,
      sobre_empresa: livre || cfg?.sobre_empresa || "",
      segmento: cfg?.segmento ?? "",
      regiao_horario: cfg?.regiao_horario ?? "",
      produtos_servicos: cfg?.produtos_servicos ?? "",
      pode_fazer: cfg?.pode_fazer ?? "",
      nao_pode_fazer: cfg?.nao_pode_fazer ?? "",
      tipo,
      tamanho_resposta: tamanhoResposta,
      telefone_transferencia: telefone,
      palavra_pausar: palavraPausar,
      palavra_despausar: palavraDespausar,
      responder_em_partes: responderEmPartes,
      segundos_buffer: segundosBuffer,
      regras_rigidas: regrasRigidas,
      is_default: cfg?.is_default ?? (tipo === "qualificacao"),
      nome: cfg?.nome || cfg?.nome_agente || TIPO_LABELS[tipo].label,
      canais_ativos: channelStatus,
      ai_provider: aiProvider,
      ai_model: aiModel,
      temperatura,
      agendamento_ativo: agendamentoAtivo,
      servicos_agendaveis: servicosAgendaveis,
      duracao_padrao: duracaoPadrao,
      horarios_disponiveis: horariosDisponiveis,
      antecedencia_min: antecedenciaMin,
      menu_setores_ativo: menuSetoresAtivo,
      menu_setores_texto: menuSetoresTexto,
      menu_setores_opcoes: menuSetoresOpcoes,
      olist_catalogo: olistCatalogo,
    };
    const { id: _id, user_id: _u, company_id: _c, updated_at: _ua, ...rest } = payload;
    const savePayload = { 
      company_id: companyId, 
      user_id: ctx.user.id, 
      ...rest,
      nome_agente: cfg?.nome_agente || TIPO_LABELS[tipo].label,
      canais_ativos: channelStatus,
      ai_provider: aiProvider,
      ai_model: aiModel,
      temperatura,
      agendamento_ativo: agendamentoAtivo,
      servicos_agendaveis: servicosAgendaveis,
      duracao_padrao: duracaoPadrao,
      horarios_disponiveis: horariosDisponiveis,
      antecedencia_min: antecedenciaMin,
      menu_setores_ativo: menuSetoresAtivo,
      menu_setores_texto: menuSetoresTexto,
      menu_setores_opcoes: menuSetoresOpcoes,
      olist_catalogo: olistCatalogo,
    };

    try {
      await ensureSession();
      const wasNew = !activeAgentId;
      const res: any = await persistAgent({
        data: {
          id: activeAgentId,
          payload: savePayload,
          saveMode: wasNew ? "publish" : "draft",
        },
      });
      const targetAgentId = activeAgentId || res?.id;
      if (res?.config) {
        applyAgentData(res.config);
      }
      if (wasNew && targetAgentId) {
        setActiveAgentId(targetAgentId);
        await loadAgents(targetAgentId);
      }

      if (targetAgentId) {
        try {
          await saveMenu({ data: {
            agent_config_id: targetAgentId,
            ativo: Boolean(menuSetoresAtivo),
            texto: String(menuSetoresTexto || ""),
            opcoes: menuSetoresOpcoes,
          } });
        } catch (menuErr) {
          console.warn("[agente.save] Aviso ao salvar menu de setores:", menuErr);
        }
      }
    } catch (e: any) {
      setSaving(false);
      return toast.error(mensagemErroSessao(e, t("ai.save_config_failed", undefined, "Error al guardar la configuración")));
    }
    setSaving(false);
    toast.success(
      activeAgentId
        ? tr(
            "Borrador guardado. Pruébalo en 'Probar agente' y pulsa 'Publicar actualización' para activarlo en WhatsApp.",
            "Rascunho salvo. Teste em 'Testar agente' e clique em 'Publicar atualização' para ativar no WhatsApp.",
            "Draft saved. Test it in 'Test agent' and click 'Publish update' to activate it on WhatsApp.",
          )
        : t("ai.config_saved", undefined, "Configuración guardada"),
    );
    setPromptPreview(buildSystemPrompt(payload as any, { responderEmPartes, produtos: [] }));
  }

  async function handlePublishDraft() {
    if (!activeAgentId || publishingDraft) return;
    setPublishingDraft(true);
    try {
      const res: any = await publishDraftFn({ data: { agentId: activeAgentId } });
      if (res?.config) applyAgentData(res.config);
      setTestTarget("draft");
      toast.success(
        res?.versionNumber
          ? `¡Actualización publicada en WhatsApp (v${res.versionNumber})!`
          : "¡Actualización publicada en WhatsApp!",
      );
    } catch (e: any) {
      toast.error(e?.message || "Error al publicar la actualización.");
    } finally {
      setPublishingDraft(false);
    }
  }

  async function handleDiscardDraft() {
    if (!activeAgentId || discardingDraft) return;
    setDiscardingDraft(true);
    try {
      const res: any = await discardDraftFn({ data: { agentId: activeAgentId } });
      if (res?.config) applyAgentData(res.config);
      setTestTarget("draft");
      toast.success(
        tr(
          "Borrador descartado. Se restauró la versión en vivo.",
          "Rascunho descartado. A versão ao vivo foi restaurada.",
          "Draft discarded. Live version restored.",
        ),
      );
    } catch (e: any) {
      toast.error(e?.message || "Error al descartar el borrador.");
    } finally {
      setDiscardingDraft(false);
    }
  }

  async function handleApplySuggestion(sug: AgentPromptSuggestionItem) {
    try {
      const res = await applySuggestion({
        data: {
          suggestionId: sug.id,
          agentId: activeAgentId,
          ruleText: sug.regra_sugerida,
          tipo,
        },
      });
      if (res?.regras_rigidas) {
        setRegrasRigidas(res.regras_rigidas);
      } else {
        const next = regrasRigidas ? `${regrasRigidas}\n- ${sug.regra_sugerida}` : `- ${sug.regra_sugerida}`;
        setRegrasRigidas(next);
      }
      setSuggestions((prev) => prev.filter((s) => s.id !== sug.id));
      toast.success("¡Regla agregada con éxito a las Reglas Rígidas!");
    } catch (e: any) {
      toast.error(e?.message || "Error al aplicar regla sugerida");
    }
  }

  async function handleDismissSuggestion(id: string) {
    try {
      await dismissSuggestion({ data: { suggestionId: id } });
      setSuggestions((prev) => prev.filter((s) => s.id !== id));
      toast.success("Sugerencia descartada");
    } catch (e: any) {
      toast.error(e?.message || "Error al descartar sugerencia");
    }
  }

  async function handleSimulateFix(sug: AgentPromptSuggestionItem) {
    try {
      setSimulatingId(sug.id);
      const res = await simulateFix({
        data: {
          suggestionId: sug.id,
          candidateRule: sug.regra_sugerida,
          agentId: activeAgentId,
          tipo,
        },
      });
      if (res?.ok) {
        setSimulationDiffs((prev) => ({
          ...prev,
          [sug.id]: {
            new_reply: res.new_reply,
            previous_reply: res.previous_reply || sug.previous_reply,
            doubt_resolved: res.doubt_resolved,
            simulated_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        }));
        if (res.doubt_resolved) {
          toast.success("✅ Simulación completada: ¡La regla resuelve la ambigüedad con éxito!");
        } else {
          toast.warning("⚠️ Simulación completada: La IA aún detectó dudas. Revisa la redacción de la regla.");
        }
      }
    } catch (e: any) {
      toast.error(e?.message || "Error al simular fix");
    } finally {
      setSimulatingId(null);
    }
  }

  async function handleRunBatchTests() {
    try {
      setRunningBatchTest(true);
      const res = await autoTestAll({
        data: {
          agentId: activeAgentId,
          tipo,
        },
      });
      if (res?.results?.length) {
        const nextDiffs: Record<string, any> = { ...simulationDiffs };
        for (const item of res.results) {
          if (item?.suggestionId && item.new_reply) {
            nextDiffs[item.suggestionId] = {
              new_reply: item.new_reply,
              previous_reply: item.previous_reply,
              doubt_resolved: item.doubt_resolved,
              simulated_at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            };
          }
        }
        setSimulationDiffs(nextDiffs);
        toast.success(`⚡ Pruebas automáticas: ${res.resolved} de ${res.total} sugerencias resueltas exitosamente.`);
      } else {
        toast.info("No hay sugerencias pendientes para probar.");
      }
    } catch (e: any) {
      toast.error(e?.message || "Error al ejecutar pruebas automáticas");
    } finally {
      setRunningBatchTest(false);
    }
  }

  async function runTest(overrideMsg?: string) {
    const msg = (typeof overrideMsg === "string" ? overrideMsg : testInput).trim();
    if (!msg || testing) return;
    const nextChat: ChatMsg[] = [...chat, { role: "user", content: msg }];
    setChat(nextChat);
    setTestInput("");
    setTesting(true);
    try {
      const history = chat.map((m) => ({ role: m.role, content: m.content }));
      const liveDraft = {
        ...(cfg || {}),
        regras_rigidas: regrasRigidas,
        sobre_empresa: livre,
        tamanho_resposta: tamanhoResposta,
        responder_em_partes: responderEmPartes,
        segundos_buffer: segundosBuffer,
        ai_provider: aiProvider,
        ai_model: aiModel,
        temperatura,
        agendamento_ativo: agendamentoAtivo,
        menu_setores_ativo: menuSetoresAtivo,
        olist_catalogo: olistCatalogo,
      };
      const activeSimCfg = testTarget === "live" && liveCfg ? liveCfg : liveDraft;
      const queued = await enqueuePlayground({ data: { message: msg, tipo, agentId: activeAgentId, draftCfg: activeSimCfg, history } });
      if ((queued as any)?.ok === false || !(queued as any)?.jobId) {
        throw new Error((queued as any)?.error || "No se pudo encolar la simulación.");
      }
      const r = await pollAgentAsyncJob<any>(fetchAsyncJob, (queued as any).jobId);
      if ((r as any)?.ok === false || (r as any)?.error) {
        throw new Error((r as any)?.error || "No se pudo obtener respuesta de la IA.");
      }
      const parts = Array.isArray((r as any)?.parts) && (r as any).parts.length
        ? (r as any).parts
        : [(r as any)?.reply || ""].filter(Boolean);
      setChat((c) => [...c, { role: "assistant", content: parts.join("\n\n"), parts, xray: (r as any)?.xray }]);
      if ((r as any)?.sugestao) {
        toast.info("💡 La IA detectó una oportunidad de mejora y generó una sugerencia de entrenamiento.");
        loadSuggestions(activeAgentId);
      }
    } catch (e: any) {
      toast.error(e?.message || "Falha");
      setChat((c) => c.slice(0, -1));
      setTestInput(msg);
    } finally {
      setTesting(false);
    }
  }

  function openCorrect(assistantIdx: number) {
    setCorrectIndex(assistantIdx);
    setCorrectIdeal(chat[assistantIdx]?.content || "");
    setCorrectOpen(true);
  }

  async function submitCorrection() {
    if (correctIndex === null) return;
    const ideal = correctIdeal.trim();
    if (!ideal) return toast.error("Escreva como o agente deveria ter respondido.");
    // pega a última mensagem do cliente antes desta resposta
    let clienteMsg = "";
    for (let i = correctIndex - 1; i >= 0; i--) {
      if (chat[i].role === "user") { clienteMsg = chat[i].content; break; }
    }
    if (!clienteMsg) return toast.error("Não achei a mensagem do cliente correspondente.");
    setCorrectSaving(true);
    try {
      await saveExample({ data: { tipo, cliente: clienteMsg, agente: ideal, agentId: activeAgentId || undefined } });
      setChat((c) => c.map((m, i) => (i === correctIndex ? { ...m, content: ideal, parts: [ideal] } : m)));
      toast.success("Exemplo salvo — o agente vai usar isso como referência.");
      setCorrectOpen(false);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao salvar exemplo");
    } finally {
      setCorrectSaving(false);
    }
  }


  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeAgentId || !companyId) return;

    setUploadingFile(true);
    try {
      const fileName = `${companyId}/${activeAgentId}/${Date.now()}-${file.name}`;
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("agent-knowledge")
        .upload(fileName, file);

      if (uploadError) throw uploadError;

      const { data: signed } = await supabase.storage
        .from("agent-knowledge")
        .createSignedUrl(fileName, 60 * 60 * 24 * 365 * 10); // 10 years

      const newFile = {
        name: file.name,
        path: fileName,
        url: signed?.signedUrl,
        size: file.size,
        type: file.type,
        uploadedAt: new Date().toISOString()
      };

      const currentFiles = Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files : [];
      const nextFiles = [...currentFiles, newFile];

      await saveKnowledgeFiles({ data: { agentId: activeAgentId, files: nextFiles } });
      setCfg((prev: any) => ({ ...prev, knowledge_files: nextFiles }));

      // Extrai o texto do arquivo para a IA realmente ler o conteúdo
      setIndexingKnowledge(true);
      try {
        const idx: any = await indexKnowledge({ data: { agentId: activeAgentId } });
        if (idx?.files) setCfg((prev: any) => ({ ...prev, knowledge_files: idx.files }));
        void loadRagChunksCount(activeAgentId);
        if (idx?.failed > 0) {
          toast.warning("Arquivo enviado, mas parte do conteúdo não pôde ser lida (ex.: PDF de imagem).");
        } else {
          toast.success(`Arquivo enviado e indexado (${idx?.chars ?? 0} caracteres de conhecimento).`);
        }
      } catch {
        toast.warning("Arquivo enviado, mas a indexação falhou. Use 'Reindexar base'.");
      } finally {
        setIndexingKnowledge(false);
      }
    } catch (e: any) {
      toast.error("Erro no upload: " + e.message);
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  async function handleDeleteFile(filePath: string) {
    if (!activeAgentId) return;
    try {
      const { error: storageError } = await supabase.storage
        .from("agent-knowledge")
        .remove([filePath]);

      if (storageError) throw storageError;

      const nextFiles = (Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files : []).filter((f: any) => f.path !== filePath);
      await saveKnowledgeFiles({ data: { agentId: activeAgentId, files: nextFiles } });
      setCfg((prev: any) => ({ ...prev, knowledge_files: nextFiles }));
      toast.success("Arquivo removido.");
    } catch (e: any) {
      toast.error("Erro ao remover arquivo: " + e.message);
    }
  }

  async function saveTeach() {
    if (!companyId || !cfg) return;
    const txt = teachText.trim();
    if (!txt) return toast.error(tr("Escribe lo que la IA debe aprender.", "Escreva o que a IA deve aprender.", "Write what the AI should learn."));
    setTeachSaving(true);
    try {
      const nextLivre = (livre?.trim() ? livre.trim() + "\n\n" : "") + txt;
      setLivre(nextLivre);

      const payload = {
        ...cfg,
        sobre_empresa: nextLivre,
      };
      await persistAgent({ data: { id: activeAgentId, payload } });

      setCfg((prev: any) => ({ ...(prev || {}), sobre_empresa: nextLivre }));
      setPromptPreview(buildSystemPrompt({ ...(cfg || {}), sobre_empresa: nextLivre } as any, { responderEmPartes, produtos: [] }));

      // Registrar en audit_log para trazabilidad en el Historial
      try {
        await supabase.from("audit_log").insert({
          company_id: companyId,
          user_id: ctx.user.id,
          acao: "agent_teach_saved",
          detalhes: {
            descricao: `Entrenamiento rápido añadido: "${txt.slice(0, 120)}${txt.length > 120 ? '...' : ''}"`,
            agent_id: activeAgentId,
            agent_nome: cfg?.nome_agente,
          }
        });
      } catch {}

      toast.success(tr("Conocimiento añadido — el agente ya lo sabe.", "Conhecimento adicionado — o agente já sabe disso.", "Knowledge added — the agent now knows this."));
      setTeachOpen(false);
      setTeachText("");
    } catch (e: any) {
      toast.error(e?.message || tr("Fallo al guardar conocimiento", "Falha ao salvar conhecimento", "Failed to save knowledge"));
    } finally {
      setTeachSaving(false);
    }
  }

  async function createNewAgent() {
    if (!newAgentName.trim()) return toast.error(t("ai.enter_agent_name", undefined, "Escribe el nombre del agente"));
    setSaving(true);
    try {
      const data = await addAgent({ data: { nome: newAgentName, tipo: newAgentTipo, descricao: descricao.trim(), language } });
      
      toast.success(t("ai.agent_created_success", undefined, "Agente creado con éxito"));
      setNewAgentOpen(false);
      setNewAgentName("");
      setDescricao("");
      setActiveAgentId(data.id);
      await loadAgents(data.id);
      await reload(data.id);
    } catch (e: any) {
      toast.error(e.message || t("ai.agent_create_error", undefined, "Error al crear el agente"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAgent(id: string) {
    setSaving(true);
    try {
      await removeAgent({ data: { id } });
      toast.success(t("ai.agent_deleted", undefined, "Agente eliminado"));
      if (activeAgentId === id) setActiveAgentId(null);
      await loadAgents();
      await reload(null);
    } catch (e: any) {
      toast.error(t("ai.agent_delete_error", undefined, "Error al eliminar el agente"));
    } finally {
      setSaving(false);
      setDeletingId(null);
    }
  }

  const studioHeader = (
    <div className="max-w-4xl mx-auto mb-6">
      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
        <Bot className="size-3.5" />
        <span>{t("ai.agent_studio", undefined, "Agente Studio")}</span>
        <span>/</span>
        <span className="text-foreground font-medium">{cfg?.nome_agente || t("ai.agent", undefined, "Agente")}</span>
      </div>
    </div>
  );

  const studioSidebar = (
    <div className="w-full lg:w-72 shrink-0 flex flex-col gap-4 border-r border-[var(--border)] pr-6 mb-6 lg:mb-0">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold">{t("ai.agent_studio", undefined, "Agente Studio")}</h2>
          <Button size="icon" variant="ghost" onClick={() => setNewAgentOpen(true)} className="size-8">
            <Plus className="size-4" />
          </Button>
        </div>
        
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input 
            placeholder={t("ai.search_agent", undefined, "Buscar agente...")} 
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            className="pl-9 h-9 text-xs"
          />
        </div>
      </div>

      <ScrollArea className="flex-1 -mr-2 pr-2">
        <div className="space-y-1">
          {agents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center space-y-2 mt-2">
              <Bot className="size-6 mx-auto text-muted-foreground/60" />
              <p className="text-xs font-medium text-foreground">
                {t("ai.no_agents_yet", undefined, "Sin agentes configurados")}
              </p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {t("ai.no_agents_sidebar_hint", undefined, "Describe tu negocio a la derecha o haz clic en + para crear tu primer bot.")}
              </p>
            </div>
          ) : (
            agents
              .filter(a => a.nome_agente?.toLowerCase().includes(searchTerm.toLowerCase()))
              .map((agent) => (
                <div 
                  key={agent.id}
                  className={cn(
                    "group flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors",
                    activeAgentId === agent.id ? "bg-[var(--brand)] text-white" : "hover:bg-[var(--panel-2)]"
                  )}
                  onClick={() => setActiveAgentId(agent.id)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={cn(
                      "size-8 rounded-full flex items-center justify-center shrink-0 overflow-hidden",
                      activeAgentId === agent.id ? "bg-white/20" : "bg-[var(--panel)]"
                    )}>
                      <AgentAvatar 
                        avatarUrl={agent.avatar_url} 
                        traits={agent.avatar_traits} 
                        fallbackName={agent.nome_agente || "IA"}
                        size={32} 
                      />
                    </div>

                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{agent.nome_agente || t("ai.unnamed_agent", undefined, "Sin nombre")}</p>
                      <p className={cn(
                        "text-[10px] truncate",
                        activeAgentId === agent.id ? "text-white/70" : "text-muted-foreground"
                      )}>
                        {TIPO_LABELS[agent.tipo as AgentTipo]?.label || agent.tipo}
                      </p>
                    </div>
                  </div>
                  
                  {!agent.is_default && (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingId(agent.id);
                      }}
                      className={cn(
                        "opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/20 rounded transition-all",
                        activeAgentId === agent.id ? "text-white" : "text-muted-foreground hover:text-red-500"
                      )}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))
          )}
        </div>
      </ScrollArea>
    </div>
  );

  if (loading && agents.length === 0) return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="size-8 animate-spin text-[var(--brand)]" />
        <p className="text-sm text-muted-foreground animate-pulse">{t("ai.loading_studio", undefined, "Cargando Studio...")}</p>
      </div>
    </div>
  );

    if (loading && activeAgentId) {
      return (
        <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
          {studioSidebar}
          <div className="flex-1 space-y-8 p-6 max-w-4xl mx-auto w-full">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-6">
              <div className="flex items-center gap-4">
                <Skeleton className="size-16 rounded-2xl" />
                <div className="space-y-2">
                  <Skeleton className="h-6 w-48" />
                  <Skeleton className="h-4 w-32" />
                </div>
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-8 w-24 rounded-lg" />
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
            </div>
            
            <div className="space-y-6">
              <Skeleton className="h-10 w-full rounded-lg" />
              <div className="grid grid-cols-3 gap-4">
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-24 rounded-xl" />
              </div>
              <Skeleton className="h-[400px] w-full rounded-xl" />
            </div>
          </div>
        </div>
      );
    }




  // ---------- Tela inicial: descrição livre → análise PRD ----------
  if (!hasConfig) {
    // Se estiver carregando e não tivermos config ainda, mostra Skeleton de setup
    if (loading) {
      return (
        <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
          {studioSidebar}
          <div className="flex-1 space-y-8 p-6 max-w-2xl mx-auto w-full">
            <div className="space-y-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-10 w-64" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          </div>
        </div>
      );
    }

    if (step === "entrevista") {
      return (
        <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
          {studioSidebar}
          <div className="flex-1 space-y-6 max-w-2xl mx-auto">
            {studioHeader}

            <header className="space-y-2 pt-2">
              <button
                onClick={() => setStep("descrever")}
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <ArrowLeft className="size-3" /> {t("ai.back_and_rewrite", undefined, "Volver y reescribir")}
              </button>
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--brand-text)]">
                <HelpCircle className="size-3.5" /> {t("ai.missing_details", undefined, "Faltan algunos detalles")}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold">
                {t("ai.help_avoid_wrong_answers", undefined, "Para que la IA no responda mal, ayúdame con esto")}
              </h1>
              {resumoIA && (
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{t("ai.understood_so_far", undefined, "Entendí hasta aquí:")}</span> {resumoIA}
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <div className="h-1.5 flex-1 rounded-full bg-[var(--panel-2)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--brand)] transition-all"
                    style={{ width: `${Math.max(15, cobertura)}%` }}
                  />
                </div>
                <span className="text-[11px] text-muted-foreground tabular-nums">{cobertura}%</span>
              </div>
            </header>

            <div className="space-y-3">
              {perguntas.map((q) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <Label className="text-sm font-medium leading-snug">
                      {q.pergunta}
                      {q.obrigatoria && <span className="text-[var(--brand-text)] ml-1">*</span>}
                    </Label>
                  </div>
                  {q.porque && (
                    <p className="text-[11.5px] text-muted-foreground">
                      <span className="font-medium">{t("ai.why_it_matters", undefined, "Por qué importa:")}</span> {q.porque}
                    </p>
                  )}
                  <Textarea
                    value={respostas[q.id] || ""}
                    onChange={(e) => setRespostas((r) => ({ ...r, [q.id]: e.target.value }))}
                    placeholder={q.exemplo ? `${t("ai.example_prefix", undefined, "Ej:")} ${q.exemplo}` : ""}
                    rows={2}
                    className="text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
              <button
                onClick={() => runGenerate(respostas)}
                disabled={generating}
                className="text-xs text-muted-foreground underline disabled:opacity-50"
              >
                {t("ai.skip_and_generate", undefined, "Omitir y generar con lo que tengo")}
              </button>
              <Button onClick={submitEntrevista} disabled={generating} size="lg">
                {generating ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Wand2 className="size-4 mr-2" />}
                {t("ai.generate_ai_agent", undefined, "Generar atención de la IA")}
              </Button>
            </div>
          </div>
        </div>
      );
    }
    
    // Se estiver carregando mas tem agentes, não mostra o setup até terminar de carregar o cfg
    if (loading && agents.length > 0) {
      return (
        <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
          {studioSidebar}
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="size-8 animate-spin text-[var(--brand)] opacity-20" />
          </div>
        </div>
      );
    }


    return (
      <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
        {studioSidebar}
        <div className="flex-1 space-y-6 max-w-3xl mx-auto">
          {studioHeader}
          <header className="space-y-2 text-center pt-4">

          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--brand-text)]">
            <Sparkles className="size-3.5" /> {t("ai.ai_agent_badge", undefined, "Agente IA")}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("ai.tell_about_business", undefined, "Cuéntanos sobre tu negocio")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("ai.tell_about_business_desc", undefined, "Escríbelo a tu manera. La IA lo leerá, verá qué falta y te preguntará antes de armar el agente — para que no responda mal después.")}
          </p>
        </header>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Label className="text-sm font-medium">
              {t("ai.describe_business_label", undefined, "Describe tu negocio, cómo atiendes y qué debe hacer la IA")}
            </Label>
            <MicDictateButton
              onTranscript={(t) =>
                setDescricao((prev) => (prev.trim() ? prev.trim() + " " + t : t))
              }
              disabled={analyzing || generating}
            />
          </div>
          <Textarea
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder={briefPlaceholder}
            rows={10}
            className="text-sm leading-relaxed"
          />
          <p className="text-[11px] text-muted-foreground">
            {t("ai.dictate_hint_prefix", undefined, "Consejo: haz clic en")} <strong>{t("ai.dictate_voice", undefined, "Dictar por voz")}</strong> {t("ai.dictate_hint_suffix", undefined, "y habla con naturalidad — el texto se transcribirá y agregará aquí.")}
          </p>
          <div className="grid sm:grid-cols-4 gap-2 text-[11px] text-muted-foreground">
            <Hint icon={<CheckCircle2 className="size-3" />} text={t("ai.hint_products_price", undefined, "Qué vendes y precios")} />
            <Hint icon={<CheckCircle2 className="size-3" />} text={t("ai.hint_region_hours", undefined, "Zona y horario")} />
            <Hint icon={<CheckCircle2 className="size-3" />} text={t("ai.hint_how_serve", undefined, "Cómo atiendes (envío/agenda)")} />
            <Hint icon={<CheckCircle2 className="size-3" />} text={t("ai.hint_payment_methods", undefined, "Formas de pago")} />
          </div>
          <div className="flex items-center justify-end gap-3 flex-wrap pt-1">
            <Button onClick={runAnalyze} disabled={analyzing || generating} size="lg">
              {analyzing ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Wand2 className="size-4 mr-2" />}
              {t("ai.analyze_and_train", undefined, "Analizar y entrenar IA")}
            </Button>
          </div>
        </div>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              if (!cfg) {
                setCfg({
                  tipo,
                  idioma: language,
                  nome_agente: TIPO_LABELS[tipo].label,
                  is_default: agents.length === 0,
                });
              }
              setStep("pronto");
              setActiveTab("avancado");
            }}
            className="text-xs text-muted-foreground underline cursor-pointer hover:text-foreground"
          >
            {t("ai.prefer_manual_setup", undefined, "Prefiero completar todo manualmente (edición avanzada)")}
          </button>
        </div>
        </div>
      </div>
    );
  }



  // ---------- Tela com config: resumo + ajustes finos + teste ----------
  const currentAgent = agents.find(a => a.id === activeAgentId);
  const effectiveStudioMode: "simple" | "advanced" =
    studioMode === "advanced" && planCaps.modules.agente_avancado ? "advanced" : "simple";

  const handleRequestStudioMode = async (target: "simple" | "advanced") => {
    if (target === effectiveStudioMode || !activeAgentId) return;
    if (target === "advanced") {
      if (!planCaps.modules.agente_avancado) {
        toast.info(
          tr(
            "El Modo Avanzado (herramientas verificadas, reglas granulares y canales extra) está disponible desde el plan Business.",
            "O Modo Avançado está disponível a partir do plano Business.",
            "Advanced Mode (verified tools, granular rules, and extra channels) is available from the Business plan.",
          ),
        );
        return;
      }
      setSwitchingMode(true);
      try {
        await updateStudioMode({ data: { agentId: activeAgentId, mode: "advanced", saveSnapshot: false } });
        setStudioMode("advanced");
        setCfg((prev: any) => (prev ? { ...prev, studio_mode: "advanced" } : prev));
      } catch (err: any) {
        toast.error(err?.message || "Error cambiando a Modo Avanzado");
      } finally {
        setSwitchingMode(false);
      }
      return;
    }
    setConfirmSimpleOpen(true);
  };

  const handleConfirmSwitchToSimple = async () => {
    if (!activeAgentId) return;
    setSwitchingMode(true);
    try {
      const res: any = await updateStudioMode({
        data: { agentId: activeAgentId, mode: "simple", saveSnapshot: true },
      });
      setStudioMode("simple");
      setCfg((prev: any) =>
        prev ? { ...prev, studio_mode: "simple", active_version: res?.activeVersion ?? prev.active_version } : prev,
      );
      toast.success(
        tr(
          "Cambiado a Modo Simple. Se guardó un respaldo en Versiones.",
          "Alterado para Modo Simple com backup em Versões.",
          "Switched to Simple Mode. A backup was saved in Versions.",
        ),
      );
      setConfirmSimpleOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Error cambiando a Modo Simple");
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleReindexKnowledgeFiles = async () => {
    if (!activeAgentId) return;
    setIndexingKnowledge(true);
    try {
      const idx: any = await indexKnowledge({ data: { agentId: activeAgentId, force: true } });
      if (idx?.files) setCfg((prev: any) => ({ ...prev, knowledge_files: idx.files }));
      await loadRagChunksCount(activeAgentId);
      toast.success(`Base reindexada: ${idx?.chars ?? 0} caracteres${idx?.failed ? ` (${idx.failed} arquivo(s) ilegível)` : ""}.`);
    } catch (e: any) {
      toast.error("Falha ao reindexar: " + (e?.message || "erro"));
    } finally {
      setIndexingKnowledge(false);
    }
  };

  const isAgentEnabled = channelStatus.enabled !== false;
  const activeChannelsCount = ["whatsapp", "instagram", "messenger", "telegram"].filter(
    (k) => channelStatus[k] !== false,
  ).length;

  const playgroundColumn = (
    <div className="space-y-8">
      <Section title={t("ai.test_agent", undefined, "Probar agente")} icon={<Bot className="size-3.5" />}>
        <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <div
              className={cn(
                "size-2 rounded-full",
                !isAgentEnabled
                  ? "bg-rose-500"
                  : activeChannelsCount === 0
                    ? "bg-amber-500"
                    : "bg-green-500",
              )}
            />
            <span className="text-[10px] text-muted-foreground font-medium">
              {!isAgentEnabled
                ? `${cfg?.nome_agente || "Agente"} ${tr("apagado (solo pruebas)", "desligado (apenas testes)", "off (test only)")}`
                : activeChannelsCount === 0
                  ? `${cfg?.nome_agente || "Agente"} ${tr("sin canales activos (solo pruebas)", "sem canais ativos (apenas testes)", "no active channels (test only)")}`
                  : `${cfg?.nome_agente || t("ai.agent", undefined, "Agente")} ${t("ai.is_active", undefined, "está activo")}`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {hasDraft && (
              <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setTestTarget("draft")}
                  className={cn(
                    "px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer",
                    testTarget === "draft"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tr("Borrador", "Rascunho", "Draft")}
                </button>
                <button
                  type="button"
                  onClick={() => setTestTarget("live")}
                  className={cn(
                    "px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer",
                    testTarget === "live"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tr("En Vivo", "Ao Vivo", "Live")} (v{liveCfg?.active_version || 1})
                </button>
              </div>
            )}
            <Button
              type="button"
              variant={showXray ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setShowXray((v) => !v)}
              className="h-7 text-[10px] gap-1"
              title={tr(
                "Rayos X del turno (ruta, latencia, fuentes RAG y herramientas)",
                "Raio-X do turno (rota, latência, fontes RAG e ferramentas)",
                "Turn X-Ray (route, latency, RAG sources, and tools)",
              )}
            >
              <CpuIcon className="size-3" /> {tr("Rayos X", "Raio-X", "X-Ray")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setChat([])} className="h-7 text-[10px] gap-1">
              <RefreshCcw className="size-3" /> {t("ai.new_test", undefined, "Nueva prueba")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-7 text-[10px] gap-1 cursor-pointer">
                  <UserCircle2 className="size-3" />
                  <span>{t("ai.simulate_lead", undefined, "Simular lead")}</span>
                  <ChevronDown className="size-2.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 text-xs">
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("Hola, vi su anuncio y me gustaría recibir más información.")}>
                  💬 Lead Frío (Primer contacto)
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("¡Hola! ¿Qué productos o servicios tienen y cuáles son los precios?")}>
                  🏷️ Consulta de Precio / Catálogo
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("¿Hacen envíos o atienden en mi zona? ¿Cuál es el plazo y costo?")}>
                  🚚 Consulta de Entrega / Zona
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("Me gustaría agendar una cita para esta semana, ¿tienen disponibilidad?")}>
                  📅 Agendamiento de Horario
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("Me parece un poco costoso comparado con otros. ¿Tienen algún descuento?")}>
                  🤝 Negociación / Objeción
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => void runTest("Hola, hice una compra y tengo una duda sobre mi pedido.")}>
                  🛡️ Post-venta / Soporte
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div ref={scrollRef} className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/50 p-4 space-y-4 h-[440px] overflow-y-auto mb-3">
          {chat.length === 0 && !testing && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 p-6">
              <Bot className="size-8 text-muted-foreground/30" />
              <p className="text-xs text-muted-foreground">{t("ai.start_conversation_to_test", undefined, "Inicia una conversación para probar el comportamiento del agente.")}</p>
            </div>
          )}
          {chat.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[85%] bg-[var(--brand)] text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-xs shadow-sm">{m.content}</div>
              </div>
            ) : (
              <div key={i} className="flex justify-start gap-2 items-start group">
                <AgentAvatar
                  traits={cfg?.avatar_traits}
                  avatarUrl={cfg?.avatar_url}
                  fallbackName={cfg?.nome_agente || "IA"}
                  size={28}
                  className="shrink-0 border border-[var(--border)]"
                />
                <div className="max-w-[85%] flex flex-col gap-2">
                  {(m.parts && m.parts.length ? m.parts : [m.content]).map((p, j) => (
                    <div key={j} className="bg-card border border-[var(--border)] text-foreground rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs shadow-sm">
                      {p}
                    </div>
                  ))}

                  {(m.fonte || m.regra) && (
                    <div className="flex flex-wrap gap-2 mt-1">
                      {m.fonte && (
                        <Badge variant="secondary" className="bg-blue-500/10 text-[9px] text-blue-600 dark:text-blue-300 border-none font-normal gap-1">
                          <FileText className="size-2.5" /> Fonte: <span className="font-bold">{m.fonte}</span>
                        </Badge>
                      )}
                      {m.regra && (
                        <Badge variant="secondary" className="bg-purple-500/10 text-[9px] text-purple-600 dark:text-purple-300 border-none font-normal gap-1">
                          <Zap className="size-2.5" /> Regra: <span className="font-bold">{m.regra}</span>
                        </Badge>
                      )}
                    </div>
                  )}

                  {m.xray && (effectiveStudioMode === "advanced" || showXray) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {m.xray.route && (
                        <Badge variant="outline" className="text-[9px] font-mono bg-background/80">
                          Ruta: {m.xray.route}
                        </Badge>
                      )}
                      {typeof m.xray.latencyMs === "number" && (
                        <Badge variant="outline" className="text-[9px] font-mono bg-background/80">
                          {m.xray.latencyMs}ms
                        </Badge>
                      )}
                      {m.xray.model && (
                        <Badge variant="outline" className="text-[9px] font-mono bg-background/80">
                          {m.xray.provider}/{m.xray.model}
                        </Badge>
                      )}
                      {Array.isArray(m.xray.ragChunksUsed) && m.xray.ragChunksUsed.length > 0 && (
                        <Badge variant="outline" className="text-[9px] bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30">
                          RAG: {m.xray.ragChunksUsed.map((c) => c.source_name).slice(0, 2).join(", ")}
                        </Badge>
                      )}
                      {m.xray.proposedToolCall?.nombre && (
                        <Badge variant="outline" className="text-[9px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                          Tool: {m.xray.proposedToolCall.nombre}
                        </Badge>
                      )}
                      {m.xray.proposedMemoryUpdate && (
                        <Badge variant="outline" className="text-[9px] bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30">
                          Memoria: {Object.keys(m.xray.proposedMemoryUpdate).join(", ")}
                        </Badge>
                      )}
                      {m.xray.proposedActiveTask?.tipo && (
                        <Badge variant="outline" className="text-[9px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30">
                          Tarea: {m.xray.proposedActiveTask.tipo}
                        </Badge>
                      )}
                    </div>
                  )}

                  <button
                    onClick={() => openCorrect(i)}
                    className="self-start inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-[var(--brand-text)] opacity-0 group-hover:opacity-100 transition mt-1"
                  >
                    <Pencil className="size-2.5" /> Corrigir resposta
                  </button>
                </div>
              </div>
            ),
          )}
          {testing && (
            <div className="flex justify-start gap-2 items-start">
              <AgentAvatar
                traits={cfg?.avatar_traits}
                avatarUrl={cfg?.avatar_url}
                fallbackName={cfg?.nome_agente || "IA"}
                size={28}
                className="shrink-0 border border-[var(--border)]"
              />
              <div className="bg-card border border-[var(--border)] rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs shadow-sm italic text-muted-foreground flex items-center gap-2">
                <Loader2 className="size-3 animate-spin" /> {t("ai.typing", undefined, "Escribiendo...")}
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          <Input
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void runTest(); } }}
            placeholder={t("ai.type_as_client", undefined, "Escribe como un cliente...")}
            disabled={testing}
            className="pr-10 bg-background"
          />
          <Button
            onClick={() => runTest()}
            disabled={testing || !testInput.trim()}
            size="icon"
            className="absolute right-1 top-1 size-8 rounded-lg bg-[var(--brand)] hover:bg-[var(--brand)]/90"
          >
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const lastAssistantIdx = chat.map(m => m.role).lastIndexOf("assistant");
              if (lastAssistantIdx === -1) {
                toast.error(tr("Ninguna respuesta de la IA para marcar como correcta.", "Nenhuma resposta da IA para marcar como correta.", "No AI reply to mark as correct."));
                return;
              }
              const userMsg = chat.slice(0, lastAssistantIdx).reverse().find(m => m.role === "user");
              const clientText = userMsg ? userMsg.content : "Pergunta de teste";
              const agentText = chat[lastAssistantIdx].content;
              const nextExamples = [...(Array.isArray(cfg?.exemplos_few_shot) ? cfg.exemplos_few_shot : []), { cliente: clientText, agente: agentText }];
              setCfg((prev: any) => ({ ...prev, exemplos_few_shot: nextExamples }));
              try {
                await saveExample({ data: { tipo, cliente: clientText, agente: agentText, agentId: activeAgentId || undefined } });
                toast.success(tr("¡Respuesta guardada como ejemplo de entrenamiento de la IA!", "Resposta salva como exemplo de treinamento da IA!", "Reply saved as an AI training example!"));
              } catch {
                toast.success(tr("¡Respuesta marcada como correcta en los ejemplos!", "Resposta marcada como correta nos exemplos!", "Reply marked as correct in examples!"));
              }
            }}
            className="text-[10px] h-8 gap-1.5 border-green-500/30 text-green-700 dark:text-green-300 hover:bg-green-500/10 cursor-pointer"
          >
            <CheckCircle2 className="size-3.5" /> {t("ai.correct_response", undefined, "Respuesta correcta")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const lastAssistantIdx = chat.map(m => m.role).lastIndexOf("assistant");
              if (lastAssistantIdx === -1) {
                toast.error(tr("Ninguna respuesta de la IA para corregir aún.", "Nenhuma resposta da IA para corrigir ainda.", "No AI reply to correct yet."));
                return;
              }
              openCorrect(lastAssistantIdx);
            }}
            className="text-[10px] h-8 gap-1.5 border-orange-500/30 text-orange-700 dark:text-orange-300 hover:bg-orange-500/10 cursor-pointer"
          >
            <Sparkles className="size-3.5" /> {t("ai.needs_improvement", undefined, "Necesita mejorar")}
          </Button>
        </div>
      </Section>
    </div>
  );

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-140px)] gap-6">
      {studioSidebar}
      <div className="flex-1 space-y-6">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border)] pb-6">
            <div className="flex items-center gap-4">
              <div className="relative group size-16 shrink-0 rounded-full bg-[var(--panel-2)] flex items-center justify-center overflow-hidden">
                <AgentAvatar
                  avatarUrl={cfg?.avatar_url || undefined}
                  traits={cfg?.avatar_traits || undefined}
                  fallbackName={cfg?.nome_agente || "IA"}
                  size={64}
                  className="rounded-full"
                />
                
                <button 
                  onClick={() => setAvatarBuilderOpen(true)}
                  disabled={avatarLoading}
                  className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                >
                  {avatarLoading ? (
                    <Loader2 className="size-5 text-white animate-spin" />
                  ) : (
                    <Camera className="size-5 text-white" />
                  )}
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl font-bold tracking-tight">{cfg?.nome_agente || "Agente sem nome"}</h1>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="h-7 text-[10px] gap-2 rounded-lg border-border"
                    onClick={() => setAvatarBuilderOpen(true)}
                  >
                    <Pencil className="size-3" /> {t("ai.edit_avatar", undefined, "Editar avatar")}
                  </Button>
                  <div
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      isAgentEnabled
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                    )}
                  >
                    <Switch
                      checked={isAgentEnabled}
                      disabled={togglingChannels}
                      onCheckedChange={(val) => void handleToggleChannel("enabled", val)}
                      aria-label={tr("Encender o apagar agente IA", "Ligar ou desligar agente IA", "Turn AI agent on or off")}
                      className="scale-75 origin-left"
                    />
                    <span>
                      {isAgentEnabled
                        ? tr("IA Encendida", "IA Ligada", "AI On")
                        : tr("IA Apagada", "IA Desligada", "AI Off")}
                    </span>
                  </div>
                  {isAgentEnabled && activeChannelsCount === 0 && (
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      {tr("Sin canales activos", "Sem canais ativos", "No active channels")}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground flex items-center gap-2">
                  {TIPO_LABELS[tipo].label} • WhatsApp • {tr("Embudo de Ventas", "Funil de Vendas", "Sales Funnel")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                <button
                  type="button"
                  disabled={switchingMode}
                  onClick={() => void handleRequestStudioMode("simple")}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-xs font-medium transition",
                    effectiveStudioMode === "simple"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tr("Modo Simple", "Modo Simples", "Simple Mode")}
                </button>
                <button
                  type="button"
                  disabled={switchingMode}
                  onClick={() => void handleRequestStudioMode("advanced")}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-xs font-medium transition",
                    effectiveStudioMode === "advanced"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tr("Modo Avanzado", "Modo Avançado", "Advanced Mode")}
                </button>
              </div>

              <Button
                onClick={() => setVersionsOpen(true)}
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs cursor-pointer"
              >
                <RotateCcw className="size-3.5" /> {tr("Versiones", "Versões", "Versions")}
              </Button>
              <Button 
                onClick={() => { setHistoryDialogOpen(true); void loadHistory(); }} 
                variant="outline" 
                size="sm" 
                className="gap-2 text-xs cursor-pointer"
              >
                <History className="size-3.5" /> {t("ai.history", undefined, "Historial")}
              </Button>
              <Button 
                onClick={() => setPreviewDialogOpen(true)} 
                variant="outline" 
                size="sm" 
                className="gap-2 text-xs cursor-pointer"
              >
                <Eye className="size-3.5" /> {t("ai.preview", undefined, "Vista previa")}
              </Button>
              <Button onClick={() => setChatTrainerOpen(true)} variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10">
                <MessageSquareText className="size-3.5" /> {tr("Entrenar con chats", "Treinar com chats", "Train with chats")}
              </Button>
              <Button onClick={() => { setCopilotInitialPrompt(null); setCopilotOpen(true); }} size="sm" className="gap-2 text-xs bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-xs">
                <Sparkles className="size-3.5" /> {t("ai.train_copilot", undefined, "Entrenar con Copilot IA")}
              </Button>
              <Button onClick={save} disabled={saving} variant={hasDraft ? "outline" : "default"} size="sm" className={cn("gap-2 text-xs", !hasDraft && "bg-[var(--brand)] hover:bg-[var(--brand)]/90")}>
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                {activeAgentId ? tr("Guardar borrador", "Salvar rascunho", "Save draft") : t("ai.save_changes", undefined, "Guardar cambios")}
              </Button>
              {hasDraft && (
                <Button onClick={() => void handlePublishDraft()} disabled={publishingDraft} size="sm" className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs">
                  {publishingDraft ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                  {tr("Publicar actualización", "Publicar atualização", "Publish update")}
                </Button>
              )}
            </div>
          </div>

          {hasDraft && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="size-3.5" />
                  {tr(
                    "Borrador sin publicar (WhatsApp sigue en vivo con",
                    "Rascunho não publicado (WhatsApp segue ao vivo com",
                    "Unpublished draft (WhatsApp remains live on",
                  )} v{liveCfg?.active_version || 1})
                </p>
                <p className="text-[11px] text-amber-700/80 dark:text-amber-200/80">
                  {tr(
                    'Prueba tus cambios en "Probar agente" (modo Borrador vs En Vivo) y pulsa "Publicar actualización" cuando estés listo.',
                    'Teste suas alterações em "Testar agente" (Rascunho vs Ao Vivo) e clique em "Publicar atualização" quando estiver pronto.',
                    'Test your changes in "Test agent" (Draft vs Live) and click "Publish update" when ready.',
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={discardingDraft || publishingDraft}
                  onClick={() => void handleDiscardDraft()}
                  className="h-7 text-[11px] text-amber-800 dark:text-amber-200 hover:bg-amber-500/15"
                >
                  {discardingDraft ? <Loader2 className="size-3 animate-spin mr-1" /> : <X className="size-3 mr-1" />}
                  Descartar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={publishingDraft || discardingDraft}
                  onClick={() => void handlePublishDraft()}
                  className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                >
                  {publishingDraft ? <Loader2 className="size-3 animate-spin" /> : <Rocket className="size-3" />}
                  {tr("Publicar actualización", "Publicar atualização", "Publish update")}
                </Button>
              </div>
            </div>
          )}

          {justGeneratedFromWizard && (
            <div className="rounded-xl border border-violet-500/30 bg-gradient-to-r from-violet-600/10 via-indigo-600/5 to-transparent px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-violet-600 dark:text-violet-400" />
                  {tr(
                    "Configuración inicial generada con éxito",
                    "Configuração inicial gerada com sucesso",
                    "Initial configuration generated successfully",
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {tr(
                    "Carga tus precios reales, pega capturas o afina reglas finas directamente con el Copilot.",
                    "Carregue seus preços reais, envie capturas ou ajuste regras com o Copilot.",
                    "Load your real prices, paste screenshots, or fine-tune rules directly with Copilot.",
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs gap-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-xs"
                  onClick={() => {
                    setJustGeneratedFromWizard(false);
                    setCopilotInitialPrompt(
                      tr(
                        "Acabo de generar la configuración inicial de mi agente. Revísala y ayúdame a cargar mi catálogo real y afinar las reglas clave.",
                        "Acabei de gerar a configuração inicial do meu agente. Revise e me ajude a carregar o catálogo real e ajustar as regras.",
                        "I just generated the initial setup for my agent. Review it and help me load my real catalog and fine-tune key rules.",
                      ),
                    );
                    setCopilotOpen(true);
                  }}
                >
                  <Sparkles className="size-3.5" />
                  {tr("Continuar perfeccionando con Copilot", "Continuar aperfeiçoando com Copilot", "Continue refining with Copilot")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-muted-foreground"
                  onClick={() => setJustGeneratedFromWizard(false)}
                >
                  {tr("Ocultar", "Ocultar", "Hide")}
                </Button>
              </div>
            </div>
          )}

          {effectiveStudioMode === "simple" ? (
            <div className="grid lg:grid-cols-[1fr_360px] gap-8 pt-2">
              <AgentSimpleMode
                cfg={cfg}
                setCfg={setCfg}
                livre={livre}
                setLivre={setLivre}
                agendamentoAtivo={agendamentoAtivo}
                setAgendamentoAtivo={setAgendamentoAtivo}
                responderEmPartes={responderEmPartes}
                setResponderEmPartes={setResponderEmPartes}
                tamanhoResposta={tamanhoResposta}
                setTamanhoResposta={setTamanhoResposta}
                saving={saving}
                onSave={save}
                onOpenCopilotInterview={() => {
                  setCopilotInitialPrompt(
                    tr(
                      "Hola Copilot, quiero configurar mi agente en Modo Simple paso a paso. Hazme 4 preguntas claras sobre mi negocio, productos/precios, horarios y reglas clave.",
                      "Olá Copilot, quero configurar meu agente no Modo Simples passo a passo. Me faça 4 perguntas claras sobre meu negócio, produtos/preços e regras.",
                      "Hi Copilot, I want to configure my agent in Simple Mode step by step. Ask me 4 clear questions about my business, products/prices, hours, and key rules.",
                    ),
                  );
                  setCopilotOpen(true);
                }}
                onFileUpload={handleFileUpload}
                onDeleteFile={handleDeleteFile}
                onReindexKnowledge={handleReindexKnowledgeFiles}
                uploadingFile={uploadingFile}
                indexingKnowledge={indexingKnowledge}
                catalogEnabled={channelStatus.catalog_enabled !== false}
                onToggleCatalog={(val) => setChannelStatus((prev) => ({ ...prev, catalog_enabled: val }))}
                hasSecretaryFeature={Boolean(planCaps.modules.secretario_ia)}
                secretaryEnabled={Boolean(cfg?.secretary_enabled)}
                secretaryPhones={Array.isArray(cfg?.secretary_phones) ? cfg.secretary_phones : []}
                onQuickEnableSecretary={async (enabled, phone) => {
                  if (!activeAgentId) return;
                  const nextPhones = phone
                    ? Array.from(new Set([phone.replace(/\D/g, ""), ...(Array.isArray(cfg?.secretary_phones) ? cfg.secretary_phones : [])])).filter((p) => p.length >= 10).slice(0, 5)
                    : (Array.isArray(cfg?.secretary_phones) ? cfg.secretary_phones : []);
                  const res: any = await persistQuickSecretary({
                    data: {
                      agentId: activeAgentId,
                      enabled,
                      phones: nextPhones,
                      briefingHour: cfg?.secretary_briefing_hour || "08:00",
                      timezone: cfg?.secretary_timezone || "America/Sao_Paulo",
                    },
                  });
                  if (res?.config) {
                    setCfg((prev: any) => ({ ...prev, ...res.config }));
                  }
                  toast.success(tr("Secretario actualizado", "Secretário atualizado", "Secretary updated"));
                }}
              />
              {playgroundColumn}
            </div>
          ) : (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full justify-start bg-transparent border-b border-[var(--border)] rounded-none h-12 p-0 gap-5 overflow-x-auto">
              <TabsTrigger value="visao" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.overview", undefined, "Visión general")}</TabsTrigger>
              <TabsTrigger value="conhecimento" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.knowledge", undefined, "Conocimiento")}</TabsTrigger>
              <TabsTrigger value="comportamento" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.behavior", undefined, "Comportamiento")}</TabsTrigger>
              <TabsTrigger value="fluxo" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.training", undefined, "Entrenamiento")}</TabsTrigger>
              <TabsTrigger value="ferramentas" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{tr("Herramientas", "Ferramentas", "Tools")}</TabsTrigger>
              <TabsTrigger value="secretario" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{tr("Secretario & Aprobaciones", "Secretário & Aprovações", "Secretary & Approvals")}</TabsTrigger>
              <TabsTrigger value="canais" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.channels", undefined, "Canales")}</TabsTrigger>
              <TabsTrigger value="avancado" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.advanced", undefined, "Avanzado")}</TabsTrigger>
              <TabsTrigger value="analises" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-[var(--brand)] rounded-none h-full px-0 text-sm font-medium shrink-0">{t("ai.analytics", undefined, "Análisis")}</TabsTrigger>
            </TabsList>

            <div className="grid lg:grid-cols-[1fr_360px] gap-8 pt-8">
              <div className="space-y-8">
                <TabsContent value="conhecimento" className="mt-0 space-y-8">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-bold">{t("ai.knowledge_base", undefined, "Base de conocimiento")}</h3>
                      <p className="text-xs text-muted-foreground">{t("ai.knowledge_subtitle", undefined, "Organiza la información que el agente usa para responder.")}</p>
                    </div>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="gap-2 border-[var(--brand)] text-[var(--brand)] hover:bg-[var(--brand)]/5"
                      onClick={() => setTeachOpen(true)}
                    >
                      <Plus className="size-3.5" /> {t("ai.add_knowledge", undefined, "Añadir conocimiento")}
                    </Button>
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="size-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center">
                          <FileText className="size-4 text-blue-600 dark:text-blue-400" />
                        </div>
                        <span className="text-lg font-bold">
                          {(Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files.length : 0) + (livre?.trim() ? 1 : 0) + (Array.isArray(cfg?.produtos_servicos) ? cfg.produtos_servicos.length : 0)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground uppercase font-semibold">{t("ai.linked_sources", undefined, "Fuentes vinculadas")}</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="size-8 rounded-lg bg-green-50 dark:bg-green-950/50 flex items-center justify-center">
                          <Zap className="size-4 text-green-600 dark:text-green-400" />
                        </div>
                        <span className="text-[10px] text-green-600 dark:text-green-400 font-medium">{t("ai.updated_now", undefined, "Actualizado ahora")}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground uppercase font-semibold">{t("ai.status", undefined, "Estado")}</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="size-8 rounded-lg bg-purple-50 dark:bg-purple-950/50 flex items-center justify-center">
                          <CheckCircle2 className="size-4 text-purple-600 dark:text-purple-400" />
                        </div>
                        <span className="text-lg font-bold">100%</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground uppercase font-semibold">{t("ai.processed", undefined, "Procesado")}</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <Collapsible>
                      <CollapsibleTrigger asChild>
                        <div className="w-full">
                          <KnowledgeCard 
                            icon={<LayoutGrid className="size-4" />} 
                            title={t("ai.company_info", undefined, "Información de la Empresa")} 
                            description={livre || t("ai.company_info_desc", undefined, "Configuración general y reglas de negocio")}
                            status={tr("Activo", "Ativo", "Active")}
                          />
                        </div>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="space-y-2">
                          <Label>Conhecimento Geral e Regras</Label>
                          <Textarea 
                            value={livre} 
                            onChange={(e) => setLivre(e.target.value)} 
                            placeholder="Descreva aqui tudo que a IA deve saber sobre sua empresa, produtos e como atender..." 
                            rows={12}
                            className="text-sm leading-relaxed"
                          />
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                    
                    <Collapsible>
                      <CollapsibleTrigger asChild>
                        <div className="w-full">
                          <KnowledgeCard 
                            icon={<ShoppingBag className="size-4" />} 
                            title={t("ai.product_catalog", undefined, "Catálogo de Productos")} 
                            description={produtos.length > 0 ? tr(`${produtos.length} producto(s) sincronizado(s) en el sistema`, `${produtos.length} produto(s) sincronizado(s) no sistema`, `${produtos.length} product(s) synced in the system`) : tr("Integrado con el catálogo de productos y servicios", "Integrado com o catálogo de produtos e serviços", "Integrated with the product and service catalog")}
                            badge={produtos.length > 0 ? tr(`${produtos.length} productos`, `${produtos.length} produtos`, `${produtos.length} products`) : tr("Automático", "Automático", "Automatic")}
                          />
                        </div>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold">{tr("Consultar y recomendar catálogo", "Consultar e recomendar catálogo", "Search and recommend catalog")}</p>
                            <p className="text-xs text-muted-foreground">{tr("Permite que la IA consulte fotos, descripciones y precios para sugerir artículos a los clientes.", "Permite que a IA consulte fotos, descrições e preços para sugerir itens aos clientes.", "Allows the AI to check photos, descriptions, and prices to suggest items to customers.")}</p>
                          </div>
                          <Switch 
                            checked={olistCatalogo} 
                            onCheckedChange={setOlistCatalogo} 
                          />
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t">
                          <span className="text-xs text-muted-foreground">
                            {produtos.filter(p => p.ativo !== false).length} de {produtos.length} {tr("productos activos", "produtos ativos", "active products")}
                          </span>
                          <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                            <Link to="/app/catalogo">{tr("Gestionar Catálogo", "Gerenciar Catálogo", "Manage Catalog")}</Link>
                          </Button>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>

                    <Collapsible>
                      <CollapsibleTrigger asChild>
                        <div className="w-full">
                          <KnowledgeCard 
                            icon={<Share2 className="size-4" />} 
                            title={t("ai.crm_flow", undefined, "Flujo de CRM")} 
                            description={stages.length > 0 ? tr(`${stages.length} etapas activas en el embudo de ventas`, `${stages.length} etapas ativas no funil de vendas`, `${stages.length} active stages in the sales funnel`) : tr("Reglas de movimiento automático entre etapas", "Regras de movimentação automática entre etapas", "Automatic movement rules between stages")}
                            badge={stages.length > 0 ? tr(`${stages.length} etapas`, `${stages.length} etapas`, `${stages.length} stages`) : tr("Automático", "Automático", "Automatic")}
                          />
                        </div>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div>
                          <p className="text-sm font-semibold">Movimentação Inteligente no Kanban</p>
                          <p className="text-xs text-muted-foreground">A IA analisa o diálogo em tempo real e avança o contato automaticamente conforme a intenção do cliente.</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {stages.map((stg: any) => (
                            <Badge key={stg.id} variant="secondary" className="text-xs flex items-center gap-1">
                              <span className="size-1.5 rounded-full" style={{ backgroundColor: stg.cor || '#2563EB' }} />
                              {stg.nome}
                            </Badge>
                          ))}
                        </div>
                        <div className="flex items-center justify-end pt-2 border-t">
                          <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                            <Link to="/app/crm">Abrir Funil de CRM</Link>
                          </Button>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </div>

                  <div className="space-y-3">
                    {Array.isArray(cfg?.knowledge_files) && cfg.knowledge_files.length > 0 && (
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] text-muted-foreground">
                          Conhecimento indexado: <strong>{(Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files : []).reduce((a: number, f: any) => a + (Number(f?.textChars) || 0), 0).toLocaleString()}</strong> caracteres •{" "}
                          <Badge variant="outline" className="text-[10px] font-mono ml-1">
                            {ragChunksCount} chunks RAG
                          </Badge>
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-[11px]"
                          disabled={indexingKnowledge}
                          onClick={async () => {
                            if (!activeAgentId) return;
                            setIndexingKnowledge(true);
                            try {
                              const idx: any = await indexKnowledge({ data: { agentId: activeAgentId, force: true } });
                              if (idx?.files) setCfg((prev: any) => ({ ...prev, knowledge_files: idx.files }));
                              await loadRagChunksCount(activeAgentId);
                              toast.success(`Base reindexada: ${idx?.chars ?? 0} caracteres${idx?.failed ? ` (${idx.failed} arquivo(s) ilegível)` : ""}.`);
                            } catch (e: any) {
                              toast.error("Falha ao reindexar: " + (e?.message || "erro"));
                            } finally {
                              setIndexingKnowledge(false);
                            }
                          }}
                        >
                          {indexingKnowledge ? <Loader2 className="size-3 animate-spin mr-1" /> : <RefreshCcw className="size-3 mr-1" />}
                          Reindexar base
                        </Button>
                      </div>
                    )}
                    {(Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files : []).map((file: any) => (
                      <div key={file.path} className="flex items-center justify-between p-3 rounded-xl border border-[var(--border)] bg-card group">
                        <div className="flex items-center gap-3">
                          <div className="size-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center text-blue-600 dark:text-blue-400">
                            <FileText className="size-4" />
                          </div>
                          <div>
                            <p className="text-xs font-bold truncate max-w-[200px]">{file.name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {(file.size / 1024).toFixed(1)} KB • {new Date(file.uploadedAt).toLocaleDateString()}
                              {file.textStatus === "ok" && (
                                <span className="ml-1 text-emerald-600 font-semibold">• Indexado ({Number(file.textChars || 0).toLocaleString()} chars)</span>
                              )}
                              {file.textStatus === "ilegivel" && (
                                <span className="ml-1 text-amber-600 font-semibold">• Não legível pela IA</span>
                              )}
                              {!file.textStatus && (
                                <span className="ml-1 text-amber-600 font-semibold">• Não indexado — clique em Reindexar base</span>
                              )}
                            </p>
                          </div>
                        </div>
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="size-8 text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => handleDeleteFile(file.path)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  <div className="relative border-2 border-dashed border-[var(--brand)]/30 rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-3 bg-[var(--brand)]/5 hover:bg-[var(--brand)]/10 transition-colors">
                    <input 
                      type="file" 
                      className="absolute inset-0 opacity-0 cursor-pointer" 
                      onChange={handleFileUpload}
                      disabled={uploadingFile}
                      accept=".pdf,.txt,.doc,.docx"
                    />
                    <div className="size-12 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
                      {uploadingFile ? <Loader2 className="size-6 animate-spin" /> : <Database className="size-6" />}
                    </div>
                    <div>
                      <h4 className="font-bold text-sm">{t("ai.train_with_files", undefined, "Entrenar con nuevos archivos")}</h4>
                      <p className="text-xs text-muted-foreground">{t("ai.drag_files", undefined, "Haz clic o arrastra archivos (PDF, TXT, DOCX)")}</p>
                    </div>
                  </div>

                </TabsContent>

                <TabsContent value="visao" className="mt-0 space-y-6">
                  <div className="space-y-6">
                    <Section title={tr("Información básica", "Informações básicas", "Basic information")}>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label>{tr("Nombre del Agente", "Nome do Agente", "Agent Name")}</Label>
                          <Input value={cfg?.nome_agente || ""} onChange={(e) => setCfg({...cfg, nome_agente: e.target.value})} placeholder={tr("Ej: Consultor de Ventas", "Ex: Consultor de Vendas", "Ex: Sales Consultant")} />
                        </div>
                        <div className="space-y-2">
                          <Label className="flex items-center gap-1.5 font-medium text-xs">
                            <Globe className="size-3.5 text-primary" />
                            {tr("Idioma de Atención de la IA", "Idioma de Atendimento da IA", "AI Support Language")}
                          </Label>
                          <div className="grid grid-cols-3 gap-2">
                            {[
                              { code: "es", label: "Español", flag: "🇪🇸" },
                              { code: "pt", label: "Português", flag: "🇧🇷" },
                              { code: "en", label: "English", flag: "🇺🇸" },
                            ].map((item) => (
                              <button
                                key={item.code}
                                type="button"
                                onClick={() => setCfg({ ...cfg, idioma: item.code })}
                                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-xs font-medium transition-all ${
                                  (cfg?.idioma || "es") === item.code
                                    ? "border-primary bg-primary/10 text-primary font-bold ring-1 ring-primary/20"
                                    : "border-border bg-card hover:bg-muted/50 text-foreground"
                                }`}
                              >
                                <span>{item.flag}</span>
                                <span>{item.label}</span>
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {tr("Define el idioma en el cual la IA conversará con los clientes en WhatsApp y redes sociales.", "Define o idioma no qual a IA conversará com os clientes no WhatsApp e redes sociais.", "Defines the language the AI will use with customers on WhatsApp and social media.")}
                          </p>
                        </div>
                        <div className="space-y-2">
                          <Label>{tr("Rol y Objetivo", "Papel e Objetivo", "Role and Objective")}</Label>
                          <Textarea value={cfg?.papel_objetivo || ""} onChange={(e) => setCfg({...cfg, papel_objetivo: e.target.value})} placeholder={tr("¿Qué debe hacer el agente?...", "O que o agente deve fazer...", "What should the agent do?...")} rows={4} />
                        </div>
                      </div>
                    </Section>
                    <Section title={tr("Estadísticas del Agente", "Estatísticas do Agente", "Agent Statistics")}>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--panel-2)]">
                          <span className="text-xs text-muted-foreground">{tr("Ejemplos entrenados", "Exemplos treinados", "Trained examples")}</span>
                          <span className="font-bold">{(cfg?.exemplos_few_shot?.length || 0)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--panel-2)]">
                          <span className="text-xs text-muted-foreground">{tr("Fuentes activas", "Fontes ativas", "Active sources")}</span>
                          <span className="font-bold text-green-600">{(Array.isArray(cfg?.knowledge_files) ? cfg.knowledge_files.length : 0) + (livre?.trim() ? 1 : 0)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--panel-2)]">
                          <span className="text-xs text-muted-foreground">{tr("Buffer de respuesta", "Buffer de resposta", "Response buffer")}</span>
                          <span className="font-bold">{segundosBuffer}s</span>
                        </div>
                      </div>
                    </Section>
                  </div>
                </TabsContent>

                <TabsContent value="comportamento" className="mt-0 space-y-6">
                  <div className="space-y-6">
                    <Section title={tr("Personalidad", "Personalidade", "Personality")}>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>{tr("Tono de las respuestas", "Tom das respostas", "Response tone")}</Label>
                          <Select value={tamanhoResposta} onValueChange={(v) => setTamanhoResposta(v as any)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="curtas">{tr("Cortas (estilo WhatsApp)", "Curtas (estilo WhatsApp)", "Short (WhatsApp style)")}</SelectItem>
                              <SelectItem value="medias">{tr("Medias", "Médias", "Medium")}</SelectItem>
                              <SelectItem value="longas">{tr("Largas (explicativas)", "Longas (explicativas)", "Long (explanatory)")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>{tr("Estilo de Comunicación", "Estilo de Comunicação", "Communication Style")}</Label>
                          <Input value={cfg?.estilo_comunicacao || "Humano e prestativo"} onChange={(e) => setCfg({...cfg, estilo_comunicacao: e.target.value})} />
                        </div>
                      </div>
                    </Section>

                    <Section title={tr("Configuraciones Avanzadas", "Configurações Avançadas", "Advanced Settings")}>
                      <div className="space-y-5">
                        <div className="grid grid-cols-2 gap-6">
                          <div className="space-y-4">
                            <div className="flex items-center justify-between">
                              <div className="space-y-0.5">
                                <Label>{tr("Responder en partes", "Responder em partes", "Reply in parts")}</Label>
                                <p className="text-[10px] text-muted-foreground">{tr("Simula comportamiento humano en WhatsApp", "Simula comportamento humano no WhatsApp", "Simulates human behavior on WhatsApp")}</p>
                              </div>
                              <Switch checked={responderEmPartes} onCheckedChange={setResponderEmPartes} />
                            </div>
                            <div className="space-y-2">
                              <Label>{tr("Teléfono para transferencia", "Telefone para transferência", "Transfer phone")}</Label>
                              <Input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="Ex: +58 412 1234567 ou 5511999999999" />
                            </div>
                          </div>
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <Label>{tr("Comando para pausar IA", "Palavra para pausar IA", "Keyword to pause AI")}</Label>
                              <Input value={palavraPausar} onChange={(e) => setPalavraPausar(e.target.value)} />
                            </div>
                            <div className="space-y-2">
                              <Label>{tr("Comando para despausar IA", "Palavra para despausar IA", "Keyword to resume AI")}</Label>
                              <Input value={palavraDespausar} onChange={(e) => setPalavraDespausar(e.target.value)} />
                            </div>
                          </div>
                        </div>

                        {/* Buffer / Debounce de Mensagens (Fase A) */}
                        <div className="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <Label className="text-sm font-medium">{tr("Buffer de Mensajes (Espera antes de responder)", "Buffer de Mensagens (Espera antes de responder)", "Message Buffer (Wait before replying)")}</Label>
                                <Badge variant="secondary" className="font-mono text-xs">{segundosBuffer}s</Badge>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {tr("Agrupa mensajes seguidos del cliente (ej: \"Hola\", \"¿Tienen Netflix?\", \"¿A cómo?\") enviados dentro de este intervalo en una única respuesta completa y coherente. 0 = inmediato.", "Agrupa mensagens seguidas do cliente (ex: \"Hola\", \"¿Tienen Netflix?\", \"¿A cómo?\") enviadas dentro deste intervalo em uma única resposta completa e coerente. 0 = imediato.", "Groups consecutive customer messages sent within this interval into a single complete, coherent reply. 0 = immediate.")}
                              </p>
                            </div>
                          </div>
                          <div className="space-y-2 pt-1">
                            <Slider
                              value={[segundosBuffer]}
                              min={0}
                              max={30}
                              step={1}
                              onValueChange={([val]) => setSegundosBuffer(val)}
                            />
                            <div className="flex justify-between text-[11px] text-muted-foreground font-mono">
                              <button type="button" onClick={() => setSegundosBuffer(0)} className="hover:text-foreground">0s ({tr("inmediato", "imediato", "immediate")})</button>
                              <button type="button" onClick={() => setSegundosBuffer(3)} className="hover:text-foreground">3s</button>
                              <button type="button" onClick={() => setSegundosBuffer(5)} className="hover:text-foreground font-semibold text-brand">5s ({tr("recomendado", "recomendado", "recommended")})</button>
                              <button type="button" onClick={() => setSegundosBuffer(10)} className="hover:text-foreground">10s</button>
                              <button type="button" onClick={() => setSegundosBuffer(15)} className="hover:text-foreground">15s</button>
                              <button type="button" onClick={() => setSegundosBuffer(30)} className="hover:text-foreground">30s</button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </Section>
                  </div>
                </TabsContent>

                
                <TabsContent value="fluxo" className="mt-0 space-y-6">
                  {/* Banner Copilot Entrenador */}
                  <div className="rounded-xl border border-violet-500/30 bg-gradient-to-r from-violet-500/10 via-indigo-500/5 to-transparent p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm">
                          <Sparkles className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                            AI Studio Copilot
                            <Badge variant="outline" className="text-[10px] bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30">
                              {tr("Arquitecto y Entrenador", "Arquiteto e Treinador", "Architect & Trainer")}
                            </Badge>
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            {tr(
                              "Configura productos, redacta reglas y resuelve dudas de clientes hablando directamente con la IA.",
                              "Configure produtos, escreva regras e tire dúvidas de clientes falando diretamente com a IA.",
                              "Configure products, write rules, and resolve customer questions by talking directly with the AI.",
                            )}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="h-8 text-xs gap-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-xs shrink-0"
                        onClick={() => {
                          setCopilotInitialPrompt(null);
                          setCopilotOpen(true);
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5" /> {tr("Abrir Chat de Entrenamiento", "Abrir Chat de Treinamento", "Open Training Chat")}
                      </Button>
                    </div>
                  </div>
                  <Section title={tr("Mensaje inicial (apertura estándar)", "Mensagem inicial (abertura padrão)", "Opening message (default greeting)")}>
                    <div className="space-y-2">
                      <Textarea
                        value={cfg?.apresentacao || ""}
                        onChange={(e) => setCfg({ ...cfg, apresentacao: e.target.value })}
                        placeholder={
                          tr(
                            `Ej: ¡Hola! Soy ${cfg?.nome_agente || "Lía"} de ${cfg?.nome_empresa || "tu empresa"}. Vi que llegaste por nuestro anuncio — ¿me cuentas rápido qué estás buscando?`,
                            `Ex: Oi! Aqui é a ${cfg?.nome_agente || "Lia"} da ${cfg?.nome_empresa || "sua empresa"}. Vi que você chegou pelo anúncio — me conta rapidinho o que você procura?`,
                            `Ex: Hi! I'm ${cfg?.nome_agente || "Lia"} from ${cfg?.nome_empresa || "your company"}. Saw you came from our ad — what are you looking for?`,
                          )
                        }
                        rows={3}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {tr("Es exactamente así como el agente iniciará la conversación (1er mensaje). Escribe la frase lista.", "É exatamente assim que o agente vai abrir a conversa (1ª mensagem). Escreva a frase pronta.", "This is exactly how the agent will start the conversation (1st message). Write the ready phrase.")}
                      </p>
                    </div>
                  </Section>

                  <Section title={tipo === "posvenda" ? tr("Guión de postventa (paso a paso)", "Roteiro de pós-venda (passo a passo)", "Post-sales script (step by step)") : tipo === "followup" ? tr("Guión de follow-up (paso a paso)", "Roteiro de follow-up (passo a passo)", "Follow-up script (step by step)") : tr("Guión de calificación/venta (paso a paso)", "Roteiro de qualificação/venda (passo a passo)", "Qualification/sales script (step by step)")}>
                    <div className="space-y-2">
                      <Textarea
                        value={cfg?.como_vender || ""}
                        onChange={(e) => setCfg({ ...cfg, como_vender: e.target.value })}
                        placeholder={
                          tr(
                            "1. Confirma el nombre del cliente\n2. Pregunta qué está buscando\n3. Pregunta plazo/urgencia\n4. Pregunta presupuesto\n5. Ofrece la solución y guía hacia la cita o compra",
                            "1. Confirme o nome do cliente\n2. Pergunte o que ele procura\n3. Pergunte prazo/urgência\n4. Pergunte orçamento\n5. Ofereça a solução e conduza para agendamento",
                            "1. Confirm the customer's name\n2. Ask what they are looking for\n3. Ask timeline/urgency\n4. Ask budget\n5. Offer the solution and guide to booking or purchase",
                          )
                        }
                        rows={9}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {tr("El agente sigue estas etapas en orden, una pregunta a la vez.", "O agente segue essas etapas na ordem, uma pergunta por vez.", "The agent follows these steps in order, one question at a time.")}
                      </p>
                    </div>
                  </Section>

                  <div className="grid grid-cols-2 gap-6">
                    <Section title={tr("Objeciones y respuestas", "Objeções e respostas", "Objections and replies")}>
                      <Textarea
                        value={cfg?.objecoes || ""}
                        onChange={(e) => setCfg({ ...cfg, objecoes: e.target.value })}
                        placeholder={
                          tr(
                            '"Está caro" → muestra el valor y las facilidades de pago\n"Lo voy a pensar" → pregunta qué duda quedó pendiente',
                            '"Tá caro" → mostre o valor e as condições de pagamento\n"Vou pensar" → pergunte qual é a dúvida que ficou',
                            '"Too expensive" → show value and payment options\n"I will think about it" → ask what doubt remains',
                          )
                        }
                        rows={7}
                      />
                    </Section>
                    <Section title={tr("Preguntas frecuentes (FAQ)", "Perguntas frequentes (FAQ)", "Frequently asked questions (FAQ)")}>
                      <Textarea
                        value={cfg?.faq || ""}
                        onChange={(e) => setCfg({ ...cfg, faq: e.target.value })}
                        placeholder={
                          tr(
                            "¿En qué zonas atienden? → ...\n¿Qué formas de pago aceptan? → ...",
                            "Vocês atendem em qual região? → ...\nQual a forma de pagamento? → ...",
                            "Which regions do you serve? → ...\nWhat payment methods do you accept? → ...",
                          )
                        }
                        rows={7}
                      />
                    </Section>
                  </div>

                  {tipo === "posvenda" && (
                    <Section title={tr("Mensaje estándar de postventa", "Mensagem padrão de pós-venda", "Default post-sales message")}>
                      <Textarea
                        value={cfg?.posvenda_msg || ""}
                        onChange={(e) => setCfg({ ...cfg, posvenda_msg: e.target.value })}
                        rows={3}
                        placeholder={
                          tr(
                            "Ej: ¡Hola {nombre}! ¿Todo bien con tu pedido? Cualquier duda me escribes por aquí.",
                            "Ex: Oi {nome}, tudo certo com o seu pedido? Qualquer coisa é só me chamar por aqui.",
                            "Ex: Hi {nome}! Is everything good with your order? Let me know if you need anything.",
                          )
                        }
                      />
                    </Section>
                  )}

                  {/* Sugerencias de Entrenamiento / Bucle de Aprendizaje (Fase B) */}
                  {suggestions.length > 0 && (
                    <div className="rounded-xl border-2 border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent p-5 space-y-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400">
                            <Sparkles className="h-4 w-4 animate-pulse" />
                          </div>
                          <div>
                            <h3 className="font-semibold text-sm text-foreground flex items-center gap-2">
                              💡 Sugerencias de Entrenamiento
                              <Badge className="bg-amber-500 text-white hover:bg-amber-600 font-mono text-[10px]">
                                {suggestions.length} pendiente{suggestions.length > 1 ? "s" : ""}
                              </Badge>
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              La IA detectó dudas, expresiones con doble sentido o falta de reglas en chats reales con clientes.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs gap-1.5 bg-background border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 shadow-xs"
                            onClick={handleRunBatchTests}
                            disabled={runningBatchTest || loadingSuggestions}
                          >
                            <Zap className={cn("h-3.5 w-3.5", runningBatchTest && "animate-spin text-amber-500")} />
                            {runningBatchTest ? "Probando..." : "⚡ Pruebas Automáticas"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => loadSuggestions(activeAgentId)}
                            disabled={loadingSuggestions}
                          >
                            <RefreshCcw className={cn("h-3.5 w-3.5 mr-1", loadingSuggestions && "animate-spin")} />
                            Actualizar
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {suggestions.map((sug) => {
                          const sim = simulationDiffs[sug.id] || sug.last_simulation;
                          const isSimulating = simulatingId === sug.id;
                          return (
                          <div
                            key={sug.id}
                            className="rounded-lg border border-border/80 bg-background/90 p-4 space-y-3 shadow-xs"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-2">
                              <div className="flex items-center gap-2">
                                <Badge variant="outline" className="font-mono text-[11px] font-medium">
                                  {sug.numero || "Cliente"}
                                </Badge>
                                {sug.intent && (
                                  <Badge variant="secondary" className="text-[10px]">
                                    Intención: {sug.intent}
                                  </Badge>
                                )}
                              </div>
                              <span className="text-[11px] text-muted-foreground font-mono">
                                {new Date(sug.created_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                              </span>
                            </div>

                            {sug.inbound_text && (
                              <div className="rounded-md bg-muted/50 p-2.5 text-xs text-foreground font-sans border-l-2 border-amber-500">
                                <span className="font-semibold text-muted-foreground mr-1">Mensaje del cliente:</span>
                                &ldquo;{sug.inbound_text}&rdquo;
                              </div>
                            )}

                            <div className="space-y-1 text-xs">
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                Duda / Oportunidad de mejora:
                              </span>
                              <p className="text-muted-foreground">{sug.duda}</p>
                            </div>

                            <div className="rounded-md bg-brand/5 border border-brand/20 p-2.5 space-y-1 text-xs">
                              <span className="font-semibold text-brand">
                                Regla sugerida para el Agente:
                              </span>
                              <p className="font-mono text-[11px] text-foreground">{sug.regra_sugerida}</p>
                            </div>

                            {/* Comparativa Before vs After (Regression Test Simulation) */}
                            {sim && (
                              <div className="rounded-lg border border-border/80 bg-muted/30 p-3 space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                    <Sparkles className="h-3.5 w-3.5 text-brand" />
                                    <span>Simulación con la Regla (Before vs After)</span>
                                  </div>
                                  {sim.doubt_resolved ? (
                                    <Badge className="bg-emerald-600/90 text-white hover:bg-emerald-600 text-[10px] gap-1">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Ambigüedad resuelta
                                    </Badge>
                                  ) : (
                                    <Badge variant="destructive" className="text-[10px]">
                                      Aún requiere ajuste
                                    </Badge>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                                  <div className="rounded border border-red-500/20 bg-red-500/5 p-2 space-y-1">
                                    <div className="text-[10px] font-semibold text-red-600 dark:text-red-400 uppercase tracking-wide">
                                      🔴 Respuesta Original (Sin Fix):
                                    </div>
                                    <p className="text-[11px] text-muted-foreground whitespace-pre-wrap">
                                      {sim.previous_reply || sug.previous_reply || "No registrada"}
                                    </p>
                                  </div>

                                  <div className="rounded border border-emerald-500/20 bg-emerald-500/5 p-2 space-y-1">
                                    <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide">
                                      🟢 Nueva Respuesta con Fix Aplicado:
                                    </div>
                                    <p className="text-[11px] text-foreground font-medium whitespace-pre-wrap">
                                      {sim.new_reply}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/40">
                              <div className="flex items-center gap-2">
                                <Button
                                  onClick={() => {
                                    setCopilotInitialPrompt(`Analiza esta duda del cliente: "${sug.inbound_text || ""}". Duda: "${sug.duda || ""}". ¿Cómo redactarías una regla óptima para que el agente responda bien y sin romper otras intenciones?`);
                                    setCopilotOpen(true);
                                  }}
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs gap-1 border-violet-500/30 text-violet-700 dark:text-violet-300 hover:bg-violet-500/10"
                                >
                                  <Sparkles className="size-3" /> Resolver con Copilot
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs gap-1.5 text-brand hover:bg-brand/10 border-brand/30"
                                  onClick={() => handleSimulateFix(sug)}
                                  disabled={isSimulating}
                                >
                                  <RefreshCcw className={cn("h-3 w-3", isSimulating && "animate-spin")} />
                                  {isSimulating ? "Simulando respuesta..." : "🧪 Simular Fix (Before vs After)"}
                                </Button>
                              </div>

                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-xs text-muted-foreground hover:text-foreground"
                                  onClick={() => handleDismissSuggestion(sug.id)}
                                >
                                  Descartar
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-xs"
                                  onClick={() => handleApplySuggestion(sug)}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  + Agregar a Reglas Rígidas
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                        })}
                      </div>
                    </div>
                  )}

                  <Section title={tr("Reglas rígidas (el agente nunca las rompe)", "Regras rígidas (o agente nunca quebra)", "Strict rules (the agent never breaks them)")}>
                    <Textarea
                      value={regrasRigidas}
                      onChange={(e) => setRegrasRigidas(e.target.value)}
                      placeholder={tr("Ej: 1. Nunca des descuento sin aprobación. 2. Siempre pide el correo y teléfono. 3. Nunca hables mal de la competencia.", "Ex: 1. Nunca dê desconto sem aprovação. 2. Sempre peça o e-mail. 3. Nunca fale de concorrentes.", "Ex: 1. Never offer discounts without approval. 2. Always ask for email and phone. 3. Never speak ill of competitors.")}
                      rows={8}
                    />
                  </Section>

                  <Section title={tr("Ejemplos de conversación (entrenamiento few-shot)", "Exemplos de conversa (treino)", "Conversation examples (few-shot training)")}>
                    <div className="space-y-3">
                      {(Array.isArray(cfg?.exemplos_few_shot) ? cfg.exemplos_few_shot : []).map((ex: any, i: number) => (
                        <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start">
                          <Textarea
                            rows={2}
                            placeholder={tr("El cliente dijo...", "Cliente disse...", "Customer said...")}
                            value={ex?.cliente || ""}
                            onChange={(e) => {
                              const list = [...(cfg.exemplos_few_shot || [])];
                              list[i] = { ...list[i], cliente: e.target.value };
                              setCfg({ ...cfg, exemplos_few_shot: list });
                            }}
                          />
                          <Textarea
                            rows={2}
                            placeholder={tr("El agente debe responder...", "Agente deve responder...", "Agent should reply...")}
                            value={ex?.agente || ""}
                            onChange={(e) => {
                              const list = [...(cfg.exemplos_few_shot || [])];
                              list[i] = { ...list[i], agente: e.target.value };
                              setCfg({ ...cfg, exemplos_few_shot: list });
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              const list = [...(cfg.exemplos_few_shot || [])];
                              list.splice(i, 1);
                              setCfg({ ...cfg, exemplos_few_shot: list });
                            }}
                          >
                            {tr("Eliminar", "Remover", "Remove")}
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setCfg({
                            ...cfg,
                            exemplos_few_shot: [...(Array.isArray(cfg?.exemplos_few_shot) ? cfg.exemplos_few_shot : []), { cliente: "", agente: "" }],
                          })
                        }
                      >
                        {tr("+ Añadir ejemplo", "Adicionar exemplo", "+ Add example")}
                      </Button>
                      <p className="text-[11px] text-muted-foreground">
                        {tr("El agente imita el estilo y tono de estos ejemplos. Usa el simulador al lado para probar y la opción 'Corregir' para convertir una respuesta mala en un ejemplo de entrenamiento ideal.", "O agente imita o estilo destes exemplos. Use o Playground ao lado para testar e a opção “Corrigir” para transformar uma resposta ruim em exemplo bom.", "The agent mimics the style and tone of these examples. Use the Playground on the side to test and 'Correct' to turn a bad reply into an ideal example.")}
                      </p>
                    </div>
                  </Section>
                </TabsContent>
                <TabsContent value="ferramentas" className="mt-0 space-y-6">
                  <AgentToolsPanel
                    agentId={activeAgentId}
                    tipo={tipo}
                    allowed={Boolean(planCaps.modules.ferramentas_verificadas)}
                    onOpenCopilotTools={() => {
                      setCopilotInitialPrompt(
                        tr(
                          "Quiero integrar un webhook o API externa para este agente. Ayúdame a descubrir los datos, probarla en el Sandbox y guardarla como herramienta verificada.",
                          "Quero integrar um webhook ou API externa para este agente. Me ajude a testar no Sandbox e salvar como ferramenta verificada.",
                          "I want to integrate an external webhook or API for this agent. Help me discover the payload, test it in the Sandbox, and save it as a verified tool.",
                        ),
                      );
                      setCopilotOpen(true);
                    }}
                  />
                </TabsContent>

                <TabsContent value="secretario" className="mt-0 space-y-6">
                  <AgentSecretaryPanel
                    agentId={activeAgentId}
                    cfg={cfg}
                    allowed={Boolean(planCaps.modules.secretario_ia)}
                    onConfigUpdated={(updatedFields) => {
                      setCfg((prev: any) => (prev ? { ...prev, ...updatedFields } : prev));
                    }}
                  />
                </TabsContent>

                <TabsContent value="canais" className="mt-0 space-y-6">
                  {!isAgentEnabled && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
                      <span>
                        {tr(
                          "El interruptor general del agente está apagado. Ningún canal responderá automáticamente hasta volver a encenderlo.",
                          "O interruptor geral do agente está desligado. Nenhum canal responderá automaticamente até ligá-lo novamente.",
                          "The agent master switch is turned off. No channel will reply automatically until you turn it back on.",
                        )}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={togglingChannels}
                        onClick={() => void handleToggleChannel("enabled", true)}
                        className="h-7 text-xs shrink-0 border-rose-500/40"
                      >
                        {tr("Encender IA", "Ligar IA", "Turn AI On")}
                      </Button>
                    </div>
                  )}
                  <Section title={tr("Conectar Canales de Atención", "Conectar Canais de Atendimento", "Connect Support Channels")}>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="size-10 rounded-lg bg-green-50 dark:bg-green-950/50 flex items-center justify-center">
                              <Zap className="size-5 text-green-600 dark:text-green-400" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold">WhatsApp</h4>
                              <p className="text-[10px] text-muted-foreground">{tr("D-API QR Code & API Oficial Meta", "D-API QR Code & API Oficial Meta", "D-API QR Code & Official Meta API")}</p>
                            </div>
                          </div>
                          <Switch checked={channelStatus.whatsapp !== false} disabled={togglingChannels} onCheckedChange={(val) => void handleToggleChannel("whatsapp", val)} />
                        </div>
                        <Button variant="outline" size="sm" className="w-full text-xs" asChild><Link to="/app/conexao">{tr("Gestionar conexiones", "Gerenciar conexões", "Manage connections")}</Link></Button>
                      </div>
                      <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="size-10 rounded-lg bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center">
                              <Share2 className="size-5 text-blue-600 dark:text-blue-400" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold">Instagram Direct</h4>
                              <p className="text-[10px] text-muted-foreground">{tr("Mensajes directos oficiales", "Mensagens diretas oficiais", "Official direct messages")}</p>
                            </div>
                          </div>
                          <Switch checked={channelStatus.instagram !== false} disabled={togglingChannels} onCheckedChange={(val) => void handleToggleChannel("instagram", val)} />
                        </div>
                        <Button variant="outline" size="sm" className="w-full text-xs" asChild><Link to="/app/conexao" search={{ tab: "instagram" }}>{tr("Configurar canal", "Configurar canal", "Configure channel")}</Link></Button>
                      </div>
                      <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="size-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center">
                              <Globe className="size-5 text-indigo-600 dark:text-indigo-400" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold">Messenger</h4>
                              <p className="text-[10px] text-muted-foreground">{tr("Páginas de Facebook Meta", "Páginas do Facebook Meta", "Meta Facebook Pages")}</p>
                            </div>
                          </div>
                          <Switch checked={channelStatus.messenger !== false} disabled={togglingChannels} onCheckedChange={(val) => void handleToggleChannel("messenger", val)} />
                        </div>
                        <Button variant="outline" size="sm" className="w-full text-xs" asChild><Link to="/app/conexao" search={{ tab: "messenger" }}>{tr("Configurar canal", "Configurar canal", "Configure channel")}</Link></Button>
                      </div>
                      <div className="p-4 rounded-xl border border-[var(--border)] bg-card space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="size-10 rounded-lg bg-sky-50 dark:bg-sky-950/50 flex items-center justify-center">
                              <Send className="size-5 text-sky-600 dark:text-sky-400" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold">Telegram</h4>
                              <p className="text-[10px] text-muted-foreground">{tr("Bot API y chats directos", "Bot API e chats diretos", "Bot API and direct chats")}</p>
                            </div>
                          </div>
                          <Switch checked={channelStatus.telegram !== false} disabled={togglingChannels} onCheckedChange={(val) => void handleToggleChannel("telegram", val)} />
                        </div>
                        <Button variant="outline" size="sm" className="w-full text-xs" asChild><Link to="/app/conexao" search={{ tab: "telegram" }}>{tr("Configurar bot", "Configurar bot", "Configure bot")}</Link></Button>
                      </div>
                    </div>
                  </Section>
                </TabsContent>

                <TabsContent value="avancado" className="mt-0 space-y-6">
                  {/* 1. Provedor e Modelo da IA */}
                  <Section title={tr("Cerebro de la IA (Proveedor, Modelo y Razonamiento)", "Cérebro da IA (Provedor, Modelo e Raciocínio)", "AI Brain (Provider, Model & Reasoning)")} icon={<Cpu className="size-4 text-purple-600" />}>
                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label>{tr("Proveedor de Inteligencia", "Provedor de Inteligência", "AI Provider")}</Label>
                        <Select value={aiProvider} onValueChange={(val) => {
                          setAiProvider(val);
                          if (val === "drael") setAiModel("drael-v1");
                          else if (val === "openai") setAiModel("gpt-4o-mini");
                          else if (val === "anthropic") setAiModel("claude-3-5-sonnet-latest");
                          else setAiModel("gemini-3.5-flash-lite");
                        }}>
                          <SelectTrigger className="bg-background">
                            <SelectValue placeholder={tr("Selecciona el proveedor", "Selecione o provedor", "Select provider")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="gemini">Google Gemini (Directo — Recomendado)</SelectItem>
                            <SelectItem value="drael">Drael AI (drael.sh / drael-v1 — Base Recomendada)</SelectItem>
                            <SelectItem value="openai">OpenAI (ChatGPT / GPT-4o mini)</SelectItem>
                            <SelectItem value="anthropic">Anthropic (Claude 3.5)</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-muted-foreground">{tr("Proveedor centralizado con alta velocidad de inferencia y redundancia activa.", "Provedor centralizado com alta velocidade de inferência e redundância ativa.", "Centralized provider with high inference speed and active redundancy.")}</p>
                      </div>

                      <div className="space-y-1.5">
                        <Label>{tr("Modelo de Lenguaje (LLM)", "Modelo de Linguagem (LLM)", "Language Model (LLM)")}</Label>
                        <Select value={aiModel} onValueChange={setAiModel}>
                          <SelectTrigger className="bg-background">
                            <SelectValue placeholder={tr("Selecciona el modelo", "Selecione o modelo", "Select model")} />
                          </SelectTrigger>
                          <SelectContent>
                            {aiProvider === "gemini" && (
                              <>
                                <SelectItem value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite (Recomendado — Ultrarrápido y Actual)</SelectItem>
                                <SelectItem value="gemini-3.8-flash">Gemini 3.8 Flash (Nueva Generación — Alta Capacidad)</SelectItem>
                                <SelectItem value="gemini-3.5-flash">Gemini 3.5 Flash (Equilibrado y Potente)</SelectItem>
                                <SelectItem value="gemini-flash-latest">Gemini Flash Latest (Siempre Última Versión Estable)</SelectItem>
                                <SelectItem value="gemini-flash-lite-latest">Gemini Flash Lite Latest (Siempre Última Versión Ligera)</SelectItem>
                                <SelectItem value="gemini-2.5-flash">Gemini 2.5 Flash</SelectItem>
                                <SelectItem value="gemini-2.5-flash-lite">Gemini 2.5 Flash-Lite</SelectItem>
                              </>
                            )}
                            {aiProvider === "drael" && (
                              <>
                                <SelectItem value="drael-v1">Drael v1 (Recomendado / Base)</SelectItem>
                                <SelectItem value="drael-fast">Drael Fast</SelectItem>
                              </>
                            )}
                            {aiProvider === "openai" && (
                              <>
                                <SelectItem value="gpt-4o-mini">GPT-4o mini (Rápido y Económico)</SelectItem>
                                <SelectItem value="gpt-4o">GPT-4o (Alta Capacidad)</SelectItem>
                                <SelectItem value="gpt-4.1-mini">GPT-4.1 mini</SelectItem>
                              </>
                            )}
                            {aiProvider === "anthropic" && (
                              <>
                                <SelectItem value="claude-3-5-sonnet-latest">Claude 3.5 Sonnet (Excelente escritura humana)</SelectItem>
                                <SelectItem value="claude-3-5-haiku-latest">Claude 3.5 Haiku (Rápido e conciso)</SelectItem>
                              </>
                            )}
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-muted-foreground">{tr("El modelo seleccionado se utiliza tanto en la atención en vivo como en el simulador.", "O modelo selecionado é usado tanto no atendimento ao vivo quanto no simulador.", "The selected model is used in both live support and the simulator.")}</p>
                      </div>
                    </div>

                    <div className="pt-2 space-y-2 border-t">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs">{tr("Nivel de Creatividad / Temperatura", "Nível de Criatividade / Temperatura", "Creativity / Temperature Level")}: {temperatura}</Label>
                        <Badge variant="outline" className="text-[10px]">
                          {temperatura <= 0.3 ? tr("Conservador / Factual", "Conservador / Factual", "Conservative / Factual") : temperatura <= 0.6 ? tr("Equilibrado (Ventas)", "Equilibrado (Vendas)", "Balanced (Sales)") : tr("Creativo / Extrovertido", "Criativo / Extrovertido", "Creative / Expressive")}
                        </Badge>
                      </div>
                      <Slider
                        value={[temperatura * 100]}
                        min={0}
                        max={100}
                        step={5}
                        onValueChange={(val) => setTemperatura(val[0] / 100)}
                        className="w-full"
                      />
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span>{tr("0.0 Factual (Seguir reglas al pie de la letra)", "0.0 Factual (Seguir regras ao pé da letra)", "0.0 Factual (Follow rules strictly)")}</span>
                        <span>{tr("0.5 Estándar", "0.5 Padrão", "0.5 Standard")}</span>
                        <span>{tr("1.0 Creativo (Más expansivo)", "1.0 Criativo (Mais expansivo)", "1.0 Creative (More expressive)")}</span>
                      </div>
                    </div>
                  </Section>

                  {/* 2. Agendamento Automático */}
                  <Section title={tr("Agendamiento Inteligente (Google Calendar y Reuniones)", "Agendamento Inteligente (Google Calendar & Reuniões)", "Smart Scheduling (Google Calendar & Meetings)")} icon={<Calendar className="size-4 text-blue-600" />}>
                    <div className="flex items-center justify-between pb-3 border-b">
                      <div>
                        <h4 className="text-sm font-semibold">{tr("Activar Agendamiento Automático por IA", "Ativar Agendamento Automático pela IA", "Enable AI Auto-Scheduling")}</h4>
                        <p className="text-xs text-muted-foreground">{tr("La IA detecta solicitudes de reunión, consulta horarios y agenda directamente en tu calendario.", "A IA detecta pedidos de reunião, consulta horários e agenda direto na sua agenda.", "AI detects meeting requests, checks availability, and books directly on your calendar.")}</p>
                      </div>
                      <Switch checked={agendamentoAtivo} onCheckedChange={setAgendamentoAtivo} />
                    </div>

                    {agendamentoAtivo && (
                      <div className="space-y-4 pt-2">
                        <div className="grid md:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-xs">{tr("Servicios o tipos de reunión agendables", "Serviços ou tipos de reunião agendáveis", "Schedulable services or meeting types")}</Label>
                            <Input
                              value={servicosAgendaveis}
                              onChange={(e) => setServicosAgendaveis(e.target.value)}
                              placeholder="Ex: Demonstração do CRM, Consultoria de Vendas"
                              className="bg-background text-xs"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs">{tr("Duración estándar de la reunión", "Duração padrão da reunião", "Default meeting duration")}</Label>
                            <Select value={duracaoPadrao} onValueChange={setDuracaoPadrao}>
                              <SelectTrigger className="bg-background text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="15 min">15 {tr("minutos", "minutos", "minutes")}</SelectItem>
                                <SelectItem value="30 min">30 {tr("minutos (Recomendado)", "minutos (Recomendado)", "minutes (Recommended)")}</SelectItem>
                                <SelectItem value="45 min">45 {tr("minutos", "minutos", "minutes")}</SelectItem>
                                <SelectItem value="1 hora">1 {tr("hora", "hora", "hour")}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="grid md:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-xs">{tr("Horarios disponibles para ofrecer por la IA", "Horários disponíveis para a IA oferecer", "Available hours for AI to offer")}</Label>
                            <Input
                              value={horariosDisponiveis}
                              onChange={(e) => setHorariosDisponiveis(e.target.value)}
                              placeholder="Ex: Seg a Sex das 09h às 18h"
                              className="bg-background text-xs"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs">{tr("Anticipación mínima para agendar", "Antecedência mínima para agendar", "Minimum notice to schedule")}</Label>
                            <Input
                              value={antecedenciaMin}
                              onChange={(e) => setAntecedenciaMin(e.target.value)}
                              placeholder="Ex: 2 horas, 1 dia"
                              className="bg-background text-xs"
                            />
                          </div>
                        </div>

                        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/30 flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="size-8 rounded-lg bg-blue-50 flex items-center justify-center">
                              <Calendar className="size-4 text-blue-600" />
                            </div>
                            <div>
                              <p className="text-xs font-semibold">Google Calendar</p>
                              <p className="text-[11px] text-muted-foreground">
                                {googleIntegration?.conectado 
                                  ? `Conectado como ${googleIntegration.email || 'Google Conta'}`
                                  : "Conecte sua agenda para sincronização bidirecional em tempo real."}
                              </p>
                            </div>
                          </div>
                          {googleIntegration?.conectado ? (
                            <Button variant="outline" size="sm" className="h-7 text-xs text-red-600 hover:bg-red-50" onClick={handleDisconnectGoogle} disabled={connectingGoogle}>
                              Desconectar
                            </Button>
                          ) : (
                            <Button size="sm" className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white" onClick={handleConnectGoogle} disabled={connectingGoogle}>
                              {connectingGoogle ? <Loader2 className="size-3 animate-spin mr-1" /> : null} Conectar Google Agenda
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </Section>

                  {/* 3. Menu Automático por Setores */}
                  <Section title={tr("Menú Automático por Sectores / Departamentos", "Menu Automático por Setores / Departamentos", "Automatic Menu by Sectors / Departments")} icon={<Sliders className="size-4 text-emerald-600" />}>
                    <div className="flex items-center justify-between pb-3 border-b">
                      <div>
                        <h4 className="text-sm font-semibold">{tr("Menú Interactivo de Auto-atención", "Menu Interativo de Auto-atendimento", "Interactive Self-Service Menu")}</h4>
                        <p className="text-xs text-muted-foreground">{tr("Presenta opciones numeradas (1, 2, 3...) para dirigir al cliente al sector correspondiente.", "Apresenta opções numeradas (1, 2, 3...) para direcionar o cliente ao setor correto.", "Displays numbered options (1, 2, 3...) to route customers to the right department.")}</p>
                      </div>
                      <Switch checked={menuSetoresAtivo} onCheckedChange={setMenuSetoresAtivo} />
                    </div>

                    {menuSetoresAtivo && (
                      <div className="space-y-4 pt-2">
                        <div className="space-y-1.5">
                          <Label className="text-xs">{tr("Mensaje inicial del menú", "Mensagem inicial do menu", "Initial menu message")}</Label>
                          <Textarea
                            value={menuSetoresTexto}
                            onChange={(e) => setMenuSetoresTexto(e.target.value)}
                            placeholder={tr("¡Hola! Bienvenido a nuestra empresa. Para agilizar tu atención, responde con el número de la opción deseada:", "Olá! Seja bem-vindo à nossa empresa. Para agilizar o seu atendimento, digite o número da opção desejada:", "Hi! Welcome to our company. To speed up your support, reply with the number of your desired option:")}
                            rows={3}
                            className="bg-background text-xs"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold">{tr("Opciones numéricas de enrutamiento", "Opções numéricas de encaminhamento", "Numbered routing options")}</Label>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={() => {
                                const nextNum = String(menuSetoresOpcoes.length + 1);
                                const availableDep = departments.find(d => !menuSetoresOpcoes.some(o => o.department_id === d.id)) || departments[0];
                                if (!availableDep) return toast.error(tr("Crea departamentos en Configuración > Departamentos para vincular.", "Cadastre departamentos em Configurações > Departamentos para vincular.", "Create departments in Settings > Departments to link."));
                                setMenuSetoresOpcoes([...menuSetoresOpcoes, { numero: nextNum, department_id: availableDep.id, label: availableDep.nome }]);
                              }}
                            >
                              <Plus className="size-3" /> {tr("Añadir opción", "Adicionar opção", "Add option")}
                            </Button>
                          </div>

                          {menuSetoresOpcoes.length === 0 ? (
                            <div className="p-4 rounded-xl border border-dashed text-center text-xs text-muted-foreground">
                              {tr("Ninguna opción configurada. Haz clic en 'Añadir opción' para crear opciones como 1 - Ventas, 2 - Soporte.", "Nenhuma opção cadastrada. Clique em \"Adicionar opção\" para criar opções como 1 - Vendas, 2 - Suporte.", "No options configured. Click 'Add option' to create options like 1 - Sales, 2 - Support.")}
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {menuSetoresOpcoes.map((opt, idx) => (
                                <div key={idx} className="flex items-center gap-2 p-2 rounded-lg border bg-card">
                                  <div className="size-7 rounded bg-[var(--brand)] text-white flex items-center justify-center font-bold text-xs shrink-0">
                                    {opt.numero}
                                  </div>
                                  <Input
                                    value={opt.label}
                                    onChange={(e) => {
                                      const updated = [...menuSetoresOpcoes];
                                      updated[idx] = { ...updated[idx], label: e.target.value };
                                      setMenuSetoresOpcoes(updated);
                                    }}
                                    placeholder={tr("Etiqueta (ej: Hablar con Ventas)", "Rótulo (ex: Falar com Vendas)", "Label (ex: Talk to Sales)")}
                                    className="h-8 text-xs flex-1"
                                  />
                                  <Select
                                    value={opt.department_id}
                                    onValueChange={(val) => {
                                      const updated = [...menuSetoresOpcoes];
                                      const dep = departments.find(d => d.id === val);
                                      updated[idx] = { ...updated[idx], department_id: val, label: updated[idx].label || dep?.nome || "Setor" };
                                      setMenuSetoresOpcoes(updated);
                                    }}
                                  >
                                    <SelectTrigger className="h-8 text-xs w-48 bg-background"><SelectValue placeholder={tr("Sector destino", "Setor destino", "Target sector")} /></SelectTrigger>
                                    <SelectContent>
                                      {departments.map(d => (
                                        <SelectItem key={d.id} value={d.id}>{d.nome}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 text-muted-foreground hover:text-red-600"
                                    onClick={() => {
                                      setMenuSetoresOpcoes(menuSetoresOpcoes.filter((_, i) => i !== idx));
                                    }}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </Section>

                  {/* 4. Segurança e Transbordo */}
                  <Section title={tr("Seguridad Operativa y Comandos de Pausa", "Segurança Operacional e Comandos de Pausa", "Operational Security & Pause Commands")} icon={<ShieldAlert className="size-4 text-orange-600" />}>
                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label className="text-xs">{tr("Comando para pausar la IA en la conversación", "Comando para pausar a IA na conversa", "Command to pause AI in chat")}</Label>
                        <Input
                          value={palavraPausar}
                          onChange={(e) => setPalavraPausar(e.target.value)}
                          placeholder="/pausar"
                          className="bg-background text-xs font-mono"
                        />
                        <p className="text-[11px] text-muted-foreground">{tr("El asesor puede escribir este comando en el chat para silenciar al bot.", "O atendente pode digitar esse comando no chat para calar o robô.", "The agent can type this command in chat to silence the bot.")}</p>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">{tr("Comando para reactivar la IA", "Comando para despausar a IA", "Command to resume AI")}</Label>
                        <Input
                          value={palavraDespausar}
                          onChange={(e) => setPalavraDespausar(e.target.value)}
                          placeholder="/despausar"
                          className="bg-background text-xs font-mono"
                        />
                        <p className="text-[11px] text-muted-foreground">{tr("Restaura las respuestas automáticas de la IA inmediatamente.", "Restaura as respostas automáticas da IA imediatamente.", "Immediately restores automatic AI replies.")}</p>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4 pt-2 border-t">
                      <div className="space-y-1.5">
                        <Label className="text-xs">{tr("Teléfono para transferencia humana", "Telefone para transbordo humano", "Phone for human handoff")}</Label>
                        <Input
                          value={telefone}
                          onChange={(e) => setTelefone(e.target.value)}
                          placeholder="Ex: +58 412 1234567 ou 5511999999999"
                          className="bg-background text-xs"
                        />
                        <p className="text-[11px] text-muted-foreground">{tr("Cuando la IA no sepa responder o el cliente pida un asesor, transfiere a este número.", "Quando a IA não souber responder ou o cliente pedir atendente, encaminha para este número.", "When AI doesn't know the answer or customer asks for an agent, forwards to this number.")}</p>
                      </div>

                      <div className="flex items-center justify-between p-3 rounded-xl border bg-card">
                        <div>
                          <Label className="text-xs font-semibold">{tr("Dividir mensajes en partes", "Dividir mensagens em partes", "Split messages into parts")}</Label>
                          <p className="text-[11px] text-muted-foreground">{tr("Envía párrafos separados con pequeñas pausas naturales (estilo humano).", "Envia parágrafos separados com pequenas pausas naturais.", "Sends separate paragraphs with small natural pauses.")}</p>
                        </div>
                        <Switch checked={responderEmPartes} onCheckedChange={setResponderEmPartes} />
                      </div>
                    </div>
                  </Section>
                </TabsContent>

                <TabsContent value="analises" className="mt-0 space-y-6">
                  <AgentAnalyticsPanel
                    agentId={activeAgentId}
                    allowed={Boolean(planCaps.modules.analises_ia)}
                  />
                </TabsContent>
              </div>

              {playgroundColumn}
            </div>
          </Tabs>
          )}
        </div>
      </div>

      {/* Dialog de Pré-visualização do System Prompt */}
      <Dialog open={previewDialogOpen} onOpenChange={setPreviewDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="size-5 text-[var(--brand)]" /> {t("ai.preview_system_prompt", undefined, "Vista previa del System Prompt")}
            </DialogTitle>
            <DialogDescription>
              {t("ai.preview_system_prompt_desc", undefined, "Prompt completo compilado con las directrices de la empresa, productos, reglas estrictas y variables activas.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-auto bg-slate-900 text-slate-100 p-4 rounded-xl font-mono text-xs whitespace-pre-wrap select-all">
            {promptPreview || t("ai.loading_agent_guidelines", undefined, "Cargando directrices del agente...")}
          </div>
          <DialogFooter className="flex justify-between items-center sm:justify-between pt-2">
            <span className="text-xs text-muted-foreground font-mono">
              ~{Math.round((promptPreview?.length || 0) / 4)} {t("ai.estimated_tokens", undefined, "tokens estimados")}
            </span>
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => {
                  navigator.clipboard.writeText(promptPreview);
                  toast.success(t("ai.prompt_copied", undefined, "¡Prompt copiado al portapapeles!"));
                }}
              >
                {t("ai.copy_prompt", undefined, "Copiar Prompt")}
              </Button>
              <Button size="sm" onClick={() => setPreviewDialogOpen(false)}>{t("common.close", undefined, "Cerrar")}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de Histórico de Execuções e Auditoria */}
      <Dialog open={historyDialogOpen} onOpenChange={setHistoryDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="size-5 text-[var(--brand)]" /> {t("ai.audit_history_title", undefined, "Historial de Acciones de la IA")}
            </DialogTitle>
            <DialogDescription>
              {t("ai.audit_history_desc", undefined, "Últimas ejecuciones, disparos de reglas y cambios de entrenamiento auditados.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-auto divide-y">
            {loadingAuditLogs ? (
              <div className="py-12 text-center text-muted-foreground">{t("common.loading", undefined, "Cargando auditoría...")}</div>
            ) : auditLogs.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">{t("ai.no_audit_actions", undefined, "Ninguna acción registrada en el historial reciente.")}</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">{log.acao}</p>
                    <p className="text-xs text-muted-foreground">{log.detalhes?.descricao || log.detalhes?.message || JSON.stringify(log.detalhes || {})}</p>
                  </div>
                  <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString(localeCode)}
                  </span>
                </div>
              ))
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button size="sm" onClick={() => setHistoryDialogOpen(false)}>{t("common.close", undefined, "Cerrar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={teachOpen} onOpenChange={setTeachOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("ai.teach_new_thing", undefined, "Enseñar algo nuevo a la IA")}</DialogTitle>
            <DialogDescription>
              {t("ai.teach_new_thing_desc", undefined, "Añade información específica que el agente deba conocer. Esto se adjuntará a la base de conocimiento.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{tr("¿Qué quieres enseñar a la IA?", "O que você quer ensinar?", "What do you want to teach the AI?")}</Label>
              <Textarea 
                value={teachText} 
                onChange={(e) => setTeachText(e.target.value)}
                placeholder={tr("Ej: A partir de hoy aceptamos pagos por Zelle, Binance Pay y transferencias en moneda local con 5% de descuento.", "Ex: A partir de hoje aceitamos Pix com 5% de desconto.", "Ex: Starting today we accept Zelle, Binance Pay, and local transfers with 5% off.")}
                rows={6}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTeachOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button onClick={saveTeach} disabled={teachSaving}>
              {teachSaving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Plus className="size-4 mr-2" />}
              {tr("Guardar Conocimiento", "Salvar Conhecimento", "Save Knowledge")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={correctOpen} onOpenChange={setCorrectOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{tr("Corregir respuesta del agente", "Corrigir resposta do agente", "Correct agent reply")}</DialogTitle>
            <DialogDescription>
              {tr("Escribe cómo debería haber respondido el agente para que aprenda con este ejemplo.", "Escreva como o agente deveria ter respondido para que ele aprenda com este exemplo.", "Write how the agent should have replied so it learns from this example.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{tr("Respuesta ideal", "Resposta ideal", "Ideal reply")}</Label>
              <Textarea 
                value={correctIdeal} 
                onChange={(e) => setCorrectIdeal(e.target.value)}
                placeholder={tr("Escribe la respuesta ideal...", "Digite a resposta perfeita...", "Write the ideal reply...")}
                rows={6}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCorrectOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button onClick={submitCorrection} disabled={correctSaving}>
              {correctSaving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Save className="size-4 mr-2" />}
              {tr("Guardar Corrección", "Salvar Correção", "Save Correction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deletingId} onOpenChange={(open) => !open && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("ai.delete_agent_title", undefined, "¿Eliminar agente?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("ai.delete_agent_desc", undefined, "Esta acción no se puede deshacer. El agente y todo su entrenamiento serán eliminados.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel", undefined, "Cancelar")}</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => deletingId && handleDeleteAgent(deletingId)}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("common.delete", undefined, "Eliminar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={newAgentOpen} onOpenChange={setNewAgentOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("ai.configure_new_agent", undefined, "Configurar nuevo agente")}</DialogTitle>
            <DialogDescription>
              {t("ai.configure_new_agent_desc", undefined, "Sigue los pasos a continuación para crear un agente personalizado para tu negocio.")}
            </DialogDescription>
          </DialogHeader>
          
          <Tabs defaultValue="base" className="w-full mt-4">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="base">{t("ai.tab_identity", undefined, "Identidad")}</TabsTrigger>
              <TabsTrigger value="objetivo">{t("ai.tab_objective", undefined, "Objetivo")}</TabsTrigger>
              <TabsTrigger value="avatar">{t("ai.tab_avatar", undefined, "Avatar")}</TabsTrigger>
            </TabsList>
            
            <TabsContent value="base" className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{t("ai.agent_name", undefined, "Nombre del Agente")}</Label>
                <Input 
                  value={newAgentName} 
                  onChange={(e) => setNewAgentName(e.target.value)}
                  placeholder={t("ai.agent_name_placeholder", undefined, "Ej: Lía, Max, Sofía...")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("ai.agent_type", undefined, "Tipo de Agente")}</Label>
                <Select value={newAgentTipo} onValueChange={(v) => setNewAgentTipo(v as AgentTipo)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="qualificacao">{t("ai.agent_type_qualificacao_option", undefined, "Calificación / Ventas")}</SelectItem>
                    <SelectItem value="followup">{t("ai.agent_type_followup_option", undefined, "Follow-up / Reenganche")}</SelectItem>
                    <SelectItem value="posvenda">{t("ai.agent_type_posvenda_option", undefined, "Postventa / Soporte")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </TabsContent>

            <TabsContent value="objetivo" className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{t("ai.business_description", undefined, "Descripción del Negocio")}</Label>
                <Textarea 
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder={t("ai.business_description_placeholder", undefined, "Cuéntanos un poco sobre lo que hace tu empresa y lo que este agente debe hacer...")}
                  rows={6}
                />
              </div>
            </TabsContent>

            <TabsContent value="avatar" className="space-y-4 py-4">
              <div className="flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-xl bg-slate-50">
                <Bot className="size-12 text-slate-300 mb-4" />
                <p className="text-sm text-slate-500 text-center">
                  {t("ai.avatar_after_create_hint", undefined, "Después de crear el agente, podrás usar el generador de avatares para darle una identidad visual única.")}
                </p>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="mt-6">
            <Button variant="outline" onClick={() => setNewAgentOpen(false)}>{t("common.cancel", undefined, "Cancelar")}</Button>
            <Button onClick={createNewAgent} disabled={saving || !newAgentName.trim()}>
              {saving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Plus className="size-4 mr-2" />}
              {t("ai.create_agent", undefined, "Crear Agente")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AvatarBuilder 
        open={avatarBuilderOpen}
        onOpenChange={setAvatarBuilderOpen}
        agentId={activeAgentId || ""}
        agentName={cfg?.nome_agente || "IA"}
        currentTraits={cfg?.avatar_traits}
        currentAvatarUrl={cfg?.avatar_url}
        onSuccess={(url, traits) => {
          setCfg((prev: any) => ({ ...prev, avatar_url: url, avatar_traits: traits }));
          setAgents(prev => prev.map(a => a.id === activeAgentId ? { ...a, avatar_url: url, avatar_traits: traits } : a));
        }}
      />
      <AgentCopilotSheet
        open={copilotOpen}
        onOpenChange={setCopilotOpen}
        companyId={companyId}
        agentId={activeAgentId || cfg?.id || null}
        agentName={cfg?.nome_agente || "Agente"}
        tipo={tipo || cfg?.tipo || "qualificacao"}
        initialPrompt={copilotInitialPrompt}
        onRuleApplied={async () => {
          await loadAgents(activeAgentId || undefined);
          if (activeAgentId) {
            const { data: updated } = await supabase
              .from("agent_config")
              .select("*")
              .eq("id", activeAgentId)
              .maybeSingle();
            if (updated) applyAgentData(updated);
          }
          await loadSuggestions(activeAgentId || cfg?.id || undefined);
        }}
        onCatalogUpdated={async () => {
          toast.success(t("ai.catalog_updated_success", undefined, "Catálogo actualizado con éxito"));
          if (companyId) {
            try {
              const { data: prods } = await supabase
                .from("produto")
                .select("id,nome,preco,ativo")
                .eq("company_id", companyId)
                .order("ordem", { ascending: true });
              if (prods) setProdutos(prods);
            } catch {}
          }
        }}
      />

      <AgentVersionsDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        agentId={activeAgentId}
        activeVersion={liveCfg?.active_version || cfg?.active_version}
        onRestored={(restoredCfg) => {
          applyAgentData(restoredCfg);
          setTestTarget("draft");
        }}
      />

      <AgentChatTrainerDialog
        open={chatTrainerOpen}
        onOpenChange={setChatTrainerOpen}
        agentId={activeAgentId || cfg?.id || null}
        agentName={cfg?.nome_agente || "Agente"}
        stages={stages}
        onAppliedToDraft={(updatedCfg) => {
          applyAgentData(updatedCfg);
          setTestTarget("draft");
        }}
      />

      <AlertDialog open={confirmSimpleOpen} onOpenChange={setConfirmSimpleOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("¿Cambiar a Modo Simple?", "Mudar para Modo Simples?", "Switch to Simple Mode?")}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span className="block">
                {tr(
                  "Tus configuraciones avanzadas actuales (herramientas verificadas, fragmentos RAG indexados, reglas estrictas y Secretario Ejecutivo) seguirán activas funcionando en segundo plano.",
                  "Suas configurações avançadas atuais (ferramentas verificadas, chunks RAG, regras rígidas e Secretário) continuarão ativas em segundo plano.",
                  "Your current advanced settings (verified tools, indexed RAG chunks, strict rules, and Executive Secretary) will remain active in the background.",
                )}
              </span>
              <span className="block text-foreground font-medium">
                {tr(
                  "Al continuar, guardaremos automáticamente un respaldo de tu versión actual para que puedas restaurarla en 1 clic desde Versiones.",
                  "Ao continuar, salvaremos um backup automático da versão atual em Versões.",
                  "By continuing, we'll automatically save a backup of your current version in Versions.",
                )}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={switchingMode}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction disabled={switchingMode} onClick={() => void handleConfirmSwitchToSimple()}>
              {switchingMode ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : null}
              {tr("Sí, cambiar a Modo Simple", "Sim, mudar para Modo Simples", "Yes, switch to Simple Mode")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}





function KnowledgeCard({ icon, title, description, status, badge }: { icon: React.ReactNode; title: string; description: string; status?: string; badge?: string }) {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl border border-[var(--border)] bg-card hover:bg-[var(--panel-2)]/40 transition-colors cursor-pointer group">
      <div className="flex items-center gap-4">
        <div className="size-10 shrink-0 aspect-square rounded-lg bg-[var(--panel-2)] flex items-center justify-center text-muted-foreground group-hover:bg-background transition-colors">
          {icon}
        </div>
        <div className="space-y-0.5">
          <h4 className="text-sm font-bold">{title}</h4>
          <p className="text-xs text-muted-foreground line-clamp-1">{description}</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {status && <span className="text-[10px] font-medium text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-950/50 px-2 py-0.5 rounded-full">{status}</span>}
        {badge && <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 rounded-full">{badge}</span>}
        <ChevronDown className="size-4 text-muted-foreground -rotate-90" />
      </div>
    </div>
  );
}






function Section({ title, icon, children, className }: { title?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 space-y-3", className)}>
      {title && (
        <h3 className="font-display text-[12px] font-semibold uppercase tracking-wider text-[var(--brand-text)] flex items-center gap-1.5">
          {icon}{title}
        </h3>
      )}
      {children}
    </div>
  );
}


function SummaryRow({ label, value, multiline }: { label: string; value?: string; multiline?: boolean }) {
  if (!value || !value.trim()) return null;
  return (
    <div className="space-y-1">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-sm ${multiline ? "whitespace-pre-wrap leading-relaxed" : ""}`}>{value}</div>
    </div>
  );
}

function EditableRow({ label, value, multiline, onChange }: { label: string; value?: string; multiline?: boolean; onChange: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  useEffect(() => { setDraft(value || ""); }, [value]);
  const hasValue = !!(value && value.trim());
  return (
    <div className="group space-y-1 rounded-lg -mx-1 px-1 py-1 hover:bg-[var(--panel-2)] transition">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
        {!editing && (
          <button
            type="button"
            onClick={() => { setDraft(value || ""); setEditing(true); }}
            className="opacity-0 group-hover:opacity-100 transition text-muted-foreground hover:text-[var(--brand-text)]"
            aria-label={`Editar ${label}`}
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      {editing ? (
        <div className="space-y-2">
          {multiline ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} autoFocus />
          ) : (
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => { onChange(draft.trim()); setEditing(false); }}>
              <CheckCircle2 className="size-3.5 mr-1" /> OK
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setDraft(value || ""); setEditing(false); }}>Cancelar</Button>
          </div>
        </div>
      ) : hasValue ? (
        <div className={`text-sm ${multiline ? "whitespace-pre-wrap leading-relaxed" : ""}`}>{value}</div>
      ) : (
        <div className="text-sm italic text-muted-foreground">— vazio (clique no lápis para adicionar)</div>
      )}
    </div>
  );
}

function Hint({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg bg-[var(--panel-2)] px-2 py-1.5">
      <span className="text-[var(--brand-text)]">{icon}</span>
      <span className="truncate">{text}</span>
    </div>
  );
}

function composeKnowledge(data: any): string {
  if (!data) return "";
  return data.sobre_empresa || "";
}

type ChatMsg = {
  role: "user" | "assistant";
  content: string;
  parts?: string[];
  fonte?: string;
  regra?: string;
  xray?: {
    route?: string;
    latencyMs?: number;
    provider?: string;
    model?: string;
    ragChunksUsed?: Array<{ id: string; source_name: string }>;
    verifiedToolsAvailable?: string[];
    receiptDetected?: boolean;
    proposedToolCall?: { nombre: string; argumentos: any } | null;
    proposedMemoryUpdate?: Record<string, any> | null;
    proposedActiveTask?: Record<string, any> | null;
  };
};

