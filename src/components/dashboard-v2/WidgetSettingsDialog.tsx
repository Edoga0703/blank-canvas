import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Settings } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import type { ChartKind, WidgetMeta } from "./widgets-registry";

interface Props {
  widget: WidgetMeta;
  chart: ChartKind;
  onChange: (chart: ChartKind) => void;
}

export function WidgetSettingsDialog({ widget, chart, onChange }: Props) {
  const { tr } = useLanguage();
  const labels: Record<ChartKind, string> = {
    kpi: tr("Número (KPI)", "Número (KPI)", "Number (KPI)"),
    area: tr("Área", "Área", "Area"),
    bar: tr("Barras", "Barras", "Bars"),
    pie: tr("Circular", "Pizza", "Pie"),
    progress: tr("Progreso", "Progresso", "Progress"),
    line: tr("Línea", "Linha", "Line"),
    funnel: tr("Embudo", "Funil", "Funnel"),
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="h-7 w-7 rounded-md bg-background/80 border grid place-items-center hover:bg-muted"
          onClick={(e) => e.stopPropagation()}
          aria-label={tr("Configurar widget", "Configurar widget", "Configure widget")}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-2" onClick={(e) => e.stopPropagation()}>
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground px-2 pb-1">
          {tr("Tipo", "Tipo", "Type")}
        </div>
        <div className="space-y-0.5">
          {widget.supportedCharts.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={chart === c}
              onClick={() => onChange(c)}
              className={`w-full text-left text-sm px-2 py-1.5 rounded-md ${
                chart === c ? "bg-primary text-primary-foreground" : "hover:bg-muted"
              }`}
            >
              {labels[c]}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
