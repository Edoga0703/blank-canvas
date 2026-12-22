import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { Forward, Lock, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import {
  listarDestinosEncaminhamento,
  encaminharMensagem,
  type DestinoEncaminhar,
} from "@/lib/forward.functions";

export function ForwardMessageDialog({
  open, onOpenChange, messageId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  messageId: string | null;
}) {
  const { tr } = useLanguage();
  const listarFn = useServerFn(listarDestinosEncaminhamento);
  const encaminharFn = useServerFn(encaminharMensagem);

  const [destinos, setDestinos] = useState<DestinoEncaminhar[]>([]);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!open) { setSelecionados([]); setBusca(""); return; }
    let cancelled = false;
    setLoading(true);
    listarFn({ data: {} })
      .then((r: any) => { if (!cancelled) setDestinos(r ?? []); })
      .catch((e: any) => {
        if (!cancelled) {
          toast.error(
            e?.message ?? tr("No se pudieron cargar los contactos.", "Não foi possível carregar os contatos.", "Could not load contacts."),
          );
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return destinos;
    const digits = q.replace(/\D/g, "");
    return destinos.filter((d) =>
      (d.nome ?? "").toLowerCase().includes(q) || (!!digits && d.numero.includes(digits)),
    );
  }, [destinos, busca]);

  function toggle(d: DestinoEncaminhar) {
    if (!d.permitido) {
      toast.error(
        d.motivo ?? tr(
          "No tienes permiso para enviar mensajes a este contacto.",
          "Você não tem permissão para enviar mensagem para este contato.",
          "You do not have permission to message this contact.",
        ),
      );
      return;
    }
    setSelecionados((s) => s.includes(d.numero) ? s.filter((n) => n !== d.numero) : [...s, d.numero]);
  }

  async function enviar() {
    if (!messageId || !selecionados.length) return;
    setEnviando(true);
    try {
      const r: any = await encaminharFn({ data: { messageId, destinos: selecionados } });
      const falhas = (r?.resultados ?? []).filter((x: any) => !x.ok);
      if (r?.enviados) {
        toast.success(
          tr(
            `Mensaje reenviado a ${r.enviados} conversación(es).`,
            `Mensagem encaminhada para ${r.enviados} conversa(s).`,
            `Message forwarded to ${r.enviados} conversation(s).`,
          ),
        );
      }
      if (falhas.length) {
        const fallbackErr = tr("error al enviar", "falha no envio", "send failed");
        toast.error(
          tr(
            `${falhas.length} no recibió el mensaje: ${falhas[0]?.erro ?? fallbackErr}`,
            `${falhas.length} não recebeu: ${falhas[0]?.erro ?? fallbackErr}`,
            `${falhas.length} failed to receive: ${falhas[0]?.erro ?? fallbackErr}`,
          ),
        );
      }
      if (r?.enviados) onOpenChange(false);
    } catch (e: any) {
      toast.error(
        e?.message ?? tr("No se pudo reenviar el mensaje.", "Não foi possível encaminhar a mensagem.", "Could not forward the message."),
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <Forward className="size-4" /> {tr("Reenviar mensaje", "Encaminhar mensagem", "Forward message")}
          </DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={tr("Buscar contacto o grupo…", "Buscar contato ou grupo…", "Search contact or group…")}
            aria-label={tr("Buscar contacto o grupo", "Buscar contato ou grupo", "Search contact or group")}
            className="pl-9 h-9"
          />
        </div>

        <div className="max-h-[50vh] overflow-y-auto -mx-2 px-2 space-y-0.5">
          {loading && (
            <div className="py-8 text-center text-[13px] text-muted-foreground">
              {tr("Cargando…", "Carregando…", "Loading…")}
            </div>
          )}
          {!loading && !filtrados.length && (
            <div className="py-8 text-center text-[13px] text-muted-foreground">
              {tr("No se encontró ninguna conversación.", "Nenhuma conversa encontrada.", "No conversations found.")}
            </div>
          )}
          {filtrados.map((d) => {
            const marcado = selecionados.includes(d.numero);
            return (
              <button
                key={d.numero}
                type="button"
                aria-pressed={marcado}
                aria-disabled={!d.permitido}
                onClick={() => toggle(d)}
                className={`w-full flex items-center gap-3 px-2 py-2 rounded-xl text-left transition ${
                  marcado ? "bg-[color:var(--brand-soft)]" : "hover:bg-[color:var(--panel-2)]"
                } ${d.permitido ? "" : "opacity-55"}`}
              >
                {d.foto_url ? (
                  <img src={d.foto_url} alt="" className="size-9 rounded-full object-cover shrink-0" />
                ) : (
                  <InitialsAvatar name={d.nome || d.numero} size={36} />
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[13.5px] font-medium truncate flex items-center gap-1.5">
                    {d.grupo && <Users className="size-3.5 opacity-70 shrink-0" />}
                    {d.nome || d.numero}
                  </div>
                  <div className="text-[11.5px] text-muted-foreground truncate">
                    {d.permitido ? (d.grupo ? tr("Grupo", "Grupo", "Group") : d.numero) : d.motivo}
                  </div>
                </div>
                {d.permitido ? (
                  <span className={`size-4 rounded-full border shrink-0 ${marcado ? "bg-[color:var(--brand)] border-[color:var(--brand)]" : "border-[color:var(--hairline)]"}`} />
                ) : (
                  <Lock className="size-4 text-muted-foreground shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[12px] text-muted-foreground">
            {selecionados.length
              ? tr(
                  `${selecionados.length} seleccionada(s)`,
                  `${selecionados.length} selecionada(s)`,
                  `${selecionados.length} selected`,
                )
              : tr("Selecciona las conversaciones", "Selecione as conversas", "Select conversations")}
          </span>
          <Button size="sm" disabled={!selecionados.length || enviando} onClick={() => void enviar()}>
            <Forward className="size-4 mr-1" />{" "}
            {enviando ? tr("Enviando…", "Enviando…", "Sending…") : tr("Reenviar", "Encaminhar", "Forward")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
