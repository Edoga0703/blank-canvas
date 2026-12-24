import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, BellOff, RefreshCw, AlertTriangle, Info } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UseMasterAlerts } from "@/hooks/use-master-alerts";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

function timeAgo(iso: string) {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}min`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function MasterAlertsBell({ state, onDark = true }: { state: UseMasterAlerts; onDark?: boolean }) {
  const { mt } = useMasterT();
  const { tr } = useLanguage();
  const { alerts, unseen, urgentCount, muted, toggleMute, markAllSeen, refresh } = state;
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasUrgent = urgentCount > 0;
  const badge = unseen.length;
  const bellLabel = badge > 0
    ? `${mt("Alertas do sistema")} (${badge} ${tr("sin leer", "não lidas", "unread")})`
    : mt("Alertas do sistema");
  const muteLabel = muted ? mt("Ativar sons") : mt("Silenciar sons");

  async function handleRefresh(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refresh();
    } catch {
      /* handled by alert hook */
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={(v) => { setOpen(v); if (v) markAllSeen(); }}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={bellLabel}
          aria-label={bellLabel}
          className={`relative size-9 grid place-items-center rounded-lg transition-colors ${
            onDark ? "text-white/85 hover:text-white hover:bg-white/10" : "text-foreground hover:bg-muted"
          }`}
        >
          <Bell className={`size-[18px] ${hasUrgent ? "animate-pulse" : ""}`} aria-hidden="true" />
          {badge > 0 && (
            <span
              aria-hidden="true"
              className={`absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 grid place-items-center rounded-full text-[10px] font-bold leading-none text-white ${
                hasUrgent ? "bg-red-500" : "bg-emerald-500"
              }`}
            >
              {badge > 9 ? "9+" : badge}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[340px] p-0">
        <div className="flex items-center justify-between px-3 py-2.5 border-b border-[color:var(--hairline)]">
          <div className="text-[13px] font-semibold">
            {mt("Alertas")}
            {hasUrgent && (
              <span className="ml-2 text-[11px] font-bold text-red-600 dark:text-red-400">{urgentCount} {mt("urgente(s)")}</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              title={mt("Atualizar")}
              aria-label={mt("Atualizar")}
              className="size-7 grid place-items-center rounded-md hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); toggleMute(); }}
              title={muteLabel}
              aria-label={muteLabel}
              aria-pressed={muted}
              className="size-7 grid place-items-center rounded-md hover:bg-muted"
            >
              {muted ? <BellOff className="size-3.5 text-muted-foreground" aria-hidden="true" /> : <Bell className="size-3.5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="px-3 py-8 text-center text-sm text-muted-foreground">{mt("Tudo estável por aqui")}</div>
        ) : (
          <div className="max-h-[420px] overflow-auto">
            {alerts.map((a) => {
              const urgent = a.level === "urgent";
              const rel = timeAgo(a.at);
              return (
                <Link
                  key={a.id}
                  to={a.href}
                  onClick={() => setOpen(false)}
                  className="flex items-start gap-2.5 px-3 py-2.5 hover:bg-accent/50 border-b border-[color:var(--hairline)] last:border-0"
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 size-6 shrink-0 grid place-items-center rounded-md ${
                      urgent ? "bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400" : "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {urgent ? <AlertTriangle className="size-3.5" /> : <Info className="size-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[12.5px] font-semibold truncate ${urgent ? "text-red-700 dark:text-red-300" : ""}`}>{a.title}</span>
                      {rel && <span className="text-[10.5px] text-muted-foreground shrink-0">{rel}</span>}
                    </div>
                    <p className="text-[11.5px] text-muted-foreground line-clamp-2">{a.description}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
