import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { brand } from "@/config/brand";
import {
  listRecentBillingEvents, getBillingGateway, setBillingGateway,
} from "@/lib/billing.functions";
import { useMasterT } from "@/lib/i18n/master-translations";

export const Route = createFileRoute("/master/configuracoes")({
  head: () => ({ meta: [{ title: `${brand.name} — Cobrança` }] }),
  component: ConfigPage,
});

function ConfigPage() {
  const { mt } = useMasterT();
  const getEvents = useServerFn(listRecentBillingEvents);
  const getGateway = useServerFn(getBillingGateway);
  const saveGateway = useServerFn(setBillingGateway);

  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<any[]>([]);
  const [portalUrl, setPortalUrl] = useState<string>("");
  const [savingGateway, setSavingGateway] = useState(false);

  useEffect(() => {
    void (async () => {
      const [e, g] = await Promise.allSettled([getEvents(), getGateway()]);
      if (e.status === "fulfilled") setEvents(e.value);
      else toast.error(`Eventos: ${e.reason?.message ?? e.reason}`);
      if (g.status === "fulfilled") {
        setPortalUrl((g.value as any).portalUrl ?? "");
      }
      setLoading(false);
    })();
  }, []);

  async function salvarGateway() {
    setSavingGateway(true);
    try {
      await saveGateway({ data: { gateway: "manual", portalUrl } });
      toast.success("Configuração salva");
    } catch (err: any) {
      toast.error(err?.message ?? "Não consegui salvar");
    } finally {
      setSavingGateway(false);
    }
  }

  return (
    <div className="space-y-5 w-full animate-in fade-in duration-200">
      <div>
        <h1 className="font-display text-[24px] font-semibold tracking-tight leading-tight">{mt("Cobrança Manual / USD")}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {mt("Configuração de cobrança manual (Zelle, Pago Móvil, Binance Pay USDT) e histórico de eventos.")}
        </p>
      </div>

      <Card className="p-5 rounded-2xl border-[color:var(--hairline)] space-y-3">
        <div>
          <h2 className="font-semibold text-[15px]">{mt("Modo de cobrança padrão")}</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Cobrança manual / USD (Zelle, Pago Móvil e Binance Pay USDT) com conciliação pelo painel Master.
          </p>
        </div>
        <div className="grid sm:grid-cols-[1fr_auto] gap-2 items-center">
          <Input
            value={portalUrl}
            onChange={(e) => setPortalUrl(e.target.value)}
            placeholder="Link do portal de assinatura ou suporte de pagamento — opcional"
            className="text-[12px]"
          />
          <Button size="sm" onClick={salvarGateway} disabled={savingGateway}>
            {savingGateway ? <Loader2 className="size-3.5 animate-spin" /> : mt("Salvar")}
          </Button>
        </div>
      </Card>

      <div className="grid gap-4 items-start">

        <Card className="p-5 rounded-2xl border-[color:var(--hairline)] space-y-3">
          <h3 className="text-sm font-semibold">{mt("Últimos eventos recebidos")}</h3>
          {loading ? (
            <div className="grid place-items-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div>
          ) : events.length === 0 ? (
            <p className="text-xs text-muted-foreground">{mt("Nenhum webhook recebido ainda.")}</p>
          ) : (
            <ul className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 text-xs border border-[color:var(--hairline)] rounded-lg px-2.5 py-1.5">
                  {e.processed && !e.error
                    ? <CheckCircle2 className="size-3.5 text-emerald-600 shrink-0" />
                    : <AlertCircle className="size-3.5 text-amber-600 shrink-0" />}
                  <span className="font-mono text-[10px] uppercase">{e.provider}</span>
                  <span className="truncate">{e.event_type}</span>
                  <span className="text-muted-foreground truncate">{e.buyer_email || "—"}</span>
                  {e.error && <span className="text-amber-600 truncate">{e.error}</span>}
                  <span className="text-muted-foreground ml-auto whitespace-nowrap">
                    {new Date(e.created_at).toLocaleString("pt-BR")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
