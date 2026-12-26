// src/components/automations/preview/PhonePreviewSimulator.tsx
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Send,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  addTestNumberFn,
  listTestNumbersFn,
  removeTestNumberFn,
  runInteractiveSimulationFn,
  runLiveTestOnAuthorizedNumberFn,
} from "@/lib/automations/functions";
import type { AutomationLang } from "@/lib/automations/node-catalog";

const tr = (lang: AutomationLang, pt: string, es: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

type ChannelKey = "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram";

interface PhonePreviewSimulatorProps {
  workflowId: string;
  graph: any;
  lang: AutomationLang;
  availableInstances?: Array<{ id: string; name?: string; nome?: string; display_name?: string; instance_name?: string; status?: string }>;
  onVisitedNodesChange?: (nodeIds: string[]) => void;
  onVisitedEdgesChange?: (edgeIds: string[]) => void;
}

export function PhonePreviewSimulator({
  workflowId,
  graph,
  lang,
  availableInstances = [],
  onVisitedNodesChange,
  onVisitedEdgesChange,
}: PhonePreviewSimulatorProps) {
  const runSim = useServerFn(runInteractiveSimulationFn);
  const listNumbers = useServerFn(listTestNumbersFn);
  const addNumber = useServerFn(addTestNumberFn);
  const removeNumber = useServerFn(removeTestNumberFn);
  const runLiveTest = useServerFn(runLiveTestOnAuthorizedNumberFn);

  const [channel, setChannel] = useState<ChannelKey>("whatsapp");
  const [sampleText, setSampleText] = useState(
    tr(lang, "Olá, quero mais informações", "Hola, quiero información", "Hi, I would like more info")
  );
  const [leadName, setLeadName] = useState("Ana Pérez");
  const [tagInput, setTagInput] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [branchOverrides, setBranchOverrides] = useState<Record<string, string>>({});
  const [simResult, setSimResult] = useState<{
    visitedNodeIds: string[];
    visitedEdgeIds?: string[];
    steps: Array<{ nodeId: string; nodeName?: string; nodeType: string; portTaken: string | null; summary: string; availablePorts: string[] }>;
    messages: Array<{ id: string; direction: "in" | "out" | "system"; kind: string; text: string; mediaUrl?: string; buttons?: Array<{ id: string; label: string }>; nodeId: string }>;
  } | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [running, setRunning] = useState(false);

  // Live test section
  const [liveOpen, setLiveOpen] = useState(false);
  const [testNumbers, setTestNumbers] = useState<Array<{ id: string; phone: string; label: string | null }>>([]);
  const [usedLastHour, setUsedLastHour] = useState(0);
  const [hourlyLimit, setHourlyLimit] = useState(10);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [selectedInstanceId, setSelectedInstanceId] = useState(availableInstances[0]?.id || "");
  const [newPhone, setNewPhone] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [sendingLive, setSendingLive] = useState(false);

  const executeSim = useCallback(
    async (overrides?: Record<string, string>) => {
      setRunning(true);
      try {
        const res = await runSim({
          data: {
            graph,
            sampleText,
            channel,
            leadName,
            tags,
            branchOverrides: overrides ?? branchOverrides,
          },
        });
        setSimResult(res);
        onVisitedNodesChange?.(res.visitedNodeIds || []);
        onVisitedEdgesChange?.(res.visitedEdgeIds || []);
      } catch (err: any) {
        toast.error(err?.message || tr(lang, "Erro ao simular", "Error simulando", "Simulation error"));
      } finally {
        setRunning(false);
      }
    },
    [branchOverrides, channel, graph, lang, leadName, onVisitedEdgesChange, onVisitedNodesChange, runSim, sampleText, tags]
  );

  const refreshNumbers = useCallback(async () => {
    try {
      const res = await listNumbers();
      setTestNumbers(res.numbers || []);
      setUsedLastHour(res.usedLastHour || 0);
      setHourlyLimit(res.hourlyLimit || 10);
      if (!selectedPhone && res.numbers?.[0]?.phone) {
        setSelectedPhone(res.numbers[0].phone);
      }
    } catch {
      // ignore
    }
  }, [listNumbers, selectedPhone]);

  useEffect(() => {
    if (!selectedInstanceId && availableInstances[0]?.id) {
      setSelectedInstanceId(availableInstances[0].id);
    }
  }, [availableInstances, selectedInstanceId]);

  useEffect(() => {
    if (liveOpen) void refreshNumbers();
  }, [liveOpen, refreshNumbers]);

  const handleAddNumber = async () => {
    if (!newPhone.trim()) return;
    try {
      const saved = await addNumber({ data: { phone: newPhone, label: newLabel } });
      setNewPhone("");
      setNewLabel("");
      setSelectedPhone(saved.phone);
      await refreshNumbers();
      toast.success(tr(lang, "Número autorizado.", "Número autorizado.", "Number authorized."));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro ao adicionar", "Error agregando", "Error adding"));
    }
  };

  const handleRemoveNumber = async (id: string) => {
    try {
      await removeNumber({ data: { id } });
      await refreshNumbers();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro ao remover", "Error eliminando", "Error removing"));
    }
  };

  const handleSendLiveTest = async () => {
    if (!selectedPhone || !selectedInstanceId) {
      toast.error(
        tr(
          lang,
          "Selecione um número autorizado e uma conexão WhatsApp.",
          "Selecciona un número autorizado y una conexión WhatsApp.",
          "Select an authorized number and a WhatsApp connection."
        )
      );
      return;
    }
    setSendingLive(true);
    try {
      const res = await runLiveTest({
        data: {
          workflowId,
          graph,
          phone: selectedPhone,
          instanceId: selectedInstanceId,
          sampleText,
          leadName,
          tags,
          branchOverrides,
        },
      });
      setSimResult(res.simulation);
      onVisitedNodesChange?.(res.simulation.visitedNodeIds || []);
      onVisitedEdgesChange?.(res.simulation.visitedEdgeIds || []);
      setUsedLastHour(hourlyLimit - res.remainingThisHour);
      toast.success(
        tr(
          lang,
          `Teste enviado (${res.messagesSent} msg).`,
          `Prueba enviada (${res.messagesSent} msg).`,
          `Test sent (${res.messagesSent} msg).`
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro no teste", "Error en prueba", "Test failed"));
    } finally {
      setSendingLive(false);
    }
  };

  const phoneBg =
    channel === "whatsapp"
      ? "bg-[#efeae2] dark:bg-zinc-900"
      : channel === "telegram"
        ? "bg-sky-50 dark:bg-slate-900"
        : "bg-gradient-to-b from-slate-900 to-indigo-950 text-white";

  const outBubble =
    channel === "whatsapp"
      ? "bg-[#d9fdd3] text-zinc-900"
      : channel === "telegram"
        ? "bg-sky-500 text-white"
        : "bg-gradient-to-r from-fuchsia-500 to-indigo-500 text-white";

  const inBubble =
    channel === "whatsapp" || channel === "telegram"
      ? "bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
      : "bg-white/15 text-white";

  return (
    <div className="space-y-4 text-xs">
      {/* Channel selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
        {(
          [
            { id: "whatsapp", label: "WhatsApp" },
            { id: "instagram_dm", label: "Instagram" },
            { id: "facebook_messenger", label: "Messenger" },
            { id: "telegram", label: "Telegram" },
          ] as const
        ).map((c) => (
          <Button
            key={c.id}
            type="button"
            variant={channel === c.id ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => setChannel(c.id)}
          >
            {c.label}
          </Button>
        ))}
      </div>

      {/* Context inputs */}
      <div className="space-y-2 border rounded-lg p-2.5 bg-muted/20">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px]">{tr(lang, "Nome do lead", "Nombre del lead", "Lead name")}</Label>
            <Input value={leadName} onChange={(e) => setLeadName(e.target.value)} className="h-7 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">{tr(lang, "Tags simuladas", "Etiquetas simuladas", "Simulated tags")}</Label>
            <div className="flex gap-1">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tagInput.trim()) {
                    e.preventDefault();
                    if (!tags.includes(tagInput.trim())) setTags([...tags, tagInput.trim()]);
                    setTagInput("");
                  }
                }}
                placeholder="vip"
                className="h-7 text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 shrink-0"
                onClick={() => {
                  if (tagInput.trim() && !tags.includes(tagInput.trim())) {
                    setTags([...tags, tagInput.trim()]);
                    setTagInput("");
                  }
                }}
              >
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-[10px] gap-1">
                {tag}
                <button type="button" onClick={() => setTags(tags.filter((t) => t !== tag))}>
                  <X className="h-2.5 w-2.5" />
                </button>
              </Badge>
            ))}
          </div>
        )}
        <div className="space-y-1">
          <Label className="text-[10px]">{tr(lang, "Mensagem inicial", "Mensaje inicial", "Initial message")}</Label>
          <div className="flex gap-1.5">
            <Input
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="h-8 text-xs flex-1"
            />
            <Button type="button" size="sm" className="h-8 text-xs gap-1" disabled={running} onClick={() => void executeSim()}>
              <Play className="h-3.5 w-3.5" />
              {tr(lang, "Simular", "Simular", "Run")}
            </Button>
          </div>
        </div>
      </div>

      {/* Phone Mockup */}
      <div className={`rounded-2xl border-2 border-zinc-300 dark:border-zinc-700 overflow-hidden shadow-sm ${phoneBg}`}>
        <div className="px-3 py-2 border-b border-black/10 flex items-center gap-2 bg-black/5">
          <Smartphone className="h-3.5 w-3.5" />
          <span className="font-semibold text-[11px]">{leadName || "Lead"}</span>
          <span className="ml-auto text-[10px] opacity-70 uppercase">{channel.replace("_", " ")}</span>
        </div>

        <div className="p-3 space-y-2 min-h-[200px] max-h-[340px] overflow-y-auto">
          {!simResult ? (
            <p className="text-[11px] text-center opacity-70 py-10">
              {tr(
                lang,
                "Clique em Simular para ver a conversa aqui.",
                "Haz clic en Simular para ver la conversación aquí.",
                "Click Run to preview the conversation here."
              )}
            </p>
          ) : (
            simResult.messages.map((m) => {
              if (m.direction === "system") {
                return (
                  <div key={m.id} className="text-center">
                    <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-black/10 dark:bg-white/10">
                      {m.text}
                    </span>
                  </div>
                );
              }
              return (
                <div key={m.id} className={`flex flex-col ${m.direction === "out" ? "items-end" : "items-start"}`}>
                  <div className={`max-w-[85%] rounded-xl px-3 py-1.5 text-[11px] shadow-sm ${m.direction === "out" ? outBubble : inBubble}`}>
                    {m.kind === "media" && m.mediaUrl && (
                      <div className="mb-1 text-[10px] opacity-80 break-all">
                        📎 {m.mediaUrl}
                      </div>
                    )}
                    {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                    {m.buttons && m.buttons.length > 0 && (
                      <div className="mt-1.5 flex flex-col gap-1">
                        {m.buttons.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              const next = { ...branchOverrides, [m.nodeId]: b.id };
                              setBranchOverrides(next);
                              void executeSim(next);
                            }}
                            className="text-[10px] font-medium px-2 py-1 rounded border border-current/20 bg-black/5 hover:bg-black/10 text-left"
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Live branch overrides */}
      {simResult && simResult.steps.some((s) => s.availablePorts.length > 1) && (
        <div className="space-y-1.5 border rounded-lg p-2.5 bg-muted/20">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {tr(lang, "Forçar ramos", "Forzar ramas", "Override branches")}
          </Label>
          {simResult.steps
            .filter((s) => s.availablePorts.length > 1)
            .map((s) => (
              <div key={s.nodeId} className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono truncate">{s.nodeType}</span>
                <div className="flex flex-wrap gap-1">
                  {s.availablePorts.map((port) => (
                    <button
                      key={port}
                      type="button"
                      onClick={() => {
                        const next = { ...branchOverrides, [s.nodeId]: port };
                        setBranchOverrides(next);
                        void executeSim(next);
                      }}
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${
                        s.portTaken === port
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background border-border hover:bg-accent"
                      }`}
                    >
                      {port}
                    </button>
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Step-by-step execution trace (unified Dry-Run trace) */}
      {simResult && simResult.steps.length > 0 && (
        <div className="border rounded-lg overflow-hidden">
          <div className="px-3 py-2 flex items-center justify-between bg-muted/30">
            <button
              type="button"
              onClick={() => setTraceOpen((o) => !o)}
              className="flex items-center gap-1.5 text-xs font-medium text-left flex-1"
            >
              <span>
                {tr(
                  lang,
                  `Rastro de passos (${simResult.steps.length})`,
                  `Traza de pasos (${simResult.steps.length})`,
                  `Step trace (${simResult.steps.length})`
                )}
              </span>
              {traceOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setSimResult(null);
                setBranchOverrides({});
                onVisitedNodesChange?.([]);
                onVisitedEdgesChange?.([]);
              }}
              className="text-[10px] text-muted-foreground hover:text-foreground underline"
            >
              {tr(lang, "Limpar", "Limpiar", "Clear")}
            </button>
          </div>
          {traceOpen && (
            <div className="p-2.5 space-y-1.5 max-h-52 overflow-y-auto divide-y">
              {simResult.steps.map((s, idx) => (
                <div key={`${s.nodeId}-${idx}`} className="pt-1.5 first:pt-0 text-[11px] space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="size-4 rounded-full bg-amber-500 text-white text-[9px] flex items-center justify-center font-bold shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-medium truncate">{s.nodeName || s.nodeType}</span>
                    {s.portTaken && (
                      <Badge variant="outline" className="text-[9px] h-4 px-1">
                        {s.portTaken}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground pl-5 truncate">{s.summary}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Governed live test */}
      <div className="border rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setLiveOpen((o) => !o)}
          className="w-full px-3 py-2 flex items-center justify-between bg-muted/30 hover:bg-muted/50 text-xs font-medium"
        >
          <span>{tr(lang, "Testar no meu número", "Probar en mi número", "Test on my number")}</span>
          {liveOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {liveOpen && (
          <div className="p-3 space-y-2.5">
            <p className="text-[10px] text-muted-foreground">
              {tr(
                lang,
                `Quota: ${usedLastHour}/${hourlyLimit} testes na última hora. Mensagens saem com prefixo [TEST] e não alteram o CRM.`,
                `Cuota: ${usedLastHour}/${hourlyLimit} pruebas en la última hora. Los mensajes salen con prefijo [TEST] y no modifican el CRM.`,
                `Quota: ${usedLastHour}/${hourlyLimit} tests in the last hour. Messages carry a [TEST] prefix and do not modify the CRM.`
              )}
            </p>

            <div className="space-y-1">
              <Label className="text-[10px]">{tr(lang, "Conexão WhatsApp", "Conexión WhatsApp", "WhatsApp connection")}</Label>
              <Select value={selectedInstanceId} onValueChange={setSelectedInstanceId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder={tr(lang, "Selecione...", "Selecciona...", "Select...")} />
                </SelectTrigger>
                <SelectContent>
                  {availableInstances.map((inst) => (
                    <SelectItem key={inst.id} value={inst.id}>
                      {inst.display_name || inst.nome || inst.name || inst.instance_name || inst.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-[10px]">{tr(lang, "Número autorizado", "Número autorizado", "Authorized number")}</Label>
              <Select value={selectedPhone} onValueChange={setSelectedPhone}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder={tr(lang, "Nenhum selecionado", "Ninguno seleccionado", "None selected")} />
                </SelectTrigger>
                <SelectContent>
                  {testNumbers.map((n) => (
                    <SelectItem key={n.id} value={n.phone}>
                      +{n.phone} {n.label ? `(${n.label})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-1">
              <Input
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="+584121234567"
                className="h-7 text-[11px] font-mono flex-1"
              />
              <Input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder={tr(lang, "Rótulo", "Etiqueta", "Label")}
                className="h-7 text-[11px] w-24"
              />
              <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" onClick={() => void handleAddNumber()}>
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>

            {testNumbers.length > 0 && (
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {testNumbers.map((n) => (
                  <div key={n.id} className="flex items-center justify-between text-[10px] px-2 py-1 rounded bg-muted/30">
                    <span className="font-mono">+{n.phone} {n.label ? `· ${n.label}` : ""}</span>
                    <button type="button" className="text-destructive" onClick={() => void handleRemoveNumber(n.id)}>
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <Button
              type="button"
              size="sm"
              className="w-full h-8 text-xs gap-1.5"
              disabled={sendingLive || !selectedPhone || !selectedInstanceId}
              onClick={() => void handleSendLiveTest()}
            >
              <Send className="h-3.5 w-3.5" />
              {sendingLive
                ? tr(lang, "Enviando...", "Enviando...", "Sending...")
                : tr(lang, "Enviar teste no meu WhatsApp", "Enviar prueba a mi WhatsApp", "Send test to my WhatsApp")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
