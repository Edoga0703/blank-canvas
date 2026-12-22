import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Star, Trash2, Send, MessageSquare, Image as ImageIcon, Video, Mic, FileText, Plus } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import type { QuickReply } from "@/lib/quick-replies.functions";

const TIPO_ICON: Record<string, any> = {
  texto: MessageSquare,
  imagem: ImageIcon,
  video: Video,
  audio: Mic,
  documento: FileText,
};

export function QuickRepliesDialog({
  open,
  onOpenChange,
  items,
  onSend,
  onInsert,
  onToggleFavorito,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  items: QuickReply[];
  onSend: (qr: QuickReply) => void;
  onInsert: (qr: QuickReply) => void;
  onToggleFavorito: (qr: QuickReply) => void;
  onDelete: (qr: QuickReply) => void;
}) {
  const { tr } = useLanguage();
  const [q, setQ] = useState("");
  const [onlyFav, setOnlyFav] = useState(false);
  const favoriteCount = items.filter((item) => item.favorito).length;

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items
      .filter((r) => (!onlyFav || r.favorito))
      .filter((r) =>
        !term ||
        r.atalho.toLowerCase().includes(term) ||
        (r.titulo || "").toLowerCase().includes(term) ||
        (r.texto || "").toLowerCase().includes(term) ||
        (r.categoria || "").toLowerCase().includes(term),
      )
      .sort((a, b) => Number(b.favorito) - Number(a.favorito) || (a.titulo || a.atalho).localeCompare(b.titulo || b.atalho));
  }, [items, q, onlyFav]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="text-[17px]">
            {tr("Respuestas rápidas", "Mensagens rápidas", "Quick replies")}
          </DialogTitle>
        </DialogHeader>

        <div className="px-5 pb-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tr("Buscar por título o atajo", "Buscar por título", "Search by title or shortcut")}
              aria-label={tr("Buscar respuesta rápida", "Buscar mensagem rápida", "Search quick reply")}
              className="pl-9 h-10 rounded-xl"
            />
          </div>
          <Button
            type="button"
            variant={onlyFav ? "default" : "outline"}
            aria-pressed={onlyFav}
            className="h-10 rounded-xl gap-1.5 shrink-0"
            onClick={() => setOnlyFav((v) => !v)}
          >
            <Star className={`size-4 ${onlyFav ? "fill-current" : ""}`} /> {tr("Favoritos", "Favoritos", "Favorites")}
          </Button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto px-3 pb-3 space-y-1.5">
          {list.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {tr("No se encontró ninguna respuesta rápida.", "Nenhuma mensagem rápida encontrada.", "No quick replies found.")}
            </div>
          ) : (
            list.map((r) => {
              const Icon = TIPO_ICON[r.tipo] ?? MessageSquare;
              const deleteLabel = tr("Eliminar", "Excluir", "Delete");
              const favLabel = r.favorito
                ? tr("Quitar de favoritos", "Remover dos favoritos", "Remove from favorites")
                : favoriteCount >= 5
                  ? tr("Límite de 5 favoritos alcanzado", "Limite de 5 favoritos atingido", "Limit of 5 favorites reached")
                  : tr("Marcar como favorito", "Favoritar", "Add to favorites");
              const sendNowLabel = tr("Enviar ahora", "Enviar agora", "Send now");
              return (
                <div
                  key={r.id}
                  className="group flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] hover:bg-[color:var(--panel)] transition"
                >
                  <button
                    type="button"
                    onClick={() => onInsert(r)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                    title={
                      r.tipo === "texto"
                        ? tr("Insertar en el campo de mensaje", "Inserir no campo de mensagem", "Insert into message field")
                        : tr("Enviar archivo (pide confirmación)", "Enviar arquivo (pede confirmação)", "Send file (asks for confirmation)")
                    }
                  >
                    <Icon className="size-4 text-muted-foreground shrink-0" />
                    <span className="truncate text-[14px] font-medium">{r.titulo || `/${r.atalho}`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(r)}
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10"
                    title={deleteLabel}
                    aria-label={deleteLabel}
                  >
                    <Trash2 className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorito(r)}
                    disabled={!r.favorito && favoriteCount >= 5}
                    aria-pressed={Boolean(r.favorito)}
                    className={`p-1.5 rounded-lg hover:bg-amber-400/10 ${r.favorito ? "text-amber-400" : "text-muted-foreground"}`}
                    title={favLabel}
                    aria-label={favLabel}
                  >
                    <Star className={`size-4 ${r.favorito ? "fill-current" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => { onSend(r); onOpenChange(false); }}
                    className="p-1.5 rounded-lg text-[color:var(--brand)] hover:bg-[color:var(--brand-soft)]"
                    title={sendNowLabel}
                    aria-label={sendNowLabel}
                  >
                    <Send className="size-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-[color:var(--hairline)] px-5 py-3 flex items-center justify-between text-[12px] text-muted-foreground">
          <span>
            {tr("Atajo:", "Atalho:", "Shortcut:")}{" "}
            <code className="bg-muted px-1 rounded font-mono">/</code>{" "}
            {tr("en el chat", "no chat", "in chat")}
          </span>
          <a href="/app/respostas-rapidas" className="inline-flex items-center gap-1 text-[color:var(--brand)] font-medium">
            <Plus className="size-3.5" /> {tr("Gestionar", "Gerenciar", "Manage")}
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
