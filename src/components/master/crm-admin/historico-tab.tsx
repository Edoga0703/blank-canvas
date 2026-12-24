import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { listAdminLogRows } from "@/lib/admin-crm.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type LogRow = {
  id: string;
  trigger_key: string;
  numero: string | null;
  status: string;
  erro: string | null;
  mensagem: string | null;
  enviado_em: string;
};

export function HistoricoTab() {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const listar = useServerFn(listAdminLogRows);
  const [tipo, setTipo] = useState("todos");
  const [status, setStatus] = useState("todos");
  const [dias, setDias] = useState(30);
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reqRef = useRef(0);

  const tipos = [
    { id: "todos", label: tr("Todo", "Tudo", "All") },
    { id: "automacao", label: tr("Automatizaciones", "Automações", "Automations") },
    { id: "disparo", label: tr("Envíos masivos", "Disparos", "Broadcasts") },
  ];
  const statuses = [
    { id: "todos", label: tr("Todos", "Todos", "All") },
    { id: "enviado", label: tr("Enviados", "Enviados", "Sent") },
    { id: "erro", label: tr("Con error", "Com erro", "Failed") },
  ];
  const periodos = [
    { id: 7, label: tr("7 días", "7 dias", "7 days") },
    { id: 30, label: tr("30 días", "30 dias", "30 days") },
    { id: 90, label: tr("90 días", "90 dias", "90 days") },
  ];

  const loadLogs = useCallback(async () => {
    const reqId = ++reqRef.current;
    setRows(null);
    setLoadError(null);
    try {
      const r = await listar({ data: { tipo, status, dias } });
      if (reqId === reqRef.current) setRows(r as LogRow[]);
    } catch (e: any) {
      if (reqId === reqRef.current) {
        setRows([]);
        setLoadError(
          e?.message ||
            tr("Error al cargar el historial de envíos.", "Erro ao carregar o histórico de envios.", "Failed to load delivery history.")
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, status, dias]);

  useEffect(() => {
    void loadLogs();
    return () => {
      reqRef.current += 1;
    };
  }, [loadLogs]);

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs border transition-colors ${
      active ? "text-white" : "text-muted-foreground border-[color:var(--hairline)]"
    }`;
  const chipStyle = (active: boolean) =>
    active ? { background: "var(--brand)", borderColor: "var(--brand)" } : undefined;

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
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tipos.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tipo === t.id}
            onClick={() => setTipo(t.id)}
            className={chip(tipo === t.id)}
            style={chipStyle(tipo === t.id)}
          >
            {t.label}
          </button>
        ))}
        <span className="w-px h-5 bg-[color:var(--hairline)] mx-1" aria-hidden="true" />
        {statuses.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={status === s.id}
            onClick={() => setStatus(s.id)}
            className={chip(status === s.id)}
            style={chipStyle(status === s.id)}
          >
            {s.label}
          </button>
        ))}
        <span className="w-px h-5 bg-[color:var(--hairline)] mx-1" aria-hidden="true" />
        {periodos.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={dias === p.id}
            onClick={() => setDias(p.id)}
            className={chip(dias === p.id)}
            style={chipStyle(dias === p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {rows === null ? (
        <div className="py-10 grid place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      ) : loadError ? (
        <div role="alert" className="p-4 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadLogs()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" /> {mt("Tentar novamente")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">{mt("Nenhum envio neste filtro.")}</p>
      ) : (
        <div className="divide-y rounded-md border border-[color:var(--hairline)]">
          {rows.map((l) => (
            <div key={l.id} className="p-3 flex flex-wrap items-center gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">
                  {l.trigger_key.startsWith("disparo:")
                    ? `${tr("Envío masivo", "Disparo", "Broadcast")} · ${l.trigger_key.slice("disparo:".length)}`
                    : l.trigger_key}
                  {l.numero ? ` · ${l.numero}` : ""}
                </p>
                <p className="text-xs text-muted-foreground truncate">{l.erro ?? l.mensagem ?? "—"}</p>
              </div>
              <Badge variant={l.status === "enviado" ? "secondary" : "destructive"}>{formatLogStatus(l.status)}</Badge>
              <span className="text-xs text-muted-foreground">{formatDate(l.enviado_em)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
