import { useEffect, useState } from "react";
import type React from "react";
import { MessageSquareText, Search } from "lucide-react";
import { normalizePhone } from "@/lib/br-phone";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/lib/i18n/context";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { toast } from "@/components/ui/sonner";

// ============ Nova conversa ============
export function NewConversationDialog({
  open, onOpenChange, onStart,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onStart: (numero: string, nome: string | null) => void;
}) {
  const { tr } = useLanguage();
  const [numero, setNumero] = useState("");
  const [nome, setNome] = useState("");

  function normalize(v: string) {
    return v.replace(/\D+/g, "");
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = normalize(numero);
    if (n.length < 8) {
      toast.error(tr("Ingresa un número válido con código de país o área.", "Informe um número válido com código internacional ou DDD.", "Enter a valid number with country or area code."));
      return;
    }
    const withCc = normalizePhone(n);
    onStart(withCc, nome.trim() || null);
    setNumero(""); setNome("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Nueva conversación", "Nova conversa", "New conversation")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3 pt-1">
          <div>
            <label className="text-[12px] font-semibold text-muted-foreground">{tr("Número (con código de país)", "Número (com DDD)", "Number (with area/country code)")}</label>
            <Input
              autoFocus
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              placeholder={tr("Ej.: +58 412 123-4567", "Ex: 11 91234-5678", "e.g. +1 555 123-4567")}
              className="mt-1"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("Si omites el código de país, se aplica el prefijo predeterminado.", "Sem o +55 é adicionado automaticamente.", "If omitted, the default country code is added automatically.")}
            </p>
          </div>
          <div>
            <label className="text-[12px] font-semibold text-muted-foreground">{tr("Nombre (opcional)", "Nome (opcional)", "Name (optional)")}</label>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder={tr("Cómo identificar a este contacto", "Como identificar este contato", "How to identify this contact")}
              className="mt-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button type="submit">
              <MessageSquareText className="size-4 mr-1.5" /> {tr("Abrir conversación", "Abrir conversa", "Open conversation")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContactPickerDialog({
  open, onOpenChange, companyId, onPick,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  companyId?: string;
  onPick: (numero: string, nome: string | null) => void;
}) {
  const { tr } = useLanguage();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ numero: string; nome: string | null }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) { setQ(""); return; }
    if (!companyId) return;
    let cancel = false;
    setLoading(true);
    const t = setTimeout(async () => {
      let query = supabase.from("crm_cards").select("numero,nome").eq("company_id", companyId)
        .order("ultima_em", { ascending: false, nullsFirst: false }).limit(50);
      const term = q.trim().replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (term) query = query.or(`nome.ilike.%${term}%,numero.ilike.%${term}%`);
      const { data } = await query;
      if (!cancel) { setRows((data ?? []) as any); setLoading(false); }
    }, 250);
    return () => { cancel = true; clearTimeout(t); };
  }, [open, companyId, q]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Iniciar conversación con contacto guardado", "Iniciar conversa com contato salvo", "Start conversation with saved contact")}</DialogTitle>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Buscar por nombre o número...", "Buscar por nome ou número...", "Search by name or number...")}
            aria-label={tr("Buscar contacto por nombre o número", "Buscar contato por nome ou número", "Search contact by name or number")}
            className="pl-9 h-10 rounded-xl bg-muted/60 border-transparent text-[13px]"
          />
        </div>
        <div className="max-h-[320px] overflow-auto -mx-2 px-2">
          {loading && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Cargando…", "Carregando…", "Loading…")}</p>}
          {!loading && rows.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">{tr("No se encontró ningún contacto.", "Nenhum contato encontrado.", "No contacts found.")}</p>
          )}
          {!loading && rows.map((c) => (
            <button
              key={c.numero}
              type="button"
              onClick={() => onPick(c.numero, c.nome)}
              className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-muted text-left transition-colors"
            >
              <InitialsAvatar name={c.nome ?? c.numero} size={34} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">{c.nome ?? c.numero}</div>
                <div className="text-[11.5px] text-muted-foreground font-mono truncate">{c.numero}</div>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
