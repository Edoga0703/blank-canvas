import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ShoppingBag, Loader2, Download, Unplug, Package, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import {
  statusOlist,
  conectarOlist,
  desconectarOlist,
  importarClientesOlist,
  importarPedidosOlist,
  sincronizarProdutosOlist,
  definirAutoPedidoOlist,
} from "@/lib/olist.functions";

/** Painel do plugin Olist ERP (Tiny). */
export function OlistPanel() {
  const { tr } = useLanguage();
  const qc = useQueryClient();
  const status = useServerFn(statusOlist);
  const conectar = useServerFn(conectarOlist);
  const desconectar = useServerFn(desconectarOlist);
  const importar = useServerFn(importarClientesOlist);
  const importarPed = useServerFn(importarPedidosOlist);
  const syncProd = useServerFn(sincronizarProdutosOlist);
  const setAuto = useServerFn(definirAutoPedidoOlist);

  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ["olist-status"], queryFn: () => status() });

  async function run(fn: () => Promise<any>, ok: string) {
    setBusy(true);
    try {
      const r: any = await fn();
      toast.success(r?.resumo ? `${ok}: ${r.resumo}` : ok);
      qc.invalidateQueries({ queryKey: ["olist-status"] });
    } catch (e: any) {
      toast.error(e?.message ?? tr("No se pudo completar la acción.", "Não foi possível concluir.", "Could not complete action."));
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {tr("Cargando…", "Carregando…", "Loading…")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <ShoppingBag className="h-4 w-4 text-primary" /> Olist ERP (Tiny)
      </div>

      {!data?.conectado ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {tr(
              "En Olist ERP, entra en Configuración → General → Token de la API (pestaña Integraciones) y genera el token de acceso. Pégalo abajo.",
              "Na Olist ERP, acesse Configurações → Geral → Token da API (aba Integrações) e gere o Token de acesso. Cole abaixo.",
              "In Olist ERP, go to Settings → General → API Token (Integrations tab) and generate the access token. Paste it below.",
            )}
          </p>
          <div className="flex gap-2">
            <Input
              type="password"
              autoComplete="off"
              aria-label={tr("Token de acceso de la API", "Token de acesso da API", "API access token")}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={tr("Token de acceso de la API", "Token de acesso da API", "API access token")}
              className="h-9"
            />
            <Button
              type="button"
              size="sm"
              onClick={() =>
                run(
                  () => conectar({ data: { token: token.trim() } }).then((r) => { setToken(""); return r; }),
                  tr("Cuenta Olist conectada", "Conta Olist conectada", "Olist account connected"),
                )
              }
              disabled={busy || token.trim().length < 20}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Conectar", "Conectar", "Connect")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {tr("Conectado", "Conectado", "Connected")} • {tr("token", "token", "token")} {data.tokenMascarado}
            {data.ultimoResultado
              ? ` • ${tr("última sincronización:", "última sincronização:", "last sync:")} ${data.ultimoResultado}`
              : ""}
          </p>

          <div className="flex items-center justify-between rounded-lg border border-[var(--border)] p-2.5">
            <div>
              <p className="text-xs font-medium">
                {tr("Crear pedido en Olist al registrar venta", "Criar pedido na Olist ao registrar venda", "Create Olist order when recording a sale")}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Toda venta registrada en Capiconversa se convierte en pedido en Olist automáticamente.",
                  "Toda venda registrada no Capiconversa vira pedido na Olist automaticamente.",
                  "Every sale recorded in Capiconversa automatically becomes an order in Olist.",
                )}
              </p>
            </div>
            <Switch
              aria-label={tr("Crear pedido en Olist al registrar venta", "Criar pedido na Olist ao registrar venda", "Create Olist order when recording a sale")}
              checked={data.autoPedido !== false}
              disabled={busy}
              onCheckedChange={(v) =>
                run(
                  () => setAuto({ data: { ativo: v } }),
                  v ? tr("Activado", "Ativado", "Enabled") : tr("Desactivado", "Desativado", "Disabled"),
                )
              }
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => run(() => importar({ data: { paginas: 3 } }), tr("Clientes importados", "Clientes importados", "Customers imported"))} disabled={busy}>
              <Download className="h-4 w-4 mr-2" /> {tr("Importar clientes", "Importar clientes", "Import customers")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => run(() => syncProd({ data: { paginas: 3 } }), tr("Productos sincronizados", "Produtos sincronizados", "Products synced"))} disabled={busy}>
              <Package className="h-4 w-4 mr-2" /> {tr("Sincronizar productos", "Sincronizar produtos", "Sync products")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => run(() => importarPed({ data: { paginas: 2 } }), tr("Pedidos importados", "Pedidos importados", "Orders imported"))} disabled={busy}>
              <ReceiptText className="h-4 w-4 mr-2" /> {tr("Importar pedidos", "Importar pedidos", "Import orders")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => run(() => desconectar(), tr("Cuenta desconectada", "Conta desconectada", "Account disconnected"))} disabled={busy}>
              <Unplug className="h-4 w-4 mr-2" /> {tr("Desconectar", "Desconectar", "Disconnect")}
            </Button>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {tr(
              "Los pedidos importados se convierten en ventas en Comercial y notifican al equipo. En la ficha del contacto, la pestaña ",
              "Pedidos importados viram vendas no Comercial e notificam a equipe. No card do contato, a aba ",
              "Imported orders become sales in Commercial and notify the team. In the contact card, the ",
            )}
            <strong>{tr("Pedidos", "Pedidos", "Orders")}</strong>
            {tr(
              " muestra el estado y el seguimiento en tiempo real.",
              " mostra o status e o rastreio em tempo real.",
              " tab shows live status and tracking.",
            )}
          </p>
        </div>
      )}
    </div>
  );
}
