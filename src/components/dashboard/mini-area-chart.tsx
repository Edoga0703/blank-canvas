import { useId, useMemo } from "react";
import { useLanguage } from "@/lib/i18n/context";

export interface AreaPoint { label: string; a: number; b?: number }

export function MiniAreaChart({
  data, height = 180, labelA, labelB,
}: { data: AreaPoint[]; height?: number; labelA?: string; labelB?: string }) {
  const { tr, formatNumber } = useLanguage();
  const id = useId();
  const resolvedLabelA = labelA ?? tr("recibidas", "recebidas", "received");
  const resolvedLabelB = labelB ?? tr("respondidas por la IA", "respondidas pela IA", "replied by AI");
  const w = 560;
  const h = height;
  const pad = { t: 10, r: 8, b: 18, l: 8 };
  const inner = { w: w - pad.l - pad.r, h: h - pad.t - pad.b };

  const { ptsA, ptsB, areaA, max, hasData } = useMemo(() => {
    const safeVal = (v: unknown) => {
      const num = Number(v);
      return Number.isFinite(num) && num > 0 ? num : 0;
    };
    if (!data.length) {
      return { ptsA: "", ptsB: "", areaA: "", max: 0, hasData: false };
    }
    const n = Math.max(data.length, 2);
    const maxVal = Math.max(1, ...data.map((d) => Math.max(safeVal(d.a), safeVal(d.b))));
    const x = (i: number) => pad.l + (inner.w * i) / (n - 1);
    const y = (v: number) => pad.t + inner.h - (safeVal(v) / maxVal) * inner.h;
    const ptsA = data.map((d, i) => `${x(i)},${y(d.a)}`).join(" ");
    const ptsB = data.some((d) => d.b !== undefined)
      ? data.map((d, i) => `${x(i)},${y(d.b ?? 0)}`).join(" ")
      : "";
    const lastX = data.length === 1 ? pad.l : x(data.length - 1);
    const areaA = `${pad.l},${pad.t + inner.h} ${ptsA} ${lastX},${pad.t + inner.h}`;
    return { ptsA, ptsB, areaA, max: maxVal, hasData: true };
  }, [data, inner.h, inner.w, pad.l, pad.t]);

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height={h}
        preserveAspectRatio="none"
        role="img"
        aria-label={tr(
          `Gráfico de actividad: ${resolvedLabelA}, pico ${formatNumber(max)}`,
          `Gráfico de atividade: ${resolvedLabelA}, pico ${formatNumber(max)}`,
          `Activity chart: ${resolvedLabelA}, peak ${formatNumber(max)}`,
        )}
      >
        <defs>
          <linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#25D366" stopOpacity=".35" />
            <stop offset="1" stopColor="#25D366" stopOpacity="0" />
          </linearGradient>
        </defs>
        {hasData && <polygon points={areaA} fill={`url(#g-${id})`} />}
        {hasData && <polyline points={ptsA} fill="none" stroke="#25D366" strokeWidth="2.5" />}
        {hasData && ptsB && (
          <polyline points={ptsB} fill="none" stroke="#22D3EE" strokeWidth="2" strokeDasharray="4 4" />
        )}
      </svg>
      <div className="flex items-center gap-4 text-[11px] text-muted-foreground mt-1 px-1">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#25D366]" aria-hidden="true" /> {resolvedLabelA}</span>
        {ptsB && <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#22D3EE]" aria-hidden="true" /> {resolvedLabelB}</span>}
        <span className="ml-auto opacity-60">{tr("pico", "pico", "peak")} {formatNumber(max)}</span>
      </div>
    </div>
  );
}
