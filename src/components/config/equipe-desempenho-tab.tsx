import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import {
  Loader2,
  RefreshCw,
  Clock,
  MessageSquare,
  AlertTriangle,
  Star,
  DollarSign,
  Users,
  CheckCircle2,
} from "lucide-react";
import { listDepartments, type Department } from "@/lib/departments.functions";
import {
  getTeamPerformance,
  toggleAgentDistribution,
} from "@/lib/team-performance.functions";
import type {
  PerformanceRangePreset,
  TeamPerformanceAgentRow,
  TeamPerformanceResponse,
} from "@/lib/team-performance.types";
import { AgenteScorecardDrawer } from "./agente-scorecard-drawer";

function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatMoneyCents(cents: number, currency: string, localeCode: string): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat(localeCode, {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(0)}`;
  }
}

function initials(name: string): string {
  const parts = (name || "A").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "A";
}

export function EquipeDesempenhoTab() {
  const { tr, localeCode } = useLanguage();
  const loadPerf = useServerFn(getTeamPerformance);
  const toggleDist = useServerFn(toggleAgentDistribution);
  const loadDeps = useServerFn(listDepartments);

  const [preset, setPreset] = useState<PerformanceRangePreset>("7d");
  const [departmentId, setDepartmentId] = useState<string>("all");
  const [channel, setChannel] = useState<string>("all");
  const [departments, setDepartments] = useState<Department[]>([]);

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<TeamPerformanceResponse | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<TeamPerformanceAgentRow | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await loadPerf({
        data: {
          preset,
          departmentId: departmentId === "all" ? null : departmentId,
          channel: channel === "all" ? null : channel,
        },
      });
      setData(res);
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "No se pudo cargar el desempeño del equipo.",
            "Não foi possível carregar o desempenho da equipe.",
            "Could not load team performance.",
          ),
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDeps()
      .then((res: any) => {
        if (Array.isArray(res)) setDepartments(res);
        else if (Array.isArray(res?.departments)) setDepartments(res.departments);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, departmentId, channel]);

  const handleToggleDistribution = async (
    agent: TeamPerformanceAgentRow,
    nextVal: boolean,
  ) => {
    setTogglingId(agent.user_id);
    try {
      await toggleDist({
        data: {
          targetUserId: agent.user_id,
          isInDistribution: nextVal,
        },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              agents: prev.agents.map((a) =>
                a.user_id === agent.user_id ? { ...a, is_in_distribution: nextVal } : a,
              ),
            }
          : prev,
      );
      toast.success(
        nextVal
          ? tr(
              `${agent.nome} agregado a la distribución.`,
              `${agent.nome} adicionado à distribuição.`,
              `${agent.nome} added to distribution.`,
            )
          : tr(
              `${agent.nome} pausado en la distribución.`,
              `${agent.nome} pausado na distribuição.`,
              `${agent.nome} paused in distribution.`,
            ),
      );
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "No se pudo actualizar la distribución.",
            "Não foi possível atualizar a distribuição.",
            "Could not update distribution.",
          ),
      );
    } finally {
      setTogglingId(null);
    }
  };

  const summary = data?.summary;
  const currency = data?.meta?.currency || "USD";

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={preset} onValueChange={(v) => setPreset(v as PerformanceRangePreset)}>
            <SelectTrigger aria-label={tr("Período", "Período", "Period")} className="w-36 h-9 text-xs">
              <SelectValue placeholder={tr("Período", "Período", "Period")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">{tr("Hoy", "Hoje", "Today")}</SelectItem>
              <SelectItem value="7d">{tr("Últimos 7 días", "Últimos 7 dias", "Last 7 days")}</SelectItem>
              <SelectItem value="30d">{tr("Últimos 30 días", "Últimos 30 dias", "Last 30 days")}</SelectItem>
              <SelectItem value="month">{tr("Este mes", "Este mês", "This month")}</SelectItem>
            </SelectContent>
          </Select>

          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger aria-label={tr("Departamento", "Departamento", "Department")} className="w-40 h-9 text-xs">
              <SelectValue placeholder={tr("Departamento", "Departamento", "Department")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Todos los deptos.", "Todos os deptos.", "All departments")}</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger aria-label={tr("Canal", "Canal", "Channel")} className="w-36 h-9 text-xs">
              <SelectValue placeholder={tr("Canal", "Canal", "Channel")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Todos los canales", "Todos os canais", "All channels")}</SelectItem>
              <SelectItem value="whatsapp">WhatsApp</SelectItem>
              <SelectItem value="instagram">Instagram</SelectItem>
              <SelectItem value="messenger">Messenger</SelectItem>
              <SelectItem value="telegram">Telegram</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 text-xs"
          onClick={() => void refresh()}
          disabled={loading}
        >
          <RefreshCw className={`size-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          {tr("Actualizar", "Atualizar", "Refresh")}
        </Button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Users className="size-3.5" /> {tr("En línea", "Online", "Online")}
          </div>
          <p className="text-xl font-bold mt-1">
            {summary ? `${summary.online_count}/${summary.agents_count}` : "—"}
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <MessageSquare className="size-3.5" /> {tr("Atendidos", "Atendidos", "Handled")}
          </div>
          <p className="text-xl font-bold mt-1">
            {summary ? summary.chats_handled_total : "—"}
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Clock className="size-3.5" /> FRT / TMR
          </div>
          <p className="text-xl font-bold mt-1">
            {summary
              ? `${formatDuration(summary.frt_median_sec)} / ${formatDuration(summary.tmr_median_sec)}`
              : "—"}
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className="size-3.5" /> FCR 48h
          </div>
          <p className="text-xl font-bold mt-1">
            {summary?.fcr_rate_pct !== null && summary?.fcr_rate_pct !== undefined
              ? `${summary.fcr_rate_pct}%`
              : "—"}
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <AlertTriangle className="size-3.5 text-amber-500" /> {tr("Riesgo 24h", "Risco 24h", "24h Risk")}
          </div>
          <p className="text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">
            {summary ? summary.meta_24h_at_risk_total : "—"}
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <DollarSign className="size-3.5 text-emerald-500" /> {tr("Ingresos", "Receita", "Revenue")}
          </div>
          <p className="text-xl font-bold mt-1 truncate">
            {summary ? formatMoneyCents(summary.revenue_cents_total, currency, localeCode) : "—"}
          </p>
        </Card>
      </div>

      {/* Agents Table */}
      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
            <Loader2 className="size-4 animate-spin" /> {tr("Cargando métricas...", "Carregando métricas...", "Loading metrics...")}
          </div>
        ) : !data || data.agents.length === 0 ? (
          <div className="text-center py-12 text-sm text-muted-foreground">
            {tr(
              "No hay agentes activos para los filtros seleccionados.",
              "Nenhum agente ativo para os filtros selecionados.",
              "No active agents for the selected filters.",
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-muted-foreground">
                  <th className="py-2.5 px-3 font-medium">{tr("Agente", "Agente", "Agent")}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{tr("Chats", "Conversas", "Chats")}</th>
                  <th className="py-2.5 px-2 font-medium text-right">FRT</th>
                  <th className="py-2.5 px-2 font-medium text-right">TMR</th>
                  <th className="py-2.5 px-2 font-medium text-right">FCR</th>
                  <th className="py-2.5 px-2 font-medium text-right">{tr("Carga", "Carga", "Load")}</th>
                  <th className="py-2.5 px-2 font-medium text-right">CSAT</th>
                  <th className="py-2.5 px-2 font-medium text-right">{tr("Ganados", "Ganhos", "Won")}</th>
                  <th className="py-2.5 px-3 font-medium text-center">{tr("Dist.", "Dist.", "Dist.")}</th>
                </tr>
              </thead>
              <tbody>
                {data.agents.map((agent) => (
                  <tr
                    key={agent.user_id}
                    tabIndex={0}
                    className="border-b last:border-0 hover:bg-muted/30 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    onClick={() => setSelectedAgent(agent)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedAgent(agent);
                      }
                    }}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 min-w-[160px]">
                        <Avatar className="size-8">
                          <AvatarImage src={agent.avatar_url ?? undefined} alt={agent.nome} />
                          <AvatarFallback className="text-[11px]">{initials(agent.nome)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="font-medium truncate">{agent.nome}</p>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`size-1.5 rounded-full ${
                                agent.presence_status === "online"
                                  ? "bg-emerald-500"
                                  : agent.presence_status === "away"
                                    ? "bg-amber-500"
                                    : "bg-muted-foreground/40"
                              }`}
                            />
                            <span className="text-[10px] text-muted-foreground truncate">
                              {agent.department_name || agent.role}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums font-medium">
                      {agent.chats_handled_count}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {formatDuration(agent.frt_median_sec)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {formatDuration(agent.tmr_median_sec)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {agent.fcr_rate_pct != null ? `${agent.fcr_rate_pct}%` : "—"}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      <Badge
                        variant={agent.unanswered_count > 0 ? "secondary" : "outline"}
                        className="text-[10px] font-normal"
                      >
                        {agent.open_chats_count}/{agent.max_chats}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {agent.csat_avg != null ? (
                        <span className="inline-flex items-center gap-0.5">
                          {Number(agent.csat_avg).toFixed(1)}
                          <Star className="size-3 text-amber-500 fill-amber-500" />
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {agent.won_count}
                    </td>
                    <td
                      className="py-2.5 px-3 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Switch
                        checked={agent.is_in_distribution}
                        disabled={togglingId === agent.user_id}
                        onCheckedChange={(val) => void handleToggleDistribution(agent, val)}
                        aria-label={tr(`Distribución para ${agent.nome}`, `Distribuição para ${agent.nome}`, `Distribution for ${agent.nome}`)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AgenteScorecardDrawer
        open={Boolean(selectedAgent)}
        onOpenChange={(open) => {
          if (!open) setSelectedAgent(null);
        }}
        agent={selectedAgent}
        preset={preset}
        currency={currency}
      />
    </div>
  );
}
