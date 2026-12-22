import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveProfissionalHorarios } from "@/lib/agendamentos.functions";
import { DIA_LABEL, defaultHours, type BusinessHours } from "@/lib/business-hours";
import { useLanguage } from "@/lib/i18n/context";
import { Loader2 } from "lucide-react";

export type Profissional = {
  user_id: string;
  nome: string;
  avatar_url: string | null;
  role: string;
  horarios: BusinessHours | null;
};

/** Define os dias e horários de atendimento de cada pessoa da equipe. */
export function HorariosEquipeDialog({
  open,
  onOpenChange,
  profissionais,
  empresa,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  profissionais: Profissional[];
  empresa: BusinessHours | null;
  onSaved?: () => void;
}) {
  const { tr } = useLanguage();
  const diaLabelMap: Record<string, string> = {
    dom: tr("Domingo", "Domingo", "Sunday"),
    seg: tr("Lunes", "Segunda", "Monday"),
    ter: tr("Martes", "Terça", "Tuesday"),
    qua: tr("Miércoles", "Quarta", "Wednesday"),
    qui: tr("Jueves", "Quinta", "Thursday"),
    sex: tr("Viernes", "Sexta", "Friday"),
    sab: tr("Sábado", "Sábado", "Saturday"),
    "0": tr("Domingo", "Domingo", "Sunday"),
    "1": tr("Lunes", "Segunda", "Monday"),
    "2": tr("Martes", "Terça", "Tuesday"),
    "3": tr("Miércoles", "Quarta", "Wednesday"),
    "4": tr("Jueves", "Quinta", "Thursday"),
    "5": tr("Viernes", "Sexta", "Friday"),
    "6": tr("Sábado", "Sábado", "Saturday"),
  };
  const salvar = useServerFn(saveProfissionalHorarios);
  const [sel, setSel] = useState<string>("");
  const [h, setH] = useState<BusinessHours | null>(null);
  const [saving, setSaving] = useState(false);

  const atual = useMemo(() => profissionais.find((p) => p.user_id === sel) ?? null, [profissionais, sel]);

  useEffect(() => {
    if (!open) return;
    const first = profissionais[0]?.user_id ?? "";
    setSel(first);
  }, [open, profissionais]);

  useEffect(() => {
    setH(atual?.horarios ?? null);
  }, [atual]);

  function ligarProprio() {
    setH(JSON.parse(JSON.stringify(empresa ?? defaultHours())) as BusinessHours);
  }

  function setDia(dow: string, patch: any | null) {
    setH((prev) => {
      const base = prev ?? defaultHours();
      return { ...base, dias: { ...base.dias, [dow]: patch } };
    });
  }

  async function submit() {
    if (!sel) return;
    setSaving(true);
    try {
      await salvar({ data: { user_id: sel, horarios: h } });
      toast.success(tr("Horarios guardados", "Horários salvos", "Hours saved"));
      onSaved?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo guardar", "Não foi possível salvar", "Could not save"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tr("Horarios de atención", "Horários de atendimento", "Working hours")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Define los días y horarios de cada persona. Quien no tenga horario propio usa el horario de la empresa.",
              "Defina os dias e horários de cada pessoa. Quem não tiver horário próprio usa o horário da empresa.",
              "Set each team member's days and hours. Anyone without custom hours uses the company schedule."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {profissionais.map((p) => (
              <button
                key={p.user_id}
                type="button"
                aria-pressed={sel === p.user_id}
                onClick={() => setSel(p.user_id)}
                className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  sel === p.user_id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"
                }`}
              >
                {p.nome}
              </button>
            ))}
          </div>

          {!h ? (
            <div className="rounded-lg border border-dashed p-6 text-center space-y-2">
              <p className="text-sm">
                {atual?.nome || tr("Esta persona", "Esta pessoa", "This person")}{" "}
                {tr("usa el horario de atención de la empresa.", "usa o horário de funcionamento da empresa.", "uses the company business hours.")}
              </p>
              <Button size="sm" variant="outline" onClick={ligarProprio}>
                {tr("Definir horario propio", "Definir horário próprio", "Set custom hours")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {Object.keys(DIA_LABEL).map((dow) => {
                const dia = h.dias?.[dow] ?? null;
                const labelDia = diaLabelMap[dow] || DIA_LABEL[dow];
                return (
                  <div key={dow} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
                    <div className="w-24 text-[13px] font-medium">{labelDia}</div>
                    <Switch
                      checked={!!dia}
                      aria-label={tr(`Atender el ${labelDia}`, `Atender na ${labelDia}`, `Available on ${labelDia}`)}
                      onCheckedChange={(v) => setDia(dow, v ? { abre: "09:00", fecha: "18:00" } : null)}
                    />
                    {dia ? (
                      <>
                        <Input
                          type="time"
                          className="h-8 w-28"
                          aria-label={tr(`Hora de inicio (${labelDia})`, `Início (${labelDia})`, `Start time (${labelDia})`)}
                          value={dia.abre}
                          onChange={(e) => setDia(dow, { ...dia, abre: e.target.value })}
                        />
                        <span className="text-muted-foreground text-xs">{tr("a", "até", "to")}</span>
                        <Input
                          type="time"
                          className="h-8 w-28"
                          aria-label={tr(`Hora de fin (${labelDia})`, `Fim (${labelDia})`, `End time (${labelDia})`)}
                          value={dia.fecha}
                          onChange={(e) => setDia(dow, { ...dia, fecha: e.target.value })}
                        />
                        <label className="ml-auto flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                          <Switch
                            checked={!!dia.pausa_ativa}
                            onCheckedChange={(v) =>
                              setDia(dow, { ...dia, pausa_ativa: v, pausa_abre: dia.pausa_abre || "12:00", pausa_fecha: dia.pausa_fecha || "13:00" })
                            }
                          />
                          {tr("Descanso", "Intervalo", "Break")}
                        </label>
                        {dia.pausa_ativa && (
                          <>
                            <Input
                              type="time"
                              className="h-8 w-24"
                              aria-label={tr(`Inicio de descanso (${labelDia})`, `Início do intervalo (${labelDia})`, `Break start (${labelDia})`)}
                              value={dia.pausa_abre || "12:00"}
                              onChange={(e) => setDia(dow, { ...dia, pausa_abre: e.target.value })}
                            />
                            <Input
                              type="time"
                              className="h-8 w-24"
                              aria-label={tr(`Fin de descanso (${labelDia})`, `Fim do intervalo (${labelDia})`, `Break end (${labelDia})`)}
                              value={dia.pausa_fecha || "13:00"}
                              onChange={(e) => setDia(dow, { ...dia, pausa_fecha: e.target.value })}
                            />
                          </>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">{tr("No atiende", "Não atende", "Unavailable")}</span>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="text-xs text-muted-foreground underline"
                onClick={() => setH(null)}
              >
                {tr("Volver a usar el horario de la empresa", "Voltar a usar o horário da empresa", "Revert to company hours")}
              </button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
          <Button onClick={() => void submit()} disabled={saving || !sel}>
            {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {tr("Guardar", "Salvar", "Save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
