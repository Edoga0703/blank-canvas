import { ReactNode } from "react";
import { TrendingUp, TrendingDown, Users, Calendar, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/context";

export function KpiCard({
  title,
  label,
  value,
  subtitle,
  variation,
  icon,
  highlight,
  hero,
}: {
  title?: string;
  label?: string;
  value: string;
  subtitle?: string;
  variation?: number;
  icon: ReactNode;
  highlight?: boolean;
  hero?: boolean;
}) {
  const { t, tr } = useLanguage();
  const isHero = highlight ?? hero;
  const heading = title ?? label ?? "";
  const hasValidVariation = typeof variation === "number" && Number.isFinite(variation);
  const isNegative = hasValidVariation && variation < 0;
  return (
    <div className={`rounded-2xl border border-[color:var(--hairline)] p-6 space-y-4 shadow-sm transition-all duration-200 hover:shadow-md ${isHero ? "bg-gradient-to-br from-indigo-50/50 via-card to-card dark:from-indigo-950/40 dark:via-card dark:to-card ring-1 ring-[var(--brand)]/10" : "bg-card"}`}>
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{heading}</p>
          <p className="text-2xl font-black tracking-tight text-foreground">{value}</p>
        </div>
        <div className={`size-12 rounded-2xl flex items-center justify-center ${isHero ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/20" : "bg-muted text-muted-foreground border border-border"}`}>
          {icon}
        </div>
      </div>
      {(subtitle !== undefined || hasValidVariation) && (
        <div className="flex items-center gap-1.5 pt-2 border-t border-[color:var(--hairline)]">
          {isNegative ? (
            <TrendingDown className="size-3 text-rose-500" />
          ) : (
            <TrendingUp className="size-3 text-emerald-500" />
          )}
          <span className="text-[10px] text-muted-foreground">
            {subtitle ?? `${variation! > 0 ? "+" : ""}${variation!.toFixed(1)}% ${t("sales.vs_previous_period", undefined, tr("vs período anterior", "vs período anterior", "vs previous period"))}`}
          </span>
        </div>
      )}
    </div>
  );
}

export function MetaCard({
  title,
  meta,
  realizado,
  receitaMes,
  perc,
  pct,
  onEdit,
  icon,
  color = "indigo",
}: {
  title?: string;
  meta: number | string;
  realizado?: string;
  receitaMes?: number;
  perc?: number;
  pct?: number;
  onEdit?: () => void;
  icon?: ReactNode;
  color?: "indigo" | "emerald" | "amber";
}) {
  const { t, tr, formatCurrency } = useLanguage();
  const cardTitle = title ?? t("sales.monthly_goal", undefined, tr("Meta mensual", "Meta mensal", "Monthly goal"));
  const fmtMoney = (cents: number) => formatCurrency((cents || 0) / 100);
  const pctVal = Number.isFinite(perc) ? Number(perc) : Number.isFinite(pct) ? Number(pct) : 0;
  const clampedPct = Math.min(Math.max(pctVal, 0), 100);
  const metaLabel = typeof meta === "number" ? fmtMoney(meta) : meta;
  const realizadoLabel = realizado ?? (typeof receitaMes === "number" ? fmtMoney(receitaMes) : formatCurrency(0));
  const editLabel = t("sales.edit_goal", undefined, tr("Editar meta", "Editar meta", "Edit goal"));

  return (
    <div className="rounded-2xl border border-[color:var(--hairline)] bg-card p-6 space-y-6 shadow-sm hover:shadow-md transition-all">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{cardTitle}</p>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-foreground">{pctVal}%</span>
            <span className="text-xs font-bold text-muted-foreground">{t("sales.achieved", undefined, tr("alcanzado", "atingido", "achieved"))}</span>
          </div>
        </div>
        {onEdit ? (
          <Button variant="ghost" size="icon" aria-label={editLabel} title={editLabel} className="size-9 rounded-xl text-[color:var(--brand)] hover:bg-accent cursor-pointer" onClick={onEdit}>
            <Target className="size-5" />
          </Button>
        ) : (
          <div className="size-12 rounded-2xl border flex items-center justify-center text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-100 dark:border-indigo-900/60">
            {icon ?? <Target className="size-6" />}
          </div>
        )}
      </div>
      <div className="space-y-2">
        <div
          role="progressbar"
          aria-valuenow={Math.round(clampedPct)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={cardTitle}
          className="h-2.5 w-full bg-muted rounded-full overflow-hidden p-0.5"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-indigo-500 transition-all duration-500"
            style={{ width: `${clampedPct}%` }}
          />
        </div>
        <div className="flex justify-between items-center text-[10px] font-bold text-muted-foreground">
          <span>{realizadoLabel}</span>
          <span>{t("sales.goal", undefined, tr("Meta", "Meta", "Goal"))}: {metaLabel}</span>
        </div>
      </div>
    </div>
  );
}

export function MetaConfigCard({
  onEdit,
  periodoLabel,
  metricaLabel,
  visibilidadeLabel
}: {
  onEdit?: () => void;
  periodoLabel?: string;
  metricaLabel?: string;
  visibilidadeLabel?: string;
} = {}) {
  const { t, tr, currencySymbol, formatDate } = useLanguage();
  const currentPeriod = periodoLabel || formatDate(new Date(), { month: "long", year: "numeric" });
  const effectiveMetrica = metricaLabel || `${t("sales.revenue", undefined, tr("Ingresos", "Receita", "Revenue"))} (${currencySymbol})`;
  const effectiveVisibilidade = visibilidadeLabel || t("sales.entire_unit", undefined, tr("Toda la unidad", "Toda a unidade", "Entire unit"));

  return (
    <div className="rounded-2xl border border-[color:var(--hairline)] bg-card p-8 space-y-8 shadow-sm">
      <div className="space-y-1">
        <h3 className="font-bold text-lg text-foreground">{t("sales.goal_config", undefined, tr("Configuración de la meta", "Configuração da meta", "Goal settings"))}</h3>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t("sales.goal_config_subtitle", undefined, tr("Ajusta los parámetros de rendimiento", "Ajuste os parâmetros de desempenho", "Adjust performance parameters"))}</p>
      </div>
      
      <div className="space-y-6">
        <div className="flex items-center gap-4 group">
          <div className="size-11 rounded-xl bg-muted border border-border grid place-items-center text-muted-foreground group-hover:text-[color:var(--brand)] group-hover:border-[color:var(--brand)]/20 transition-colors">
            <Calendar className="size-5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider mb-0.5">{t("sales.period", undefined, tr("Período", "Período", "Period"))}</p>
            <p className="text-xs font-bold text-foreground uppercase tracking-wider capitalize">{currentPeriod}</p>
          </div>
        </div>

        <div className="flex items-center gap-4 group">
          <div className="size-11 rounded-xl bg-muted border border-border grid place-items-center text-muted-foreground group-hover:text-[color:var(--brand)] group-hover:border-[color:var(--brand)]/20 transition-colors">
            <Target className="size-5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider mb-0.5">{t("sales.main_metric", undefined, tr("Métrica principal", "Métrica principal", "Primary metric"))}</p>
            <p className="text-xs font-bold text-foreground uppercase tracking-wider">{effectiveMetrica}</p>
          </div>
        </div>

        <div className="flex items-center gap-4 group">
          <div className="size-11 rounded-xl bg-muted border border-border grid place-items-center text-muted-foreground group-hover:text-[color:var(--brand)] group-hover:border-[color:var(--brand)]/20 transition-colors">
            <Users className="size-5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider mb-0.5">{t("sales.visibility", undefined, tr("Visibilidad", "Visibilidade", "Visibility"))}</p>
            <p className="text-xs font-bold text-foreground uppercase tracking-wider">{effectiveVisibilidade}</p>
          </div>
        </div>
      </div>

      <Button
        onClick={onEdit}
        className="w-full rounded-2xl h-12 font-bold text-[10px] uppercase tracking-wider mt-4 cursor-pointer"
      >
        {t("sales.edit_definitions", undefined, tr("Editar definiciones", "Editar definições", "Edit settings"))}
      </Button>
    </div>
  );
}
