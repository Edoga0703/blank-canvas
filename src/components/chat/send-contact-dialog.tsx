import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Search, UserRound } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/context";
import { listarContatosParaEnvio, enviarCartaoContato, type ContatoEnviavel } from "@/lib/contact-card.functions";

function formatarNumero(numero: string) {
  const d = numero.replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) {
    const ddd = d.slice(2, 4);
    const rest = d.slice(4);
    const meio = rest.length > 8 ? rest.slice(0, rest.length - 4) : rest.slice(0, 4);
    const fim = rest.slice(-4);
    return `+55 (${ddd}) ${meio}-${fim}`;
  }
  return `+${d}`;
}

export function SendContactDialog({
  open, onOpenChange, numero, contatoNome, onSent,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  numero: string;
  contatoNome?: string | null;
  onSent?: () => void;
}) {
  const { tr } = useLanguage();
  const listar = useServerFn(listarContatosParaEnvio);
  const enviar = useServerFn(enviarCartaoContato);

  const [contatos, setContatos] = useState<ContatoEnviavel[]>([]);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState<ContatoEnviavel | null>(null);
  const [manualNome, setManualNome] = useState("");
  const [manualNumero, setManualNumero] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!open) {
      setBusca(""); setSelecionado(null); setManualNome(""); setManualNumero("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    listar({ data: {} })
      .then((l) => { if (!cancelled) setContatos(l as ContatoEnviavel[]); })
      .catch((e: any) => {
        if (!cancelled) {
          toast.error(e?.message ?? tr("Error al cargar los contactos", "Falha ao carregar contatos", "Failed to load contacts"));
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return contatos;
    const d = q.replace(/\D/g, "");
    return contatos.filter(
      (c) => (c.nome ?? "").toLowerCase().includes(q) || (d && c.numero.includes(d)),
    );
  }, [contatos, busca]);

  const podeEnviar = selecionado
    ? true
    : manualNome.trim().length > 1 && manualNumero.replace(/\D/g, "").length >= 8;

  async function handleEnviar() {
    if (!podeEnviar || enviando) return;
    setEnviando(true);
    try {
      const cartaoNome = selecionado ? (selecionado.nome ?? formatarNumero(selecionado.numero)) : manualNome.trim();
      const cartaoNumero = selecionado ? selecionado.numero : manualNumero;
      await enviar({ data: { numero, contatoNome: contatoNome ?? null, cartaoNome, cartaoNumero } });
      toast.success(tr("Contacto enviado", "Contato enviado", "Contact sent"));
      onSent?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al enviar el contacto", "Falha ao enviar o contato", "Failed to send contact"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Enviar contacto", "Enviar contato", "Send contact")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Elige un contacto guardado o escribe uno nuevo. Llega como tarjeta de contacto en WhatsApp.",
              "Escolha um contato salvo ou digite um novo. Ele chega como cartão de contato no WhatsApp.",
              "Choose a saved contact or type a new one. It arrives as a contact card on WhatsApp.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={tr("Buscar contacto…", "Buscar contato...", "Search contact…")}
            aria-label={tr("Buscar contacto", "Buscar contato", "Search contact")}
            className="pl-9"
          />
        </div>

        <div className="max-h-[280px] overflow-auto rounded-lg border border-border divide-y divide-border">
          {loading ? (
            <div className="p-6 grid place-items-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : filtrados.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              {tr("No se encontró ningún contacto.", "Nenhum contato encontrado.", "No contacts found.")}
            </p>
          ) : (
            filtrados.map((c) => {
              const ativo = selecionado?.numero === c.numero;
              return (
                <button
                  key={c.numero}
                  type="button"
                  aria-pressed={ativo}
                  onClick={() => setSelecionado(ativo ? null : c)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition ${ativo ? "bg-primary/10" : "hover:bg-muted"}`}
                >
                  {c.foto_url ? (
                    <img src={c.foto_url} alt="" className="size-9 rounded-full object-cover" />
                  ) : (
                    <span className="size-9 rounded-full bg-muted grid place-items-center">
                      <UserRound className="size-4 text-muted-foreground" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.nome ?? formatarNumero(c.numero)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{formatarNumero(c.numero)}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        {!selecionado && (
          <div className="grid gap-2">
            <p className="text-xs text-muted-foreground">
              {tr("O ingresa un contacto manualmente", "Ou informe um contato manualmente", "Or enter a contact manually")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                value={manualNome}
                onChange={(e) => setManualNome(e.target.value)}
                placeholder={tr("Nombre", "Nome", "Name")}
                aria-label={tr("Nombre del contacto", "Nome do contato", "Contact name")}
              />
              <Input
                value={manualNumero}
                onChange={(e) => setManualNumero(e.target.value)}
                inputMode="tel"
                placeholder={tr("58414...", "55859...", "1555...")}
                aria-label={tr("Número de teléfono", "Número de telefone", "Phone number")}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={enviando}>
            {tr("Cancelar", "Cancelar", "Cancel")}
          </Button>
          <Button onClick={() => void handleEnviar()} disabled={!podeEnviar || enviando}>
            {enviando ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {tr("Enviar contacto", "Enviar contato", "Send contact")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
