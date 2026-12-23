import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { saveBloqueio } from "@/lib/agenda.functions";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { dateOnly, type Profissional } from "./shared";

export function BlockDialog({
  open, onOpenChange, profissionais, onSalvo,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  profissionais: Profissional[];
  onSalvo: () => void;
}) {
  const { tr } = useLanguage();
  const motivos = [
    tr("Almuerzo", "Almoço", "Lunch"),
    tr("Reunión interna", "Reunião interna", "Internal meeting"),
    tr("Día libre", "Folga", "Time off"),
    tr("Feriado", "Feriado", "Holiday"),
    tr("No disponible", "Indisponibilidade", "Unavailable"),
    tr("Mantenimiento", "Manutenção", "Maintenance"),
  ];
  const _save = useServerFn(saveBloqueio);
  const hoje = dateOnly(new Date());
  const [dia, setDia] = useState(hoje);
  const [inicio, setInicio] = useState("12:00");
  const [fim, setFim] = useState("13:00");
  const [userId, setUserId] = useState("todos");
  const [motivo, setMotivo] = useState(() => tr("Almuerzo", "Almoço", "Lunch"));
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    if (!dia || !inicio || !fim) {
      return toast.error(tr("Completa la fecha y el horario de inicio y fin.", "Preencha a data e os horários de início e fim.", "Fill in the date, start time and end time."));
    }
    const ini = new Date(`${dia}T${inicio}`);
    const f = new Date(`${dia}T${fim}`);
    if (Number.isNaN(ini.getTime()) || Number.isNaN(f.getTime())) {
      return toast.error(tr("Fecha u horario inválido.", "Data ou horário inválido.", "Invalid date or time."));
    }
    if (f <= ini) {
      return toast.error(tr("La hora de fin debe ser posterior al inicio.", "O fim deve ser depois do início.", "End time must be after start time."));
    }
    setSalvando(true);
    try {
      await _save({ data: {
        user_id: userId === "todos" ? null : userId,
        inicio: ini.toISOString(),
        fim: f.toISOString(),
        motivo,
        tipo: "bloqueio",
      } } as any);
      toast.success(tr("Horario bloqueado", "Horário bloqueado", "Time slot blocked"));
      onOpenChange(false);
      onSalvo();
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo bloquear el horario", "Não foi possível bloquear", "Could not block time slot"));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{tr("Bloquear horario", "Bloquear horário", "Block time slot")}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="bl-quem">{tr("Aplicar a", "Aplicar a", "Apply to")}</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger id="bl-quem"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">{tr("Todo el equipo", "Toda a equipe", "Entire team")}</SelectItem>
                {profissionais.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bl-dia">{tr("Fecha", "Data", "Date")}</Label>
              <Input id="bl-dia" type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bl-ini">{tr("Inicio", "Início", "Start")}</Label>
              <Input id="bl-ini" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bl-fim">{tr("Fin", "Fim", "End")}</Label>
              <Input id="bl-fim" type="time" value={fim} onChange={(e) => setFim(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bl-motivo">{tr("Motivo", "Motivo", "Reason")}</Label>
            <Input
              id="bl-motivo"
              list="bl-motivos"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            <datalist id="bl-motivos">
              {motivos.map((m) => <option key={m} value={m} />)}
            </datalist>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
          <Button type="button" onClick={salvar} disabled={salvando}>{tr("Bloquear", "Bloquear", "Block")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
