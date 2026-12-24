import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, AlertTriangle, RefreshCw } from "lucide-react";
import { getAdminOverviewData, type AdminCrmStatus } from "@/lib/admin-crm.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type Overview = {
  clientes: number;
  trial: number;
  ativos: number;
  inadimplentes: number;
  inativos: number;
  envios7d: number;
  falhas7d: number;
  semTelefone: number;
};

export function OverviewTab({ status }: { status: AdminCrmStatus }) {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const fetchOverview = useServerFn(getAdminOverviewData);
  const [ov, setOv] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reqRef = useRef(0);

  const loadOverview = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const r = await fetchOverview();
      if (reqId === reqRef.current) setOv(r.overview as Overview);
    } catch (e: any) {
      if (reqId === reqRef.current) {
        setOv(null);
        setLoadError(
          e?.message ||
            tr(
              "No pudimos calcular los indicadores en este momento.",
              "Não foi possível calcular os indicadores agora.",
              "Could not calculate metrics right now."
            )
        );
      }
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadOverview();
    return () => {
      reqRef.current += 1;
    };
  }, [loadOverview]);

  const alertas: { id: string; text: string }[] = [];
  if (!status.workspace?.conexao) {
    alertas.push({
      id: "no-wa",
      text: tr(
        "Ningún número de WhatsApp conectado en el espacio interno.",
        "Nenhum número de WhatsApp conectado no espaço interno.",
        "No WhatsApp number connected in the internal workspace."
      ),
    });
  }
  if (status.automacoes.length && status.automacoes.every((a) => !a.ativo)) {
    alertas.push({
      id: "auto-off",
      text: tr(
        "Todas las automatizaciones están desactivadas.",
        "Todas as automações estão desligadas.",
        "All automations are turned off."
      ),
    });
  }
  if (ov?.falhas7d) {
    alertas.push({
      id: "fails-7d",
      text: tr(
        `${ov.falhas7d.toLocaleString(localeCode)} envío(s) fallaron en los últimos 7 días.`,
        `${ov.falhas7d.toLocaleString(localeCode)} envio(s) falharam nos últimos 7 dias.`,
        `${ov.falhas7d.toLocaleString(localeCode)} delivery(ies) failed in the last 7 days.`
      ),
    });
  }
  if (ov?.semTelefone) {
    alertas.push({
      id: "no-phone",
      text: tr(
        `${ov.semTelefone.toLocaleString(localeCode)} cliente(s) sin teléfono registrado.`,
        `${ov.semTelefone.toLocaleString(localeCode)} cliente(s) sem telefone cadastrado.`,
        `${ov.semTelefone.toLocaleString(localeCode)} client(s) without a phone number.`
      ),
    });
  }

  const cards: { id: string; label: string; value: number }[] = ov
    ? [
        { id: "clientes", label: tr("Clientes", "Clientes", "Clients"), value: ov.clientes },
        { id: "trial", label: tr("En prueba", "Em teste", "On trial"), value: ov.trial },
        { id: "ativos", label: tr("Activos", "Ativos", "Active"), value: ov.ativos },
        { id: "inadimplentes", label: tr("Con pago pendiente", "Inadimplentes", "Past due"), value: ov.inadimplentes },
        { id: "inativos", label: tr("Inactivos (15+ días)", "Inativos (15+ dias)", "Inactive (15+ days)"), value: ov.inativos },
        { id: "envios7d", label: tr("Envíos (7 días)", "Envios (7 dias)", "Sends (7 days)"), value: ov.envios7d },
      ]
    : [];

  const formatLogStatus = (s: string) =>
    s === "enviado"
      ? tr("Enviado", "Enviado", "Sent")
      : s === "erro"
        ? tr("Error", "Erro", "Error")
        : s;

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(localeCode);
  };

  return (
    <div className="space-y-4">
      {loading ? (
        <Card className="p-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {mt("Calculando indicadores…")}
        </Card>
      ) : loadError || !ov ? (
        <Card role="alert" className="p-4 flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20">
          <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError || tr("No se pudieron cargar los indicadores.", "Não foi possível carregar os indicadores.", "Failed to load metrics.")}</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadOverview()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" /> {mt("Tentar novamente")}
          </Button>
        </Card>
      ) : (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
          {cards.map((c) => (
            <Card key={c.id} className="p-4">
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className="text-2xl font-semibold">{c.value.toLocaleString(localeCode)}</p>
            </Card>
          ))}
        </div>
      )}

      {alertas.length > 0 && (
        <Card className="p-4 space-y-2">
          <p className="font-medium text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden="true" /> {mt("Pontos de atenção")}
          </p>
          <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
            {alertas.map((a) => (
              <li key={a.id}>{a.text}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4">
        <p className="font-medium text-sm mb-2">{mt("Últimos envios")}</p>
        {status.logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{mt("Nenhum envio ainda.")}</p>
        ) : (
          <div className="space-y-1.5">
            {status.logs.slice(0, 8).map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between gap-3 text-xs border-b border-[color:var(--hairline)] pb-1.5"
              >
                <span className="font-medium">{l.trigger_key}</span>
                <span className="text-muted-foreground truncate flex-1">{l.erro ?? l.mensagem}</span>
                <Badge variant={l.status === "enviado" ? "secondary" : "destructive"}>{formatLogStatus(l.status)}</Badge>
                <span className="text-muted-foreground">{formatDate(l.enviado_em)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
