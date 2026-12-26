// src/components/automations/history/ExecutionHistoryTab.tsx
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/lib/i18n/context";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";

interface ExecutionHistoryTabProps {
  executions: any[];
  nodeNameMap: Record<string, { name: string; type: string }>;
  execActionId: string | null;
  selectedExecDetail: { execution?: any; exec?: any; steps: any[] } | null;
  loadingDetail: boolean;
  onRefresh: () => void;
  onViewTrace: (execId: string) => void;
  onCloseDetail: () => void;
  onRetry: (execId: string) => void;
  onCancel: (execId: string) => void;
}

export function ExecutionHistoryTab({
  executions,
  nodeNameMap,
  execActionId,
  selectedExecDetail,
  loadingDetail,
  onRefresh,
  onViewTrace,
  onCloseDetail,
  onRetry,
  onCancel,
}: ExecutionHistoryTabProps) {
  const { tr } = useLanguage();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [showContext, setShowContext] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return executions.filter((x) => {
      if (statusFilter !== "all" && x.status !== statusFilter) return false;
      if (q) {
        const hay = `${x.external_conversation_id || ""} ${x.source_channel || ""} ${x.error_summary || ""} ${x.id || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [executions, statusFilter, search]);

  const statusLabel = (s: string) => {
    if (s === "succeeded") return tr("Completada", "Concluída", "Succeeded");
    if (s === "waiting") return tr("Esperando", "Aguardando", "Waiting");
    if (s === "running") return tr("En curso", "Executando", "Running");
    if (s === "queued") return tr("En cola", "Na fila", "Queued");
    if (s === "failed") return tr("Fallida", "Falhou", "Failed");
    if (s === "needs_review") return tr("Revisar", "Revisar", "Needs review");
    if (s === "cancelled") return tr("Cancelada", "Cancelada", "Cancelled");
    return s;
  };

  const exec = selectedExecDetail?.execution ?? selectedExecDetail?.exec;

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto w-full space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">
            {tr("Historial de Ejecuciones Recientes", "Histórico de Execuções Recentes", "Recent Executions History")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Revisa el camino recorrido, errores detallados y datos capturados en cada disparo.",
              "Acompanhe o caminho percorrido, erros detalhados e dados capturados em cada disparo.",
              "Inspect the path taken, detailed errors, and captured data for each run."
            )}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} className="text-xs gap-1.5 self-start sm:self-auto">
          <RefreshCw className="size-3.5" />
          {tr("Actualizar", "Atualizar", "Refresh")}
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("Buscar por teléfono, canal o error...", "Buscar por telefone, canal ou erro...", "Search by phone, channel, or error...")}
            className="pl-8 h-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {[
            { id: "all", label: tr("Todas", "Todas", "All") },
            { id: "succeeded", label: tr("Éxito", "Sucesso", "Succeeded") },
            { id: "waiting", label: tr("Esperando", "Aguardando", "Waiting") },
            { id: "failed", label: tr("Fallidas", "Falhas", "Failed") },
            { id: "cancelled", label: tr("Canceladas", "Canceladas", "Cancelled") },
          ].map((f) => (
            <Button
              key={f.id}
              type="button"
              size="sm"
              variant={statusFilter === f.id ? "default" : "outline"}
              className="h-8 px-2.5 text-[11px]"
              onClick={() => setStatusFilter(f.id)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 border rounded-2xl text-center text-muted-foreground text-xs">
          {executions.length === 0
            ? tr("Aún no hay ejecuciones registradas para este flujo.", "Nenhuma execução registrada para este fluxo ainda.", "No executions recorded for this workflow yet.")
            : tr("No hay ejecuciones que coincidan con el filtro.", "Nenhuma execução corresponde ao filtro.", "No executions match this filter.")}
        </div>
      ) : (
        <div className="border rounded-2xl overflow-hidden bg-card text-xs">
          <table className="w-full text-left">
            <thead className="bg-muted/50 border-b font-medium text-muted-foreground">
              <tr>
                <th className="p-3">{tr("Fecha", "Data", "Date")}</th>
                <th className="p-3">{tr("Canal", "Canal", "Channel")}</th>
                <th className="p-3">{tr("Conversación / Contacto", "Conversa / Contato", "Conversation / Contact")}</th>
                <th className="p-3">{tr("Estado", "Status", "Status")}</th>
                <th className="p-3 text-right">{tr("Acción", "Ação", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((x) => (
                <tr key={x.id} className="hover:bg-muted/30">
                  <td className="p-3 text-muted-foreground whitespace-nowrap">
                    {new Date(x.created_at).toLocaleString()}
                  </td>
                  <td className="p-3 font-medium capitalize">{x.source_channel || "whatsapp"}</td>
                  <td className="p-3 font-mono text-[11px]">{x.external_conversation_id || "N/A"}</td>
                  <td className="p-3">
                    {x.error_code === "GOAL_MET" ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-600">
                        {tr("Meta alcanzada", "Meta atingida", "Goal met")}
                      </span>
                    ) : (
                      <div className="space-y-0.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${
                            x.status === "succeeded"
                              ? "bg-emerald-500/10 text-emerald-600"
                              : x.status === "waiting"
                                ? "bg-sky-500/10 text-sky-600"
                                : x.status === "failed" || x.status === "needs_review"
                                  ? "bg-rose-500/10 text-rose-600"
                                  : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {statusLabel(x.status)}
                        </span>
                        {(x.status === "failed" || x.status === "needs_review") && x.error_summary && (
                          <p className="text-[10px] text-rose-600 truncate max-w-[220px]" title={x.error_summary}>
                            {x.error_summary}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setShowContext(false);
                          onViewTrace(x.id);
                        }}
                        className="h-7 px-2 text-xs text-primary"
                      >
                        {tr("Ver Pasos", "Ver Passos", "View Steps")}
                      </Button>
                      {(x.status === "failed" || x.status === "needs_review") && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={execActionId === x.id}
                          onClick={() => onRetry(x.id)}
                          className="h-7 px-2 text-xs text-amber-600 hover:text-amber-700"
                        >
                          <RotateCcw className="size-3 mr-1" /> {tr("Reintentar", "Reintentar", "Retry")}
                        </Button>
                      )}
                      {(x.status === "running" || x.status === "waiting") && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={execActionId === x.id}
                          onClick={() => onCancel(x.id)}
                          className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700"
                        >
                          <XCircle className="size-3 mr-1" /> {tr("Cancelar", "Cancelar", "Cancel")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal con traza detallada */}
      <Dialog open={Boolean(selectedExecDetail)} onOpenChange={(o) => !o && onCloseDetail()}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2 flex-wrap">
              <span>{tr("Traza de Ejecución", "Trilha da Execução", "Execution Trace")}</span>
              {exec?.error_code === "GOAL_MET" ? (
                <Badge variant="outline" className="text-xs bg-emerald-500/10 text-emerald-600 border-emerald-300">
                  {tr("Meta alcanzada", "Meta atingida", "Goal met")}
                </Badge>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="text-xs">
                    {statusLabel(exec?.status || "unknown")}
                  </Badge>
                  {(exec?.status === "failed" || exec?.status === "needs_review") && exec?.id && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={execActionId === exec.id}
                      onClick={() => onRetry(exec.id)}
                      className="h-6 px-2 text-[10px] text-amber-600 hover:text-amber-700 gap-1"
                    >
                      <RotateCcw className="size-2.5" /> {tr("Reintentar", "Reintentar", "Retry")}
                    </Button>
                  )}
                  {(exec?.status === "running" || exec?.status === "waiting") && exec?.id && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={execActionId === exec.id}
                      onClick={() => onCancel(exec.id)}
                      className="h-6 px-2 text-[10px] text-rose-600 hover:text-rose-700 gap-1"
                    >
                      <XCircle className="size-2.5" /> {tr("Cancelar", "Cancelar", "Cancel")}
                    </Button>
                  )}
                </div>
              )}
            </DialogTitle>
          </DialogHeader>

          {loadingDetail ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 bg-muted/40 rounded-xl">
                <div>
                  <span className="text-muted-foreground block text-[10px]">{tr("ID de Ejecución", "ID da Execução", "Execution ID")}</span>
                  <span className="font-mono text-[11px] break-all">{exec?.id ?? "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">{tr("Contacto", "Contato", "Contact")}</span>
                  <span className="font-mono text-[11px]">{exec?.external_conversation_id ?? "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">{tr("Iniciado en", "Iniciado em", "Started at")}</span>
                  <span>{exec?.created_at ? new Date(exec.created_at).toLocaleString() : "—"}</span>
                </div>
              </div>

              {exec?.error_summary && (
                <div className="p-3 bg-rose-500/10 border border-rose-200 dark:border-rose-900 rounded-xl text-rose-700 dark:text-rose-300 text-xs space-y-1">
                  <span className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5" />
                    {tr("Error de la Ejecución", "Erro da Execução", "Execution Error")}
                    {exec?.error_code ? ` (${exec.error_code})` : ""}
                  </span>
                  <p className="break-words">{exec.error_summary}</p>
                </div>
              )}

              {/* Contexto capturado */}
              {exec?.context && typeof exec.context === "object" && (
                <div className="border rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowContext((v) => !v)}
                    className="w-full px-3 py-2 flex items-center justify-between bg-muted/30 hover:bg-muted/50 text-xs font-medium"
                  >
                    <span>{tr("Datos de contexto y variables capturadas", "Dados de contexto e variáveis capturadas", "Captured context & variables")}</span>
                    {showContext ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>
                  {showContext && (
                    <pre className="p-3 text-[10px] font-mono bg-muted/10 overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
                      {JSON.stringify(
                        {
                          trigger: exec.context.trigger,
                          lastReply: exec.context.lastReply,
                          collected: exec.context.collected,
                          extracted: exec.context.extracted,
                        },
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              )}

              <h4 className="font-semibold text-xs pt-1">
                {tr("Pasos Ejecutados", "Passos Executados", "Executed Steps")} ({(selectedExecDetail?.steps || []).length})
              </h4>
              <div className="space-y-2 border rounded-xl p-3 bg-card divide-y">
                {(selectedExecDetail?.steps || []).length === 0 ? (
                  <p className="text-muted-foreground text-center py-4">
                    {tr("No hay pasos registrados en esta ejecución.", "Nenhum passo registrado nesta execução.", "No steps recorded for this execution.")}
                  </p>
                ) : (
                  selectedExecDetail?.steps.map((step: any, idx: number) => {
                    const meta = nodeNameMap[step.node_id];
                    const inputPreview = step.input_redacted?.preview;
                    const outputPreview = step.output_redacted?.preview;
                    return (
                      <div key={step.id || idx} className="py-2.5 space-y-1.5 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium flex items-center gap-1.5 flex-wrap">
                              <span className="size-4 rounded-full bg-primary/10 text-primary text-[10px] flex items-center justify-center font-bold shrink-0">
                                {idx + 1}
                              </span>
                              <span className="truncate">{meta?.name || step.node_id}</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                ({meta?.type || step.node_type || step.node_id})
                              </span>
                              {step.selected_port && (
                                <Badge variant="secondary" className="text-[9px]">
                                  {tr("Rama", "Ramo", "Port")}: {step.selected_port}
                                </Badge>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground block mt-0.5 pl-5">
                              {tr("Duración", "Duração", "Duration")}: {step.duration_ms || 0}ms · {tr("Intento", "Tentativa", "Attempt")}: {step.attempt || 1}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                              step.status === "succeeded"
                                ? "bg-emerald-500/10 text-emerald-600"
                                : step.status === "waiting"
                                  ? "bg-sky-500/10 text-sky-600"
                                  : "bg-rose-500/10 text-rose-600"
                            }`}
                          >
                            {statusLabel(step.status)}
                          </span>
                        </div>

                        {step.error_summary && (
                          <div className="ml-5 p-2 rounded-lg bg-rose-500/10 border border-rose-200/70 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300">
                            {step.error_code ? <strong>[{step.error_code}] </strong> : null}
                            {step.error_summary}
                          </div>
                        )}

                        {(inputPreview || outputPreview) && (
                          <div className="ml-5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] font-mono">
                            {inputPreview && Object.keys(inputPreview).length > 0 && (
                              <div className="p-1.5 rounded bg-muted/40 border overflow-x-auto">
                                <span className="text-[9px] uppercase text-muted-foreground block mb-0.5">Input</span>
                                <pre className="whitespace-pre-wrap break-all">{JSON.stringify(inputPreview, null, 2)}</pre>
                              </div>
                            )}
                            {outputPreview && Object.keys(outputPreview).length > 0 && (
                              <div className="p-1.5 rounded bg-muted/40 border overflow-x-auto">
                                <span className="text-[9px] uppercase text-muted-foreground block mb-0.5">Output</span>
                                <pre className="whitespace-pre-wrap break-all">{JSON.stringify(outputPreview, null, 2)}</pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
