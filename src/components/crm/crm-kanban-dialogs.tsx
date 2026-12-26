import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { toast } from "sonner";
import { Search, Loader2, Bot, Clock, Palette, Sparkles } from "lucide-react";
import { type Member, type Stage } from "@/components/crm/lead-drawer";
import { STAGE_COLORS, type AgentOpt, type DistQueue, type KanbanStage, type Pipeline } from "@/components/crm/crm-kanban-types";
import { CANAL_LABEL, CANAIS_MANUAIS, type CanalEntrada } from "@/lib/tracking-utils";
import { DEFAULT_CRM_MASTER_PROMPT } from "@/lib/crm-stage-meta";
import { useLanguage, translateDefaultStageName } from "@/lib/i18n/context";

export function LimparColunaDialog({ stage, onClose, onSave }:
  { stage: KanbanStage | null; onClose: () => void; onSave: (dias: number) => void | Promise<void> }) {
  const [dias, setDias] = useState("0");
  useEffect(() => {
    if (stage) setDias(String((stage as any).arquivar_perdidos_dias ?? 0));
  }, [stage]);

  return (
    <Dialog open={!!stage} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Limpiar columna {stage?.nome ?? ""}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] text-muted-foreground">
            Cada lead sai da coluna depois de completar esse prazo <b>contando da data em que ele entrou nela</b> —
            não limpa a coluna inteira de uma vez. Nada é apagado: conversas, contatos e relatórios
            continuam iguais, e você revê os antigos com o filtro "Mostrar arquivados". Deixe 0 para manter todos.
          </p>
          <div className="flex items-center gap-2">
            <Input type="number" min={0} className="w-28" value={dias} onChange={(e) => setDias(e.target.value)} />
            <span className="text-sm text-muted-foreground">dias na coluna</span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void onSave(Number(dias) || 0)}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RotaRetornoDialog({ stage, allStages, pipelines, members, onClose, onSave }: {
  stage: KanbanStage | null;
  allStages: KanbanStage[];
  pipelines: Pipeline[];
  members: { user_id: string; email?: string | null; nome?: string | null }[];
  onClose: () => void;
  onSave: (patch: any) => void | Promise<void>;
}) {
  const [f, setF] = useState<any>({
    retorno_ativo: false, retorno_stage_id: "", retorno_pipeline_id: "",
    retorno_responsavel_modo: "manter", retorno_user_id: "", retorno_modo_atendimento: "humano", retorno_janela_dias: "0",
  });

  useEffect(() => {
    if (!stage) return;
    const s = stage as any;
    setF({
      retorno_ativo: !!s.retorno_ativo,
      retorno_stage_id: s.retorno_stage_id ?? "",
      retorno_pipeline_id: s.retorno_pipeline_id ?? "",
      retorno_responsavel_modo: s.retorno_responsavel_modo ?? "manter",
      retorno_user_id: s.retorno_user_id ?? "",
      retorno_modo_atendimento: s.retorno_modo_atendimento ?? "humano",
      retorno_janela_dias: String(s.retorno_janela_dias ?? 0),
    });
  }, [stage]);

  const groups = pipelines.map((p) => ({
    pipeline: p,
    stages: allStages.filter((s) => s.pipeline_id === p.id && s.id !== stage?.id),
  })).filter((g) => g.stages.length > 0);

  return (
    <Dialog open={!!stage} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Rota de retorno — {stage?.nome ?? ""}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12px] text-muted-foreground">
              Se o lead perdido voltar a falar, ele sai da coluna de Perda e volta automaticamente para a etapa escolhida.
            </p>
            <Switch checked={f.retorno_ativo} onCheckedChange={(v) => setF({ ...f, retorno_ativo: v })} />
          </div>

          {f.retorno_ativo && (
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label>Voltar para a etapa</Label>
                <select
                  className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                  value={f.retorno_stage_id}
                  onChange={(e) => {
                    const dest = allStages.find((s) => s.id === e.target.value);
                    setF({ ...f, retorno_stage_id: e.target.value, retorno_pipeline_id: dest?.pipeline_id ?? "" });
                  }}
                >
                  <option value="">— selecione —</option>
                  {groups.map((g) => (
                    <optgroup key={g.pipeline.id} label={`Funil: ${g.pipeline.nome}`}>
                      {g.stages.map((s) => <option key={s.id} value={s.id}>{translateDefaultStageName(s.nome)}</option>)}
                    </optgroup>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground mt-1">Pode ser em outro funil (ex.: Reengajamento).</p>
              </div>

              <div>
                <Label>Responsável ao retornar</Label>
                <select
                  className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                  value={f.retorno_responsavel_modo}
                  onChange={(e) => setF({ ...f, retorno_responsavel_modo: e.target.value })}
                >
                  <option value="manter">Manter o responsável atual</option>
                  <option value="fila">Distribuir pela fila</option>
                  <option value="fixo">Usuário fixo</option>
                </select>
                {f.retorno_responsavel_modo === "fixo" && (
                  <select
                    className="w-full mt-2 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    value={f.retorno_user_id}
                    onChange={(e) => setF({ ...f, retorno_user_id: e.target.value })}
                  >
                    <option value="">— selecione —</option>
                    {members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>{m.nome || m.email || m.user_id}</option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <Label>Quem atende no retorno</Label>
                <select
                  className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                  value={f.retorno_modo_atendimento}
                  onChange={(e) => setF({ ...f, retorno_modo_atendimento: e.target.value })}
                >
                  <option value="humano">Humano assume</option>
                  <option value="ia">IA assume</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <Label>Reativar só se voltar em até (dias)</Label>
                <Input type="number" min={0} className="mt-1" value={f.retorno_janela_dias}
                  onChange={(e) => setF({ ...f, retorno_janela_dias: e.target.value })} />
                <p className="text-[11px] text-muted-foreground mt-1">0 = sempre reativa, sem prazo.</p>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void onSave({
            retorno_ativo: !!f.retorno_ativo,
            retorno_stage_id: f.retorno_stage_id || null,
            retorno_pipeline_id: f.retorno_pipeline_id || null,
            retorno_responsavel_modo: f.retorno_responsavel_modo || "manter",
            retorno_user_id: f.retorno_responsavel_modo === "fixo" ? (f.retorno_user_id || null) : null,
            retorno_modo_atendimento: f.retorno_modo_atendimento || "humano",
            retorno_janela_dias: Number(f.retorno_janela_dias) || 0,
          })}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}



export function StageDialog({ open, onClose, onSave, initial }:
  { open: boolean; onClose: () => void; onSave: (nome: string, cor: string, slaHoras: number | null) => void; initial?: Stage }) {
  const [nome, setNome] = useState(initial?.nome ?? "");
  const [cor, setCor] = useState(initial?.cor ?? STAGE_COLORS[0]);
  const [sla, setSla] = useState<string>(String((initial as any)?.sla_horas ?? ""));
  useEffect(() => {
    if (open) {
      setNome(initial?.nome ?? "");
      setCor(initial?.cor ?? STAGE_COLORS[0]);
      setSla(String((initial as any)?.sla_horas ?? ""));
    }
  }, [open, initial?.id]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{initial ? "Editar etapa" : "Nueva etapa"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Nombre de la etapa</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus /></div>
          <div>
            <Label className="flex items-center gap-1.5"><Clock className="size-3.5" />Plazo máximo de atención (SLA en horas)</Label>
            <Input
              type="number" min={0} placeholder="Sin límite de tiempo"
              value={sla}
              onChange={(e) => setSla(e.target.value)}
              className="mt-1"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Opcional. Los leads que permanezcan en esta etapa más tiempo del fijado se marcarán como retrasados.
            </p>
          </div>
          <div>
            <Label className="flex items-center gap-1.5"><Palette className="size-3.5" />Color distintivo</Label>
            <div className="flex flex-wrap gap-2 mt-2">
              {STAGE_COLORS.map((c) => (
                <button key={c} onClick={() => setCor(c)}
                  className={`size-8 rounded-full ring-2 transition ${cor === c ? "ring-[var(--brand)] scale-110" : "ring-transparent"}`}
                  style={{ background: c }} />
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => nome.trim() && onSave(nome.trim(), cor, sla.trim() === "" ? null : Math.max(0, Number(sla)) || null)}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


export function AddFromWhatsappDialog({ open, onClose, companyId, userId, pipelineId, firstStageId, firstStageNome, onAdded, existingNumbers }: {
  open: boolean; onClose: () => void; companyId: string; userId: string;
  pipelineId: string | null; firstStageId: string | null; firstStageNome: string;
  onAdded: () => void; existingNumbers: Set<string>;
}) {
  const [convs, setConvs] = useState<{ numero: string; contato_nome: string | null; texto: string; created_at: string }[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open || !companyId) return;
    void (async () => {
      setLoading(true);
      const { data } = await supabase.from("mensagens")
        .select("numero,contato_nome,texto,created_at").eq("company_id", companyId)
        .order("created_at", { ascending: false }).limit(100);
      const uniqNums = Array.from(new Set((data ?? []).map((m: any) => m.numero).filter(Boolean)));
      const existingInDb = new Set<string>(existingNumbers);
      if (uniqNums.length > 0) {
        const { data: existingRows } = await supabase
          .from("crm_cards")
          .select("numero")
          .eq("company_id", companyId)
          .in("numero", uniqNums);
        for (const row of (existingRows ?? []) as any[]) {
          if (row?.numero) existingInDb.add(row.numero);
        }
      }
      const seen = new Set<string>(); const list: typeof convs = [];
      (data ?? []).forEach((m: any) => {
        if (seen.has(m.numero) || existingInDb.has(m.numero)) return;
        seen.add(m.numero); list.push(m);
      });
      setConvs(list); setLoading(false);
    })();
  }, [open, companyId]);

  async function add(c: any) {
    const { error } = await supabase.from("crm_cards").upsert({
      company_id: companyId, user_id: userId, numero: c.numero, nome: c.contato_nome,
      pipeline_id: pipelineId, status: firstStageNome, stage_id: firstStageId,
      ultima_mensagem: c.texto.slice(0, 240), ultima_em: new Date().toISOString(),
    }, { onConflict: "company_id,numero" });
    if (error) return toast.error(error.message);
    toast.success("Adicionado");
    onAdded(); onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Conversaciones recientes de WhatsApp</DialogTitle></DialogHeader>
        {loading ? <div className="text-sm text-muted-foreground py-6 text-center">Cargando conversaciones…</div>
          : convs.length === 0 ? <div className="text-sm text-muted-foreground py-6 text-center">No hay conversaciones nuevas por agregar.</div>
          : (
            <ul className="max-h-80 overflow-auto divide-y divide-[var(--border)]">
              {convs.map((c) => (
                <li key={c.numero} className="py-2.5 flex items-center gap-3">
                  <InitialsAvatar name={c.contato_nome || c.numero} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{c.contato_nome || c.numero}</div>
                    <div className="text-xs text-muted-foreground truncate">{c.texto}</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => add(c)}>Agregar lead</Button>
                </li>
              ))}
            </ul>
          )}
      </DialogContent>
    </Dialog>
  );
}

export function ManualLeadDialog({ open, onClose, companyId, userId, pipelineId, stages, members, onAdded }: {
  open: boolean; onClose: () => void; companyId: string; userId: string;
  pipelineId: string | null; stages: KanbanStage[]; members: Member[]; onAdded: () => void;
}) {
  const { tr } = useLanguage();
  const [nome, setNome] = useState("");
  const [numero, setNumero] = useState("");
  const [email, setEmail] = useState("");
  const [valor, setValor] = useState("");
  const [stageId, setStageId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [canal, setCanal] = useState<string>("whatsapp_direto");
  const [canalCustom, setCanalCustom] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNome(""); setNumero(""); setEmail(""); setValor(""); setCanal("whatsapp_direto"); setCanalCustom("");
    setStageId(stages[0]?.id ?? ""); setOwnerId("");
  }, [open]);

  async function salvar() {
    if (!nome.trim()) return toast.error(tr("Ingresa el nombre del lead", "Informe o nome do lead", "Enter the lead name"));
    if (!stageId) return toast.error(tr("Elige una columna", "Escolha a coluna", "Choose a column"));
    if (canal === "outro" && !canalCustom.trim()) {
      return toast.error(tr("Ingresa el nombre del canal", "Informe o nome do canal", "Enter the channel name"));
    }
    setSaving(true);
    const stage = stages.find((s) => s.id === stageId);
    const numeroLimpo = numero.replace(/\D/g, "");
    const parsedValor = valor ? Number(valor.replace(/\./g, "").replace(",", ".")) : 0;
    const valorNum = Number.isFinite(parsedValor) && parsedValor >= 0 ? parsedValor : 0;
    const { error } = await supabase.from("crm_cards").insert({
      company_id: companyId,
      user_id: userId,
      numero: numeroLimpo || `manual:${crypto.randomUUID().slice(0, 12)}`,
      nome: nome.trim(),
      email: email.trim() || null,
      valor: valorNum,
      pipeline_id: pipelineId,
      stage_id: stageId,
      status: stage?.nome ?? null,
      owner_id: ownerId || null,
      canal_entrada: canal,
      canal_custom: canal === "outro" ? canalCustom.trim() : null,
      origem: "manual",
      ultima_em: new Date().toISOString(),
    } as any);
    setSaving(false);
    if (error) {
      return toast.error(tr("No se pudo crear el lead. Verifica los datos e intenta nuevamente.", "Não foi possível criar o lead. Verifique os dados e tente novamente.", "Could not create lead. Check the fields and try again."));
    }
    toast.success(tr("Lead creado", "Lead adicionado", "Lead added"));
    onAdded(); onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader><DialogTitle>{tr("Nuevo lead", "Novo lead", "New lead")}</DialogTitle></DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-[12px]">{tr("Nombre *", "Nome *", "Name *")}</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tr("Nombre del lead", "Nome do lead", "Lead name")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Teléfono", "Telefone", "Phone")}</Label>
              <Input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder={tr("Opcional", "Opcional", "Optional")} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Correo", "E-mail", "Email")}</Label>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("Opcional", "Opcional", "Optional")} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Valor de la oportunidad", "Valor da oportunidade", "Deal value")}</Label>
              <Input value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" inputMode="decimal" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Columna", "Coluna", "Column")}</Label>
              <Select value={stageId} onValueChange={setStageId}>
                <SelectTrigger><SelectValue placeholder={tr("Elegir", "Escolher", "Choose")} /></SelectTrigger>
                <SelectContent>
                  {stages.map((s) => <SelectItem key={s.id} value={s.id}>{translateDefaultStageName(s.nome)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Canal de origen", "Canal de origem", "Source channel")}</Label>
              <Select value={canal} onValueChange={setCanal}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CANAIS_MANUAIS.map((c) => (
                    <SelectItem key={c} value={c}>{CANAL_LABEL[c]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Responsable", "Responsável", "Owner")}</Label>
              <Select value={ownerId || "_none"} onValueChange={(v) => setOwnerId(v === "_none" ? "" : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">{tr("Sin responsable", "Sem responsável", "Unassigned")}</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>{m.nome || m.email || m.user_id.slice(0, 8)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {canal === "outro" && (
            <div className="space-y-1.5">
              <Label className="text-[12px]">{tr("Nombre del canal *", "Nome do canal *", "Channel name *")}</Label>
              <Input value={canalCustom} onChange={(e) => setCanalCustom(e.target.value)} placeholder={tr("Ej.: Feria de negocios", "Ex.: Feira de negócios", "e.g., Trade show")} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
          <Button onClick={salvar} disabled={saving || !nome.trim()}>{saving ? tr("Guardando...", "Salvando...", "Saving...") : tr("Agregar lead", "Adicionar lead", "Add lead")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


export function PipelineDialog({ state, queues, agents, onClose, onCreate, onRename }: {
  state: { mode: "new" } | { mode: "edit"; pipeline: Pipeline } | null;
  queues: DistQueue[];

  onClose: () => void;
  agents?: AgentOpt[];
  onCreate: (nome: string, queueId?: string | null, agentId?: string | null, crmMasterPrompt?: string | null) => void;
  onRename: (id: string, nome: string, queueId?: string | null, agentId?: string | null, crmMasterPrompt?: string | null) => void;
}) {
  const { t } = useLanguage();
  const [nome, setNome] = useState("");
  const [queueId, setQueueId] = useState<string>("");
  const [agentId, setAgentId] = useState<string>("");
  const [crmMasterPrompt, setCrmMasterPrompt] = useState<string>("");
  useEffect(() => { 
    setNome(state?.mode === "edit" ? state.pipeline.nome : ""); 
    setQueueId(state?.mode === "edit" ? (state.pipeline as any).distribution_queue_id ?? "" : "");
    setAgentId(state?.mode === "edit" ? (state.pipeline as any).agent_id ?? "" : "");
    setCrmMasterPrompt(state?.mode === "edit" ? (state.pipeline as any).crm_master_prompt ?? "" : "");
  }, [state]);

  if (!state) return null;
  const isEdit = state.mode === "edit";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{isEdit ? "Renomear funil" : "Novo funil"}</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Nome do funil</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus placeholder="Ex.: Parcerias, Recuperação, Suporte…" />
            {!isEdit && (
              <p className="text-xs text-muted-foreground">
                Cada embudo cuenta con su propio Analista IA independiente, reglas de etapa y seguimiento automatizado.
              </p>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border)]">
            <Label>Fila de Distribuição Padrão</Label>
            <select className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
              value={queueId}
              onChange={(e) => setQueueId(e.target.value)}>
              <option value="">— nenhum (mantém sem dono) —</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.nome}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              Leads que entrarem neste funil (via API/Meta) sem uma etapa específica definida cairão na primeira etapa e serão distribuídos por esta fila.
            </p>
          </div>

          {agents && agents.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border)]">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles className="size-3.5 text-primary" />
                {t("crm.pipeline_agent_label", undefined, "Agente de IA do Funil")}
              </Label>
              <select className="w-full mt-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}>
                <option value="">{t("crm.pipeline_use_default_agent", undefined, "— usar agente padrão da empresa —")}</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome_agente ? `${a.nome_agente} — ${a.nome}` : a.nome}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground">
                {t("crm.pipeline_agent_desc", undefined, "Define el bot de IA especializado que atenderá y auditará este embudo.")}
              </p>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles className="size-3.5 text-primary" />
                {t("crm.pipeline_master_prompt_label", undefined, "Prompt Maestro del Analista IA (Auditor del Embudo)")}
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] px-2 text-primary"
                onClick={() => setCrmMasterPrompt(DEFAULT_CRM_MASTER_PROMPT)}
              >
                {t("crm.restore_default_prompt", undefined, "Restaurar prompt base")}
              </Button>
            </div>
            <textarea
              value={crmMasterPrompt}
              onChange={(e) => setCrmMasterPrompt(e.target.value)}
              placeholder={t("crm.pipeline_master_prompt_placeholder", undefined, "Instrucciones de auditoría para evaluar los leads de este embudo...")}
              className="w-full min-h-[90px] rounded-md border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs font-mono resize-y"
            />
            <p className="text-[11px] text-muted-foreground">
              {t("crm.pipeline_master_prompt_hint", undefined, "La IA usará estas reglas para calificar leads y sugerir movimientos de etapa.")}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            disabled={!nome.trim()}
            onClick={() => {
              if (isEdit) onRename(state.pipeline.id, nome.trim(), queueId || null, agentId || null, crmMasterPrompt.trim() || null);
              else onCreate(nome.trim(), queueId || null, agentId || null, crmMasterPrompt.trim() || null);
            }}
          >{isEdit ? t("common.save", undefined, "Salvar") : t("crm.create_pipeline", undefined, "Criar funil")}</Button>
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
}

