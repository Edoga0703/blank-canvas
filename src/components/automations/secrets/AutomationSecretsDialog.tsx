// src/components/automations/secrets/AutomationSecretsDialog.tsx
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  deleteAutomationSecretFn,
  listAutomationSecretsFn,
  upsertAutomationSecretFn,
} from "@/lib/automations/functions";
import type { AutomationLang } from "@/lib/automations/node-catalog";

const tr = (lang: AutomationLang, pt: string, es: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

export interface AutomationSecretSummary {
  id: string;
  name: string;
  key_version: number;
  created_at: string;
  updated_at: string;
}

interface AutomationSecretsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: AutomationLang;
  onSecretsChanged?: (secrets: AutomationSecretSummary[]) => void;
}

export function AutomationSecretsDialog({
  open,
  onOpenChange,
  lang,
  onSecretsChanged,
}: AutomationSecretsDialogProps) {
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const listSecrets = useServerFn(listAutomationSecretsFn);
  const upsertSecret = useServerFn(upsertAutomationSecretFn);
  const deleteSecret = useServerFn(deleteAutomationSecretFn);

  const [items, setItems] = useState<AutomationSecretSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listSecrets();
      setItems(data);
      onSecretsChanged?.(data);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro ao carregar segredos", "Error cargando secretos", "Error loading secrets"));
    } finally {
      setLoading(false);
    }
  }, [lang, listSecrets, onSecretsChanged]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = name.trim().toUpperCase();
    if (!/^[A-Z0-9_]{2,64}$/.test(normalized)) {
      toast.error(
        tr(
          lang,
          "Use apenas A-Z, 0-9 e _ (2 a 64 caracteres).",
          "Usa solo A-Z, 0-9 y _ (2 a 64 caracteres).",
          "Use only A-Z, 0-9, and _ (2 to 64 characters)."
        )
      );
      return;
    }
    if (!value.trim()) {
      toast.error(tr(lang, "Informe o valor do segredo.", "Ingresa el valor del secreto.", "Enter the secret value."));
      return;
    }
    setSaving(true);
    try {
      await upsertSecret({ data: { name: normalized, value } });
      setName("");
      setValue("");
      toast.success(tr(lang, "Segredo salvo com criptografia.", "Secreto guardado cifrado.", "Secret saved encrypted."));
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro ao salvar segredo", "Error guardando secreto", "Error saving secret"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (secret: AutomationSecretSummary) => {
    const ok = await confirmDialog({
      title: tr(lang, "Excluir segredo?", "¿Eliminar secreto?", "Delete secret?"),
      description: tr(
        lang,
        `Excluir o segredo "${secret.name}"? Fluxos que usam {{secret.${secret.name}}} deixarão de encontrá-lo.`,
        `¿Eliminar el secreto "${secret.name}"? Los flujos que usan {{secret.${secret.name}}} dejarán de encontrarlo.`,
        `Delete secret "${secret.name}"? Flows referencing {{secret.${secret.name}}} will fail to resolve it.`
      ),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteSecret({ data: { secretId: secret.id } });
      toast.success(tr(lang, "Segredo excluído.", "Secreto eliminado.", "Secret deleted."));
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, "Erro ao excluir segredo", "Error eliminando secreto", "Error deleting secret"));
    }
  };

  const copyPlaceholder = async (secretName: string) => {
    const token = `{{secret.${secretName}}}`;
    try {
      await navigator.clipboard.writeText(token);
      toast.success(tr(lang, `Copiado: ${token}`, `Copiado: ${token}`, `Copied: ${token}`));
    } catch {
      toast.error(tr(lang, "Não foi possível copiar.", "No se pudo copiar.", "Could not copy."));
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            {tr(lang, "Segredos de Automação", "Secretos de Automatización", "Automation Secrets")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              lang,
              "Armazenados com AES-256-GCM fora do grafo. Use {{secret.NOME}} nos webhooks HTTP. Os valores nunca são exibidos novamente.",
              "Guardados con AES-256-GCM fuera del grafo. Usa {{secret.NOMBRE}} en webhooks HTTP. Los valores nunca se muestran de nuevo.",
              "Stored with AES-256-GCM outside the graph. Use {{secret.NAME}} in HTTP webhooks. Values are never shown again."
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-3 border rounded-lg p-3 bg-muted/30">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">{tr(lang, "Nome", "Nombre", "Name")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
                placeholder="STRIPE_API_KEY"
                className="h-8 text-xs font-mono"
                maxLength={64}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{tr(lang, "Valor (cifrado)", "Valor (cifrado)", "Value (encrypted)")}</Label>
              <Input
                type="password"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="••••••••••••"
                className="h-8 text-xs font-mono"
                autoComplete="new-password"
              />
            </div>
          </div>
          <Button type="submit" size="sm" disabled={saving} className="w-full h-8 text-xs">
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {saving
              ? tr(lang, "Salvando...", "Guardando...", "Saving...")
              : tr(lang, "Salvar ou rotacionar segredo", "Guardar o rotar secreto", "Save or rotate secret")}
          </Button>
        </form>

        <div className="space-y-2 max-h-60 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              {tr(lang, "Carregando...", "Cargando...", "Loading...")}
            </p>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              {tr(lang, "Nenhum segredo configurado.", "No hay secretos configurados.", "No secrets configured yet.")}
            </p>
          ) : (
            items.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 border rounded-md px-3 py-2 bg-card"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold truncate">{s.name}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {tr(lang, "Atualizado", "Actualizado", "Updated")}:{" "}
                    {new Date(s.updated_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[10px] gap-1"
                    onClick={() => void copyPlaceholder(s.name)}
                  >
                    <Copy className="h-3 w-3" />
                    {`{{secret.${s.name}}}`}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    onClick={() => void handleDelete(s)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
    {ConfirmModal}
    </>
  );
}
