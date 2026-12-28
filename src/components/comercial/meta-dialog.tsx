import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { saveGoal } from "@/lib/comercial.functions";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";

export type MetaTarget = {
  userId: string | null; // null = meta geral da empresa
  nome?: string;
  valorCents?: number;
  yearMonth?: string;
};

function currentYearMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function MetaDialog({
  open,
  onOpenChange,
  companyId,
  target,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  companyId: string;
  target?: MetaTarget | null;
  members: Array<{ user_id: string; nome: string }>;
  onSaved: () => void;
}) {
  const [userId, setUserId] = useState<string>("geral");
  const [valor, setValor] = useState("");
  const [yearMonth, setYearMonth] = useState(currentYearMonth());
  const [saving, setSaving] = useState(false);
  const saveGoalFn = useServerFn(saveGoal);
  const { t, tr, currencySymbol } = useLanguage();

  useEffect(() => {
    if (!open) return;
    setUserId(target?.userId ?? "geral");
    setValor(typeof target?.valorCents === "number" && Number.isFinite(target.valorCents) && target.valorCents > 0 ? (target.valorCents / 100).toFixed(2) : "");
    setYearMonth(target?.yearMonth && /^\d{4}-\d{2}$/.test(target.yearMonth) ? target.yearMonth : currentYearMonth());
  }, [open, target?.userId, target?.valorCents, target?.yearMonth]);

  function parseCurrencyToCents(raw: string): number {
    const cleaned = String(raw).trim().replace(/[^\d.,]/g, "");
    if (!cleaned) return 0;
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    let normalized = cleaned;
    if (lastDot > -1 && lastComma > -1) {
      normalized = lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
    } else if (lastComma > -1) {
      normalized = cleaned.replace(",", ".");
    }
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  }

  async function submit() {
    if (saving) return;
    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      return toast.error(tr("Selecciona un mes de referencia válido", "Selecione um mês de referência válido", "Select a valid reference month"));
    }
    const cents = parseCurrencyToCents(valor);
    if (!cents || cents <= 0) {
      return toast.error(tr("Ingresa un valor de meta válido", "Informe um valor de meta válido", "Enter a valid goal amount"));
    }
    setSaving(true);
    try {
      await saveGoalFn({
        data: {
          userId: userId === "geral" ? null : userId,
          yearMonth,
          valueCents: cents,
        },
      });
      toast.success(tr("Meta guardada", "Meta salva", "Goal saved"));
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar la meta", "Erro ao salvar meta", "Failed to save goal"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {target?.valorCents
              ? t("sales.edit_goal", undefined, tr("Editar meta", "Editar meta", "Edit goal"))
              : t("sales.new_goal", undefined, tr("Nueva meta", "Nova meta", "New goal"))}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="meta-dialog-responsible">{t("sales.responsible", undefined, tr("Responsable", "Responsável", "Owner"))}</Label>
            <Select value={userId} onValueChange={setUserId} disabled={!!target?.userId}>
              <SelectTrigger id="meta-dialog-responsible"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="geral">{t("sales.general_company_goal", undefined, tr("Meta general de la empresa", "Meta geral da empresa", "Overall company goal"))}</SelectItem>
                {members.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="meta-dialog-month">{t("sales.reference_month", undefined, tr("Mes de referencia", "Mês de referência", "Reference month"))}</Label>
              <Input id="meta-dialog-month" type="month" value={yearMonth} onChange={(e) => setYearMonth(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="meta-dialog-value">{t("sales.goal_value", undefined, tr("Valor de la meta", "Valor da meta", "Goal amount"))} ({currencySymbol})</Label>
              <Input id="meta-dialog-value" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="50000.00" inputMode="decimal" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>{t("common.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}</Button>
          <Button onClick={submit} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin mr-2" />} {t("sales.save_goal", undefined, tr("Guardar meta", "Salvar meta", "Save goal"))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
