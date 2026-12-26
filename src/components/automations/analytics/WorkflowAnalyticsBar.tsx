import { Flame, CheckCircle2, AlertTriangle, Trophy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage, pickText } from "@/lib/i18n/context";

export interface WorkflowAnalyticsSummary {
  totalExecutions: number;
  completionRate: number;
  errorRate: number;
  wonLeads: number;
  capiEventsSent: number;
}

interface Props {
  days: 7 | 30 | 90;
  onChangeDays: (days: 7 | 30 | 90) => void;
  loading: boolean;
  summary: WorkflowAnalyticsSummary | null;
}

export function WorkflowAnalyticsBar({ days, onChangeDays, loading, summary }: Props) {
  const { language } = useLanguage();

  return (
    <div className="rounded-full border border-border bg-background/95 backdrop-blur shadow-md px-4 py-1.5 flex flex-wrap items-center justify-center gap-3 text-xs">
      <div className="flex items-center gap-2">
        <Flame className="size-4 text-orange-500" />
        <span className="font-semibold">
          {pickText(language, "Mapa de calor", "Mapa de calor", "Heatmap")}
        </span>
        <div className="flex items-center gap-1 ml-1">
          {([7, 30, 90] as const).map((d) => (
            <Button
              key={d}
              size="sm"
              variant={days === d ? "default" : "outline"}
              className="h-6 px-2 text-[11px]"
              onClick={() => onChangeDays(d)}
              disabled={loading}
            >
              {d}d
            </Button>
          ))}
        </div>
        {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <strong className="text-foreground">{summary.totalExecutions}</strong>{" "}
            <span className="text-muted-foreground">
              {pickText(language, "ejecuciones", "execuções", "runs")}
            </span>
          </span>
          <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" />
            <strong>{summary.completionRate}%</strong>{" "}
            {pickText(language, "éxito", "sucesso", "success")}
          </span>
          <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="size-3.5" />
            <strong>{summary.errorRate}%</strong>{" "}
            {pickText(language, "errores", "erros", "errors")}
          </span>
          <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
            <Trophy className="size-3.5" />
            <strong>{summary.wonLeads}</strong>{" "}
            {pickText(language, "ganados", "ganhos", "won")}
            {summary.capiEventsSent > 0 && ` · ${summary.capiEventsSent} CAPI`}
          </span>
        </div>
      )}
    </div>
  );
}
