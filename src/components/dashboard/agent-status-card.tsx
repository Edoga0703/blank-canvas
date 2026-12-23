import { Bot } from "lucide-react";
import { AgentAvatar } from "@/components/agente/agent-avatar";
import { useLanguage } from "@/lib/i18n/context";

export function AgentStatusCard({
  status, tempoMedio, taxaQualificacao, numero, agentTraits
}: {
  status: "connected" | "connecting" | "disconnected";
  tempoMedio?: string;
  taxaQualificacao?: string;
  numero?: string | null;
  agentTraits?: any | null;
}) {
  const { tr } = useLanguage();
  const label =
    status === "connected"
      ? tr("Activo", "Ativo", "Active")
      : status === "connecting"
        ? tr("Conectando", "Conectando", "Connecting")
        : tr("Desconectado", "Desconectado", "Disconnected");
  const sub =
    status === "connected"
      ? tr("respondiendo automáticamente", "respondendo automaticamente", "replying automatically")
      : status === "connecting"
        ? tr("preparando conexión", "preparando conexão", "preparing connection")
        : tr("configura la conexión", "configure a conexão", "configure connection");
  const dotColor = status === "connected" ? "#00E676" : status === "connecting" ? "#FFB020" : "#FF5A5A";
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-display text-[15px] font-semibold">{tr("Estado del Agente", "Status do Agente", "Agent Status")}</h3>
      <p className="text-xs text-muted-foreground mb-4">{tr("tiempo real", "tempo real", "real time")}</p>
      <div className="flex items-center gap-3.5 pb-4 border-b border-border" role="status" aria-live="polite">
        <div className="size-13 w-[52px] h-[52px] rounded-2xl overflow-hidden grid place-items-center text-[#00E676] bg-[rgba(37,211,102,.14)] ring-1 ring-border/50">
          {agentTraits ? (
            <AgentAvatar traits={agentTraits} size={52} />
          ) : (
            <Bot className="size-6" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0">
          <div className="font-display font-bold text-base flex items-center gap-2">
            <span className="relative inline-flex" aria-hidden="true">
              <span className="size-2 rounded-full" style={{ background: dotColor }} />
              {status === "connected" && (
                <span className="absolute inset-0 size-2 rounded-full animate-ping" style={{ background: dotColor, opacity: 0.6 }} />
              )}
            </span>
            {label}
          </div>
          <div className="text-xs text-muted-foreground">{sub}</div>
        </div>
      </div>
      <Row label={tr("Tiempo promedio", "Tempo médio", "Average time")} value={tempoMedio ?? "—"} />
      <Row label={tr("Número conectado", "Número conectado", "Connected number")} value={numero || "—"} mono />
      <Row label={tr("Tasa de calificación", "Taxa de qualificação", "Qualification rate")} value={taxaQualificacao ?? "—"} accent />
    </div>
  );
}

function Row({ label, value, accent, mono }: { label: string; value: string; accent?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2.5 text-sm border-t border-border first:border-t-0">
      <span className="text-muted-foreground">{label}</span>
      <b className={`${accent ? "text-[var(--brand-strong)]" : ""} ${mono ? "font-mono text-xs" : ""}`}>{value}</b>
    </div>
  );
}
