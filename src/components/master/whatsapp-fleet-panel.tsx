import { Link } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Wifi, WifiOff, Clock, PauseCircle, Building2, MessageSquare,
  ArrowDownLeft, ArrowUpRight, TrendingUp, AlertTriangle, MoonStar,
  ExternalLink, RefreshCw,
} from "lucide-react";
import type { WhatsappFleet, FleetInstance } from "@/lib/provider-monitor.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

function Stat({
  icon, label, value, hint, tone = "text-foreground",
}: { icon: React.ReactNode; label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <Card className="rounded-2xl p-4 bg-card">
      <div className="flex items-center gap-2 text-[11.5px] font-medium text-muted-foreground">
        {icon}{label}
      </div>
      <div className={`mt-1.5 text-[24px] font-bold leading-none ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-1.5">{hint}</div>}
    </Card>
  );
}

function nomeInstancia(i: FleetInstance) {
  return i.displayName || i.numero || i.instanceName;
}

export function WhatsappFleetPanel({
  fleet,
  error,
  onRetry,
}: {
  fleet: WhatsappFleet | null;
  error?: string | null;
  onRetry?: () => void;
}) {
  const { mt, localeCode } = useMasterT();
  const { tr } = useLanguage();

  const formatStatus = (raw: string | null | undefined) => {
    const s = (raw ?? "").toLowerCase();
    if (!s) return mt("desconhecido");
    if (s === "open" || s === "connected" || s === "conectado") return tr("Conectada", "Conectada", "Connected");
    if (s === "close" || s === "closed" || s === "disconnected" || s === "desconectado") return tr("Desconectada", "Desconectada", "Disconnected");
    if (s === "connecting" || s === "conectando") return tr("Conectando", "Conectando", "Connecting");
    if (s === "paused" || s === "pausada" || s === "pausado") return tr("Pausada", "Pausada", "Paused");
    if (s === "qr" || s === "qrcode") return tr("Esperando QR", "Aguardando QR", "Awaiting QR");
    return raw ?? mt("desconhecido");
  };

  const formatDate = (iso: string | null | undefined, timeOnly = false) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return timeOnly
      ? d.toLocaleTimeString(localeCode)
      : d.toLocaleString(localeCode, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };

  if (!fleet && error) {
    return (
      <Card role="alert" className="rounded-2xl p-6 flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20">
        <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-3.5 mr-1.5" aria-hidden="true" /> {mt("Tentar novamente")}
          </Button>
        )}
      </Card>
    );
  }
  if (!fleet) {
    return <Card className="rounded-2xl p-6 text-sm text-muted-foreground">{mt("Carregando métricas de conexões…")}</Card>;
  }

  const maxHour = Math.max(1, ...fleet.hourly.map((h) => h.total));
  const generatedLabel = formatDate(fleet.generatedAt, true);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={<Wifi className="size-3.5" aria-hidden="true" />} label={mt("Conexões ativas")} value={fleet.connected.toLocaleString(localeCode)}
          tone="text-emerald-600" hint={`${fleet.total.toLocaleString(localeCode)} ${mt("instância(s) cadastradas")}`} />
        <Stat icon={<WifiOff className="size-3.5" aria-hidden="true" />} label={mt("Fora do ar")} value={fleet.disconnected.toLocaleString(localeCode)}
          tone={fleet.disconnected ? "text-red-600" : undefined}
          hint={`${fleet.connecting.toLocaleString(localeCode)} ${mt("Conectando").toLowerCase()} · ${fleet.paused.toLocaleString(localeCode)} ${mt("Pausadas").toLowerCase()}`} />
        <Stat icon={<Building2 className="size-3.5" aria-hidden="true" />} label={mt("Empresas com conexão")} value={fleet.companies.toLocaleString(localeCode)} />
        <Stat icon={<MessageSquare className="size-3.5" aria-hidden="true" />} label={mt("Mensagens 24h")} value={fleet.msgs24h.toLocaleString(localeCode)}
          hint={`${fleet.msgs7d.toLocaleString(localeCode)} ${mt("nos últimos 7 dias")}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="rounded-2xl p-5 bg-card space-y-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
            <MessageSquare className="size-4" /> {mt("Tráfego de mensagens (24h)")}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[30px] font-bold leading-none">{fleet.msgs24h.toLocaleString(localeCode)}</span>
            <span className="text-[12px] text-muted-foreground">{mt("mensagens")}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="rounded-lg bg-muted/50 py-2 text-center">
              <div className="flex items-center justify-center gap-1 text-emerald-600">
                <ArrowDownLeft className="size-3.5" /><span className="text-[15px] font-bold">{fleet.msgsIn24h.toLocaleString(localeCode)}</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">{mt("Recebidas 24h")}</div>
            </div>
            <div className="rounded-lg bg-muted/50 py-2 text-center">
              <div className="flex items-center justify-center gap-1 text-sky-600">
                <ArrowUpRight className="size-3.5" /><span className="text-[15px] font-bold">{fleet.msgsOut24h.toLocaleString(localeCode)}</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">{mt("Enviadas 24h")}</div>
            </div>
          </div>
          <div className="flex items-center justify-between border-t pt-2.5 text-[11.5px]">
            <span className="text-muted-foreground">{mt("Últimos 7 dias")}</span>
            <span className="font-semibold">{fleet.msgs7d.toLocaleString(localeCode)}</span>
          </div>
        </Card>

        <Card className="rounded-2xl p-5 bg-card lg:col-span-2 space-y-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
            <TrendingUp className="size-4" aria-hidden="true" /> {mt("Volume por hora (últimas 24h)")}
          </div>
          {fleet.hourly.length === 0 ? (
            <div className="h-28 grid place-items-center text-[12.5px] text-muted-foreground">
              {tr("Sin actividad registrada en las últimas 24h.", "Sem atividade registrada nas últimas 24h.", "No activity recorded in the last 24h.")}
            </div>
          ) : (
            <>
              <div className="flex items-end gap-[3px] h-28" role="img" aria-label={mt("Volume por hora (últimas 24h)")}>
                {fleet.hourly.map((h, i) => (
                  <div key={`${h.hora}-${i}`} className="flex-1 flex flex-col justify-end h-full" title={`${h.hora}h — ${h.total.toLocaleString(localeCode)} ${mt("msg")}`}>
                    <div
                      className="w-full rounded-t-sm bg-primary/70 hover:bg-primary transition-colors"
                      style={{ height: `${Math.max(3, (h.total / maxHour) * 100)}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>{fleet.hourly[0].hora}h</span>
                <span>{mt("pico")} {maxHour.toLocaleString(localeCode)} {mt("msg")}</span>
                <span>{mt("agora")}</span>
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-2xl p-5 bg-card space-y-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
            <AlertTriangle className="size-4" /> {mt("Conexões que precisam de atenção")}
            <Badge variant="outline" className="ml-auto">{fleet.problems.length}</Badge>
          </div>
          <div className="max-h-64 overflow-auto -mx-1 px-1 space-y-1.5">
            {fleet.problems.length === 0 && (
              <div className="text-[12.5px] text-muted-foreground py-6 text-center">{mt("Todas as conexões estão ativas.")}</div>
            )}
            {fleet.problems.map((i) => (
              <div key={i.id} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                <span className="size-2 rounded-full bg-red-500 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium truncate">{i.companyName}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{nomeInstancia(i)}</div>
                </div>
                <div className="text-right shrink-0">
                  <Badge variant="outline" className="text-[10px]">{formatStatus(i.status)}</Badge>
                  {formatDate(i.lastStateAt) && (
                    <div className="text-[10px] text-muted-foreground mt-1">
                      {formatDate(i.lastStateAt)}
                    </div>
                  )}
                </div>
                <Link
                  to="/master/clientes"
                  aria-label={`${mt("Ver clientes")}: ${i.companyName}`}
                  title={`${mt("Ver clientes")}: ${i.companyName}`}
                  className="text-muted-foreground hover:text-foreground shrink-0 p-1 rounded-md hover:bg-muted/60"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </Card>

        <Card className="rounded-2xl p-5 bg-card space-y-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
            <MessageSquare className="size-4" /> {mt("Maiores volumes (24h)")}
          </div>
          <div className="max-h-64 overflow-auto -mx-1 px-1 space-y-1.5">
            {fleet.topInstances.map((i) => (
              <div key={i.id} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium truncate">{i.companyName}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{nomeInstancia(i)}</div>
                </div>
                <span className="text-[14px] font-bold shrink-0">{i.msgs24h.toLocaleString(localeCode)}</span>
              </div>
            ))}
            {fleet.topInstances.length === 0 && (
              <div className="text-[12.5px] text-muted-foreground py-6 text-center">{mt("Sem mensagens nas últimas 24h.")}</div>
            )}
          </div>

          {fleet.idle.length > 0 && (
            <div className="border-t pt-3">
              <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground mb-1.5">
                <MoonStar className="size-3.5" /> {mt("Conectadas sem tráfego em 24h")} ({fleet.idle.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {fleet.idle.map((i) => (
                  <Badge key={i.id} variant="secondary" className="text-[10.5px] font-normal">{i.companyName}</Badge>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        {generatedLabel && (
          <>
            <Clock className="size-3" aria-hidden="true" />
            <span>{mt("Métricas geradas às")} {generatedLabel}</span>
          </>
        )}
        <PauseCircle className="size-3 ml-3" aria-hidden="true" /> {fleet.paused.toLocaleString(localeCode)} {mt("conexão(ões) pausada(s)")}
      </div>
    </div>
  );
}
