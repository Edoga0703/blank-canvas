import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  Sparkles, Zap, Clock, Lock, Users, Loader2, Wand2, Bot,
  Upload, X, FileText, Image as ImageIcon, Video, Mic, Target,
  MessageSquare, SlidersHorizontal,
} from "lucide-react";
import { generateAutomacaoMessage } from "@/lib/automacao-ai.functions";
import { resolveStageAiMeta, packStageAiMeta } from "@/lib/crm-stage-meta";
import { type Member } from "@/components/crm/lead-drawer";
import { type AgentOpt, type DistQueue, type KanbanStage, type Pipeline } from "@/components/crm/crm-kanban-types";
import { useLanguage, translateDefaultStageName, translateDefaultPipelineName } from "@/lib/i18n/context";

export function AutomacaoDialog({ companyId, stage, stages, allStages, pipelines, agents, queues, members, onClose, onSaved }: {
  companyId: string;
  stage: KanbanStage | null;
  stages: KanbanStage[];
  allStages: KanbanStage[];
  pipelines: Pipeline[];
  agents: AgentOpt[];
  queues: DistQueue[];

  members: { user_id: string; email?: string | null; nome?: string | null }[];

  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, language } = useLanguage();
  const generateAi = useServerFn(generateAutomacaoMessage);
  // Rota de retorno agora é padrão em etapas de Perda.
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [automationTab, setAutomationTab] = useState("atendimento");
  const mediaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!stage) { setForm(null); return; }
    const s = stage as any;
    const aiMeta = resolveStageAiMeta(s);
    setForm({
      modo_atendimento: s.modo_atendimento ?? "auto",
      criterio_ia: aiMeta.criterio_ia ?? "",
      bloqueada_para_ia: !!aiMeta.bloqueada_para_ia,
      meta_conversion_event: s.meta_conversion_event ?? aiMeta.meta_conversion_event ?? "",
      agent_id: s.agent_id ?? "",
      ia_handoff_stage_id: s.ia_handoff_stage_id ?? "",
      distribution_queue_id: s.distribution_queue_id ?? "",
      distribution_user_id: s.distribution_user_id ?? "",

      regua_ativa: !!s.regua_ativa,
      delay_valor: s.delay_valor ?? 0,
      delay_unidade: s.delay_unidade ?? "dias",
      hora_do_dia: s.hora_do_dia ?? "",
      mensagem_tipo: s.mensagem_tipo ?? "template",
      mensagem_texto: s.mensagem_texto ?? "",
      mensagem_prompt: aiMeta.mensagem_prompt ?? "",
      mensagem_midia_url: s.mensagem_midia_url ?? "",
      mensagem_midia_tipo: s.mensagem_midia_tipo ?? "",
      mensagem_midia_mime: s.mensagem_midia_mime ?? "",
      mensagem_midia_nome: s.mensagem_midia_nome ?? "",
      move_se_respondeu_para: s.move_se_respondeu_para ?? "",
      move_se_sem_resposta_dias: s.move_se_sem_resposta_dias ?? 0,
      move_se_sem_resposta_para: s.move_se_sem_resposta_para ?? "",
      move_se_negativo_para: s.move_se_negativo_para ?? "",
      move_se_positivo_para: s.move_se_positivo_para ?? "",
      intent_handling_enabled: !!s.intent_handling_enabled,
      parar_se_responder: s.parar_se_responder ?? true,
      parar_se_humano: s.parar_se_humano ?? true,
      move_apos_qualificar_para: s.move_apos_qualificar_para ?? "",
      retorno_ativo: !!s.retorno_ativo,
      retorno_pipeline_id: s.retorno_pipeline_id ?? "",
      retorno_stage_id: s.retorno_stage_id ?? "",
      retorno_responsavel_modo: s.retorno_responsavel_modo ?? "manter",
      retorno_user_id: s.retorno_user_id ?? "",
      retorno_modo_atendimento: s.retorno_modo_atendimento ?? "humano",
      retorno_janela_dias: s.retorno_janela_dias ?? 0,
      arquivar_perdidos_dias: (s as any).arquivar_perdidos_dias ?? 0,
    });
  }, [stage?.id]);

  if (!stage || !form) return null;
  const currentStage = stage;
  const currentStageId = currentStage.id;

  // Todas as etapas do sistema (agrupadas por funil), exceto a atual.
  // Permite mover o lead entre funis (ex.: Comercial → Follow-up).
  const stageGroups = pipelines.map((p) => ({
    pipeline: p,
    stages: allStages.filter((s) => s.pipeline_id === p.id && s.id !== currentStage.id),
  })).filter((g) => g.stages.length > 0);

  function StageSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    return (
      <select className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
        value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— não mover —</option>
        {stageGroups.map((g) => (
          <optgroup key={g.pipeline.id} label={`Funil: ${g.pipeline.nome}`}>
            {g.stages.map((s) => (
              <option key={s.id} value={s.id}>
                 {s.pipeline_id === currentStage.pipeline_id ? translateDefaultStageName(s.nome) : `${translateDefaultStageName(s.nome)} (${translateDefaultPipelineName(g.pipeline.nome)})`}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    );
  }

  async function gerarMensagemIa() {
    const prompt = String(form.mensagem_prompt || "").trim();
    if (!prompt) return toast.error("Escreva um prompt para a IA gerar a mensagem.");
    setGenerating(true);
    try {
      const contexto = `Etapa do CRM: "${currentStage.nome}". Disparo após ${form.delay_valor || 0} ${form.delay_unidade}.`;
      const r: any = await generateAi({ data: { prompt, contexto, language } });
      if (r?.error) throw new Error(r.error);
      const texto = String(r?.texto || "").trim();
      if (!texto) throw new Error("A IA não retornou uma mensagem.");
      setForm((f: any) => ({ ...f, mensagem_tipo: "template", mensagem_texto: texto }));
      toast.success("Mensagem gerada e definida como padrão.");
    } catch (e: any) {
      toast.error(e?.message || "Falha ao gerar mensagem.");
    } finally {
      setGenerating(false);
    }
  }

  function mediaTypeFor(file: File): "image" | "video" | "audio" | "document" {
    if (file.type.startsWith("image/")) return "image";
    if (file.type.startsWith("video/")) return "video";
    if (file.type.startsWith("audio/")) return "audio";
    return "document";
  }

  async function handleMediaUpload(file: File) {
    if (file.size > 20 * 1024 * 1024) return toast.error("O arquivo deve ter no máximo 20 MB.");
    const allowed = file.type.startsWith("image/") || file.type.startsWith("video/") ||
      file.type.startsWith("audio/") || [
        "application/pdf", "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/plain",
      ].includes(file.type);
    if (!allowed) return toast.error("Formato não permitido. Use imagem, vídeo, áudio, PDF, Word, Excel ou TXT.");

    setUploadingMedia(true);
    try {
      const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "bin";
      const path = `${companyId}/automation/${currentStageId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("chat-media").upload(path, file, {
        contentType: file.type || "application/octet-stream",
      });
      if (error) throw error;
      const { data, error: signError } = await supabase.storage.from("chat-media").createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
      if (signError || !data?.signedUrl) {
        await supabase.storage.from("chat-media").remove([path]);
        throw signError ?? new Error("Não foi possível preparar o arquivo.");
      }
      setForm((current: any) => ({
        ...current,
        mensagem_midia_url: data.signedUrl,
        mensagem_midia_tipo: mediaTypeFor(file),
        mensagem_midia_mime: file.type || "application/octet-stream",
        mensagem_midia_nome: file.name,
      }));
      toast.success("Arquivo anexado");
    } catch (e: any) {
      toast.error(e?.message || "Falha ao anexar arquivo.");
    } finally {
      setUploadingMedia(false);
      if (mediaInputRef.current) mediaInputRef.current.value = "";
    }
  }

  async function clearMedia() {
    setForm((current: any) => ({
      ...current,
      mensagem_midia_url: "",
      mensagem_midia_tipo: "",
      mensagem_midia_mime: "",
      mensagem_midia_nome: "",
    }));
  }

  async function save() {
    setSaving(true);
    const hasCol = (col: string) => col in currentStage && (currentStage as any)[col] !== undefined;

    const patch: any = {
      modo_atendimento: form.modo_atendimento || "auto",
      agent_id: form.agent_id || null,
      ia_handoff_stage_id: form.ia_handoff_stage_id || null,
      distribution_queue_id: form.distribution_queue_id || null,
      distribution_user_id: form.distribution_user_id || null,

      regua_ativa: form.regua_ativa,
      delay_valor: Number(form.delay_valor) || 0,
      delay_unidade: form.delay_unidade,
      hora_do_dia: form.hora_do_dia || null,
      mensagem_tipo: form.mensagem_tipo,
      mensagem_texto: form.mensagem_texto || null,
      mensagem_midia_url: form.mensagem_tipo === "template" ? (form.mensagem_midia_url || null) : null,
      mensagem_midia_tipo: form.mensagem_tipo === "template" ? (form.mensagem_midia_tipo || null) : null,
      mensagem_midia_mime: form.mensagem_tipo === "template" ? (form.mensagem_midia_mime || null) : null,
      mensagem_midia_nome: form.mensagem_tipo === "template" ? (form.mensagem_midia_nome || null) : null,
      move_se_respondeu_para: form.move_se_respondeu_para || null,
      move_se_sem_resposta_dias: Number(form.move_se_sem_resposta_dias) || null,
      move_se_sem_resposta_para: form.move_se_sem_resposta_para || null,
      move_se_negativo_para: form.move_se_negativo_para || null,
      move_se_positivo_para: form.move_se_positivo_para || null,
      intent_handling_enabled: form.intent_handling_enabled,
      parar_se_responder: form.parar_se_responder,
      parar_se_humano: form.parar_se_humano,
      move_apos_qualificar_para: form.move_apos_qualificar_para || null,
      retorno_ativo: !!form.retorno_ativo,
      retorno_pipeline_id: form.retorno_pipeline_id || null,
      retorno_stage_id: form.retorno_stage_id || null,
      retorno_responsavel_modo: form.retorno_responsavel_modo || "manter",
      retorno_user_id: form.retorno_responsavel_modo === "fixo" ? (form.retorno_user_id || null) : null,
      retorno_modo_atendimento: form.retorno_modo_atendimento || "humano",
      retorno_janela_dias: Number(form.retorno_janela_dias) || 0,
      arquivar_perdidos_dias: Number(form.arquivar_perdidos_dias) || null,
    };

    // Solo agregar las columnas opcionales si ya existen físicamente en crm_stage
    if (hasCol("criterio_ia")) {
      patch.criterio_ia = (form.criterio_ia || "").trim() || null;
    }
    if (hasCol("bloqueada_para_ia")) {
      patch.bloqueada_para_ia = !!form.bloqueada_para_ia;
    }
    if (hasCol("meta_conversion_event")) {
      patch.meta_conversion_event = (form.meta_conversion_event || "").trim() || null;
    }

    // Empaquetar siempre criterio_ia, bloqueada_para_ia y meta_conversion_event dentro de mensagem_prompt
    // para persistencia universal garantizada, independientemente de la versión del esquema SQL.
    const packedPrompt = packStageAiMeta({
      criterio_ia: form.criterio_ia,
      bloqueada_para_ia: form.bloqueada_para_ia,
      meta_conversion_event: form.meta_conversion_event,
      mensagem_prompt: form.mensagem_prompt,
    });
    patch.mensagem_prompt = packedPrompt || null;

    let { error } = await supabase.from("crm_stage").update(patch).eq("id", currentStage.id);

    // Reintento resiliente si PostgREST devuelve PGRST204 (columna no encontrada en schema cache)
    if (error) {
      const errMsg = String(error.message || "").toLowerCase();
      const errCode = String(error.code || "");
      const isMissingCol =
        errCode === "PGRST204" ||
        errCode === "42703" ||
        errMsg.includes("schema cache") ||
        errMsg.includes("column") ||
        errMsg.includes("bloqueada_para_ia") ||
        errMsg.includes("criterio_ia") ||
        errMsg.includes("meta_conversion_event");

      if (isMissingCol) {
        const fallbackPatch = { ...patch };
        delete fallbackPatch.criterio_ia;
        delete fallbackPatch.bloqueada_para_ia;
        delete fallbackPatch.meta_conversion_event;

        // Extraer si PostgREST señaló otra columna faltante
        const match = error.message.match(/Could not find the '([^']+)' column/i) || error.message.match(/column "?([^"s]+)"? of relation/i);
        if (match && match[1]) {
          delete fallbackPatch[match[1]];
        }

        fallbackPatch.mensagem_prompt = packedPrompt || null;
        const retry = await supabase.from("crm_stage").update(fallbackPatch).eq("id", currentStage.id);
        error = retry.error;
      }
    }
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Automatización guardada");
    onSaved();
  }

  function insertVar(v: string) {
    const key = form.mensagem_tipo === "ia_leve" ? "mensagem_prompt" : "mensagem_texto";
    setForm({ ...form, [key]: (form[key] || "") + ` {{${v}}}` });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col gap-0 overflow-hidden border-border bg-card p-0 shadow-2xl">
        <DialogHeader className="border-b border-border px-6 py-5 pr-14 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg"><span className="flex size-8 items-center justify-center rounded-md bg-primary/10"><Zap className="size-4 text-primary" /></span>Automação — {currentStage.nome}</DialogTitle>
          <p className="pl-10 text-xs text-muted-foreground">Configure atendimento, mensagens e regras desta etapa.</p>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto [&_input]:border-input [&_textarea]:border-input [&_select]:border-input [&_input]:bg-background [&_textarea]:bg-background [&_select]:bg-background">
          <Tabs value={automationTab} onValueChange={setAutomationTab} className="w-full">
            <TabsList className="sticky top-0 z-10 grid h-auto w-full grid-cols-3 rounded-none border-b border-border bg-muted/40 px-6 py-0">
              <TabsTrigger value="atendimento" className="gap-2 rounded-none border-b-2 border-transparent px-4 py-3 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none"><Users className="size-4" />Atendimento</TabsTrigger>
              <TabsTrigger value="mensagem" className="gap-2 rounded-none border-b-2 border-transparent px-4 py-3 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none"><MessageSquare className="size-4" />Mensagem (Régua)</TabsTrigger>
              <TabsTrigger value="acoes" className="gap-2 rounded-none border-b-2 border-transparent px-4 py-3 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none"><SlidersHorizontal className="size-4" />Ações e Regras</TabsTrigger>
            </TabsList>
            <TabsContent value="atendimento" className="m-0 space-y-5 p-6">
              <div className="flex items-start justify-between gap-4">
                <div><h3 className="text-sm font-semibold text-foreground">Configuração do atendimento</h3><p className="mt-1 text-xs text-muted-foreground">Defina quem atende e como os leads são distribuídos nesta etapa.</p></div>
                <span className="rounded-md border border-border bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">Etapa: {currentStage.nome}</span>
              </div>
              <div className="space-y-4 rounded-lg border border-border bg-background p-5 shadow-sm">
                <div className="text-sm font-semibold">Quem responde nesta etapa?</div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { v: "auto", label: "Automático", hint: "Régua tem prioridade; IA só entra se não houver mensagem" },
                    { v: "ia", label: "Iniciar IA", hint: "A IA conversa nesta etapa" },
                    { v: "manual", label: "IA desligada", hint: "Só régua e humano" },
                  ].map((opt) => (
                    <button key={opt.v} type="button"
                      onClick={() => setForm({ ...form, modo_atendimento: opt.v })}
                      className={`rounded-md border px-3 py-2 text-left ${form.modo_atendimento === opt.v ? "border-[var(--brand)] bg-[var(--brand)]/10" : "border-[var(--border)]"}`}>
                      <div className="text-sm font-medium">{opt.label}</div>
                      <div className="text-[11px] text-muted-foreground">{opt.hint}</div>
                    </button>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <Label>Agente de IA nesta etapa</Label>
                    <select className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                      value={form.agent_id}
                      onChange={(e) => setForm({ ...form, agent_id: e.target.value })}>
                      <option value="">— usar agente padrão do funil —</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nome_agente ? `${a.nome_agente} — ${a.nome}` : a.nome}{a.tipo ? ` (${a.tipo})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label>Se cliente pedir humano, mover para</Label>
                    <StageSelect
                      value={form.ia_handoff_stage_id}
                      onChange={(v) => setForm({ ...form, ia_handoff_stage_id: v })}
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Quando a IA detectar que precisa de humano, transfere o lead pra essa etapa e silencia a IA.
                    </p>
                  </div>
                </div>
              
                <div className="pt-2 border-t border-[var(--border)] mt-2">
                  <Label>Distribuição de Leads</Label>
                  <select 
                    className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    value={form.distribution_user_id ? `user:${form.distribution_user_id}` : (form.distribution_queue_id || "")}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith("user:")) {
                        setForm({ ...form, distribution_user_id: val.replace("user:", ""), distribution_queue_id: null });
                      } else {
                        setForm({ ...form, distribution_queue_id: val || null, distribution_user_id: null });
                      }
                    }}>
                    <option value="">— não distribuir (manter dono atual) —</option>
                    {queues.map((q) => (
                      <option key={q.id} value={q.id}>
                        Fila: {q.nome}
                      </option>
                    ))}
                    <optgroup label="Atendente Específico">
                      {members.map((m) => (
                        <option key={m.user_id} value={`user:${m.user_id}`}>
                          {m.nome || m.email || "Sem nome"}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Escolha como o lead será atribuído ao entrar nesta etapa: via fila, para um atendente específico ou manter o atual.
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border)] mt-2 space-y-3">
                  <div>
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-primary" />
                      Criterio de Clasificación para la IA (Analista de CRM)
                    </Label>
                    <p className="text-[11px] text-muted-foreground mt-0.5 mb-1.5">
                      Explícale al Bot Analista cuándo debe mover un lead a esta etapa (ej.: "Mover aquí cuando el cliente pregunte precios, pida cotización formal o solicite métodos de pago").
                    </p>
                    <Textarea
                      rows={3}
                      value={form.criterio_ia || ""}
                      onChange={(e) => setForm({ ...form, criterio_ia: e.target.value })}
                      placeholder="Describe aquí las condiciones que deben cumplirse para que un lead pertenezca a esta etapa..."
                      className="text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-[var(--border)] bg-[var(--panel-2)]">
                    <div className="space-y-0.5 pr-4">
                      <Label className="text-xs font-semibold flex items-center gap-1.5">
                        <Lock className="size-3.5 text-amber-600" />
                        Bloquear para la IA (Transición Exclusiva para Humanos)
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Si se activa, la IA nunca moverá automáticamente a esta etapa (ideal para Ganado, Perdido o Facturación). Solo sugerirá la acción para que un asesor la confirme.
                      </p>
                    </div>
                    <Switch
                      checked={!!form.bloqueada_para_ia}
                      onCheckedChange={(v) => setForm({ ...form, bloqueada_para_ia: v })}
                    />
                  </div>
                  </div>

                  <div className="p-3 rounded-lg border border-blue-500/25 bg-blue-50/30 dark:bg-blue-950/20 space-y-1.5">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      Evento de Conversión Meta Ads (Conversions API)
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Cuando un lead entre a esta etapa (por IA o manualmente), se enviará automáticamente este evento a Meta Events Manager si el lead provino de una campaña o tiene seguimiento activo.
                    </p>
                    <select
                      className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-xs"
                      value={form.meta_conversion_event || ""}
                      onChange={(e) => setForm({ ...form, meta_conversion_event: e.target.value })}
                    >
                      <option value="">— No disparar evento de Meta en esta etapa —</option>
                      <option value="LeadSubmitted">LeadSubmitted (Lead Recibido)</option>
                      <option value="QualifiedLead">QualifiedLead (Lead Calificado)</option>
                      <option value="ViewContent">ViewContent (Vio Catálogo / Propuesta)</option>
                      <option value="InitiateCheckout">InitiateCheckout (Inició Negociación / Checkout)</option>
                      <option value="AppointmentBooked">AppointmentBooked (Cita / Reunión Agendada)</option>
                      <option value="OrderCreated">OrderCreated (Pedido Generado)</option>
                      <option value="OrderShipped">OrderShipped (Pedido Enviado)</option>
                      <option value="Purchase">Purchase (Venta Cerrada / Ganado)</option>
                    </select>
                </div>

            {form.modo_atendimento === "manual" && (
              <p className="text-[11px] text-muted-foreground pt-2">
                Nesta etapa a IA não responde. Use este modo na primeira etapa quando quiser apenas disparar uma mensagem fixa da régua.
              </p>
            )}
          </div>
        </TabsContent>

            <TabsContent value="mensagem" className="m-0 space-y-5 p-6">
          <div className="flex items-start justify-between gap-4">
            <div><h3 className="text-sm font-semibold text-foreground">Sequência de mensagens</h3><p className="mt-1 text-xs text-muted-foreground">Configure quando e qual conteúdo será enviado automaticamente.</p></div>
            <span className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${form.regua_ativa ? "border-primary/20 bg-primary/10 text-primary" : "border-border bg-muted text-muted-foreground"}`}>{form.regua_ativa ? "Ativa" : "Inativa"}</span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-background p-4 shadow-sm">
            <div>
              <div className="font-semibold text-sm">Régua automática ativa</div>
              <div className="text-xs text-muted-foreground">Quando ativa, processa regras de mover e, se configurada, dispara mensagem.</div>
            </div>
            <Switch checked={form.regua_ativa} onCheckedChange={(v) => setForm({ ...form, regua_ativa: v })} />
          </div>

          <div className={form.regua_ativa ? "space-y-4" : "pointer-events-none space-y-4 opacity-50"}>
            <div className="rounded-lg border border-border bg-background p-5 shadow-sm">
              <div className="mb-4"><h4 className="text-sm font-semibold">Momento do disparo</h4><p className="mt-1 text-xs text-muted-foreground">Escolha o intervalo e, opcionalmente, um horário específico.</p></div>
              <Label className="flex items-center gap-1.5 mb-2"><Clock className="size-3.5" />Disparar após</Label>
              <div className="grid grid-cols-3 gap-2">
                <Input type="number" min={0} value={form.delay_valor}
                  onChange={(e) => setForm({ ...form, delay_valor: e.target.value })} />
                <select className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 text-sm"
                  value={form.delay_unidade}
                  onChange={(e) => setForm({ ...form, delay_unidade: e.target.value })}>
                  <option value="minutos">minutos</option>
                  <option value="horas">horas</option>
                  <option value="dias">dias</option>
                </select>
                <Input type="time" value={form.hora_do_dia}
                  onChange={(e) => setForm({ ...form, hora_do_dia: e.target.value })}
                  placeholder="Hora do dia" />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, delay_valor: 0, delay_unidade: "minutos", hora_do_dia: "" })}>
                  Disparar imediatamente
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Use 0 minutos para envio imediato. A hora do dia é opcional; se preenchida, o disparo aguarda esse horário.
              </p>
              {form.regua_ativa && Number(form.delay_valor) === 0 && (
                <p className="text-[11px] mt-2 rounded-md border border-amber-300 bg-amber-50 text-amber-800 px-2.5 py-2">
                  Atenção: com disparo imediato, esta mensagem é enviada assim que o lead entra nesta etapa — mesmo antes de o contato escrever. É automação da etapa, não o agente de IA. Coloque um atraso ou desligue a régua se não quiser isso.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-border bg-background p-5 shadow-sm">
              <div className="mb-4"><h4 className="text-sm font-semibold">Conteúdo da automação</h4><p className="mt-1 text-xs text-muted-foreground">Selecione o formato e prepare a mensagem que será enviada.</p></div>
              <Label className="mb-2 block">Tipo de mensagem</Label>
              <div className="grid grid-cols-3 gap-2">
                <button type="button"
                  onClick={() => setForm({ ...form, mensagem_tipo: "sem_mensagem", mensagem_texto: "", mensagem_prompt: "" })}
                  className={`rounded-md border px-3 py-2 text-sm ${form.mensagem_tipo === "sem_mensagem" ? "border-[var(--brand)] bg-[var(--brand)]/10" : "border-[var(--border)]"}`}>
                  Só regras
                </button>
                <button type="button"
                  onClick={() => setForm({ ...form, mensagem_tipo: "template" })}
                  className={`rounded-md border px-3 py-2 text-sm ${form.mensagem_tipo === "template" ? "border-[var(--brand)] bg-[var(--brand)]/10" : "border-[var(--border)]"}`}>
                  Template fixo
                </button>
                <button type="button"
                  onClick={() => setForm({ ...form, mensagem_tipo: "ia_leve" })}
                  className={`rounded-md border px-3 py-2 text-sm ${form.mensagem_tipo === "ia_leve" ? "border-[var(--brand)] bg-[var(--brand)]/10" : "border-[var(--border)]"}`}>
                  IA gera (com base no prompt)
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Use “Só regras” quando quiser manter o agente respondendo e usar apenas mover se responder/sem resposta.
              </p>
            </div>

            {form.mensagem_tipo === "sem_mensagem" ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 text-xs text-muted-foreground">
                Nenhuma mensagem automática será enviada por esta régua; somente as regras abaixo serão executadas.
              </div>
            ) : form.mensagem_tipo === "template" ? (
              <div className="space-y-3">
                <Label>Mensagem</Label>
                <Textarea rows={4} value={form.mensagem_texto}
                  onChange={(e) => setForm({ ...form, mensagem_texto: e.target.value })}
                  placeholder={form.mensagem_midia_tipo === "audio" ? "Mensagem opcional enviada depois do áudio" : "Ex.: Oi {{nome}}! 👋 Tudo bem por aí?"} />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {form.mensagem_midia_tipo === "audio"
                    ? "Áudios não aceitam legenda no WhatsApp. Se houver texto, ele será enviado logo depois."
                    : "O texto será enviado sozinho ou como legenda da mídia, preservando linhas, listas e emojis."}
                </p>
                <div className="rounded-md border border-[var(--border)] bg-muted/30 p-3">
                  <input
                    ref={mediaInputRef}
                    type="file"
                    hidden
                    accept="image/*,video/*,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleMediaUpload(file);
                    }}
                  />
                  {form.mensagem_midia_url ? (
                    <div className="flex items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-background text-[var(--brand)]">
                        {form.mensagem_midia_tipo === "image" ? <ImageIcon className="size-5" />
                          : form.mensagem_midia_tipo === "video" ? <Video className="size-5" />
                          : form.mensagem_midia_tipo === "audio" ? <Mic className="size-5" />
                          : <FileText className="size-5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{form.mensagem_midia_nome || "Arquivo anexado"}</p>
                        <p className="text-[11px] text-muted-foreground">Anexo do disparo automático</p>
                      </div>
                      <Button type="button" variant="outline" size="sm" disabled={uploadingMedia} onClick={() => mediaInputRef.current?.click()}>
                        Trocar
                      </Button>
                      <Button type="button" variant="ghost" size="icon" disabled={uploadingMedia} onClick={() => void clearMedia()} aria-label="Remover anexo">
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" variant="outline" size="sm" disabled={uploadingMedia} onClick={() => mediaInputRef.current?.click()}>
                      {uploadingMedia ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Upload className="mr-2 size-4" />}
                      Anexar imagem, vídeo, áudio ou arquivo
                    </Button>
                  )}
                  <p className="mt-2 text-[11px] text-muted-foreground">Máximo de 20 MB.</p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Prompt para a IA</Label>
                  <Button type="button" size="sm" variant="outline" onClick={gerarMensagemIa} disabled={generating}>
                    {generating ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Wand2 className="size-3.5 mr-1.5" />}
                    {generating ? "Gerando…" : "Gerar mensagem"}
                  </Button>
                </div>
                <Textarea rows={4} value={form.mensagem_prompt}
                  onChange={(e) => setForm({ ...form, mensagem_prompt: e.target.value })}
                  placeholder="Ex.: Gere UMA mensagem curta e amigável de reengajamento para {{nome}}, sem pressão." />
                <p className="text-[11px] text-muted-foreground">
                  Ao gerar, a mensagem vira o template padrão dessa etapa (você pode editar antes de salvar).
                </p>
              </div>
            )}
            {form.mensagem_tipo !== "sem_mensagem" && (
              <div className="flex flex-wrap gap-1.5 -mt-3">
                {["nome", "valor", "dias_sem_resposta"].map((v) => (
                  <button key={v} type="button" onClick={() => insertVar(v)}
                    className="text-[11px] rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:border-[var(--brand)]">
                    {"{{"}{v}{"}}"}
                  </button>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="acoes" className="m-0 space-y-5 p-6">
          {/* Limpeza da coluna e Rota de retorno saíram daqui: agora ficam nos três pontos da etapa de Perda. */}

          <div><h3 className="text-sm font-semibold text-foreground">Ações e regras</h3><p className="mt-1 text-xs text-muted-foreground">Determine movimentações automáticas e quando a régua deve parar.</p></div>
          <div className="space-y-5 rounded-lg border border-border bg-background p-5 shadow-sm">

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label>Se responder, mover para</Label>
                <StageSelect
                  value={form.move_se_respondeu_para}
                  onChange={(v) => setForm({ ...form, move_se_respondeu_para: v })}
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Pode mover para uma etapa deste funil ou de outro (ex.: Ganho → Pós-venda).
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-[10px]"
                    onClick={() => {
                      const lossStage = allStages.find(s => s.pipeline_id === stage.pipeline_id && s.tipo === 'perda');
                      if (lossStage) setForm({ ...form, move_se_respondeu_para: lossStage.id });
                    }}>
                    Mover para Perdido
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-[10px]"
                    onClick={() => {
                      const winStage = allStages.find(s => s.pipeline_id === stage.pipeline_id && s.tipo === 'ganho');
                      if (winStage) setForm({ ...form, move_se_respondeu_para: winStage.id });
                    }}>
                    Mover para Ganho
                  </Button>
                </div>
              </div>


              <div className="sm:col-span-2 pt-2 border-t border-[var(--border)]">
                <div className="flex items-center justify-between mb-2">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-semibold">Tratamento de Intenções (IA)</Label>
                    <p className="text-[11px] text-muted-foreground">A IA classifica se a resposta é positiva ou negativa para mover o lead.</p>
                  </div>
                  <Switch 
                    checked={form.intent_handling_enabled} 
                    onCheckedChange={(v) => setForm({ ...form, intent_handling_enabled: v })} 
                  />
                </div>

                {form.intent_handling_enabled && (
                  <div className="grid sm:grid-cols-2 gap-4 mt-3 p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] animate-in fade-in slide-in-from-top-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Se resposta for POSITIVA, mover para</Label>
                      <StageSelect
                        value={form.move_se_positivo_para}
                        onChange={(v) => setForm({ ...form, move_se_positivo_para: v })}
                      />
                      <div className="flex justify-end mt-1">
                        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-[10px] text-brand"
                          onClick={() => {
                            const winStage = allStages.find(s => s.pipeline_id === stage.pipeline_id && s.tipo === 'ganho');
                            if (winStage) setForm({ ...form, move_se_positivo_para: winStage.id });
                          }}>
                          Usar Ganho
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Se resposta for NEGATIVA, mover para</Label>
                      <StageSelect
                        value={form.move_se_negativo_para}
                        onChange={(v) => setForm({ ...form, move_se_negativo_para: v })}
                      />
                      <div className="flex justify-end mt-1">
                        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-[10px] text-destructive"
                          onClick={() => {
                            const lossStage = allStages.find(s => s.pipeline_id === stage.pipeline_id && s.tipo === 'perda');
                            if (lossStage) setForm({ ...form, move_se_negativo_para: lossStage.id });
                          }}>
                          Usar Perda
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[var(--border)]">
                <div className="flex items-center justify-between mb-2">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-semibold">Qualificação (IA)</Label>
                    <p className="text-[11px] text-muted-foreground">Mover lead somente após a IA completar a qualificação.</p>
                  </div>
                  <Switch
                    checked={!!form.move_apos_qualificar_para}
                    onCheckedChange={(v) => {
                      if (!v) setForm({ ...form, move_apos_qualificar_para: "" });
                      else {
                        const nextStage = allStages.find(s => s.pipeline_id === stage.pipeline_id && s.id !== stage.id);
                        setForm({ ...form, move_apos_qualificar_para: nextStage?.id || "" });
                      }
                    }}
                  />
                </div>
                {!!form.move_apos_qualificar_para && (
                  <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                    <Label className="text-xs">Após qualificar, mover para</Label>
                    <StageSelect
                      value={form.move_apos_qualificar_para}
                      onChange={(v) => setForm({ ...form, move_apos_qualificar_para: v })}
                    />
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[var(--border)] grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Se não responder em (dias)</Label>
                  <Input type="number" min={0} value={form.move_se_sem_resposta_dias}
                    onChange={(e) => setForm({ ...form, move_se_sem_resposta_dias: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Mover para (sem resposta)</Label>
                  <StageSelect
                    value={form.move_se_sem_resposta_para}
                    onChange={(v) => setForm({ ...form, move_se_sem_resposta_para: v })}
                  />
                </div>
              </div>
            </div>


            <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
              <label className="flex items-center justify-between text-sm">
                <span>Parar régua se cliente responder</span>
                <Switch checked={form.parar_se_responder}
                  onCheckedChange={(v) => setForm({ ...form, parar_se_responder: v })} />
              </label>
              <label className="flex items-center justify-between text-sm">
                <span>Parar régua se humano assumir a conversa</span>
                <Switch checked={form.parar_se_humano}
                  onCheckedChange={(v) => setForm({ ...form, parar_se_humano: v })} />
              </label>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>

        <DialogFooter className="border-t border-border bg-muted/30 px-6 py-4 sm:justify-between">
          <p className="hidden text-xs text-muted-foreground sm:block">As alterações serão aplicadas somente nesta etapa.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Salvando...</> : "Salvar alterações"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

