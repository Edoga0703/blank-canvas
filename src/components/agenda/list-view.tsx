import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import {
  ArrowUpDown, CalendarDays, Download, MoreVertical, Search, X, CalendarX2, FileText, FileSpreadsheet, Check,
} from "lucide-react";

// export-pdf se carga bajo demanda en exportarPdf() para evitar jspdf en el bundle inicial
import {
  STATUS_COMPROMISSO, StatusBadge, fmtData, fmtHora, iniciais,
  type Item, type Profissional, type Servico,
} from "./shared";

export type Filtros = {
  busca: string;
  responsavel: string;
  servico: string;
  status: string;
  canal: string;
  periodo: string;
  de?: string;
  ate?: string;
};

export const filtrosVazios: Filtros = {
  busca: "", responsavel: "todos", servico: "todos", status: "todos", canal: "todos", periodo: "todos",
  de: "", ate: "",
};

type Props = {
  itens: Item[];
  profissionais: Profissional[];
  servicos: Servico[];
  filtros: Filtros;
  setFiltros: (f: Filtros) => void;
  podeEditar: boolean;
  onAbrir: (i: Item) => void;
  onEditar: (i: Item) => void;
  onStatus: (i: Item, status: string) => void;
  onExcluir?: (i: Item) => void;
  onMassa: (ids: string[], acao: "cancelar" | "excluir" | "responsavel" | "reagendar", extra?: any) => void;
  onCriar: () => void;
};

const POR_PAGINA = 20;

function csvCell(v: unknown): string {
  const raw = String(v ?? "").replace(/[\r\n]+/g, " ").trim();
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ListView({
  itens, profissionais, servicos, filtros, setFiltros, podeEditar,
  onAbrir, onEditar, onStatus, onExcluir, onMassa, onCriar,
}: Props) {
  const { t, tr, language, localeCode } = useLanguage();
  const [ordem, setOrdem] = useState<{ campo: "data" | "contato" | "status"; asc: boolean }>({ campo: "data", asc: true });
  const [pagina, setPagina] = useState(1);
  const [selecao, setSelecao] = useState<string[]>([]);
  const [popPeriodo, setPopPeriodo] = useState(false);
  const [mostrarDatas, setMostrarDatas] = useState(false);
  const [tempDe, setTempDe] = useState("");
  const [tempAte, setTempAte] = useState("");

  const rotulosPeriodo: Record<string, string> = {
    todos: t("schedules.all_periods", undefined, tr("Todo el período", "Todo o período", "All periods")),
    hoje: tr("Hoy", "Hoje", "Today"),
    semana: tr("Próximos 7 días", "Próximos 7 dias", "Next 7 days"),
    mes: tr("Este mes", "Este mês", "This month"),
    passado: tr("Pasados", "Passados", "Past"),
  };

  const brlData = (s?: string) => (s ? s.split("-").reverse().join("/") : "");
  const labelPeriodo =
    filtros.periodo === "personalizado"
      ? filtros.de && filtros.ate
        ? `${brlData(filtros.de)} – ${brlData(filtros.ate)}`
        : tr("Personalizado…", "Personalizado…", "Custom…")
      : rotulosPeriodo[filtros.periodo] || tr("Período", "Período", "Period");
  const escolherPeriodo = (v: string) => {
    setFiltros({ ...filtros, periodo: v, ...(v === "personalizado" ? {} : { de: "", ate: "" }) });
    setPagina(1);
    setPopPeriodo(false);
  };
  const aplicarPersonalizado = () => {
    if (!tempDe || !tempAte) return;
    setFiltros({ ...filtros, periodo: "personalizado", de: tempDe, ate: tempAte });
    setPagina(1);
    setPopPeriodo(false);
  };

  const ordenados = useMemo(() => {
    const arr = itens.slice();
    arr.sort((a, b) => {
      let r = 0;
      if (ordem.campo === "data") r = a.agendado_para.localeCompare(b.agendado_para);
      else if (ordem.campo === "contato") r = (a.nome_lead || "").localeCompare(b.nome_lead || "");
      else r = a.status.localeCompare(b.status);
      return ordem.asc ? r : -r;
    });
    return arr;
  }, [itens, ordem]);

  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = ordenados.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);

  const grupos = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of visiveis) {
      const k = fmtData(i.agendado_para);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(i);
    }
    return Array.from(map.entries());
  }, [visiveis]);

  const chips: { label: string; limpar: () => void }[] = [];
  if (filtros.busca) chips.push({ label: `${tr("Búsqueda", "Busca", "Search")}: ${filtros.busca}`, limpar: () => setFiltros({ ...filtros, busca: "" }) });
  if (filtros.responsavel !== "todos") {
    const p = profissionais.find((x) => x.user_id === filtros.responsavel);
    chips.push({ label: p?.nome || tr("Responsable", "Responsável", "Owner"), limpar: () => setFiltros({ ...filtros, responsavel: "todos" }) });
  }
  if (filtros.servico !== "todos") {
    const s = servicos.find((x) => x.id === filtros.servico);
    chips.push({ label: s?.nome || tr("Servicio", "Serviço", "Service"), limpar: () => setFiltros({ ...filtros, servico: "todos" }) });
  }
  if (filtros.status !== "todos") {
    chips.push({ label: STATUS_COMPROMISSO[filtros.status]?.label || filtros.status, limpar: () => setFiltros({ ...filtros, status: "todos" }) });
  }
  if (filtros.periodo !== "todos") {
    const brl = (s?: string) => (s ? s.split("-").reverse().join("/") : "");
    const rotulos: Record<string, string> = {
      hoje: tr("Hoy", "Hoje", "Today"),
      semana: tr("Próximos 7 días", "Próximos 7 dias", "Next 7 days"),
      mes: tr("Este mes", "Este mês", "This month"),
      passado: tr("Pasados", "Passados", "Past"),
      personalizado: `${tr("Período", "Período", "Period")}: ${brl(filtros.de) || tr("inicio", "início", "start")} ${tr("hasta", "até", "to")} ${brl(filtros.ate) || tr("fin", "fim", "end")}`,
    };
    chips.push({
      label: rotulos[filtros.periodo] || filtros.periodo,
      limpar: () => setFiltros({ ...filtros, periodo: "todos", de: "", ate: "" }),
    });
  }

  async function exportarPdf() {
    try {
      const { exportarCompromissosPdf } = await import("./export-pdf");
      exportarCompromissosPdf({
        itens: ordenados,
        servicos,
        profissionais,
        filtrosResumo: chips.map((c) => c.label),
        locale: localeCode,
        lang: language,
      });
    } catch (err) {
      console.error("[AgendaListView] Falha ao carregar módulo de exportação PDF:", err);
    }
  }

  function exportar() {
    const head = tr(
      "Fecha;Hora;Contacto;Teléfono;Servicio;Responsable;Estado",
      "Data;Hora;Contato;Telefone;Serviço;Responsável;Status",
      "Date;Time;Contact;Phone;Service;Owner;Status",
    );
    const linhas = [
      head,
      ...ordenados.map((i) =>
        [
          csvCell(fmtData(i.agendado_para)),
          csvCell(fmtHora(i.agendado_para)),
          csvCell(i.nome_lead || ""),
          csvCell(i.numero || ""),
          csvCell(servicos.find((s) => s.id === i.servico_id)?.nome || ""),
          csvCell(profissionais.find((p) => p.user_id === i.profissional_id)?.nome || ""),
          csvCell(STATUS_COMPROMISSO[i.status]?.label || i.status),
        ].join(";"),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${linhas}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tr("citas", "agendamentos", "appointments")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const todosVisiveis = visiveis.length > 0 && visiveis.every((i) => selecao.includes(i.id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            aria-label={tr("Buscar citas", "Buscar agendamentos", "Search appointments")}
            className="pl-8 h-8 text-xs"
            placeholder={t("schedules.search_placeholder", undefined, tr("Buscar por nombre, teléfono o empresa", "Buscar por nome, telefone ou empresa", "Search by name, phone or company"))}
            value={filtros.busca}
            onChange={(e) => { setFiltros({ ...filtros, busca: e.target.value }); setPagina(1); }}
          />
        </div>
        <Select value={filtros.responsavel} onValueChange={(v) => setFiltros({ ...filtros, responsavel: v })}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Responsable"><SelectValue placeholder={t("schedules.assignee", undefined, "Responsable")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">{t("schedules.all_assignees", undefined, "Todos los responsables")}</SelectItem>
            {profissionais.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.nome}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtros.status} onValueChange={(v) => setFiltros({ ...filtros, status: v })}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Estado"><SelectValue placeholder={t("schedules.status", undefined, "Estado")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">{t("schedules.all_statuses", undefined, "Todos los estados")}</SelectItem>
            {Object.entries(STATUS_COMPROMISSO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Popover open={popPeriodo} onOpenChange={(o) => { setPopPeriodo(o); if (o) { setMostrarDatas(filtros.periodo === "personalizado"); setTempDe(filtros.de || ""); setTempAte(filtros.ate || ""); } }}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 w-[160px] justify-start text-xs font-normal" aria-label="Período">
              <CalendarDays className="w-3.5 h-3.5 mr-1 shrink-0 text-muted-foreground" />
              <span className="truncate">{labelPeriodo}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-1.5">
            {!mostrarDatas ? (
              <div className="flex flex-col">
                {Object.entries(rotulosPeriodo).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent",
                      filtros.periodo === k && "bg-accent font-medium",
                    )}
                    onClick={() => escolherPeriodo(k)}
                  >
                    {label}
                  </button>
                ))}
                <div className="my-1 h-px bg-border" />
                <button
                  type="button"
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent",
                    filtros.periodo === "personalizado" && "bg-accent font-medium",
                  )}
                  onClick={() => setMostrarDatas(true)}
                >
                  {tr("Personalizado…", "Personalizado…", "Custom…")}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 p-1.5">
                <p className="text-xs font-medium">{tr("Seleccionar período", "Selecionar período", "Select period")}</p>
                <div className="flex flex-col gap-1.5">
                  <Input
                    type="date"
                    aria-label={tr("Fecha inicial", "Data inicial", "Start date")}
                    className="h-8 text-xs"
                    value={tempDe}
                    onChange={(e) => setTempDe(e.target.value)}
                  />
                  <Input
                    type="date"
                    aria-label={tr("Fecha final", "Data final", "End date")}
                    className="h-8 text-xs"
                    value={tempAte}
                    min={tempDe || undefined}
                    onChange={(e) => setTempAte(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setMostrarDatas(false)}>
                    {tr("Volver", "Voltar", "Back")}
                  </Button>
                  <Button type="button" size="sm" className="h-7 px-3 text-xs" disabled={!tempDe || !tempAte} onClick={aplicarPersonalizado}>
                    {tr("Aplicar", "Aplicar", "Apply")}
                  </Button>
                </div>
              </div>
            )}
          </PopoverContent>
        </Popover>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-8">
              <Download className="w-4 h-4 mr-1" /> {t("schedules.export", undefined, tr("Exportar", "Exportar", "Export"))}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={exportarPdf}>
              <FileText className="w-4 h-4 mr-2" /> {tr("Reporte en PDF", "Relatório em PDF", "PDF report")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportar}>
              <FileSpreadsheet className="w-4 h-4 mr-2" /> {tr("Hoja de cálculo CSV", "Planilha CSV", "CSV spreadsheet")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((c, i) => (
            <Badge key={i} variant="secondary" className="gap-1">
              {c.label}
              <button type="button" aria-label={`${tr("Quitar filtro", "Remover filtro", "Remove filter")} ${c.label}`} onClick={c.limpar}><X className="w-3 h-3" /></button>
            </Badge>
          ))}
          <Button type="button" variant="link" size="sm" className="h-6 px-1 text-xs" onClick={() => setFiltros({ ...filtrosVazios })}>
            {tr("Limpiar filtros", "Limpar filtros", "Clear filters")}
          </Button>
        </div>
      )}

      {selecao.length > 0 && podeEditar && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-primary/5 p-2 text-xs">
          <span className="font-medium">{selecao.length} {tr("seleccionado(s)", "selecionado(s)", "selected")}</span>
          <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => { onMassa(selecao, "reagendar", { minutos: 1440 }); setSelecao([]); }}>
            {tr("Posponer 1 día", "Adiar 1 dia", "Postpone 1 day")}
          </Button>
          <Select onValueChange={(v) => { onMassa(selecao, "responsavel", { profissional_id: v === "none" ? null : v }); setSelecao([]); }}>
            <SelectTrigger className="h-7 w-[170px]" aria-label={tr("Cambiar responsable", "Alterar responsável", "Change owner")}>
              <SelectValue placeholder={tr("Cambiar responsable", "Alterar responsável", "Change owner")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{tr("Sin responsable", "Sem responsável", "Unassigned")}</SelectItem>
              {profissionais.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => { onMassa(selecao, "cancelar"); setSelecao([]); }}>
            {tr("Cancelar", "Cancelar", "Cancel")}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setSelecao([])}>
            {tr("Limpiar selección", "Limpar seleção", "Clear selection")}
          </Button>
        </div>
      )}

      {ordenados.length === 0 ? (
        <EmptyAgenda onCriar={onCriar} />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
            <Checkbox
              aria-label={tr("Seleccionar todos", "Selecionar todos", "Select all")}
              checked={todosVisiveis}
              onCheckedChange={(v) =>
                setSelecao(v ? Array.from(new Set([...selecao, ...visiveis.map((i) => i.id)])) : [])
              }
            />
            <span>{tr("Seleccionar todos en esta página", "Selecionar todos desta página", "Select all on this page")}</span>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => setOrdem({ campo: "data", asc: ordem.campo === "data" ? !ordem.asc : true })}
              >
                {tr("Fecha", "Data", "Date")} <ArrowUpDown className="w-3 h-3" />
              </button>
              <span>·</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => setOrdem({ campo: "contato", asc: ordem.campo === "contato" ? !ordem.asc : true })}
              >
                {tr("Contacto", "Contato", "Contact")} <ArrowUpDown className="w-3 h-3" />
              </button>
              <span>·</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => setOrdem({ campo: "status", asc: ordem.campo === "status" ? !ordem.asc : true })}
              >
                {tr("Estado", "Status", "Status")} <ArrowUpDown className="w-3 h-3" />
              </button>
            </div>
          </div>

          {grupos.map(([dia, linhas]) => (
            <section key={`g-${dia}`} className="space-y-2">
              <div className="flex items-center gap-2 px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{dia}</h3>
                <span className="text-[11px] text-muted-foreground">· {linhas.length} {tr("cita(s)", "agendamento(s)", "appointment(s)")}</span>
              </div>

              {linhas.map((i) => {
                const selecionado = selecao.includes(i.id);
                const concluido = i.status === "concluido" || i.status === "cancelado";
                return (
                  <div
                    key={i.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onAbrir(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onAbrir(i);
                      }
                    }}
                    className={`group flex cursor-pointer items-center rounded-xl border bg-card p-3 shadow-sm transition-all hover:shadow-md hover:border-primary/30 ${
                      selecionado ? "border-primary/50 ring-1 ring-primary/20" : ""
                    } ${concluido ? "opacity-70" : ""}`}
                  >
                    <div className="flex-none border-r pr-3" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        aria-label={`${tr("Seleccionar", "Selecionar", "Select")} ${i.nome_lead || tr("cita", "compromisso", "appointment")}`}
                        title={tr("Seleccionar para acciones en lote", "Selecionar para ações em lote", "Select for bulk actions")}
                        checked={selecionado}
                        onCheckedChange={(v) => setSelecao(v ? [...selecao, i.id] : selecao.filter((x) => x !== i.id))}
                      />
                    </div>

                    <div className="w-24 flex-none px-3">
                      <p className="text-sm font-semibold tabular-nums">{fmtHora(i.agendado_para)}</p>
                      <p className="text-[11px] text-muted-foreground">{fmtData(i.agendado_para)}</p>
                    </div>

                    <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-primary">
                        {iniciais(i.nome_lead)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{i.nome_lead || tr("Sin nombre", "Sem nome", "Unnamed")}</p>
                        <p className="truncate text-xs text-muted-foreground">{i.numero}</p>
                      </div>
                    </div>

                    <div className="hidden w-52 flex-none px-3 md:block">
                      <span className="inline-flex max-w-full items-center truncate rounded-md bg-muted px-2 py-1 text-[10px] font-bold uppercase tracking-tight text-muted-foreground">
                        {servicos.find((s) => s.id === i.servico_id)?.nome || i.titulo || (i.tipo === "mensagem" ? tr("Mensaje", "Mensagem", "Message") : tr("Cita", "Compromisso", "Appointment"))}
                      </span>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {profissionais.find((p) => p.user_id === i.profissional_id)?.nome || tr("Sin responsable", "Sem responsável", "Unassigned")}
                      </p>
                    </div>

                    <div className="flex flex-none items-center gap-3 px-3">
                      <StatusBadge item={i} />
                      <span className="hidden text-xs text-muted-foreground xl:inline">{i.canal || "WhatsApp"}</span>
                    </div>

                    <div className="flex flex-none items-center gap-1 pl-1" onClick={(e) => e.stopPropagation()}>
                      {podeEditar && i.tipo === "compromisso" && !concluido && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-[11px] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={() => onStatus(i, "concluido")}
                        >
                          <Check className="mr-1 w-3.5 h-3.5" /> {tr("Completar", "Concluir", "Complete")}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Acciones", "Ações", "Actions")}>
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onAbrir(i)}>{tr("Ver detalles", "Ver detalhes", "View details")}</DropdownMenuItem>
                          {podeEditar && <DropdownMenuItem onClick={() => onEditar(i)}>{tr("Editar", "Editar", "Edit")}</DropdownMenuItem>}
                          {podeEditar && <DropdownMenuItem onClick={() => onStatus(i, "confirmado")}>{tr("Confirmar asistencia", "Confirmar presença", "Confirm attendance")}</DropdownMenuItem>}
                          {podeEditar && <DropdownMenuItem onClick={() => onStatus(i, "concluido")}>{tr("Marcar como completado", "Marcar como concluído", "Mark as completed")}</DropdownMenuItem>}
                          {podeEditar && <DropdownMenuItem onClick={() => onStatus(i, "falta")}>{tr("Marcar inasistencia", "Marcar falta", "Mark no-show")}</DropdownMenuItem>}
                          {podeEditar && <DropdownMenuItem onClick={() => onStatus(i, "cancelado")}>{tr("Cancelar", "Cancelar", "Cancel")}</DropdownMenuItem>}
                          {podeEditar && (onExcluir as any) && (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => (onExcluir as any)(i)}
                            >
                              {tr("Eliminar", "Excluir", "Delete")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}

          <div className="flex items-center justify-between rounded-xl border bg-card p-2 text-xs text-muted-foreground">
            <span>{tr("Mostrando", "Mostrando", "Showing")} {visiveis.length} {tr("de", "de", "of")} {ordenados.length} {tr("citas", "agendamentos", "appointments")}</span>
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="sm" className="h-7" disabled={paginaAtual <= 1} onClick={() => setPagina(paginaAtual - 1)}>{tr("Anterior", "Anterior", "Previous")}</Button>
              <span>{paginaAtual}/{totalPaginas}</span>
              <Button type="button" variant="outline" size="sm" className="h-7" disabled={paginaAtual >= totalPaginas} onClick={() => setPagina(paginaAtual + 1)}>{tr("Siguiente", "Próxima", "Next")}</Button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export function EmptyAgenda({ onCriar, onMensagem }: { onCriar: () => void; onMensagem?: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="rounded-lg border bg-card p-10 text-center">
      <CalendarX2 className="w-8 h-8 mx-auto text-muted-foreground" aria-hidden="true" />
      <h3 className="mt-2 font-semibold">{t("schedules.agenda_free", undefined, "Tu agenda está libre en este período")}</h3>
      <p className="text-sm text-muted-foreground">
        {t("schedules.agenda_free_desc", undefined, "Crea un compromiso, programa un mensaje o configura los horarios de tu equipo.")}
      </p>
      <div className="mt-3 flex justify-center gap-2">
        <Button size="sm" onClick={onCriar}>{t("schedules.create_appointment", undefined, "Crear compromiso")}</Button>
        {onMensagem && <Button size="sm" variant="outline" onClick={onMensagem}>{t("schedules.message", undefined, "Programar mensaje")}</Button>}
      </div>
    </div>
  );
}
