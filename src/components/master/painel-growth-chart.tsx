import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

export function PainelGrowthChart({
  series,
  novosLabel,
  ativosLabel,
  brandBlue,
  green,
}: {
  series: any[];
  novosLabel: string;
  ativosLabel: string;
  brandBlue: string;
  green: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={series} barCategoryGap="30%" barGap={6}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,.08)" vertical={false} />
        <XAxis dataKey="mes" fontSize={11} stroke="#94a3b8" tickLine={false} axisLine={false} />
        <YAxis fontSize={11} allowDecimals={false} stroke="#94a3b8" tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ fill: "rgba(96,165,250,.08)" }}
          contentStyle={{ background: "var(--popover)", color: "var(--popover-foreground)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12 }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
        <Bar dataKey="novos" name={novosLabel} fill={brandBlue} radius={[6, 6, 0, 0]} maxBarSize={36} />
        <Bar dataKey="ativos" name={ativosLabel} fill={green} radius={[6, 6, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}
