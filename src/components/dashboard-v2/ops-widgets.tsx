import type React from "react";
import type { LucideIcon } from "lucide-react";
import {
  Inbox, Timer, Clock, Users, Building2, UserX, Shuffle, AlarmClock,
  CalendarClock, PauseCircle, Layers, Activity, Hourglass, FileClock,
  Landmark, CheckCircle2, RotateCcw, Smile, UserMinus, ListChecks,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
  Cell, Pie, PieChart,
} from "recharts";
import { useLanguage } from "@/lib/i18n/context";
import { useOpsMetrics } from "./ops-data";
import type { OpsCard } from "@/lib/dashboard-ops.functions";
import type { Range } from "./widget-data";
import type { WidgetMeta } from "./widgets-registry";

type TrFn = (es: string, pt: string, en: string) => string;

/* ---------- blocos visuais ---------- */

function Shell({ title, Icon, children, footer }: { title: string; Icon: LucideIcon; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
     <div className="h-full flex flex-col p-3.5 sm:p-5 bg-card border border-border rounded-2xl min-h-0 shadow-sm">
      <div className="flex items-start justify-between gap-1.5 mb-1">
         <div className="text-[11px] uppercase text-foreground/75 font-bold leading-tight break-words min-w-0 flex-1">
          {title}
        </div>
        <Icon className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0 mt-0.5" />
      </div>
      <div className="flex-1 min-h-0 flex flex-col justify-center">{children}</div>
      {footer ? <div className="text-[11px] text-muted-foreground mt-2 truncate">{footer}</div> : null}
    </div>
  );
}

function Num({ value, tone = "primary" }: { value: string; tone?: "primary" | "amber" | "emerald" | "red" }) {
  const cls = {
    primary: "text-primary",
    amber: "text-amber-500 dark:text-amber-400",
    emerald: "text-emerald-500 dark:text-emerald-400",
    red: "text-red-500 dark:text-red-400",
  }[tone];
  return (
    <div className={`font-bold leading-none tracking-tight ${cls}`} style={{ fontSize: "clamp(1.3rem, 2.6vw, 2.375rem)" }}>
      {value}
    </div>
  );
}

function Empty({ text }: { text?: string }) {
  const { tr } = useLanguage();
  return (
    <div className="py-6 text-center text-xs text-muted-foreground">
      {text ?? tr("Sin datos en el período.", "Sem dados no período.", "No data in this period.")}
    </div>
  );
}

function BarList({ data, suffix = "" }: { data: { name: string; value: number }[]; suffix?: string }) {
  if (!data.length) return <Empty />;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-1.5 overflow-auto pr-1 custom-scrollbar max-h-full">
      {data.map((d) => (
        <div key={d.name} className="space-y-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate">{d.name}</span>
            <span className="font-semibold tabular-nums shrink-0">{d.value}{suffix}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const DEPARTMENT_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-5)",
  "var(--chart-3)",
  "var(--chart-4)",
];

function DepartmentRadial({ data }: { data: { name: string; value: number }[] }) {
  const { tr } = useLanguage();
  const shown = data.filter((item) => item.value > 0);
  const total = shown.reduce((sum, item) => sum + item.value, 0);
  if (!total) {
    return (
      <Empty
        text={tr(
          "Ninguna atención abierta por departamento.",
          "Nenhum atendimento aberto por departamento.",
          "No open conversations by department.",
        )}
      />
    );
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(150px,0.9fr)_minmax(180px,1.1fr)] items-center gap-4 max-sm:grid-cols-1 max-sm:gap-2">
      <div className="relative min-h-0 h-full max-h-[230px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={shown}
              dataKey="value"
              nameKey="name"
              innerRadius="63%"
              outerRadius="88%"
              paddingAngle={3}
              cornerRadius={7}
              stroke="var(--card)"
              strokeWidth={3}
            >
              {shown.map((item, index) => (
                <Cell
                  key={item.name}
                  fill={item.name === "Sem setor" ? "var(--muted-foreground)" : DEPARTMENT_COLORS[index % DEPARTMENT_COLORS.length]}
                />
              ))}
            </Pie>
            <Tooltip
              formatter={(value) => [
                `${Number(value)} ${tr("atenciones", "atendimentos", "conversations")}`,
                tr("Volumen", "Volume", "Volume"),
              ]}
              contentStyle={{
                background: "var(--popover)",
                color: "var(--popover-foreground)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <strong className="text-3xl font-bold leading-none tabular-nums text-foreground">{total}</strong>
          <span className="mt-1 text-[10px] uppercase text-muted-foreground">
            {tr("abiertas", "em aberto", "open")}
          </span>
        </div>
      </div>

      <div className="min-h-0 space-y-2 overflow-auto pr-1 custom-scrollbar">
        {shown.map((item, index) => {
          const percentage = Math.round((item.value / total) * 100);
          const color = item.name === "Sem setor" ? "var(--muted-foreground)" : DEPARTMENT_COLORS[index % DEPARTMENT_COLORS.length];
          const displayName = item.name === "Sem setor" ? tr("Sin departamento", "Sem setor", "No department") : item.name;
          return (
            <div key={item.name} className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{displayName}</span>
                <strong className="text-sm tabular-nums">{item.value}</strong>
                <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground">{percentage}%</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${percentage}%`, backgroundColor: color }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CardList({ items, emptyText }: { items: OpsCard[]; emptyText?: string }) {
  const { tr } = useLanguage();
  if (!items.length) return <Empty text={emptyText ?? tr("Nada por aquí. 🎉", "Nada por aqui. 🎉", "All clear here. 🎉")} />;
  return (
    <div className="divide-y divide-[color:var(--hairline)] overflow-auto pr-1 custom-scrollbar max-h-full">
      {items.map((c) => (
        <a key={c.id} href={`/app/conversas?numero=${encodeURIComponent(c.numero)}`} className="flex items-center gap-2 py-1.5 hover:bg-muted/50 rounded-md px-1 transition-colors">
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium truncate">{c.nome}</div>
            <div className="text-[10px] text-muted-foreground truncate">
              {c.etapa}{c.setor ? ` · ${c.setor}` : ""}
              {c.responsavel ? ` · ${c.responsavel}` : ` · ${tr("sin responsable", "sem responsável", "unassigned")}`}
            </div>
          </div>
          <div className={`text-[11px] font-semibold tabular-nums shrink-0 ${c.atrasado ? "text-red-500" : "text-muted-foreground"}`}>
            {c.horas < 48 ? `${c.horas}h` : `${Math.round(c.horas / 24)}d`}
          </div>
        </a>
      ))}
    </div>
  );
}

function fmtDur(min: number) {
  if (!min) return "—";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}min` : `${h}h`;
}

/* ---------- widgets ---------- */

function W({ range, children }: { range: Range; children: (m: ReturnType<typeof useOpsMetrics>, tr: TrFn) => React.ReactElement }) {
  const { tr } = useLanguage();
  const m = useOpsMetrics(range);
  return children(m, tr);
}

function make(
  id: string,
  title: string,
  description: string,
  icon: LucideIcon,
  defaultChart: WidgetMeta["defaultChart"],
  render: (m: ReturnType<typeof useOpsMetrics>, range: Range, tr: TrFn) => React.ReactElement,
): WidgetMeta {
  return {
    id,
    title,
    description,
    category: "Atendimento & Operação",
    icon,
    defaultChart,
    supportedCharts: [defaultChart],
    render: ({ range }) => <W range={range}>{(m, tr) => render(m, range, tr)}</W>,
  };
}

export const OPS_WIDGETS: WidgetMeta[] = [
  /* ----- Fila e triagem ----- */
  make("ops_fila_triagem", "Fila de triagem", "Demandas na entrada sem setor ou responsável.", Inbox, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Cola de triaje", "Fila de triagem", "Triage queue")}
      Icon={Inbox}
      footer={
        data.filaTriagem
          ? tr(
              `Más antigua: ${data.filaTriagemMaisAntigaHoras}h esperando`,
              `Mais antiga: ${data.filaTriagemMaisAntigaHoras}h esperando`,
              `Oldest: ${data.filaTriagemMaisAntigaHoras}h waiting`,
            )
          : tr("Cola vacía", "Fila vazia", "Queue empty")
      }
    >
      <Num value={String(data.filaTriagem)} tone={data.filaTriagem > 0 ? "amber" : "emerald"} />
    </Shell>
  )),
  make("ops_fila_lista", "Fila de triagem (lista)", "Demandas aguardando encaminhamento, da mais antiga.", Inbox, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Esperando triaje", "Aguardando triagem", "Awaiting triage")} Icon={Inbox}>
      <CardList items={data.filaLista} />
    </Shell>
  )),
  make("ops_tempo_triagem", "Tempo médio de triagem", "Da entrada até o encaminhamento ao setor.", Timer, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Tiempo medio de triaje", "Tempo médio de triagem", "Avg triage time")}
      Icon={Timer}
      footer={tr("desde la entrada hasta la asignación", "da entrada ao encaminhamento", "from intake to routing")}
    >
      <Num value={fmtDur(data.tempoTriagemMin)} />
    </Shell>
  )),
  make("ops_pico_entrada", "Pico de entrada", "Volume de novas demandas por hora do dia.", Activity, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Entradas por hora", "Entradas por hora", "Hourly intake")} Icon={Activity}>
      {data.entradaPorHora.length === 0 ? <Empty /> : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.entradaPorHora} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
            <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={2} />
            <YAxis tick={{ fontSize: 9 }} allowDecimals={false} />
            <Tooltip formatter={(v: any) => [v, tr("Entradas", "Entradas", "Intake")]} />
            <Bar dataKey="value" name={tr("Entradas", "Entradas", "Intake")} fill="#0b22fe" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Shell>
  )),
  make("ops_entrada_dia", "Entradas por dia da semana", "Distribuição das demandas ao longo da semana.", CalendarClock, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Entradas por día de la semana", "Entradas por dia da semana", "Intake by weekday")} Icon={CalendarClock}>
      <BarList data={data.entradaPorDiaSemana} />
    </Shell>
  )),
  make("ops_primeira_resposta", "Primeira resposta humana", "Tempo médio até um atendente responder.", Clock, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Primera respuesta", "Primeira resposta", "First response")}
      Icon={Clock}
      footer={tr("promedio del período (sin contar la IA)", "média do período (sem contar a IA)", "period average (excluding AI)")}
    >
      <Num value={fmtDur(data.primeiraRespostaMin)} />
    </Shell>
  )),

  /* ----- Carga e prazos ----- */
  make("ops_por_setor", "Demandas por setor", "Demandas abertas em cada setor.", Building2, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Casos abiertos por departamento", "Demandas abertas por setor", "Open cases by department")} Icon={Building2}>
      <BarList data={data.porSetor} />
    </Shell>
  )),
  make("ops_atendimentos_departamento", "Atendimentos por departamento", "Atendimentos ativos (movimentação nas últimas 48h) por departamento.", Building2, "pie", ({ data }, _r, tr) => (
    <Shell
      title={tr("Atenciones activas por departamento", "Atendimentos ativos por departamento", "Active conversations by department")}
      Icon={Building2}
      footer={
        data.ativosPorSetor.length
          ? tr(
              `Mayor volumen: ${data.ativosPorSetor[0]?.name} · últimas 48h`,
              `Maior volume: ${data.ativosPorSetor[0]?.name} · últimas 48h`,
              `Top volume: ${data.ativosPorSetor[0]?.name} · last 48h`,
            )
          : tr("sin atenciones activas en las últimas 48h", "sem atendimentos ativos nas últimas 48h", "no active conversations in the last 48h")
      }
    >
      <DepartmentRadial data={data.ativosPorSetor} />
    </Shell>
  )),
  make("ops_carga_atendente", "Carga por atendente", "Demandas em aberto por pessoa.", Users, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Carga por agente", "Carga por atendente", "Load by agent")} Icon={Users}>
      <BarList data={data.porAtendente} />
    </Shell>
  )),
  make("ops_sem_responsavel_setor", "Sem responsável por setor", "Demandas sem atendente definido, por setor.", UserX, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Sin responsable por departamento", "Sem responsável por setor", "Unassigned by department")} Icon={UserX}>
      <BarList data={data.semResponsavelPorSetor} />
    </Shell>
  )),
  make("ops_reencaminhamentos", "Reencaminhamentos", "Demandas que trocaram de setor no período.", Shuffle, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Transferencias", "Reencaminhamentos", "Transfers")}
      Icon={Shuffle}
      footer={tr("cambios de departamento en el período", "trocas de setor no período", "department transfers in this period")}
    >
      <Num value={String(data.reencaminhamentos)} tone="amber" />
    </Shell>
  )),
  make("ops_prazo", "No prazo x atrasadas", "Situação das demandas em relação ao prazo da etapa.", AlarmClock, "bar", ({ data }, _r, tr) => (
    <Shell
      title={tr("A tiempo vs. atrasadas", "No prazo x atrasadas", "On time vs. overdue")}
      Icon={AlarmClock}
      footer={
        data.semPrazo
          ? tr(`${data.semPrazo} sin plazo configurado`, `${data.semPrazo} sem prazo configurado`, `${data.semPrazo} with no SLA set`)
          : undefined
      }
    >
      {data.noPrazo + data.atrasadas === 0 ? (
        <Empty text={tr("Ninguna etapa con plazo configurado.", "Nenhuma etapa com prazo configurado.", "No stage has an SLA configured.")} />
      ) : (
        <BarList
          data={[
            { name: tr("A tiempo", "No prazo", "On time"), value: data.noPrazo },
            { name: tr("Atrasadas", "Atrasadas", "Overdue"), value: data.atrasadas },
          ]}
        />
      )}
    </Shell>
  )),
  make("ops_vence_24h", "Vencendo em 24h", "Demandas que vencem hoje ou nas próximas 24 horas.", Hourglass, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Vencen en 24h", "Vencendo em 24h", "Due within 24h")}
      Icon={Hourglass}
      footer={tr(`${data.venceHoje} vencen hoy`, `${data.venceHoje} vencem hoje`, `${data.venceHoje} due today`)}
    >
      <Num value={String(data.vence24h)} tone={data.vence24h > 0 ? "amber" : "emerald"} />
    </Shell>
  )),
  make("ops_paradas", "Paradas há 3+ dias", "Demandas sem movimentação.", PauseCircle, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Sin movimiento", "Sem movimentação", "Stale (3+ days)")} Icon={PauseCircle}>
      <CardList items={data.paradas} emptyText={tr("Todo en movimiento. 🎉", "Tudo em movimento. 🎉", "Everything is moving. 🎉")} />
    </Shell>
  )),
  make("ops_envelhecimento", "Envelhecimento do backlog", "Demandas abertas por faixa de idade.", Layers, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Antigüedad del backlog", "Envelhecimento do backlog", "Backlog aging")} Icon={Layers}>
      <BarList data={data.envelhecimento} />
    </Shell>
  )),

  /* ----- Fluxo e gargalos ----- */
  make("ops_entradas_concluidas", "Entradas x concluídas", "O backlog está crescendo ou diminuindo?", Activity, "line", ({ data }, _r, tr) => (
    <Shell
      title={tr("Entradas vs. completadas", "Entradas x concluídas", "Incoming vs. completed")}
      Icon={Activity}
      footer={tr(
        `${data.entradasTotal} entraron · ${data.concluidasTotal} completadas`,
        `${data.entradasTotal} entraram · ${data.concluidasTotal} concluídas`,
        `${data.entradasTotal} incoming · ${data.concluidasTotal} completed`,
      )}
    >
      {data.entradasSerie.length === 0 ? <Empty /> : (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.entradasSerie} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
            <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v: string) => v.slice(8)} />
            <YAxis tick={{ fontSize: 9 }} allowDecimals={false} />
            <Tooltip />
            <Line type="monotone" dataKey="entradas" stroke="#0b22fe" strokeWidth={2} dot={false} name={tr("Entradas", "Entradas", "Incoming")} />
            <Line type="monotone" dataKey="concluidas" stroke="#10b981" strokeWidth={2} dot={false} name={tr("Completadas", "Concluídas", "Completed")} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Shell>
  )),
  make("ops_tempo_etapa", "Tempo médio por etapa", "Onde as demandas ficam mais tempo paradas.", Hourglass, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Tiempo medio por etapa (h)", "Tempo médio por etapa (h)", "Avg time per stage (h)")} Icon={Hourglass}>
      <BarList data={data.tempoPorEtapa} suffix="h" />
    </Shell>
  )),
  make("ops_aguardando_cliente", "Aguardando cliente/documentos", "Demandas paradas esperando o cliente.", FileClock, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Esperando cliente / documentos", "Aguardando cliente / documentos", "Waiting on customer / docs")} Icon={FileClock}>
      <CardList items={data.aguardandoCliente} />
    </Shell>
  )),
  make("ops_aguardando_orgao", "Aguardando órgão", "Protocolos em exigência ou aguardando retorno do órgão.", Landmark, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Esperando organismo", "Aguardando órgão", "Waiting on agency")} Icon={Landmark}>
      <CardList items={data.aguardandoOrgao} />
    </Shell>
  )),

  /* ----- Produtividade e qualidade ----- */
  make("ops_concluidas_atendente", "Concluídas por atendente", "Produtividade individual no período.", CheckCircle2, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Completadas por agente", "Concluídas por atendente", "Completed by agent")} Icon={CheckCircle2}>
      <BarList data={data.concluidasPorAtendente} />
    </Shell>
  )),
  make("ops_concluidas_setor", "Concluídas por setor", "Entregas de cada setor no período.", CheckCircle2, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Completadas por departamento", "Concluídas por setor", "Completed by department")} Icon={CheckCircle2}>
      <BarList data={data.concluidasPorSetor} />
    </Shell>
  )),
  make("ops_retrabalho", "Retrabalho", "Demandas que voltaram para uma etapa anterior.", RotateCcw, "kpi", ({ data }, _r, tr) => (
    <Shell
      title={tr("Retrabajo", "Retrabalho", "Rework")}
      Icon={RotateCcw}
      footer={tr("retrocesos de etapa en el período", "voltas de etapa no período", "stage regressions in this period")}
    >
      <Num value={String(data.retrabalho)} tone={data.retrabalho > 0 ? "amber" : "emerald"} />
    </Shell>
  )),
  make("ops_csat_setor", "CSAT por setor", "Nota média de satisfação em cada setor.", Smile, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("CSAT por departamento", "CSAT por setor", "CSAT by department")} Icon={Smile}>
      <BarList data={data.csatPorSetor.map((c) => ({ name: `${c.name} (${c.respostas})`, value: c.value }))} />
    </Shell>
  )),
  make("ops_csat_atendente", "CSAT por atendente", "Nota média de satisfação por pessoa.", Smile, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("CSAT por agente", "CSAT por atendente", "CSAT by agent")} Icon={Smile}>
      <BarList data={data.csatPorAtendente.map((c) => ({ name: `${c.name} (${c.respostas})`, value: c.value }))} />
    </Shell>
  )),
  make("ops_clientes_sem_demanda", "Clientes sem demanda no mês", "Clientes sem nenhuma movimentação neste mês.", UserMinus, "bar", ({ data }, _r, tr) => (
    <Shell title={tr("Clientes sin actividad en el mes", "Clientes sem demanda no mês", "Customers with no activity this month")} Icon={UserMinus}>
      <CardList items={data.clientesSemDemanda} emptyText={tr("Todos con movimiento.", "Todos com movimentação.", "All customers active.")} />
    </Shell>
  )),
  make("ops_rotinas_mes", "Rotinas do mês", "Demandas concluídas x abertas no mês corrente.", ListChecks, "progress", ({ data }, _r, tr) => {
    const pct = data.rotinasMes.total ? Math.round((data.rotinasMes.feitas / data.rotinasMes.total) * 100) : 0;
    return (
      <Shell
        title={tr("Rutinas del mes", "Rotinas do mês", "Monthly routines")}
        Icon={ListChecks}
        footer={tr(
          `${data.rotinasMes.feitas} de ${data.rotinasMes.total} completadas`,
          `${data.rotinasMes.feitas} de ${data.rotinasMes.total} concluídas`,
          `${data.rotinasMes.feitas} of ${data.rotinasMes.total} completed`,
        )}
      >
        <div className="space-y-2">
          <Num value={`${pct}%`} tone={pct >= 80 ? "emerald" : pct >= 50 ? "amber" : "red"} />
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </Shell>
    );
  }),
];
