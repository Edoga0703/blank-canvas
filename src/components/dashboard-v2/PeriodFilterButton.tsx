import { useMemo, useState } from "react";
import { CalendarDays, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { DateRange } from "react-day-picker";
import type { Range } from "./widget-data";
import { useLanguage } from "@/lib/i18n/context";

const PRESETS: { key: Range; label: string }[] = [
  { key: "today", label: "Hoje" },
  { key: "7d", label: "Semana" },
  { key: "30d", label: "Mês" },
  { key: "90d", label: "90 dias" },
];

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmt(d?: string) {
  if (!d) return "";
  const parts = d.split("-");
  if (parts.length !== 3) return d;
  const [y, m, day] = parts;
  return `${day}/${m}/${y.slice(2)}`;
}

function parseIsoLocal(d?: string): Date | undefined {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
  const [y, m, day] = d.split("-").map(Number);
  const dt = new Date(y, m - 1, day);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
}

export function PeriodFilterButton({
  value,
  onChange,
}: {
  value: Range;
  onChange: (r: Range) => void;
}) {
  const { t, tr } = useLanguage();
  const PRESET_MAP: Record<Range, string> = {
    today: t("dashboard.today", undefined, tr("Hoy", "Hoje", "Today")),
    "7d": t("dashboard.week", undefined, tr("Últimos 7 días", "Últimos 7 dias", "Last 7 days")),
    "30d": tr("Últimos 30 días", "Últimos 30 dias", "Last 30 days"),
    "90d": t("dashboard.days_90", undefined, tr("Últimos 90 días", "Últimos 90 dias", "Last 90 days")),
  };
  const [open, setOpen] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();

  const label = useMemo(() => {
    if (PRESET_MAP[value]) return PRESET_MAP[value];
    if (typeof value === "string" && value.startsWith("custom:")) {
      const [, f, to] = value.split(":");
      if (f && to) return `${fmt(f)} – ${fmt(to)}`;
    }
    return t("dashboard.period", undefined, tr("Período", "Período", "Period"));
  }, [value, t, tr]);

  const isCustom = typeof value === "string" && value.startsWith("custom:");

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setShowCalendar(false);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={tr("Filtrar por período", "Filtrar por período", "Filter by period")}
          className="tt-exempt rounded-full h-9 px-3.5 shadow-sm gap-2 text-[12.5px] font-medium"
        >
          <CalendarDays className="h-4 w-4 text-primary" />
          <span className="truncate max-w-[150px]">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        {!showCalendar ? (
          <div className="flex w-52 flex-col gap-0.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={value === p.key}
                onClick={() => {
                  onChange(p.key);
                  setOpen(false);
                }}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors hover:bg-muted ${
                  value === p.key ? "text-primary font-medium" : "text-foreground"
                }`}
              >
                {PRESET_MAP[p.key] || p.label}
                {value === p.key && <Check className="h-4 w-4" />}
              </button>
            ))}
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              aria-pressed={isCustom}
              onClick={() => {
                if (isCustom && typeof value === "string") {
                  const [, f, to] = value.split(":");
                  const fromDt = parseIsoLocal(f);
                  const toDt = parseIsoLocal(to);
                  if (fromDt) setDraft({ from: fromDt, to: toDt ?? fromDt });
                }
                setShowCalendar(true);
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors hover:bg-muted ${
                isCustom ? "text-primary font-medium" : "text-foreground"
              }`}
            >
              {tr("Personalizado…", "Personalizado…", "Custom…")}
              {isCustom && <Check className="h-4 w-4" />}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Calendar
              mode="range"
              numberOfMonths={1}
              selected={draft}
              onSelect={setDraft}
              disabled={{ after: new Date() }}
            />
            <div className="flex items-center justify-between gap-2 border-t pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCalendar(false)}>
                {tr("Volver", "Voltar", "Back")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!draft?.from}
                onClick={() => {
                  if (!draft?.from) return;
                  const a = iso(draft.from);
                  const b = iso(draft.to ?? draft.from);
                  const [from, to] = a <= b ? [a, b] : [b, a];
                  onChange(`custom:${from}:${to}`);
                  setOpen(false);
                  setShowCalendar(false);
                }}
              >
                {tr("Aplicar", "Aplicar", "Apply")}
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
