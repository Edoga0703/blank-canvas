import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { listTemplates, saveTemplate, deleteTemplate, type MessageTemplate } from "@/lib/templates.functions";

export function TemplatesTab() {
  const { tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const fetcher = useServerFn(listTemplates);
  const saver = useServerFn(saveTemplate);
  const remover = useServerFn(deleteTemplate);
  const [list, setList] = useState<MessageTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ id?: string; atalho: string; texto: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function reload() {
    setLoading(true);
    try {
      setList(await fetcher());
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line
  }, []);

  async function onSave() {
    if (!editing) return;
    setSaving(true);
    try {
      await saver({ data: editing });
      setEditing(null);
      toast.success(tr("Plantilla guardada", "Template salvo", "Template saved"));
      await reload();
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo guardar", "Falha ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(id: string) {
    const ok = await confirmDialog({
      title: tr("¿Eliminar esta plantilla?", "Excluir template?", "Delete this template?"),
      description: tr(
        "Esta acción no se puede deshacer.",
        "Esta ação não pode ser desfeita.",
        "This action cannot be undone.",
      ),
      confirmLabel: tr("Eliminar", "Excluir", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await remover({ data: { id } });
      toast.success(tr("Plantilla eliminada", "Excluído", "Deleted"));
      await reload();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al eliminar", "Erro ao excluir", "Failed to delete"));
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-semibold">
            {tr("Plantillas de mensaje", "Templates de mensagem", "Message templates")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Atajos rápidos para usar en tus conversaciones. Escribe ",
              "Atalhos rápidos pra usar nas conversas. Digite ",
              "Quick shortcuts for your conversations. Type ",
            )}
            <code>/</code>
            {tr(
              " en el campo de mensaje para abrirlos.",
              " no campo de mensagem para abrir.",
              " in the message box to open them.",
            )}
          </p>
        </div>
        <Button size="sm" onClick={() => setEditing({ atalho: "", texto: "" })}>
          <Plus className="size-4 mr-1.5" /> {tr("Nueva", "Novo", "New")}
        </Button>
      </div>

      {editing && (
        <Card className="p-4 space-y-3">
          <div className="grid sm:grid-cols-[200px_1fr] gap-3">
            <div>
              <Label htmlFor="tpl-shortcut">{tr("Atajo", "Atalho", "Shortcut")}</Label>
              <Input
                id="tpl-shortcut"
                value={editing.atalho}
                onChange={(e) => setEditing({ ...editing, atalho: e.target.value })}
                placeholder={tr("saludo", "saudacao", "greeting")}
              />
              <p className="text-[10.5px] text-muted-foreground mt-1">
                {tr("solo letras/números/_/-", "só letras/números/_/-", "letters/numbers/_/- only")}
              </p>
            </div>
            <div>
              <Label htmlFor="tpl-text">{tr("Texto", "Texto", "Text")}</Label>
              <Textarea
                id="tpl-text"
                rows={3}
                value={editing.texto}
                onChange={(e) => setEditing({ ...editing, texto: e.target.value })}
                placeholder={tr(
                  "¡Hola! ¿En qué te puedo ayudar?",
                  "Olá! Em que posso ajudar?",
                  "Hi! How can I help you?",
                )}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </Button>
            <Button size="sm" onClick={onSave} disabled={saving}>
              {saving ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <Save className="size-4 mr-1.5" />}{" "}
              {tr("Guardar", "Salvar", "Save")}
            </Button>
          </div>
        </Card>
      )}

      {loading ? (
        <div className="grid place-items-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {tr("Aún no tienes plantillas.", "Nenhum template ainda.", "No templates yet.")}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((t) => (
            <li key={t.id} className="border rounded-md p-3 flex items-start gap-3">
              <code className="text-xs bg-muted px-2 py-1 rounded font-mono shrink-0">/{t.atalho}</code>
              <p className="text-sm flex-1 whitespace-pre-wrap">{t.texto}</p>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing({ id: t.id, atalho: t.atalho, texto: t.texto })}>
                  {tr("Editar", "Editar", "Edit")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDelete(t.id)}
                  className="text-destructive"
                  aria-label={tr(`Eliminar plantilla /${t.atalho}`, `Excluir template /${t.atalho}`, `Delete template /${t.atalho}`)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {ConfirmModal}
    </div>
  );
}
