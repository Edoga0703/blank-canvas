import { useCallback, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLanguage } from "@/lib/i18n/context";

export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type DialogState = ConfirmOptions & { open: boolean };

/**
 * Hook de confirmación basado en AlertDialog (reemplaza window.confirm / confirm nativo
 * que falla silenciosamente en WebViews, iframes y navegadores embebidos).
 */
export function useConfirmDialog() {
  const { tr } = useLanguage();
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const [state, setState] = useState<DialogState>({
    open: false,
    title: "",
    description: "",
    destructive: true,
  });

  const closeWith = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, open: false }));
    const resolve = resolverRef.current;
    resolverRef.current = null;
    if (resolve) resolve(value);
  }, []);

  const confirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      if (resolverRef.current) {
        resolverRef.current(false);
      }
      resolverRef.current = resolve;
      setState({
        open: true,
        title: opts.title,
        description: opts.description ?? "",
        confirmLabel: opts.confirmLabel,
        cancelLabel: opts.cancelLabel,
        destructive: opts.destructive ?? true,
      });
    });
  }, []);

  const ConfirmModal = state.open ? (
    <AlertDialog
      open={state.open}
      onOpenChange={(open) => {
        if (!open) closeWith(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{state.title}</AlertDialogTitle>
          {state.description ? (
            <AlertDialogDescription className="whitespace-pre-line">
              {state.description}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => closeWith(false)}>
            {state.cancelLabel || tr("Cancelar", "Cancelar", "Cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => closeWith(true)}
            className={
              state.destructive
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : undefined
            }
          >
            {state.confirmLabel || tr("Eliminar", "Excluir", "Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null;

  return { confirm, ConfirmModal };
}
