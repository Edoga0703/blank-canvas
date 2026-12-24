"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  MessageSquareText,
  Trophy,
  UserCheck,
  Clock,
  StopCircle,
  BookOpen,
  ShieldAlert,
  HelpCircle,
  Wand2,
} from "lucide-react";
import {
  getChatTrainingSampleFn,
  analyzeChatTrainingBatchFn,
  synthesizeChatTrainingFn,
  applyChatTrainingToDraftFn,
} from "@/lib/agent-chat-trainer.functions";
import type {
  ChatTrainingBatchOutput,
  ChatTrainingMode,
  ChatTrainingProposal,
  ChatTrainingSynthesis,
} from "@/lib/agent-chat-trainer.server";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";

interface AgentChatTrainerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: string | null;
  agentName?: string;
  stages?: Array<{ id: string; nome: string }>;
  onAppliedToDraft?: (updatedConfig: any) => void;
}

const MODE_OPTIONS: Array<{
  id: ChatTrainingMode;
  title: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: "won",
    title: "Mejores ventas (Ganado)",
    desc: "Aprende cómo saludan, qué piden y cómo cierran tus mejores asesores.",
    icon: <Trophy className="size-4 text-emerald-600" />,
  },
  {
    id: "human_intervention",
    title: "Donde intervino un humano",
    desc: "Detecta qué preguntaron los clientes cuando el equipo tuvo que intervenir.",
    icon: <UserCheck className="size-4 text-amber-600" />,
  },
  {
    id: "recent",
    title: "Comportamiento reciente",
    desc: "Analiza los chats más activos para captar modismos, saludos y dudas comunes.",
    icon: <Clock className="size-4 text-sky-600" />,
  },
];

const KIND_META: Record<ChatTrainingProposal["kind"], { label: string; color: string; icon: React.ReactNode }> = {
  few_shot: {
    label: "Ejemplo real",
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    icon: <MessageSquareText className="size-3" />,
  },
  rule: {
    label: "Regla rígida",
    color: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
    icon: <ShieldAlert className="size-3" />,
  },
  faq: {
    label: "FAQ",
    color: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
    icon: <HelpCircle className="size-3" />,
  },
  playbook: {
    label: "Guion comercial",
    color: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
    icon: <BookOpen className="size-3" />,
  },
  style: {
    label: "Estilo / Saludo",
    color: "bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/30",
    icon: <Wand2 className="size-3" />,
  },
};

export function AgentChatTrainerDialog({
  open,
  onOpenChange,
  agentId,
  agentName = "Agente",
  stages = [],
  onAppliedToDraft,
}: AgentChatTrainerDialogProps) {
  const { tr, translateDefaultStageName } = useLanguage();
  const fetchSample = useServerFn(getChatTrainingSampleFn);
  const analyzeBatch = useServerFn(analyzeChatTrainingBatchFn);
  const synthesizeTraining = useServerFn(synthesizeChatTrainingFn);
  const applyToDraft = useServerFn(applyChatTrainingToDraftFn);

  const [step, setStep] = useState<"config" | "running" | "review">("config");
  const [mode, setMode] = useState<ChatTrainingMode>("won");
  const [stageId, setStageId] = useState<string>("auto");
  const [days, setDays] = useState<string>("30");
  const [limit, setLimit] = useState<string>("24");

  const [progress, setProgress] = useState({ done: 0, total: 0, analyzed: 0, patterns: 0 });
  const [statusLabel, setStatusLabel] = useState("");
  const [synthesis, setSynthesis] = useState<ChatTrainingSynthesis | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);

  const abortRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current = true;
    };
  }, []);

  function resetState() {
    abortRef.current = false;
    setStep("config");
    setProgress({ done: 0, total: 0, analyzed: 0, patterns: 0 });
    setStatusLabel("");
    setSynthesis(null);
    setSelectedIds({});
  }

  async function handleStart() {
    if (!agentId) {
      toast.error(
        tr(
          "Primero guarda o selecciona un agente.",
          "Primeiro salve ou selecione um agente.",
          "First save or select an agent."
        )
      );
      return;
    }

    abortRef.current = false;
    setStep("running");
    setStatusLabel(
      tr(
        "Buscando conversaciones de muestra...",
        "Buscando conversas de amostra...",
        "Fetching sample conversations..."
      )
    );
    setProgress({ done: 0, total: 0, analyzed: 0, patterns: 0 });

    try {
      const sampleRes: any = await fetchSample({
        data: {
          mode,
          stageId: stageId === "auto" ? null : stageId,
          days: Number(days) || 30,
          limit: Number(limit) || 24,
        },
      });
      if (!mountedRef.current || abortRef.current) {
        if (mountedRef.current) setStep("config");
        return;
      }
      const contacts = (sampleRes?.contacts ?? []) as any[];
      if (contacts.length === 0) {
        toast.info(
          tr(
            "No se encontraron conversaciones con ese filtro. Prueba ampliar los días o cambiar de modo.",
            "Nenhuma conversa encontrada com esse filtro. Tente ampliar os dias ou mudar o modo.",
            "No conversations matched that filter. Try expanding the days or changing the mode."
          )
        );
        setStep("config");
        return;
      }

      const CHUNK_SIZE = 2;
      const batches: ChatTrainingBatchOutput[] = [];
      let analyzedTotal = 0;
      let patternsTotal = 0;
      let failedBatches = 0;

      setProgress({ done: 0, total: contacts.length, analyzed: 0, patterns: 0 });

      for (let i = 0; i < contacts.length; i += CHUNK_SIZE) {
        if (!mountedRef.current || abortRef.current) break;
        const chunk = contacts.slice(i, i + CHUNK_SIZE);
        const batchNum = Math.floor(i / CHUNK_SIZE) + 1;
        const batchTotal = Math.ceil(contacts.length / CHUNK_SIZE);
        setStatusLabel(
          tr(
            `Analizando lote ${batchNum} de ${batchTotal}...`,
            `Analisando lote ${batchNum} de ${batchTotal}...`,
            `Analyzing batch ${batchNum} of ${batchTotal}...`
          )
        );

        try {
          const batchRes: ChatTrainingBatchOutput = await analyzeBatch({
            data: { agentId, contacts: chunk },
          });
          batches.push(batchRes);
          analyzedTotal += batchRes.analyzedCount || 0;
          patternsTotal += (batchRes.patterns?.length || 0) + (batchRes.fewShotCandidates?.length || 0);
        } catch (batchErr: any) {
          failedBatches += 1;
          console.warn("[chat-trainer] lote omitido por timeout/error:", batchErr?.message);
        }

        if (!mountedRef.current) return;
        setProgress({
          done: Math.min(i + CHUNK_SIZE, contacts.length),
          total: contacts.length,
          analyzed: analyzedTotal,
          patterns: patternsTotal,
        });
      }

      if (!mountedRef.current) return;
      if (abortRef.current) {
        setStep("config");
        return;
      }

      if (analyzedTotal === 0) {
        toast.info(
          failedBatches > 0
            ? tr(
                "La IA tardó demasiado en responder los lotes. Prueba con una muestra de 16 chats.",
                "A IA demorou muito para responder os lotes. Tente com uma amostra de 16 chats.",
                "The AI took too long to process the batches. Try a 16-chat sample."
              )
            : tr(
                "Los chats encontrados no tenían suficiente intercambio de mensajes útiles.",
                "Os chats encontrados não tinham troca suficiente de mensagens úteis.",
                "The matched chats did not have enough useful message exchanges."
              ),
        );
        setStep("config");
        return;
      }

      setStatusLabel(
        tr(
          "Consolidando aprendizajes y preparando propuestas para el Borrador...",
          "Consolidando aprendizados e preparando propostas para o Rascunho...",
          "Consolidating insights and preparing Draft proposals..."
        )
      );
      const synthRes: ChatTrainingSynthesis = await synthesizeTraining({
        data: { agentId, mode, batches },
      });
      if (!mountedRef.current || abortRef.current) return;

      setSynthesis(synthRes);
      const nextSel: Record<string, boolean> = {};
      for (const p of synthRes.proposals) nextSel[p.id] = true;
      setSelectedIds(nextSel);
      setStep("review");
    } catch (err: any) {
      if (!mountedRef.current) return;
      toast.error(
        err?.message ||
          tr(
            "Error al entrenar con conversaciones.",
            "Erro ao treinar com conversas.",
            "Error training from conversations."
          )
      );
      setStep("config");
    }
  }

  async function handleApplySelected() {
    if (!agentId || !synthesis) return;
    const chosen = synthesis.proposals.filter((p) => selectedIds[p.id]);
    if (chosen.length === 0) {
      toast.info(
        tr(
          "Selecciona al menos una propuesta para enviar al Borrador.",
          "Selecione ao menos uma proposta para enviar ao Rascunho.",
          "Select at least one proposal to send to the Draft."
        )
      );
      return;
    }

    setApplying(true);
    try {
      const res: any = await applyToDraft({
        data: { agentId, proposals: chosen },
      });
      const count = res?.appliedCount || chosen.length;
      toast.success(
        tr(
          `${count} mejoras aplicadas al Borrador. Pruébalas en 'Probar agente' antes de publicar.`,
          `${count} melhorias aplicadas ao Rascunho. Teste em 'Testar agente' antes de publicar.`,
          `${count} improvements applied to Draft. Test them in 'Test agent' before publishing.`
        )
      );
      if (res?.config && onAppliedToDraft) {
        onAppliedToDraft(res.config);
      }
      onOpenChange(false);
      resetState();
    } catch (err: any) {
      toast.error(
        err?.message ||
          tr(
            "No se pudieron guardar las mejoras en el borrador.",
            "Não foi possível salvar as melhorias no rascunho.",
            "Could not save improvements to the draft."
          )
      );
    } finally {
      if (mountedRef.current) setApplying(false);
    }
  }

  const selectedCount = synthesis ? synthesis.proposals.filter((p) => selectedIds[p.id]).length : 0;
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && step === "running") {
          abortRef.current = true;
        }
        onOpenChange(next);
        if (!next) resetState();
      }}
    >
      <DialogContent className="sm:max-w-[680px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-emerald-600" />
            Entrenar a {agentName} con chats reales
          </DialogTitle>
          <DialogDescription>
            Analiza conversaciones reales por lotes para detectar patrones, saludos y ejemplos. Todo se guarda en el{" "}
            <b>Borrador</b> sin afectar tu WhatsApp en vivo hasta que pulses <b>Publicar</b>.
          </DialogDescription>
        </DialogHeader>

        {step === "config" && (
          <div className="space-y-4 py-2 overflow-y-auto pr-1">
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                1. Qué quieres que aprenda el bot
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-all space-y-1.5 cursor-pointer",
                        active
                          ? "border-emerald-500 bg-emerald-500/10 shadow-xs"
                          : "border-[var(--border)] hover:bg-[var(--panel-2)]",
                      )}
                    >
                      <div className="flex items-center gap-2 font-semibold text-xs">
                        {opt.icon}
                        <span>{opt.title}</span>
                      </div>
                      <p className="text-[11px] leading-snug text-muted-foreground">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Etapa del embudo</Label>
                <Select value={stageId} onValueChange={setStageId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Automático según el modo</SelectItem>
                    {stages.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {translateDefaultStageName(s.nome)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Período</Label>
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Últimas 24 horas</SelectItem>
                    <SelectItem value="7">Últimos 7 días</SelectItem>
                    <SelectItem value="30">Últimos 30 días</SelectItem>
                    <SelectItem value="90">Últimos 90 días</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Muestra de chats</Label>
                <Select value={limit} onValueChange={setLimit}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="16">16 chats (rápido)</SelectItem>
                    <SelectItem value="24">24 chats (recomendado)</SelectItem>
                    <SelectItem value="48">48 chats (profundo)</SelectItem>
                    <SelectItem value="80">80 chats (máximo)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}

        {step === "running" && (
          <div className="py-8 space-y-5">
            <div className="flex flex-col items-center text-center gap-2">
              <Loader2 className="size-8 animate-spin text-emerald-600" />
              <p className="text-sm font-semibold">{statusLabel || "Procesando conversaciones..."}</p>
              <p className="text-xs text-muted-foreground">
                {progress.done} de {progress.total || "?"} chats revisados · {progress.analyzed} útiles · {progress.patterns} patrones detectados
              </p>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[var(--panel-2)] overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${Math.max(8, pct)}%` }}
              />
            </div>
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  abortRef.current = true;
                  setStatusLabel("Deteniendo tras el lote actual...");
                }}
                className="gap-1.5 text-xs"
              >
                <StopCircle className="size-3.5" /> Detener y sintetizar hasta aquí
              </Button>
            </div>
          </div>
        )}

        {step === "review" && synthesis && (
          <div className="space-y-3 py-1 overflow-y-auto pr-1 flex-1 min-h-0">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5 text-xs">
              <p className="font-semibold text-foreground">{synthesis.summary}</p>
              {synthesis.greetingsInsight && (
                <p className="text-[11px] text-muted-foreground">
                  <b>Saludos y tono:</b> {synthesis.greetingsInsight}
                </p>
              )}
              {synthesis.habitsInsight && (
                <p className="text-[11px] text-muted-foreground">
                  <b>Datos que envían / omiten:</b> {synthesis.habitsInsight}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs px-0.5">
              <span className="font-semibold text-muted-foreground">
                Propuestas generadas ({selectedCount}/{synthesis.proposals.length} seleccionadas)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    synthesis.proposals.forEach((p) => (next[p.id] = true));
                    setSelectedIds(next);
                  }}
                  className="text-[11px] text-[var(--brand-text)] hover:underline font-medium"
                >
                  Marcar todas
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds({})}
                  className="text-[11px] text-muted-foreground hover:underline"
                >
                  Limpiar
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {synthesis.proposals.map((prop) => {
                const checked = Boolean(selectedIds[prop.id]);
                const meta = KIND_META[prop.kind] || KIND_META.rule;
                return (
                  <label
                    key={prop.id}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors",
                      checked
                        ? "border-emerald-500/45 bg-emerald-500/5"
                        : "border-[var(--border)] opacity-75 hover:opacity-100",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setSelectedIds((prev) => ({ ...prev, [prop.id]: e.target.checked }))}
                      className="mt-1 size-4 accent-emerald-600 rounded"
                    />
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className={cn("text-[10px] gap-1 font-semibold", meta.color)}>
                          {meta.icon}
                          {meta.label}
                        </Badge>
                        <span className="text-xs font-semibold text-foreground">{prop.title}</span>
                      </div>
                      {prop.description && (
                        <p className="text-[11px] text-muted-foreground">{prop.description}</p>
                      )}
                      {prop.kind === "few_shot" && prop.payload?.cliente && (
                        <div className="mt-1.5 rounded-lg bg-[var(--panel-2)] p-2 text-[11px] space-y-1">
                          <div><b>Cliente:</b> {prop.payload.cliente}</div>
                          <div><b>Agente:</b> {prop.payload.agente}</div>
                        </div>
                      )}
                      {prop.kind === "rule" && prop.payload?.ruleText && (
                        <div className="mt-1 rounded-lg bg-[var(--panel-2)] p-2 text-[11px] font-mono">
                          {prop.payload.ruleText}
                        </div>
                      )}
                      {prop.kind === "faq" && prop.payload?.question && (
                        <div className="mt-1 rounded-lg bg-[var(--panel-2)] p-2 text-[11px] space-y-0.5">
                          <div><b>P:</b> {prop.payload.question}</div>
                          <div><b>R:</b> {prop.payload.answer}</div>
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <DialogFooter className="pt-2">
          {step === "config" && (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => void handleStart()} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
                <Sparkles className="size-3.5" /> Iniciar entrenamiento
              </Button>
            </>
          )}
          {step === "review" && (
            <>
              <Button type="button" variant="outline" onClick={() => setStep("config")} disabled={applying}>
                Volver
              </Button>
              <Button
                type="button"
                disabled={applying || selectedCount === 0}
                onClick={() => void handleApplySelected()}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {applying ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                Aplicar al Borrador ({selectedCount})
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
