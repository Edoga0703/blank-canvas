// src/components/automations/versions/WorkflowVersionsDialog.tsx
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listWorkflowVersionsFn, restoreWorkflowVersionFn } from "@/lib/automations/functions";
import { useLanguage } from "@/lib/i18n/context";
import { CheckCircle2, History, Loader2, RotateCcw } from "lucide-react";

interface WorkflowVersionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflowId: string;
  onRestored: () => Promise<void> | void;
}

export function WorkflowVersionsDialog({
  open,
  onOpenChange,
  workflowId,
  onRestored,
}: WorkflowVersionsDialogProps) {
  const { tr } = useLanguage();
  const listVersions = useServerFn(listWorkflowVersionsFn);
  const restoreVersion = useServerFn(restoreWorkflowVersionFn);

  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [versions, setVersions] = useState<
    Array<{
      id: string;
      version_number: number;
      status: string;
      node_count: number;
      edge_count: number;
      is_active: boolean;
      created_at: string;
      published_at: string | null;
    }>
  >([]);

  useEffect(() => {
    if (!open || !workflowId) return;
    let cancelled = false;
    setLoading(true);
    listVersions({ data: { workflowId } })
      .then((res) => {
        if (!cancelled) setVersions((res as any)?.versions || []);
      })
      .catch((err: any) => {
        if (!cancelled) {
          toast.error(err?.message || tr("Error al cargar versiones", "Erro ao carregar versões", "Failed to load versions"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workflowId, listVersions, tr]);

  async function handleRestore(versionId: string, versionNumber: number) {
    setRestoringId(versionId);
    try {
      const res = await restoreVersion({ data: { workflowId, versionId } });
      const newVer = res.newDraftVersionNumber;
      toast.success(
        tr(
          `Versión v${versionNumber} restaurada como nuevo borrador (v${newVer}). Publícalo cuando estés listo.`,
          `Versão v${versionNumber} restaurada como novo rascunho (v${newVer}). Publique quando estiver pronto.`,
          `Version v${versionNumber} restored as draft (v${newVer}). Publish when ready.`
        )
      );
      onOpenChange(false);
      await onRestored();
    } catch (err: any) {
      toast.error(err?.message || tr("Error al restaurar versión", "Erro ao restaurar versão", "Failed to restore version"));
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base flex items-center gap-2">
            <History className="size-4 text-primary" />
            {tr("Historial de Versiones y Rollback", "Histórico de Versões e Rollback", "Version History & Rollback")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {tr(
              "Restaura cualquier versión anterior como un borrador seguro en el editor sin perder el historial.",
              "Restaure qualquer versão anterior como um rascunho seguro no editor sem perder o histórico.",
              "Restore any previous version as a safe draft in the editor without losing history."
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="size-6 animate-spin text-primary" />
          </div>
        ) : versions.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">
            {tr("No hay versiones registradas todavía.", "Nenhuma versão registrada ainda.", "No versions recorded yet.")}
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {versions.map((v) => (
              <div
                key={v.id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                  v.is_active ? "bg-emerald-500/5 border-emerald-300/60" : "bg-card"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">v{v.version_number}</span>
                    {v.is_active ? (
                      <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-300 gap-1">
                        <CheckCircle2 className="size-3" />
                        {tr("Activa en producción", "Ativa em produção", "Live in production")}
                      </Badge>
                    ) : v.status === "published" ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {tr("Publicada antes", "Publicada antes", "Previously published")}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">
                        {tr("Borrador", "Rascunho", "Draft")}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {v.node_count} {tr("nodos", "nós", "nodes")} · {v.edge_count} {tr("conexiones", "conexões", "edges")} ·{" "}
                    {new Date(v.published_at || v.created_at).toLocaleString()}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={restoringId !== null}
                  onClick={() => void handleRestore(v.id, v.version_number)}
                  className="h-7 text-xs gap-1 shrink-0"
                >
                  {restoringId === v.id ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RotateCcw className="size-3" />
                  )}
                  {tr("Restaurar", "Restaurar", "Restore")}
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
