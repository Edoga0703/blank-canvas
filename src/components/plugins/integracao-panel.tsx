import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plug, Unplug, Download, Send, Bell, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { INTEGRACOES } from "@/lib/integracoes/catalogo";
import {
  statusIntegracao,
  conectarIntegracao,
  desconectarIntegracao,
  definirAutoEnvioIntegracao,
  testarAvisoIntegracao,
  importarClientesIntegracao,
  importarPedidosIntegracao,
  enviarContatosIntegracao,
} from "@/lib/integracoes.functions";

/** Painel padrão das integrações por chave (cola a chave e usa). */
export function IntegracaoPanel({ servico }: { servico: string }) {
  const { tr } = useLanguage();
  const meta = INTEGRACOES[servico];
  const qc = useQueryClient();

  const status = useServerFn(statusIntegracao);
  const conectar = useServerFn(conectarIntegracao);
  const desconectar = useServerFn(desconectarIntegracao);
  const setAuto = useServerFn(definirAutoEnvioIntegracao);
  const testar = useServerFn(testarAvisoIntegracao);
  const impClientes = useServerFn(importarClientesIntegracao);
  const impPedidos = useServerFn(importarPedidosIntegracao);
  const envContatos = useServerFn(enviarContatosIntegracao);

  const [campos, setCampos] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["integracao", servico],
    queryFn: () => status({ data: { servico } }),
    enabled: !!meta,
  });

  if (!meta) return null;

  async function run(fn: () => Promise<any>, ok: string) {
    setBusy(true);
    try {
      const r: any = await fn();
      toast.success(r?.resumo ? `${ok}: ${r.resumo}` : ok);
      qc.invalidateQueries({ queryKey: ["integracao", servico] });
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

  const preenchido = meta.campos.every((c) => (campos[c.id] ?? "").trim().length > 2);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Plug className="h-4 w-4 text-primary" /> {meta.nome}
      </div>

      {!data?.conectado ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{meta.ajuda}</p>
          {meta.campos.map((c) => (
            <Input
              key={c.id}
              value={campos[c.id] ?? ""}
              type={c.tipo === "senha" ? "password" : "text"}
              autoComplete={c.tipo === "senha" ? "off" : undefined}
              aria-label={c.label}
              onChange={(e) => setCampos((v) => ({ ...v, [c.id]: e.target.value }))}
              placeholder={c.placeholder ?? c.label}
              className="h-9"
            />
          ))}
          <Button
            type="button"
            size="sm"
            disabled={busy || !preenchido}
            onClick={() =>
              run(
                () =>
                  conectar({ data: { servico, campos } }).then((r) => {
                    setCampos({});
                    return r;
                  }),
                tr(`${meta.nome} conectado`, `${meta.nome} conectado`, `${meta.nome} connected`),
              )
            }
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Conectar", "Conectar", "Connect")}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-emerald-600">{tr("Conectado", "Conectado", "Connected")}</div>
              <div className="text-[11px] text-muted-foreground truncate">
                {data.chaveMascarada || tr("clave guardada de forma segura", "chave salva com segurança", "key saved securely")}
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => run(() => desconectar({ data: { servico } }), tr("Integración desconectada", "Integração desconectada", "Integration disconnected"))}
            >
              <Unplug className="h-4 w-4 mr-1" /> {tr("Desconectar", "Desconectar", "Disconnect")}
            </Button>
          </div>

          {meta.autoVenda && (
            <div className="flex items-center justify-between rounded-lg border px-3 py-2">
              <div className="text-xs">
                <div className="font-medium">{tr("Enviar ventas automáticamente", "Enviar vendas automaticamente", "Send sales automatically")}</div>
                <div className="text-muted-foreground">
                  {tr(
                    `Cada venta registrada se envía a ${meta.nome}.`,
                    `Cada venda registrada vai para o ${meta.nome}.`,
                    `Every recorded sale is sent to ${meta.nome}.`,
                  )}
                </div>
              </div>
              <Switch
                aria-label={tr("Enviar ventas automáticamente", "Enviar vendas automaticamente", "Send sales automatically")}
                checked={data.autoEnvio !== false}
                disabled={busy}
                onCheckedChange={(v) =>
                  run(
                    () => setAuto({ data: { servico, ativo: v } }),
                    v
                      ? tr("Envío automático activado", "Envio automático ligado", "Auto-send enabled")
                      : tr("Envío automático desactivado", "Envio automático desligado", "Auto-send disabled"),
                  )
                }
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {meta.acoes.includes("testar-aviso") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => testar({ data: { servico } }), tr("Aviso enviado", "Aviso enviado", "Test alert sent"))}
              >
                <Bell className="h-4 w-4 mr-1" /> {tr("Enviar prueba", "Enviar teste", "Send test")}
              </Button>
            )}
            {meta.acoes.includes("importar-clientes") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => impClientes({ data: { servico } }), tr("Clientes importados", "Clientes importados", "Customers imported"))}
              >
                <Download className="h-4 w-4 mr-1" /> {tr("Importar clientes", "Importar clientes", "Import customers")}
              </Button>
            )}
            {meta.acoes.includes("importar-pedidos") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => impPedidos({ data: { servico } }), tr("Pedidos importados", "Pedidos importados", "Orders imported"))}
              >
                <ReceiptText className="h-4 w-4 mr-1" /> {tr("Importar pedidos", "Importar pedidos", "Import orders")}
              </Button>
            )}
            {meta.acoes.includes("enviar-contatos") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => envContatos({ data: { servico } }), tr("Contactos enviados", "Contatos enviados", "Contacts sent"))}
              >
                <Send className="h-4 w-4 mr-1" /> {tr("Enviar contactos", "Enviar contatos", "Send contacts")}
              </Button>
            )}
          </div>

          {data.ultimoResultado && (
            <p className="text-[11px] text-muted-foreground">
              {tr("Última acción:", "Última ação:", "Last action:")} {data.ultimoResultado}
            </p>
          )}
        </div>
      )}

      {meta.rodape && <p className="text-[11px] text-muted-foreground">{meta.rodape}</p>}
    </div>
  );
}
