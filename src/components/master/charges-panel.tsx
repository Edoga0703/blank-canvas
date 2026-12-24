import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Loader2, RefreshCw, CheckCircle2, Search } from "lucide-react";
import { listChargesMaster, markChargePaidMaster, syncChargeMaster } from "@/lib/billing-checkout.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

const brl = (c: number) => ((c ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const usd = (c: number) => ((c ?? 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
function metodoLabel(metodo: string | null | undefined) {
  if (metodo === "pix") return "PIX";
  if (metodo === "card") return "Cartão";
  if (metodo === "binance_usdt") return "Binance Pay USDT";
  if (metodo === "zelle") return "Zelle (USD)";
  if (metodo === "pago_movil") return "Pago Móvil";
  return metodo || "Manual";
}

const STATUS: { id: string | null; label: string }[] = [
  { id: null, label: "Todas" },
  { id: "pending", label: "Aguardando" },
  { id: "paid", label: "Pagas" },
  { id: "failed", label: "Falhas" },
  { id: "canceled", label: "Canceladas" },
];

/** Cobranças geradas pelo checkout manual / USD. */
export function ChargesPanel() {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const listFn = useServerFn(listChargesMaster);
  const markFn = useServerFn(markChargePaidMaster);
  const syncFn = useServerFn(syncChargeMaster);

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadReqRef = useRef(0);

  const statusOptions: { id: string | null; label: string }[] = [
    { id: null, label: tr("Todas", "Todas", "All") },
    { id: "pending", label: tr("Pendientes", "Aguardando", "Pending") },
    { id: "paid", label: tr("Pagadas", "Pagas", "Paid") },
    { id: "failed", label: tr("Fallidas", "Falhas", "Failed") },
    { id: "canceled", label: tr("Canceladas", "Canceladas", "Canceled") },
  ];

  async function load() {
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const data = (await listFn({ data: { status, busca } })) as any;
      if (reqId === loadReqRef.current) setRows(data);
    } catch (e: any) {
      if (reqId === loadReqRef.current) toast.error(e?.message ?? tr("Error al cargar", "Erro ao carregar", "Failed to load"));
    } finally {
      if (reqId === loadReqRef.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [status]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold">{mt("Cobranças do checkout")}</h2>
          <p className="text-[12px] text-muted-foreground">{mt("Cobranças geradas dentro do sistema (Manual / USD).")}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {statusOptions.map((s) => (
            <Button
              key={s.id ?? "all"}
              size="sm"
              variant={status === s.id ? "default" : "outline"}
              onClick={() => setStatus(s.id)}
            >
              {s.label}
            </Button>
          ))}
          <Input
            className="w-44 h-9"
            placeholder={mt("Buscar empresa")}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
          <Button variant="outline" size="icon" className="size-9" onClick={() => load()} aria-label={mt("Buscar")}>
            <Search className="size-4" />
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid place-items-center py-14">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground rounded-2xl border-[color:var(--hairline)]">
          {mt("Nenhuma cobrança gerada pelo checkout próprio.")}
        </Card>
      ) : (
        <div className="space-y-2">
          {rows.map((c) => (
            <Card key={c.id} className="p-4 flex items-center gap-3 flex-wrap rounded-2xl border-[color:var(--hairline)]">
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate flex items-center gap-2">
                  <span>{c.company?.nome ?? "—"}</span>
                  {c.provider === "manual_usd" && (
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 bg-amber-500/10">
                      USD Manual
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {c.descricao} · {c.metodo === "card" ? tr("Tarjeta", "Cartão", "Card") : metodoLabel(c.metodo)} · {c.origem}
                  {c.ciclo_ref ? ` · ${tr("ciclo", "ciclo", "cycle")} ${c.ciclo_ref}` : ""}
                </div>
                {c.erro && <div className="text-xs text-destructive truncate">{c.erro}</div>}
              </div>
              <div className="text-sm text-muted-foreground">{new Date(c.created_at).toLocaleDateString(localeCode)}</div>
              <div className="font-semibold">
                {c.provider === "manual_usd" ? usd(c.total_cents) : brl(c.total_cents)}
              </div>
              <Badge
                variant={c.status === "paid" ? "default" : "outline"}
                className={c.status === "paid" ? "bg-emerald-600 hover:bg-emerald-600" : ""}
              >
                {c.status}
              </Badge>
              {c.status !== "paid" && (
                <div className="flex gap-1">
                  {c.provider !== "manual_usd" && (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={tr("Sincronizar estado del cobro", "Sincronizar status da cobrança", "Sync charge status")}
                      disabled={busyId === c.id}
                      onClick={async () => {
                        setBusyId(c.id);
                        try {
                          const r: any = await syncFn({ data: { id: c.id } });
                          toast.success(tr(`Estado: ${r?.status}`, `Status: ${r?.status}`, `Status: ${r?.status}`));
                          await load();
                        } catch (e: any) {
                          toast.error(e?.message ?? tr("Error al sincronizar", "Erro ao sincronizar", "Sync failed"));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <RefreshCw className="size-3.5" />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === c.id}
                    onClick={async () => {
                      if (!confirm(tr("¿Marcar este cobro como pagado manualmente?", "Dar baixa manual nesta cobrança?", "Mark this charge as manually paid?"))) return;
                      setBusyId(c.id);
                      try {
                        await markFn({ data: { id: c.id } });
                        toast.success(tr("Pago manual registrado", "Baixa registrada", "Manual payment recorded"));
                        await load();
                      } catch (e: any) {
                        toast.error(e?.message ?? tr("Error al registrar pago", "Erro ao registrar baixa", "Failed to record payment"));
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    <CheckCircle2 className="size-3.5 mr-1" /> {tr("Pago manual", "Baixa manual", "Mark paid")}
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
