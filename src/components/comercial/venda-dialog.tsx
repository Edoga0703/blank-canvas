import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { registerSale, updateSale } from "@/lib/comercial.functions";
import { listProdutos, type Produto } from "@/lib/produtos.functions";
import { CANAIS_MANUAIS, CANAL_LABEL } from "@/lib/tracking-utils";
import { useLanguage } from "@/lib/i18n/context";

export type VendaRow = {
  id?: string;
  contato_nome?: string | null;
  contato_numero?: string | null;
  descricao?: string | null;
  valor_cents?: number | null;
  vendido_em?: string | null;
  owner_id?: string | null;
  metodo_pagamento?: string | null;
  canal?: string | null;
  item_id?: string | null;
  item_nome?: string | null;
  item_tipo?: string | null;
};

// Valores guardados en BD (compatibilidad histórica); la etiqueta visible se traduce.
const PAGAMENTOS: Array<{ value: string; labelKey: string; labelFallback: string }> = [
  { value: "Pix", labelKey: "sales.pay_pix", labelFallback: "Pix" },
  { value: "Cartão de crédito", labelKey: "sales.pay_credit_card", labelFallback: "Cartão de crédito" },
  { value: "Cartão de débito", labelKey: "sales.pay_debit_card", labelFallback: "Cartão de débito" },
  { value: "Boleto", labelKey: "sales.pay_boleto", labelFallback: "Boleto" },
  { value: "Dinheiro", labelKey: "sales.pay_cash", labelFallback: "Dinheiro" },
  { value: "Transferência", labelKey: "sales.pay_transfer", labelFallback: "Transferência" },
  { value: "Outro", labelKey: "sales.pay_other", labelFallback: "Outro" },
];

function toDateInput(iso?: string | null) {
  const raw = iso ? new Date(iso) : new Date();
  const d = Number.isNaN(raw.getTime()) ? new Date() : raw;
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function parseCurrencyToCents(raw: string): number {
  const cleaned = String(raw).trim().replace(/[^\d.,]/g, "");
  if (!cleaned) return 0;
  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");
  let normalized = cleaned;
  if (lastDot > -1 && lastComma > -1) {
    normalized = lastComma > lastDot
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(/,/g, "");
  } else if (lastComma > -1) {
    normalized = cleaned.replace(",", ".");
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

export function VendaDialog({
  open,
  onOpenChange,
  venda,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  venda?: VendaRow | null;
  members: Array<{ user_id: string; nome: string }>;
  onSaved: () => void;
}) {
  const create = useServerFn(registerSale);
  const update = useServerFn(updateSale);
  const listItems = useServerFn(listProdutos);
  const { t, tr, currencySymbol, formatCurrency } = useLanguage();

  const isEdit = !!venda?.id;
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [saving, setSaving] = useState(false);

  const [nome, setNome] = useState("");
  const [numero, setNumero] = useState("");
  const [itemId, setItemId] = useState<string>("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(toDateInput());
  const [ownerId, setOwnerId] = useState<string>("");
  const [pagamento, setPagamento] = useState("Pix");
  const [descricao, setDescricao] = useState("");
  const [canal, setCanal] = useState("manual");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listItems()
      .then((r) => { if (!cancelled) setProdutos(r as Produto[]); })
      .catch(() => { if (!cancelled) setProdutos([]); });
    setNome(venda?.contato_nome ?? "");
    setNumero(venda?.contato_numero ?? "");
    setItemId(venda?.item_id ?? "");
    setValor(venda?.valor_cents != null && Number.isFinite(venda.valor_cents) ? (venda.valor_cents / 100).toFixed(2) : "");
    setData(toDateInput(venda?.vendido_em));
    setOwnerId(venda?.owner_id ?? "");
    setPagamento(venda?.metodo_pagamento ?? "Pix");
    setDescricao(venda?.descricao ?? "");
    setCanal(venda?.canal || "manual");
    return () => { cancelled = true; };
  }, [open, venda?.id]);

  const selectedItem = useMemo(() => produtos.find((p) => p.id === itemId), [produtos, itemId]);

  function pickItem(id: string) {
    setItemId(id);
    const p = produtos.find((x) => x.id === id);
    if (p && (!valor || parseCurrencyToCents(valor) === 0)) {
      setValor(Number(p.preco || 0).toFixed(2));
    }
  }

  async function submit() {
    if (saving) return;
    const cents = parseCurrencyToCents(valor);
    if (!nome.trim()) return toast.error(t("sales.err_client_name", undefined, tr("Ingresa el nombre del cliente", "Informe o nome do cliente", "Enter the customer name")));
    if (!cents || cents <= 0) return toast.error(t("sales.err_valid_value", undefined, tr("Ingresa un valor válido", "Informe um valor válido", "Enter a valid amount")));
    if (!isEdit && numero.replace(/\D/g, "").length < 8) return toast.error(t("sales.err_client_whatsapp", undefined, tr("Ingresa el WhatsApp del cliente", "Informe o WhatsApp do cliente", "Enter the customer's WhatsApp")));
    const parsedDate = data ? new Date(`${data}T12:00:00`) : new Date(NaN);
    if (Number.isNaN(parsedDate.getTime())) {
      return toast.error(tr("Selecciona una fecha de venta válida", "Selecione uma data de venda válida", "Select a valid sale date"));
    }
    const vendidoEmIso = parsedDate.toISOString();

    setSaving(true);
    try {
      const itemFields = selectedItem
        ? { item_id: selectedItem.id, item_nome: selectedItem.nome, item_tipo: ((selectedItem.tipo as any) === "servico" ? "servico" : "produto") as "produto" | "servico" }
        : { item_id: undefined, item_nome: undefined, item_tipo: undefined };

      if (isEdit) {
        await update({ data: {
          id: venda!.id!,
          contato_nome: nome.trim(),
          descricao: descricao || null,
          valor_cents: cents,
          vendido_em: vendidoEmIso,
          owner_id: ownerId || null,
          metodo_pagamento: pagamento,
          canal: canal || "manual",
          item_id: itemFields.item_id ?? null,
          item_nome: itemFields.item_nome ?? null,
          item_tipo: itemFields.item_tipo ?? null,
        } });
        toast.success(t("sales.sale_updated", undefined, tr("Venta actualizada", "Venda atualizada", "Sale updated")));
      } else {
        await create({ data: {
          contato_nome: nome.trim(),
          contato_numero: numero,
          descricao: descricao || undefined,
          valor_cents: cents,
          vendido_em: vendidoEmIso,
          owner_id: ownerId || undefined,
          canal: canal || "manual",
          metodo_pagamento: pagamento,
          ...itemFields,
        } });
        toast.success(t("sales.sale_registered", undefined, tr("Venta registrada", "Venda registrada", "Sale registered")));
      }
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? t("sales.err_save_sale", undefined, tr("Error al guardar la venta", "Erro ao salvar venda", "Failed to save sale")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("sales.edit_sale", undefined, tr("Editar venta", "Editar venda", "Edit sale")) : t("sales.register_sale", undefined, tr("Registrar venta", "Registrar venda", "Register sale"))}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="venda-dialog-nome">{t("sales.client", undefined, tr("Cliente", "Cliente", "Customer"))} *</Label>
              <Input id="venda-dialog-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("sales.client_name_placeholder", undefined, tr("Nombre del cliente", "Nome do cliente", "Customer name"))} />
            </div>
            <div>
              <Label htmlFor="venda-dialog-numero">WhatsApp {isEdit ? "" : "*"}</Label>
              <Input id="venda-dialog-numero" value={numero} onChange={(e) => setNumero(e.target.value)} disabled={isEdit} placeholder="5511999999999" inputMode="numeric" />
            </div>
          </div>

          <div>
            <Label htmlFor="venda-dialog-item">{t("sales.catalog_item", undefined, tr("Artículo del catálogo", "Item do catálogo", "Catalog item"))}</Label>
            <Select value={itemId || "none"} onValueChange={(v) => pickItem(v === "none" ? "" : v)}>
              <SelectTrigger id="venda-dialog-item"><SelectValue placeholder={t("sales.select_item", undefined, tr("Selecciona un producto o servicio", "Selecione um produto ou serviço", "Select a product or service"))} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("sales.no_linked_item", undefined, tr("Sin artículo vinculado", "Sem item vinculado", "No linked item"))}</SelectItem>
                {produtos.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome} — {formatCurrency(Number(p.preco || 0))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="venda-dialog-valor">{t("sales.value", undefined, tr("Valor", "Valor", "Amount"))} ({currencySymbol}) *</Label>
              <Input id="venda-dialog-valor" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="1500.00" inputMode="decimal" />
            </div>
            <div>
              <Label htmlFor="venda-dialog-data">{t("sales.sale_date", undefined, tr("Fecha de la venta", "Data da venda", "Sale date"))}</Label>
              <Input id="venda-dialog-data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="venda-dialog-owner">{t("sales.seller", undefined, tr("Vendedor", "Vendedor", "Seller"))}</Label>
              <Select value={ownerId || "none"} onValueChange={(v) => setOwnerId(v === "none" ? "" : v)}>
                <SelectTrigger id="venda-dialog-owner"><SelectValue placeholder={t("common.select", undefined, tr("Selecciona", "Selecione", "Select"))} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("sales.not_assigned", undefined, tr("Sin asignar", "Não atribuído", "Unassigned"))}</SelectItem>
                  {members.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="venda-dialog-pagamento">{t("sales.payment", undefined, tr("Pago", "Pagamento", "Payment"))}</Label>
              <Select value={pagamento} onValueChange={setPagamento}>
                <SelectTrigger id="venda-dialog-pagamento"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAGAMENTOS.map((p) => <SelectItem key={p.value} value={p.value}>{t(p.labelKey, undefined, p.labelFallback)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="venda-dialog-canal">{t("sales.channel", undefined, tr("Canal (origen de la venta)", "Canal (origem da venda)", "Channel (sale origin)"))}</Label>
            <Select value={canal} onValueChange={setCanal}>
              <SelectTrigger id="venda-dialog-canal"><SelectValue placeholder={t("sales.select_origin", undefined, tr("Selecciona el origen", "Selecione a origem", "Select origin"))} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="manual">{t("sales.manual_registration", undefined, tr("Registro manual", "Cadastro manual", "Manual entry"))}</SelectItem>
                {CANAIS_MANUAIS.map((c) => (
                  <SelectItem key={c} value={c}>{CANAL_LABEL[c]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="venda-dialog-descricao">{t("sales.notes", undefined, tr("Observaciones", "Observações", "Notes"))}</Label>
            <Textarea id="venda-dialog-descricao" rows={3} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={t("sales.notes_placeholder", undefined, tr("Detalles de la negociación...", "Detalhes da negociação...", "Deal details..."))} />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>{t("common.cancel", undefined, tr("Cancelar", "Cancelar", "Cancel"))}</Button>
          <Button onClick={submit} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin mr-2" />}
            {isEdit ? t("common.save_changes", undefined, tr("Guardar cambios", "Salvar alterações", "Save changes")) : t("sales.register_sale", undefined, tr("Registrar venta", "Registrar venda", "Register sale"))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
