import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  getDisponibilidade, saveDisponibilidade, deleteBloqueio,
} from "@/lib/agenda.functions";
import {
  fmtDataHora, type Bloqueio, type Profissional, type Servico,
} from "./shared";
import { useCapacidadeAtiva } from "@/hooks/use-capacidades";
import { GoogleCalendarPanel } from "@/components/plugins/google-calendar-panel";
import { useLanguage } from "@/lib/i18n/context";

const DIAS_IDX = [0, 1, 2, 3, 4, 5, 6];

type Regra = {
  weekday: number; ativo: boolean; start_time: string; end_time: string;
  interval_start: string; interval_end: string;
};

const regrasPadrao = (): Regra[] =>
  DIAS_IDX.map((i) => ({
    weekday: i, ativo: i >= 1 && i <= 5, start_time: "08:00", end_time: "18:00",
    interval_start: "12:00", interval_end: "13:00",
  }));

export function SettingsArea({
  profissionais, servicos, bloqueios, isManager, meuId, onMudou, onNovoBloqueio,
}: {
  profissionais: Profissional[];
  servicos: Servico[];
  bloqueios: Bloqueio[];
  isManager: boolean;
  meuId: string;
  onMudou: () => void;
  onNovoBloqueio: () => void;
}) {
  const { tr } = useLanguage();
  const dias = [
    tr("Domingo", "Domingo", "Sunday"),
    tr("Lunes", "Segunda", "Monday"),
    tr("Martes", "Terça", "Tuesday"),
    tr("Miércoles", "Quarta", "Wednesday"),
    tr("Jueves", "Quinta", "Thursday"),
    tr("Viernes", "Sexta", "Friday"),
    tr("Sábado", "Sábado", "Saturday"),
  ];
  const _get = useServerFn(getDisponibilidade);
  const _saveDisp = useServerFn(saveDisponibilidade);
  const _delBloq = useServerFn(deleteBloqueio);

  const defaultTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Caracas";
    } catch {
      return "America/Caracas";
    }
  }, []);

  const [alvo, setAlvo] = useState<string>("empresa");
  const [regras, setRegras] = useState<Regra[]>(regrasPadrao());
  const [extras, setExtras] = useState({ duracao: 30, folga: 0, antecedencia: 0, maxDias: 60, tz: defaultTz });
  const [todas, setTodas] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  async function carregar() {
    setCarregando(true);
    try {
      const r: any = await _get();
      setTodas(r ?? []);
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo cargar la disponibilidad.", "Não foi possível carregar a disponibilidade.", "Could not load availability."));
    } finally {
      setCarregando(false);
    }
  }
  useEffect(() => { void carregar(); }, []);

  useEffect(() => {
    const userId = alvo === "empresa" ? null : alvo;
    const linhas = todas.filter((r) => (r.user_id ?? null) === userId);
    if (!linhas.length) { setRegras(regrasPadrao()); return; }
    const base = regrasPadrao();
    for (const l of linhas) {
      const i = base.findIndex((b) => b.weekday === l.weekday);
      if (i >= 0) {
        base[i] = {
          weekday: l.weekday, ativo: l.ativo ?? true,
          start_time: (l.start_time || "08:00").slice(0, 5),
          end_time: (l.end_time || "18:00").slice(0, 5),
          interval_start: (l.interval_start || "").slice(0, 5),
          interval_end: (l.interval_end || "").slice(0, 5),
        };
      }
    }
    const p = linhas[0];
    setExtras({
      duracao: p?.duracao_padrao_min ?? 30,
      folga: p?.folga_min ?? 0,
      antecedencia: p?.antecedencia_min_min ?? 0,
      maxDias: p?.antecedencia_max_dias ?? 60,
      tz: p?.timezone || defaultTz,
    });
    setRegras(base);
  }, [alvo, todas]);

  async function salvarDisponibilidade() {
    for (const r of regras) {
      if (!r.ativo) continue;
      if (!r.start_time || !r.end_time || r.end_time <= r.start_time) {
        toast.error(
          tr(
            `Horario inválido en ${dias[r.weekday]}: la hora de fin debe ser posterior al inicio.`,
            `Horário inválido em ${dias[r.weekday]}: o fim deve ser depois do início.`,
            `Invalid hours on ${dias[r.weekday]}: end time must be after start time.`,
          ),
        );
        return;
      }
      if ((r.interval_start || r.interval_end) && (!r.interval_start || !r.interval_end || r.interval_end <= r.interval_start)) {
        toast.error(
          tr(
            `Descanso inválido en ${dias[r.weekday]}: completa inicio y fin válidos.`,
            `Intervalo inválido em ${dias[r.weekday]}: informe início e fim válidos.`,
            `Invalid break on ${dias[r.weekday]}: enter valid start and end times.`,
          ),
        );
        return;
      }
    }
    setSalvando(true);
    try {
      await _saveDisp({
        data: {
          user_id: alvo === "empresa" ? null : alvo,
          regras: regras.map((r) => ({
            weekday: r.weekday, ativo: r.ativo, start_time: r.start_time, end_time: r.end_time,
            interval_start: r.interval_start || null, interval_end: r.interval_end || null,
          })),
          duracao_padrao_min: extras.duracao,
          folga_min: extras.folga,
          antecedencia_min_min: extras.antecedencia,
          antecedencia_max_dias: extras.maxDias,
          timezone: extras.tz,
        },
      });
      toast.success(tr("Disponibilidad guardada.", "Disponibilidade salva.", "Availability saved."));
      await carregar();
      onMudou();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al guardar.", "Erro ao salvar.", "Failed to save."));
    } finally {
      setSalvando(false);
    }
  }

  const podeEditarAlvo = isManager || alvo === meuId;
  const temGoogle = useCapacidadeAtiva("google-calendar");

  return (
    <Accordion type="multiple" defaultValue={["disp"]} className="space-y-3">
      <Secao valor="disp" titulo={tr("Disponibilidad del equipo", "Disponibilidade da equipe", "Team availability")}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cfg-alvo">{tr("Agenda", "Agenda", "Calendar")}</Label>
              <Select value={alvo} onValueChange={setAlvo}>
                <SelectTrigger id="cfg-alvo" className="w-[220px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="empresa">{tr("Predeterminada de la empresa", "Padrão da empresa", "Company default")}</SelectItem>
                  {profissionais.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cfg-tz">{tr("Zona horaria", "Fuso horário", "Time zone")}</Label>
              <Input id="cfg-tz" className="w-[200px]" value={extras.tz} onChange={(e) => setExtras({ ...extras, tz: e.target.value })} />
            </div>
          </div>

          {carregando ? (
            <div role="status" aria-live="polite" aria-label={tr("Cargando disponibilidad...", "Carregando disponibilidade...", "Loading availability...")} className="space-y-2">
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-10 rounded-md bg-muted animate-pulse" />)}
            </div>
          ) : (
            <div className="space-y-1.5">
              {regras.map((r, idx) => (
                <div key={r.weekday} className="grid grid-cols-[110px_auto_1fr] items-center gap-2 rounded-md border p-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Switch
                      checked={r.ativo}
                      aria-label={tr(`Atender el ${dias[r.weekday]}`, `Atender na ${dias[r.weekday]}`, `Available on ${dias[r.weekday]}`)}
                      onCheckedChange={(v) => setRegras(regras.map((x, i) => i === idx ? { ...x, ativo: v } : x))}
                    />
                    <span className="text-xs truncate">{dias[r.weekday]}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Input type="time" className="h-8 w-[100px]" aria-label={tr("Hora de inicio", "Início", "Start time")} value={r.start_time} disabled={!r.ativo}
                      onChange={(e) => setRegras(regras.map((x, i) => i === idx ? { ...x, start_time: e.target.value } : x))} />
                    <span className="text-xs text-muted-foreground">{tr("a", "até", "to")}</span>
                    <Input type="time" className="h-8 w-[100px]" aria-label={tr("Hora de fin", "Fim", "End time")} value={r.end_time} disabled={!r.ativo}
                      onChange={(e) => setRegras(regras.map((x, i) => i === idx ? { ...x, end_time: e.target.value } : x))} />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">{tr("Descanso", "Intervalo", "Break")}</span>
                    <Input type="time" className="h-8 w-[100px]" aria-label={tr("Inicio de descanso", "Intervalo início", "Break start")} value={r.interval_start} disabled={!r.ativo}
                      onChange={(e) => setRegras(regras.map((x, i) => i === idx ? { ...x, interval_start: e.target.value } : x))} />
                    <Input type="time" className="h-8 w-[100px]" aria-label={tr("Fin de descanso", "Intervalo fim", "Break end")} value={r.interval_end} disabled={!r.ativo}
                      onChange={(e) => setRegras(regras.map((x, i) => i === idx ? { ...x, interval_end: e.target.value } : x))} />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Campo label={tr("Duración predeterminada (min)", "Duração padrão (min)", "Default duration (min)")} value={extras.duracao} onChange={(v) => setExtras({ ...extras, duracao: v })} />
            <Campo label={tr("Margen entre citas (min)", "Intervalo entre atendimentos (min)", "Buffer between appointments (min)")} value={extras.folga} onChange={(v) => setExtras({ ...extras, folga: v })} />
            <Campo label={tr("Anticipación mínima (min)", "Antecedência mínima (min)", "Minimum notice (min)")} value={extras.antecedencia} onChange={(v) => setExtras({ ...extras, antecedencia: v })} />
            <Campo label={tr("Plazo máximo (días)", "Prazo máximo (dias)", "Max booking window (days)")} value={extras.maxDias} onChange={(v) => setExtras({ ...extras, maxDias: v })} />
          </div>

          <Button type="button" size="sm" onClick={salvarDisponibilidade} disabled={salvando || !podeEditarAlvo}>
            {salvando && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />} {tr("Guardar disponibilidad", "Salvar disponibilidade", "Save availability")}
          </Button>
          {!podeEditarAlvo && (
            <p className="text-xs text-muted-foreground">
              {tr("Solo puedes modificar tu propia disponibilidad.", "Você só pode alterar a sua própria disponibilidade.", "You can only edit your own availability.")}
            </p>
          )}
        </div>
      </Secao>

      <Secao valor="servicos" titulo={tr("Servicios y duración", "Serviços e duração", "Services & duration")}>
        {servicos.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {tr("No hay servicios registrados. Adminístralos en Comercial → Catálogo.", "Nenhum serviço cadastrado. Gerencie os serviços no módulo Comercial → Catálogo.", "No services registered. Manage services in Sales → Catalog.")}
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {servicos.map((s) => (
              <li key={s.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.cor || "#0B22FE" }} />
                  {s.nome}
                </span>
                <span className="text-xs text-muted-foreground">{s.duracao_min} min</span>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" size="sm" className="mt-2" asChild>
          <a href="/app/catalogo">{tr("Abrir catálogo", "Abrir catálogo", "Open catalog")}</a>
        </Button>
      </Secao>

      <Secao valor="bloqueios" titulo={tr("Feriados y bloqueos", "Feriados e bloqueios", "Holidays & blocks")}>
        <div className="space-y-2">
          <Button type="button" size="sm" onClick={onNovoBloqueio}><Plus className="w-4 h-4 mr-1" /> {tr("Nuevo bloqueo", "Novo bloqueio", "New block")}</Button>
          {bloqueios.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {tr("No hay bloqueos registrados en el período visible.", "Nenhum bloqueio cadastrado no período visível.", "No blocks registered in the visible range.")}
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {bloqueios.map((b) => (
                <li key={b.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <div>
                    <p className="font-medium">{b.motivo || tr("Bloqueo", "Bloqueio", "Block")}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDataHora(b.inicio)} – {fmtDataHora(b.fim)} ·{" "}
                      {b.user_id
                        ? profissionais.find((p) => p.user_id === b.user_id)?.nome || tr("Profesional", "Profissional", "Team member")
                        : tr("Todo el equipo", "Toda a equipe", "Entire team")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={tr("Quitar bloqueo", "Remover bloqueio", "Remove block")}
                    onClick={async () => {
                      try {
                        await _delBloq({ data: { id: b.id } });
                        toast.success(tr("Bloqueo eliminado.", "Bloqueio removido.", "Block removed."));
                        onMudou();
                      } catch (e: any) {
                        toast.error(e?.message || tr("No se pudo eliminar el bloqueo.", "Não foi possível remover o bloqueio.", "Could not remove block."));
                      }
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Secao>

      <Secao valor="google" titulo={tr("Google Calendar y Meet", "Google Agenda e Meet", "Google Calendar & Meet")}>
        {temGoogle ? (
          <GoogleCalendarPanel />
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {tr(
                "Para sincronizar las citas con Google Calendar y crear salas de Meet, instala los plugins ",
                "Para sincronizar os compromissos com a agenda do Google e criar salas do Meet, instale os plugins ",
                "To sync appointments with Google Calendar and create Meet rooms, install the "
              )}
              <strong>Google Calendar</strong> {tr("y", "e", "and")} <strong>Google Meet</strong>{" "}
              {tr("en la Tienda de Plugins.", "na Loja de Plugins.", "plugins in the Plugin Store.")}
            </p>
            <Button size="sm" variant="outline" asChild>
              <a href="/app/plugins">{tr("Abrir Tienda de Plugins", "Abrir Loja de Plugins", "Open Plugin Store")}</a>
            </Button>
          </div>
        )}
      </Secao>
    </Accordion>
  );
}

function Secao({ valor, titulo, children }: { valor: string; titulo: string; children: React.ReactNode }) {
  return (
    <AccordionItem value={valor} className="rounded-lg border bg-card px-3">
      <AccordionTrigger className="text-sm font-semibold">{titulo}</AccordionTrigger>
      <AccordionContent className="pb-4">{children}</AccordionContent>
    </AccordionItem>
  );
}

function Campo({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useMemo(() => `cfg-${label.replace(/\W+/g, "-").toLowerCase()}`, [label]);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input
        id={id}
        type="number"
        min={0}
        className="h-8"
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(Number.isFinite(n) && n >= 0 ? n : 0);
        }}
      />
    </div>
  );
}

