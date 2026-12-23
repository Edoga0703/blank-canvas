import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Copy, ExternalLink, Files, Loader2, Pencil, Plus, Trash2, FileText } from "lucide-react";
import { listLeadForms, deleteLeadForm, duplicateLeadForm } from "@/lib/lead-forms.functions";
import type { LeadFormRow } from "@/lib/lead-forms-types";
import { FormBuilderDialog } from "@/components/config/form-builder-dialog";

export function FormulariosTab() {
  const list = useServerFn(listLeadForms);
  const { tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const del = useServerFn(deleteLeadForm);
  const dup = useServerFn(duplicateLeadForm);
  const [rows, setRows] = useState<LeadFormRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LeadFormRow | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      setRows(((await list()) as LeadFormRow[]) ?? []);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al cargar los formularios", "Erro ao carregar os formulários", "Failed to load forms"));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);

  const origin = "https://capiconversa.com";

  function copyLink(slug: string) {
    if (!navigator.clipboard?.writeText) {
      toast.error(tr("No se pudo copiar el enlace", "Não foi possível copiar o link", "Could not copy link"));
      return;
    }
    navigator.clipboard
      .writeText(`${origin}/f/${slug}`)
      .then(() => toast.success(tr("Enlace copiado", "Link copiado", "Link copied")))
      .catch(() => toast.error(tr("No se pudo copiar el enlace", "Não foi possível copiar o link", "Could not copy link")));
  }

  async function remove(id: string) {
    const ok = await confirmDialog({
      title: tr("¿Eliminar este formulario?", "Excluir este formulário?", "Delete this form?"),
      description: tr("El enlace público dejará de funcionar.", "O link deixará de funcionar.", "The public link will stop working."),
      confirmLabel: tr("Eliminar", "Excluir", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await del({ data: { id } });
      toast.success(tr("Formulario eliminado", "Formulário excluído", "Form deleted"));
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al eliminar", "Falha", "Failed"));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
            <FileText className="size-4" /> {tr("Formularios de captura", "Formulários de captura", "Lead capture forms")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Crea páginas de captura con enlace propio. Quien lo complete entra directo a tu CRM.",
              "Crie páginas de captura com link próprio. Quem preencher entra direto no seu CRM.",
              "Create capture pages with a dedicated link. Submissions go straight into your CRM.",
            )}
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-4 mr-1.5" /> {tr("Nuevo formulario", "Novo formulário", "New form")}
        </Button>
      </div>

      {loading ? (
        <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {tr("Cargando...", "Carregando...", "Loading...")}
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {tr(
              "Aún no hay formularios. Crea el primero y usa el enlace en tus campañas.",
              "Nenhum formulário ainda. Crie o primeiro e use o link nas suas campanhas.",
              "No forms yet. Create your first one and share the link in your campaigns.",
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((f) => {
            const conv = f.views ? Math.round((f.submits / f.views) * 100) : null;
            return (
              <Card key={f.id} className="overflow-hidden">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold truncate flex items-center gap-2">
                        {f.nome}
                        {!f.ativo && <Badge variant="secondary">{tr("Inactivo", "Inativo", "Inactive")}</Badge>}
                      </div>
                      <a
                        href={`/f/${f.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-muted-foreground hover:underline truncate block"
                      >
                        {origin}/f/{f.slug}
                      </a>
                    </div>
                    <div
                      className="size-9 rounded-lg shrink-0 border"
                      style={{ background: (f.theme as any)?.corPrimaria ?? "#0B22FE" }}
                    />
                  </div>

                  <div className="flex gap-4 text-xs text-muted-foreground">
                    <span><b className="text-foreground">{f.submits}</b> leads</span>
                    {conv != null && (
                      <span>
                        <b className="text-foreground">{conv}%</b> {tr("conversión", "conversão", "conversion")}
                      </span>
                    )}
                    <span>
                      {(f.campos as any[])?.length ?? 0} {tr("campos", "campos", "fields")}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(f); setOpen(true); }}>
                      <Pencil className="size-3.5 mr-1" /> {tr("Editar", "Editar", "Edit")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => copyLink(f.slug)}>
                      <Copy className="size-3.5 mr-1" /> {tr("Copiar enlace", "Copiar link", "Copy link")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      asChild
                      title={tr("Abrir enlace público", "Abrir link público", "Open public link")}
                    >
                      <a
                        href={`/f/${f.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={tr("Abrir enlace público", "Abrir link público", "Open public link")}
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      title={tr("Duplicar formulario", "Duplicar formulário", "Duplicate form")}
                      aria-label={tr("Duplicar formulario", "Duplicar formulário", "Duplicate form")}
                      onClick={async () => {
                        try {
                          await dup({ data: { id: f.id } });
                          toast.success(tr("Formulario duplicado", "Formulário duplicado", "Form duplicated"));
                          refresh();
                        } catch (e: any) {
                          toast.error(e?.message ?? tr("Error al duplicar", "Falha", "Failed"));
                        }
                      }}
                    >
                      <Files className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      title={tr("Eliminar formulario", "Excluir formulário", "Delete form")}
                      aria-label={tr("Eliminar formulario", "Excluir formulário", "Delete form")}
                      onClick={() => remove(f.id)}
                    >
                      <Trash2 className="size-3.5 text-red-600" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <FormBuilderDialog open={open} onOpenChange={setOpen} initial={editing} onSaved={refresh} />
      {ConfirmModal}
    </div>
  );
}
