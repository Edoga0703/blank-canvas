import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { getSupportConfig, saveSupportConfig } from "@/lib/support.functions";

export function SupportConfigDialog({
  open,
  onOpenChange,
  inline = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  inline?: boolean;
}) {
  const { tr } = useLanguage();
  const dias = [
    { v: 0, l: tr("Dom", "Dom", "Sun"), full: tr("Domingo", "Domingo", "Sunday") },
    { v: 1, l: tr("Lun", "Seg", "Mon"), full: tr("Lunes", "Segunda-feira", "Monday") },
    { v: 2, l: tr("Mar", "Ter", "Tue"), full: tr("Martes", "Terça-feira", "Tuesday") },
    { v: 3, l: tr("Mié", "Qua", "Wed"), full: tr("Miércoles", "Quarta-feira", "Wednesday") },
    { v: 4, l: tr("Jue", "Qui", "Thu"), full: tr("Jueves", "Quinta-feira", "Thursday") },
    { v: 5, l: tr("Vie", "Sex", "Fri"), full: tr("Viernes", "Sexta-feira", "Friday") },
    { v: 6, l: tr("Sáb", "Sáb", "Sat"), full: tr("Sábado", "Sábado", "Saturday") },
  ];
  const getFn = useServerFn(getSupportConfig);
  const saveFn = useServerFn(saveSupportConfig);
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const { data } = useQuery({
    queryKey: ["support-config"],
    queryFn: () => getFn({ data: {} }),
    enabled: open,
  });

  useEffect(() => {
    if (data?.config) setForm({ ...data.config });
  }, [data]);

  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const toggleDia = (d: number) =>
    setForm((f: any) => {
      const cur: number[] = f.dias_semana ?? [];
      return { ...f, dias_semana: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort() };
    });

  async function save() {
    setSaving(true);
    try {
      await saveFn({ data: form });
      toast.success(tr("Configuración guardada", "Configuração salva", "Configuration saved"));
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Falha ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  const titleLabel = tr("Automatización de soporte", "Automação do suporte", "Support automation");

  const body = (
    <>

        {!form ? (
          <div className="py-12 grid place-items-center"><Loader2 className="size-5 animate-spin" /></div>
        ) : (
          <div className="space-y-5">
            <p className="text-xs text-muted-foreground">
              {tr(
                "El triaje por IA clasifica automáticamente la categoría y prioridad de cada nuevo ticket, definiendo el SLA.",
                "A triagem por IA classifica automaticamente categoria e prioridade de cada novo chamado, definindo o SLA.",
                "AI triage automatically classifies the category and priority of each new ticket, setting its SLA."
              )}
            </p>

            <section className="space-y-2 border rounded-lg p-3 bg-card shadow-sm">
              <div className="flex items-center justify-between">
                <Label htmlFor="support-auto-reply-switch">
                  {tr("Respuesta automática al abrir ticket", "Resposta automática ao abrir chamado", "Auto-reply on ticket open")}
                </Label>
                <Switch id="support-auto-reply-switch" checked={!!form.auto_reply_enabled} onCheckedChange={(v) => set("auto_reply_enabled", v)} />
              </div>
              <Textarea
                rows={3}
                aria-label={tr("Mensaje de respuesta automática", "Mensagem de resposta automática", "Auto-reply message")}
                value={form.auto_reply_message}
                onChange={(e) => set("auto_reply_message", e.target.value)}
              />
            </section>

            <section className="space-y-3 border rounded-lg p-3 bg-card shadow-sm">
              <div className="flex items-center justify-between">
                <Label htmlFor="support-offhours-switch">
                  {tr("Mensaje fuera de horario", "Mensagem fora do horário", "After-hours message")}
                </Label>
                <Switch id="support-offhours-switch" checked={!!form.offhours_enabled} onCheckedChange={(v) => set("offhours_enabled", v)} />
              </div>
              <Textarea
                rows={2}
                aria-label={tr("Texto del mensaje fuera de horario", "Texto da mensagem fora do horário", "After-hours message text")}
                value={form.offhours_message}
                onChange={(e) => set("offhours_message", e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  max={23}
                  className="w-20"
                  aria-label={tr("Hora de inicio", "Hora de início", "Start hour")}
                  value={form.horario_inicio}
                  onChange={(e) => set("horario_inicio", Number(e.target.value))}
                />
                <span className="text-sm text-muted-foreground">{tr("a", "às", "to")}</span>
                <Input
                  type="number"
                  min={1}
                  max={24}
                  className="w-20"
                  aria-label={tr("Hora de fin", "Hora de fim", "End hour")}
                  value={form.horario_fim}
                  onChange={(e) => set("horario_fim", Number(e.target.value))}
                />
                <div className="flex gap-1 ml-2">
                  {dias.map((d) => {
                    const selected = (form.dias_semana ?? []).includes(d.v);
                    return (
                      <button
                        key={d.v}
                        type="button"
                        aria-pressed={selected}
                        aria-label={d.full}
                        onClick={() => toggleDia(d.v)}
                        className={`px-2 py-1 rounded text-xs border ${selected ? "bg-[#214AC4] text-white border-[#214AC4]" : "bg-background"}`}
                      >
                        {d.l}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="space-y-2 border rounded-lg p-3 bg-card shadow-sm">
              <div className="flex items-center justify-between">
                <Label htmlFor="support-csat-switch">
                  {tr("Encuesta de satisfacción al resolver", "Pesquisa de satisfação ao resolver", "Satisfaction survey on resolution")}
                </Label>
                <Switch id="support-csat-switch" checked={!!form.csat_enabled} onCheckedChange={(v) => set("csat_enabled", v)} />
              </div>
              <Input
                aria-label={tr("Mensaje de la encuesta de satisfacción", "Mensagem da pesquisa de satisfação", "Satisfaction survey message")}
                value={form.csat_message}
                onChange={(e) => set("csat_message", e.target.value)}
              />
            </section>
          </div>
        )}
    </>
  );

  const actions = (
    <>
      {!inline && <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>}
      <Button onClick={save} disabled={saving || !form}>
        {saving && <Loader2 className="size-4 mr-1.5 animate-spin" />} {tr("Guardar", "Salvar", "Save")}
      </Button>
    </>
  );

  if (inline) {
    return (
      <div className="space-y-4 max-w-3xl rounded-xl border bg-muted/40 p-4 sm:p-5">
        <h1 className="text-xl sm:text-2xl font-semibold flex items-center gap-2">
          <Sparkles className="size-5" /> {titleLabel}
        </h1>
        {body}
        <div className="flex justify-end gap-2">{actions}</div>
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4" /> {titleLabel}
          </DialogTitle>
        </DialogHeader>
        {body}
        <DialogFooter>{actions}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
