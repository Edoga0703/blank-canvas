import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, AlertTriangle, MessageSquare, Star, TrendingUp, RefreshCw, ExternalLink } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { getAgentScorecard } from "@/lib/team-performance.functions";
import type {
  AgentScorecardResponse,
  PerformanceRangePreset,
  TeamPerformanceAgentRow,
} from "@/lib/team-performance.types";

function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ${Math.round(sec % 60)}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatMoneyCents(cents: number, currency: string, localeCode: string): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat(localeCode, {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function initials(name: string): string {
  const parts = (name || "A").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "A";
}

interface AgenteScorecardDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: TeamPerformanceAgentRow | null;
  preset: PerformanceRangePreset;
  currency: string;
}

export function AgenteScorecardDrawer({
  open,
  onOpenChange,
  agent,
  preset,
  currency,
}: AgenteScorecardDrawerProps) {
  const { tr, localeCode } = useLanguage();
  const loadScorecard = useServerFn(getAgentScorecard);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scorecard, setScorecard] = useState<AgentScorecardResponse | null>(null);
  const requestIdRef = useRef(0);

  const fetchData = async () => {
    if (!open || !agent) return;
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadScorecard({
        data: {
          targetUserId: agent.user_id,
          preset,
        },
      });
      if (reqId !== requestIdRef.current) return;
      setScorecard(res);
    } catch (e: any) {
      if (reqId !== requestIdRef.current) return;
      setError(e?.message || tr("No se pudo cargar el scorecard.", "Não foi possível carregar o scorecard.", "Could not load scorecard."));
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (open && agent) {
      void fetchData();
    } else {
      setScorecard(null);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, agent?.user_id, preset]);

  const maxDailyMessages = Math.max(
    1,
    ...(scorecard?.daily_series.map((d) => d.messages_sent) ?? [1]),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        {agent && (
          <>
            <SheetHeader className="pb-4 border-b">
              <div className="flex items-center gap-3">
                <Avatar className="size-11">
                  <AvatarImage src={agent.avatar_url ?? undefined} alt={agent.nome} />
                  <AvatarFallback>{initials(agent.nome)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <SheetTitle className="truncate flex items-center gap-2">
                    {agent.nome}
                    <Badge
                      variant={
                        agent.presence_status === "online"
                          ? "default"
                          : agent.presence_status === "away"
                            ? "secondary"
                            : "outline"
                      }
                      className="text-[10px] capitalize"
                    >
                      {agent.presence_status === "online"
                        ? tr("En línea", "Online", "Online")
                        : agent.presence_status === "away"
                          ? tr("Ausente", "Ausente", "Away")
                          : tr("Desconectado", "Offline", "Offline")}
                    </Badge>
                  </SheetTitle>
                  <SheetDescription className="truncate">
                    {agent.role}
                    {agent.department_name ? ` · ${agent.department_name}` : ""}
                  </SheetDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={tr("Actualizar scorecard", "Atualizar scorecard", "Refresh scorecard")}
                  onClick={() => void fetchData()}
                  disabled={loading}
                >
                  <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
                </Button>
              </div>
            </SheetHeader>

            <div className="mt-4 space-y-5">
              {/* KPI Snapshot */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">{tr("Chats atendidos", "Conversas atendidas", "Handled chats")}</p>
                  <p className="text-lg font-bold">{agent.chats_handled_count}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">{tr("FRT mediana", "FRT mediana", "Median FRT")}</p>
                  <p className="text-lg font-bold">{formatDuration(agent.frt_median_sec)}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">{tr("TMR mediana", "TMR mediana", "Median TMR")}</p>
                  <p className="text-lg font-bold">{formatDuration(agent.tmr_median_sec)}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">FCR 48h</p>
                  <p className="text-lg font-bold">
                    {agent.fcr_rate_pct != null ? `${agent.fcr_rate_pct}%` : "—"}
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">CSAT</p>
                  <p className="text-lg font-bold flex items-center gap-1">
                    {agent.csat_avg != null ? Number(agent.csat_avg).toFixed(2) : "—"}
                    {agent.csat_avg != null && <Star className="size-3.5 text-amber-500 fill-amber-500" />}
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-muted-foreground">{tr("Ingresos", "Receita", "Revenue")}</p>
                  <p className="text-lg font-bold truncate">
                    {formatMoneyCents(agent.revenue_cents, currency, localeCode)}
                  </p>
                </Card>
              </div>

              {loading && (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground gap-2">
                  <Loader2 className="size-4 animate-spin" /> {tr("Cargando detalle...", "Carregando detalhes...", "Loading details...")}
                </div>
              )}

              {error && (
                <Card className="p-3 border-destructive/40 bg-destructive/5 text-destructive text-sm">
                  {error}
                </Card>
              )}

              {!loading && scorecard && (
                <>
                  {/* Daily Series */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <TrendingUp className="size-4 text-primary" />
                      {tr("Actividad diaria", "Atividade diária", "Daily activity")}
                    </div>
                    {scorecard.daily_series.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {tr("Sin mensajes enviados en este período.", "Nenhuma mensagem enviada neste período.", "No messages sent in this period.")}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {scorecard.daily_series.map((d) => (
                          <div key={d.day} className="flex items-center gap-2 text-xs">
                            <span className="w-20 text-muted-foreground shrink-0">{d.day.slice(5)}</span>
                            <div className="flex-1 h-2.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full"
                                style={{
                                  width: `${Math.max(4, Math.round((d.messages_sent / maxDailyMessages) * 100))}%`,
                                }}
                              />
                            </div>
                            <span className="w-20 text-right tabular-nums text-muted-foreground">
                              {d.chats_handled}ch · {d.messages_sent}m
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Channel Breakdown */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <MessageSquare className="size-4 text-primary" />
                      {tr("Canales", "Canais", "Channels")}
                    </div>
                    {scorecard.channel_breakdown.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {tr("Sin actividad por canal.", "Sem atividade por canal.", "No channel activity.")}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {scorecard.channel_breakdown.map((ch) => (
                          <Badge key={ch.channel} variant="secondary" className="text-xs font-normal">
                            {ch.channel}: <strong className="ml-1">{ch.chats_handled}</strong> {tr("chats", "conversas", "chats")} ({ch.messages_sent} msg)
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Risk Chats */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <AlertTriangle className="size-4 text-amber-500" />
                      {tr("Chats en riesgo", "Conversas em risco", "Chats at risk")} ({scorecard.risk_chats.length})
                    </div>
                    {scorecard.risk_chats.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {tr("Sin chats pendientes en riesgo.", "Nenhuma conversa pendente em risco.", "No pending chats at risk.")}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {scorecard.risk_chats.map((rc) => (
                          <Card key={rc.card_id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-medium truncate">{rc.contact_name}</p>
                              <p className="text-muted-foreground truncate capitalize">
                                {rc.channel}
                                {rc.stage_name ? ` · ${rc.stage_name}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <Badge
                                  variant={rc.risk_type === "meta_24h_risk" ? "destructive" : "secondary"}
                                  className="text-[10px]"
                                >
                                  {rc.risk_type === "meta_24h_risk"
                                    ? tr("Riesgo 24h", "Risco 24h", "24h risk")
                                    : rc.risk_type === "sla_breached"
                                      ? tr("SLA vencido", "SLA vencido", "SLA breached")
                                      : tr("Sin responder", "Sem resposta", "Unanswered")}
                                </Badge>
                                <p className="text-[11px] text-muted-foreground mt-0.5">{rc.wait_min} min</p>
                              </div>
                              <Button
                                asChild
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                title={tr("Abrir conversación", "Abrir conversa", "Open conversation")}
                              >
                                <Link
                                  to="/app/conversas"
                                  search={{ n: rc.numero }}
                                  aria-label={tr(`Abrir conversación con ${rc.contact_name}`, `Abrir conversa com ${rc.contact_name}`, `Open conversation with ${rc.contact_name}`)}
                                  onClick={() => onOpenChange(false)}
                                >
                                  <ExternalLink className="size-3.5" />
                                </Link>
                              </Button>
                            </div>
                          </Card>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recent DSAT */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <Star className="size-4 text-destructive" />
                      {tr("DSAT reciente", "DSAT recente", "Recent DSAT")} ({scorecard.recent_dsat.length})
                    </div>
                    {scorecard.recent_dsat.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {tr("Sin calificaciones bajas (≤2) en este período.", "Nenhuma avaliação baixa (≤2) neste período.", "No low ratings (≤2) in this period.")}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {scorecard.recent_dsat.map((item) => (
                          <Card key={item.id} className="p-2.5 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium truncate">{item.contact_name}</span>
                              <Badge variant="destructive" className="text-[10px]">
                                {item.score}/5
                              </Badge>
                            </div>
                            {item.comment && (
                              <p className="text-muted-foreground italic">"{item.comment}"</p>
                            )}
                          </Card>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
