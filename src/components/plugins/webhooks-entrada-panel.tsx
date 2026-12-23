import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  listarInboundWebhooks,
  criarInboundWebhook,
  excluirInboundWebhook,
  alternarInboundWebhook,
} from "@/lib/webhooks-entrada.functions";
import { Webhook, Copy, Trash2, Plus, Loader2, Check } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";

/** Painel do plugin Webhooks de Entrada: gerencia URLs de captura de leads. */
export function WebhooksEntradaPanel() {
  const { tr } = useLanguage();
  const qc = useQueryClient();
  const listar = useServerFn(listarInboundWebhooks);
  const criar = useServerFn(criarInboundWebhook);
  const excluir = useServerFn(excluirInboundWebhook);
  const alternar = useServerFn(alternarInboundWebhook);
  const [nome, setNome] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [copiado, setCopiado] = useState<string | null>(null);

  const { data: hooks, isLoading } = useQuery({
    queryKey: ["inbound-webhooks"],
    queryFn: () => listar(),
  });

  const urlBase = typeof window !== "undefined" ? window.location.origin : "";

  async function onCriar() {
    if (!nome.trim()) return;
    setSalvando(true);
    try {
      await criar({ data: { nome: nome.trim() } });
      setNome("");
      qc.invalidateQueries({ queryKey: ["inbound-webhooks"] });
      toast.success(tr("Webhook creado.", "Webhook criado.", "Webhook created."));
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al crear el webhook.", "Erro ao criar.", "Error creating webhook."));
    } finally {
      setSalvando(false);
    }
  }

  async function copiar(token: string) {
    try {
      await navigator.clipboard.writeText(`${urlBase}/api/public/hooks/${token}`);
      setCopiado(token);
      toast.success(tr("URL copiada.", "URL copiada.", "URL copied."));
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      toast.error(tr("No se pudo copiar la URL.", "Não foi possível copiar a URL.", "Could not copy URL."));
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {tr(
          "Recibe leads desde cualquier herramienta (RD Station, Typeform, hojas de cálculo, tu sitio web) con un simple ",
          "Receba leads de qualquer ferramenta (RD Station, Typeform, planilhas, seu site) com um simples ",
          "Receive leads from any tool (RD Station, Typeform, spreadsheets, your website) with a simple ",
        )}
        <b>POST</b>
        {tr(
          ". Cada lead entra directo a la primera etapa del embudo comercial.",
          ". Cada lead cai direto na primeira etapa do funil comercial.",
          ". Each lead lands directly in the first stage of the sales pipeline.",
        )}
      </p>

      <div className="flex gap-2">
        <Input
          aria-label={tr("Nombre del webhook", "Nome do webhook", "Webhook name")}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && nome.trim() && !salvando) {
              e.preventDefault();
              void onCriar();
            }
          }}
          placeholder={tr("Ej.: Formulario del sitio", "Ex.: Formulário do site", "e.g. Website form")}
          className="h-8 text-xs"
          maxLength={80}
        />
        <Button
          type="button"
          size="sm"
          aria-label={tr("Crear webhook", "Criar webhook", "Create webhook")}
          onClick={onCriar}
          disabled={salvando || !nome.trim()}
        >
          {salvando ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-4"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
      ) : !hooks?.length ? (
        <p className="text-xs text-muted-foreground text-center py-3">
          {tr("Aún no has creado ningún webhook.", "Nenhum webhook criado ainda.", "No webhooks created yet.")}
        </p>
      ) : (
        <div className="space-y-2">
          {hooks.map((h: any) => (
            <div key={h.id} className="rounded-lg border p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Webhook className="size-3.5 shrink-0 text-primary" />
                  <span className="text-xs font-medium truncate">{h.nome}</span>
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    · {h.total_recebidos ?? 0} {tr("recibidos", "recebidos", "received")}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Switch
                    aria-label={tr(`Activar o desactivar ${h.nome}`, `Ativar ou desativar ${h.nome}`, `Toggle ${h.nome}`)}
                    checked={!!h.ativo}
                    onCheckedChange={async (v) => {
                      try {
                        await alternar({ data: { id: h.id, ativo: v } });
                        qc.invalidateQueries({ queryKey: ["inbound-webhooks"] });
                      } catch (e: any) {
                        toast.error(e?.message ?? tr("Error al actualizar el webhook.", "Erro ao atualizar webhook.", "Error updating webhook."));
                      }
                    }}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={tr(`Eliminar ${h.nome}`, `Excluir ${h.nome}`, `Delete ${h.nome}`)}
                    onClick={async () => {
                      try {
                        await excluir({ data: { id: h.id } });
                        qc.invalidateQueries({ queryKey: ["inbound-webhooks"] });
                        toast.success(tr("Webhook eliminado.", "Webhook excluído.", "Webhook deleted."));
                      } catch (e: any) {
                        toast.error(e?.message ?? tr("Error al eliminar el webhook.", "Erro ao excluir webhook.", "Error deleting webhook."));
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <code className="flex-1 text-[10px] bg-muted rounded px-1.5 py-1 truncate">
                  POST {urlBase}/api/public/hooks/{h.token}
                </code>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  aria-label={tr("Copiar URL del webhook", "Copiar URL do webhook", "Copy webhook URL")}
                  onClick={() => void copiar(h.token)}
                >
                  {copiado === h.token ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <details className="text-[11px] text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">
          {tr("Ejemplo de envío", "Exemplo de envio", "Request example")}
        </summary>
        <pre className="mt-1 bg-muted rounded p-2 overflow-x-auto text-[10px]">{`curl -X POST <url-do-webhook> \\
  -H "Content-Type: application/json" \\
  -d '{"numero":"5511999999999","nome":"Maria","mensagem":"Quero orçamento"}'`}</pre>
        <p className="mt-1">
          {tr(
            "Campos aceptados: numero (obligatorio), nome, email, mensagem, valor, utm_source, utm_medium, utm_campaign, origem.",
            "Campos aceitos: numero (obrigatório), nome, email, mensagem, valor, utm_source, utm_medium, utm_campaign, origem.",
            "Accepted fields: numero (required), nome, email, mensagem, valor, utm_source, utm_medium, utm_campaign, origem.",
          )}
        </p>
      </details>
    </div>
  );
}
