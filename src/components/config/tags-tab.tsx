import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Loader2, Plus, Pencil, Trash2, Tag as TagIcon, Users, Search } from "lucide-react";
import { toast } from "sonner";
import { listTagsWithCount, createTag, updateTag, deleteTag, type CompanyTagWithCount } from "@/lib/tags.functions";

const COLORS = ["#8AA89A", "#22C55E", "#0B22FE", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#14B8A6", "#F97316", "#64748B"];

export function TagsTab() {
  const load = useServerFn(listTagsWithCount);
  const create = useServerFn(createTag);
  const update = useServerFn(updateTag);
  const remove = useServerFn(deleteTag);
  const { tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();

  const [rows, setRows] = useState<CompanyTagWithCount[]>([]);
  const [totalContatos, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");
  const [dlg, setDlg] = useState<{ open: boolean; id?: string; nome: string; cor: string }>({ open: false, nome: "", cor: COLORS[0] });
  const [saving, setSaving] = useState(false);

  async function reload() {
    setLoading(true);
    try {
      const r = await load();
      setRows(r.tags);
      setTotal(r.totalContatos);
    } catch (e: any) { toast.error(e?.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void reload(); }, []);

  const filtered = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? rows.filter((r) => r.nome.toLowerCase().includes(q)) : rows;
  }, [rows, busca]);

  async function onSave() {
    if (!dlg.nome.trim()) {
      return toast.error(tr("Ingresa el nombre", "Informe o nome", "Enter a name"));
    }
    setSaving(true);
    try {
      if (dlg.id) await update({ data: { id: dlg.id, nome: dlg.nome, cor: dlg.cor } });
      else await create({ data: { nome: dlg.nome, cor: dlg.cor } });
      setDlg({ open: false, nome: "", cor: COLORS[0] });
      toast.success(tr("Guardado", "Salvo", "Saved"));
      await reload();
    } catch (e: any) { toast.error(e?.message); }
    finally { setSaving(false); }
  }

  async function onDelete(id: string, nome?: string) {
    const ok = await confirmDialog({
      title: tr("¿Eliminar esta etiqueta?", "Excluir esta tag?", "Delete this tag?"),
      description: nome
        ? tr(`Se eliminará "${nome}" del gestor de etiquetas.`, `"${nome}" será removida do gestor de tags.`, `"${nome}" will be removed from the tag manager.`)
        : undefined,
      confirmLabel: tr("Eliminar", "Excluir", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try { await remove({ data: { id } }); toast.success(tr("Etiqueta eliminada", "Tag excluída", "Tag deleted")); await reload(); }
    catch (e: any) { toast.error(e?.message || tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        <Card className="p-3 sm:p-4 flex items-center gap-2 sm:gap-3">
          <div className="size-9 sm:size-11 rounded-xl bg-primary/10 grid place-items-center text-primary"><TagIcon className="size-5" /></div>
          <div>
            <div className="text-xl sm:text-2xl font-bold leading-none">{rows.length}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {tr("Etiquetas creadas", "Tags criadas", "Tags created")}
            </div>
          </div>
        </Card>
        <Card className="p-3 sm:p-4 flex items-center gap-2 sm:gap-3">
          <div className="size-9 sm:size-11 rounded-xl bg-emerald-500/10 grid place-items-center text-emerald-600"><Users className="size-5" /></div>
          <div>
            <div className="text-xl sm:text-2xl font-bold leading-none">{totalContatos}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {totalContatos === 1
                ? tr("Contacto etiquetado", "Contato taggeado", "Tagged contact")
                : tr("Contactos etiquetados", "Contatos taggeados", "Tagged contacts")}
            </div>
          </div>
        </Card>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder={tr("Buscar etiquetas...", "Buscar tags...", "Search tags...")}
            aria-label={tr("Buscar etiquetas", "Buscar tags", "Search tags")}
            className="pl-9 h-9 sm:h-10"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <Dialog open={dlg.open} onOpenChange={(o) => setDlg((d) => ({ ...d, open: o }))}>
          <DialogTrigger asChild>
            <Button
              className="h-9 sm:h-10 shrink-0"
              aria-label={tr("Nueva etiqueta", "Nova Tag", "New Tag")}
              onClick={() => setDlg({ open: true, nome: "", cor: COLORS[0] })}
            >
              <Plus className="size-4 sm:mr-1.5" />{" "}
              <span className="hidden sm:inline">{tr("Nueva etiqueta", "Nova Tag", "New Tag")}</span>
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-[95vw] sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {dlg.id
                  ? tr("Editar etiqueta", "Editar tag", "Edit tag")
                  : tr("Nueva etiqueta", "Nova tag", "New tag")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label htmlFor="tag-name">{tr("Nombre", "Nome", "Name")}</Label>
                <Input
                  id="tag-name"
                  autoFocus
                  value={dlg.nome}
                  onChange={(e) => setDlg({ ...dlg, nome: e.target.value })}
                  placeholder={tr("Ej.: Cliente VIP", "Ex.: Cliente VIP", "e.g., VIP Customer")}
                />
              </div>
              <div>
                <Label>{tr("Color", "Cor", "Color")}</Label>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={tr(`Seleccionar color ${c}`, `Selecionar cor ${c}`, `Select color ${c}`)}
                      aria-pressed={dlg.cor === c}
                      onClick={() => setDlg({ ...dlg, cor: c })}
                      className={`size-8 rounded-full border-2 ${dlg.cor === c ? "border-foreground scale-110" : "border-transparent"}`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </div>
              <div className="pt-1">
                <div className="text-[11px] text-muted-foreground mb-1">{tr("Vista previa", "Prévia", "Preview")}</div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium text-white" style={{ background: dlg.cor }}>
                  <TagIcon className="size-3" /> {dlg.nome || tr("Nombre de la etiqueta", "Nome da tag", "Tag name")}
                </span>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDlg({ open: false, nome: "", cor: COLORS[0] })}>
                {tr("Cancelar", "Cancelar", "Cancel")}
              </Button>
              <Button onClick={onSave} disabled={saving}>
                {saving && <Loader2 className="size-4 mr-1.5 animate-spin" />}
                {tr("Guardar", "Salvar", "Save")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="grid place-items-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          {tr("No se encontraron etiquetas.", "Nenhuma tag encontrada.", "No tags found.")}
        </p>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((t) => (
            <Card key={t.id} className="p-3 flex items-center gap-3 hover:shadow-sm transition-shadow">
              <div className="size-10 rounded-lg grid place-items-center shrink-0" style={{ background: `${t.cor}22`, color: t.cor ?? undefined }}>
                <TagIcon className="size-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold text-white max-w-full truncate"
                  style={{ background: t.cor ?? "#64748B" }} title={t.nome}>
                  {t.nome}
                </span>
                <div className="text-[11px] text-muted-foreground mt-1">
                  {t.contatos}{" "}
                  {t.contatos === 1
                    ? tr("contacto", "contato", "contact")
                    : tr("contactos", "contatos", "contacts")}
                </div>
              </div>
              <div className="flex gap-0.5 shrink-0">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={tr(`Editar ${t.nome}`, `Editar ${t.nome}`, `Edit ${t.nome}`)}
                  onClick={() => setDlg({ open: true, id: t.id, nome: t.nome, cor: t.cor ?? COLORS[0] })}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive"
                  aria-label={tr(`Eliminar ${t.nome}`, `Excluir ${t.nome}`, `Delete ${t.nome}`)}
                  onClick={() => onDelete(t.id, t.nome)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {ConfirmModal}
    </div>
  );
}
