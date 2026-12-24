import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plug, ExternalLink, MessageCircle } from "lucide-react";
import type { AdminCrmStatus } from "@/lib/admin-crm.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type Props = {
  workspace: AdminCrmStatus["workspace"];
  busy: string | null;
  onCreate: () => void;
};

const OK = ["connected", "open", "conectado"];

export function ConnectionHeader({ workspace, busy, onCreate }: Props) {
  const { mt } = useMasterT();
  const { tr } = useLanguage();
  const conexao = workspace?.conexao ?? null;
  const statusNorm = (conexao?.status ?? "").toLowerCase();
  const conectado = !!conexao && OK.includes(statusNorm);
  const statusLabel = conectado
    ? tr("Conectado", "Conectado", "Connected")
    : statusNorm === "connecting" || statusNorm === "conectando"
      ? tr("Conectando", "Conectando", "Connecting")
      : tr("Desconectado", "Desconectado", "Disconnected");

  function abrirCrm(rota: string) {
    if (!workspace) return;
    try {
      sessionStorage.setItem("master_impersonate_company", workspace.id);
    } catch {
      /* ignore */
    }
    window.location.href = rota;
  }

  if (!workspace) {
    return (
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 font-medium">
          <Plug className="h-4 w-4" aria-hidden="true" /> {mt("Espaço comercial interno")}
        </div>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Crea el espacio interno para usar el CRM con tu WhatsApp comercial. Funciona como una cuenta de cliente, pero visible solo para ti.",
            "Crie o espaço interno para usar o CRM com o seu WhatsApp comercial. Ele funciona como uma conta de cliente, só que visível apenas para você.",
            "Create the internal workspace to use the CRM with your sales WhatsApp. It works like a client account, visible only to you."
          )}
        </p>
        <Button type="button" disabled={busy === "ws"} onClick={onCreate}>
          {busy === "ws" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {mt("Criar espaço interno")}
        </Button>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${
                conectado ? "bg-emerald-500" : conexao ? "bg-amber-500" : "bg-rose-500"
              }`}
            />
            <p className="font-medium truncate">{workspace.nome}</p>
            {conexao ? (
              <Badge variant="secondary">
                {conexao.instance_name} · {statusLabel}
              </Badge>
            ) : (
              <Badge variant="destructive">{mt("sem número conectado")}</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {conectado
              ? tr(
                  "Este es el WhatsApp comercial: las automatizaciones y los envíos masivos usan la misma conversación que tú atiendes.",
                  "Este é o WhatsApp comercial: as automações e disparos usam a mesma conversa que você atende.",
                  "This is your sales WhatsApp: automations and broadcasts use the same conversation thread you handle."
                )
              : conexao
                ? tr(
                    "El número existe, pero no está conectado. Reconéctalo para volver a enviar.",
                    "O número existe mas não está conectado. Reconecte para voltar a enviar.",
                    "The number exists but is not connected. Reconnect it to resume sending."
                  )
                : tr(
                    "Conecta un número dentro de este espacio para habilitar automatizaciones y envíos masivos.",
                    "Conecte um número dentro deste espaço para liberar automações e disparos.",
                    "Connect a number inside this workspace to enable automations and broadcasts."
                  )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => abrirCrm("/app/conexao")}>
            <Plug className="h-4 w-4" aria-hidden="true" /> {mt("Conexões")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => abrirCrm("/app/conversas")}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> {mt("Conversas")}
          </Button>
          <Button type="button" size="sm" onClick={() => abrirCrm("/app/crm")}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> {mt("Abrir meu CRM comercial")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
