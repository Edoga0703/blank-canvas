import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { useLanguage } from "@/lib/i18n/context";

export interface CreateGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  newGroupName: string;
  setNewGroupName: (v: string) => void;
  newGroupNumbers: string;
  setNewGroupNumbers: (v: string) => void;
  newGroupDesc: string;
  setNewGroupDesc: (v: string) => void;
  creatingGroup: boolean;
  setCreatingGroup: (v: boolean) => void;
  onCreateGroup: (payload: { nome: string; participantes: string[]; descricao?: string }) => Promise<{ jid?: string } | null | undefined>;
  onRefreshGroups: () => Promise<void>;
  onSelectActive: (jid: string) => void;
}

export function CreateGroupDialog({
  open,
  onOpenChange,
  newGroupName,
  setNewGroupName,
  newGroupNumbers,
  setNewGroupNumbers,
  newGroupDesc,
  setNewGroupDesc,
  creatingGroup,
  setCreatingGroup,
  onCreateGroup,
  onRefreshGroups,
  onSelectActive,
}: CreateGroupDialogProps) {
  const { t } = useLanguage();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("chat.groups_create_title", undefined, "Crear grupo de WhatsApp")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 pt-2">
          <div className="space-y-1">
            <label className="text-xs font-medium">{t("chat.groups_create_name", undefined, "Nombre del grupo")}</label>
            <Input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder={t("chat.groups_create_name_ph", undefined, "Ej: Soporte VIP Clientes")}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">
              {t("chat.groups_create_participants", undefined, "Participantes (números separados por coma o línea)")}
            </label>
            <textarea
              value={newGroupNumbers}
              onChange={(e) => setNewGroupNumbers(e.target.value)}
              rows={3}
              placeholder={"573001234567\n584121234567"}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">
              {t("chat.group_description", undefined, "Descripción")} ({t("common.optional", undefined, "opcional")})
            </label>
            <Input
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              placeholder={t("chat.groups_create_desc_ph", undefined, "Reglas o bienvenida del grupo")}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel", undefined, "Cancelar")}
            </Button>
            <Button
              type="button"
              disabled={creatingGroup || !newGroupName.trim() || !newGroupNumbers.trim()}
              onClick={async () => {
                const nums = newGroupNumbers
                  .split(/[\s,;]+/)
                  .map((s) => s.replace(/\D/g, ""))
                  .filter((s) => s.length >= 7);
                if (nums.length === 0) {
                  toast.error(
                    t("chat.group_invalid_phone", undefined, "Ingresa al menos un número válido con código de país."),
                  );
                  return;
                }
                setCreatingGroup(true);
                try {
                  const created = await onCreateGroup({
                    nome: newGroupName.trim(),
                    participantes: nums,
                    descricao: newGroupDesc.trim() || undefined,
                  });
                  toast.success(t("chat.groups_created", undefined, "Grupo creado correctamente."));
                  onOpenChange(false);
                  setNewGroupName("");
                  setNewGroupNumbers("");
                  setNewGroupDesc("");
                  await onRefreshGroups();
                  if (created?.jid) onSelectActive(created.jid);
                } catch (e: any) {
                  toast.error(e?.message ?? t("chat.group_action_error", undefined, "No se pudo crear el grupo."));
                } finally {
                  setCreatingGroup(false);
                }
              }}
            >
              {creatingGroup && <Loader2 className="size-3.5 animate-spin mr-1" />}
              {t("chat.groups_create_submit", undefined, "Crear grupo")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
