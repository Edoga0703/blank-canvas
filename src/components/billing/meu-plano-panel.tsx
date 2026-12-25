import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  getMyBillingSummary, previewCheckout, createCheckoutCharge, checkChargeStatus, cancelMyCharge,
  requestPaymentLink,
} from "@/lib/billing-checkout.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { brand } from "@/config/brand";
import { usePlanFeatures } from "@/hooks/use-plan-features";
import { useLanguage } from "@/lib/i18n/context";
import { formatCurrencyCode } from "@/lib/i18n/currencies";
import {
  Loader2, Minus, Plus, QrCode, CreditCard, Copy, Clock, ExternalLink,
  Sparkles, ShieldCheck, Users, Wifi, RefreshCw,
} from "lucide-react";

export function MeuPlanoPanel() {
  const { currency: activeCurrency, formatDate, formatNumber, tr } = useLanguage();
  const brl = (cents: number, moeda?: string | null) =>
    formatCurrencyCode(Number(cents || 0) / 100, moeda || data?.plano?.moeda || activeCurrency);
  const summaryFn = useServerFn(getMyBillingSummary);
  const previewFn = useServerFn(previewCheckout);
  const createFn = useServerFn(createCheckoutCharge);
  const checkFn = useServerFn(checkChargeStatus);
  const cancelFn = useServerFn(cancelMyCharge);
  const linkFn = useServerFn(requestPaymentLink);
  const plano = usePlanFeatures();
  const [pedindoLink, setPedindoLink] = useState(false);

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [incluirPlano, setIncluirPlano] = useState(true);
  const [preview, setPreview] = useState<{ items: any[]; total_cents: number } | null>(null);
  const [gerando, setGerando] = useState<"pix" | "card" | null>(null);
  const [charge, setCharge] = useState<any>(null);
  const pollRef = useRef<any>(null);

  async function load() {
    setLoading(true);
    try {
      const res: any = await summaryFn();
      setData(res);
      const pendente = (res.charges ?? []).find((c: any) => c.status === "pending");
      if (pendente) setCharge(pendente);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al cargar", "Erro ao carregar", "Failed to load"));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  const cartItems = useMemo(
    () => Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => ({ tipo: "addon" as const, id, quantidade: q })),
    [cart],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!data) return;
      if (!incluirPlano && cartItems.length === 0) { setPreview(null); return; }
      try {
        const res: any = await previewFn({ data: { items: cartItems, incluirPlano } });
        if (alive) setPreview(res);
      } catch { /* ignora enquanto o usuário mexe no carrinho */ }
    })();
    return () => { alive = false; };
  }, [cart, incluirPlano, data]);

  // Enquanto houver cobrança pendente na tela, verifica o pagamento.
  useEffect(() => {
    if (!charge || charge.status !== "pending") return;
    pollRef.current = setInterval(async () => {
      try {
        const res: any = await checkFn({ data: { id: charge.id } });
        if (res?.status === "paid") {
          clearInterval(pollRef.current);
          toast.success(tr("¡Pago confirmado!", "Pagamento confirmado!", "Payment confirmed!"));
          setCharge(null); setCart({});
          await load();
        }
      } catch { /* silencioso */ }
    }, 8000);
    return () => clearInterval(pollRef.current);
  }, [charge?.id, charge?.status]);

  async function solicitarPagamento(motivo: string) {
    setPedindoLink(true);
    try {
      const res: any = await linkFn({ data: { motivo } });
      if (res?.url) {
        window.open(res.url, "_blank", "noopener");
        toast.success(tr("Abrimos la página de pago en una nueva pestaña.", "Abrimos a página de pagamento em uma nova aba.", "We opened the payment page in a new tab."));
      } else {
        toast.info(tr("Cobro generado. Actualiza la página para ver los detalles.", "Cobrança gerada. Atualize a página para ver os detalhes.", "Charge generated. Refresh the page to view details."));
        await load();
      }
    } catch (e: any) {
      toast.error(e?.message ?? tr("No se pudo generar el pago", "Não foi possível gerar o pagamento", "Could not generate payment"));
    } finally {
      setPedindoLink(false);
    }
  }

  async function gerar(metodo: "pix" | "card") {
    setGerando(metodo);
    try {
      const res: any = await createFn({ data: { items: cartItems, incluirPlano, metodo } });
      setCharge(res);
      if (metodo === "card" && res?.payment_url) window.open(res.payment_url, "_blank", "noopener");
      toast.success(tr("Cobro generado", "Cobrança gerada", "Charge created"));
    } catch (e: any) {
      toast.error(e?.message ?? tr("No se pudo generar el cobro", "Não foi possível gerar a cobrança", "Could not create charge"));
    } finally {
      setGerando(null);
    }
  }

  if (loading) {
    return <div className="grid place-items-center py-24"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!data) return null;

  const sub = data.subscription;
  const proxima = sub?.proxima_cobranca || sub?.current_period_end;
  const creditosIlimitados = !data.creditosIA?.total || data.creditosIA.total >= 1_000_000;
  const provider = String(sub?.provider ?? "manual");
  const statusSub = String(sub?.status ?? "");
  const externo =
    !["manual", "manual_usd", "interno"].includes(provider) &&
    ["active", "ativa", "paid", "authorized"].includes(statusSub) &&
    data.company?.status_cobranca !== "trial";
  const gateway = String(data.gateway ?? "manual");
  const providerLabel = provider === "manual_usd" ? "USD Manual" : "Manual";
  const METODO_LABEL: Record<string, string> = {
    card: tr("Tarjeta de crédito", "Cartão de crédito", "Credit card"),
    credit_card: tr("Tarjeta de crédito", "Cartão de crédito", "Credit card"),
    cartao: tr("Tarjeta de crédito", "Cartão de crédito", "Credit card"),
    pix: "PIX",
    boleto: "Boleto",
    manual: tr("Pago manual", "Pagamento manual", "Manual payment"),
  };
  const metodoAtual = METODO_LABEL[String(sub?.metodo_pagamento ?? "").toLowerCase()] ?? tr("No informado", "Não informado", "Not specified");
  const portalUrl = data.gatewayPortalUrl as string | null;

  return (
    <div className="space-y-6 w-full">
      <div className="grid md:grid-cols-3 gap-4">
        <Card className="md:col-span-2 p-0 overflow-hidden border-0 bg-primary bg-[linear-gradient(135deg,var(--primary)_0%,color-mix(in_oklab,var(--primary)_82%,transparent)_55%,color-mix(in_oklab,var(--primary)_62%,transparent)_100%)] text-primary-foreground">
          <div className="p-6 relative">
            <div className="absolute -right-10 -top-10 size-40 rounded-full bg-primary-foreground/10" aria-hidden />
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider opacity-90">
              <Sparkles className="size-4" /> {tr("Plan activo", "Plano ativo", "Active plan")}
            </div>
            <h1 className="text-3xl font-bold mt-2">
              {data.plano?.nome ??
                (data.company?.status_cobranca === "ativo"
                  ? tr("Plan Personalizado / Ilimitado", "Plano Personalizado / Ilimitado", "Custom / Unlimited Plan")
                  : tr("Sin plan", "Sem plano", "No plan"))}
            </h1>
            <p className="text-sm opacity-90 mt-1">
              {tr(
                `¡Felicidades! Tu cuenta de ${brand.name} está activa y lista para vender más.`,
                `Parabéns! Sua conta ${brand.name} está ativa e pronta para vender mais.`,
                `Great! Your ${brand.name} account is active and ready to grow.`,
              )}
            </p>
            <div className="flex items-end gap-2 mt-4">
              <span className="text-4xl font-extrabold">{brl(data.planoValorCents)}</span>
              <span className="opacity-80 text-sm pb-1">{tr("/mes", "/mês", "/mo")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <Badge className="bg-primary-foreground/15 hover:bg-primary-foreground/15 text-primary-foreground border-0 capitalize">
                <ShieldCheck className="size-3.5 mr-1" />{" "}
                {data.company?.status_cobranca === "ativo" || !data.company?.status_cobranca
                  ? tr("Activo", "Ativo", "Active")
                  : data.company.status_cobranca}
              </Badge>
              {proxima && (
                <Badge className="bg-primary-foreground/15 hover:bg-primary-foreground/15 text-primary-foreground border-0">
                  {tr("Renueva el", "Renova em", "Renews on")} {formatDate(proxima)}
                </Badge>
              )}
              <Badge className="bg-primary-foreground/15 hover:bg-primary-foreground/15 text-primary-foreground border-0">
                <Users className="size-3.5 mr-1" /> {plano.usage.usuarios}/
                {Number(plano.limites.usuarios) >= 1_000_000 ? "∞" : plano.limites.usuarios}{" "}
                {tr("usuarios", "usuários", "users")}
              </Badge>
              <Badge className="bg-primary-foreground/15 hover:bg-primary-foreground/15 text-primary-foreground border-0">
                <Wifi className="size-3.5 mr-1" /> {plano.usage.instancias}/
                {Number(plano.limites.instancias) >= 1_000_000 ? "∞" : plano.limites.instancias}{" "}
                {tr("conexiones WhatsApp", "conexões WhatsApp", "WhatsApp connections")}
              </Badge>
              {data.creditosIA && (
                <Badge className="bg-primary-foreground/15 hover:bg-primary-foreground/15 text-primary-foreground border-0">
                  <Sparkles className="size-3.5 mr-1" />
                  {creditosIlimitados
                    ? tr("Créditos de IA ilimitados", "Créditos de IA ilimitados", "Unlimited AI credits")
                    : `${formatNumber(Math.max(0, Number(data.creditosIA.saldo ?? 0)))} ${tr("créditos de IA disponibles", "créditos de IA disponíveis", "AI credits available")}`}
                </Badge>
              )}
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">{tr("Adicionales activos", "Adicionais ativos", "Active add-ons")}</div>
          {data.addons.length === 0 ? (
            <p className="text-sm text-muted-foreground mt-2">
              {tr("Ningún adicional contratado. Añade usuarios o conexiones abajo.", "Nenhum adicional contratado. Adicione usuários ou conexões abaixo.", "No active add-ons. Add users or connections below.")}
            </p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {data.addons.map((a: any) => (
                <li key={a.id} className="flex justify-between gap-2">
                  <span className="truncate">{a.quantidade}x {a.addon_product?.nome}</span>
                  <span className="text-muted-foreground">{brl((a.addon_product?.preco_cents ?? 0) * a.quantidade)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg">{tr("Forma de pago", "Forma de pagamento", "Payment method")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr("Método actual:", "Método atual:", "Current method:")} <b className="text-foreground">{metodoAtual}</b>
              {proxima && <> · {tr("próximo cobro el", "próxima cobrança em", "next charge on")} {formatDate(proxima)}</>}
            </p>
          </div>
          <Badge variant="secondary" className="capitalize">{providerLabel}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {tr(
            "¿Tarjeta sin límite, vencida o pago rechazado? Cambia la tarjeta y solicita el cobro nuevamente — no hace falta cancelar la suscripción.",
            "Cartão sem limite, cartão vencido ou pagamento recusado? Troque o cartão e solicite a cobrança novamente — não é preciso cancelar a assinatura.",
            "Card declined or expired? Update your card and retry payment — no need to cancel your subscription.",
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={pedindoLink}
            onClick={() => {
              if (portalUrl) window.open(portalUrl, "_blank", "noopener");
              else void solicitarPagamento("alterar_metodo");
            }}
          >
            <CreditCard className="size-4 mr-1.5" /> {tr("Cambiar forma de pago", "Alterar forma de pagamento", "Change payment method")}
          </Button>
          <Button disabled={pedindoLink} onClick={() => void solicitarPagamento("nova_tentativa")}>
            {pedindoLink ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <RefreshCw className="size-4 mr-1.5" />}
            {tr("Solicitar pago nuevamente", "Solicitar pagamento novamente", "Retry payment")}
          </Button>
        </div>
      </Card>

      {externo ? (
        <Card className="p-5 text-sm text-muted-foreground">
          {tr("Tu suscripción se procesa vía", "Sua assinatura é processada via", "Your subscription is processed via")}{" "}
          <b className="capitalize text-foreground">{providerLabel}</b>.{" "}
          {tr(
            "Usa los botones de arriba para pagar o gestionar el cobro. Para contratar adicionales, habla con soporte.",
            "Use os botões acima para pagar ou gerenciar a cobrança. Para contratar adicionais, fale com o suporte.",
            "Use the buttons above to pay or manage billing. Contact support to add extras.",
          )}
        </Card>
      ) : charge && charge.status === "pending" ? (
        <Card className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <Clock className="size-4 text-amber-600" />
            <h2 className="font-semibold">
              {tr("Cobro esperando pago", "Cobrança aguardando pagamento", "Charge awaiting payment")} — {brl(charge.total_cents)}
            </h2>
          </div>
          <p className="text-sm text-muted-foreground mb-4">{charge.descricao}</p>

          {charge.metodo === "pix" ? (
            <div className="flex flex-col sm:flex-row gap-5 items-start">
              {charge.pix_qrcode && (
                <img
                  src={charge.pix_qrcode.startsWith("data:") ? charge.pix_qrcode : `data:image/png;base64,${charge.pix_qrcode}`}
                  alt={tr("Código QR PIX para pago de mensualidad", "QR Code PIX para pagamento da mensalidade", "PIX QR Code for subscription payment")}
                  className="size-48 rounded-lg border bg-white p-2"
                />
              )}
              <div className="flex-1 min-w-0 space-y-3">
                <div className="text-sm font-medium">{tr("PIX copiar y pegar", "PIX copia e cola", "PIX copy & paste")}</div>
                <div className="text-[11px] font-mono break-all bg-muted rounded-md p-3 max-h-28 overflow-auto">
                  {charge.pix_copia_cola ?? "—"}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" onClick={() => {
                    navigator.clipboard.writeText(charge.pix_copia_cola ?? "")
                      .then(() => toast.success(tr("Código copiado", "Código copiado", "Code copied")))
                      .catch(() => toast.error(tr("No se pudo copiar el código.", "Não foi possível copiar o código.", "Could not copy code.")));
                  }}>
                    <Copy className="size-4 mr-1.5" /> {tr("Copiar código", "Copiar código", "Copy code")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={async () => {
                    try {
                      const res: any = await checkFn({ data: { id: charge.id } });
                      if (res?.status === "paid") { toast.success(tr("¡Pago confirmado!", "Pagamento confirmado!", "Payment confirmed!")); setCharge(null); await load(); }
                      else toast.info(tr("Todavía no identificamos el pago.", "Ainda não identificamos o pagamento.", "Payment not detected yet."));
                    } catch (e: any) {
                      toast.error(e?.message || tr("Error al verificar el pago.", "Erro ao verificar pagamento.", "Error verifying payment."));
                    }
                  }}>
                    {tr("Ya pagué", "Já paguei", "I already paid")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={async () => {
                    try {
                      await cancelFn({ data: { id: charge.id } });
                      setCharge(null);
                      await load();
                    } catch (e: any) {
                      toast.error(e?.message || tr("Error al cancelar el cobro.", "Erro ao cancelar cobrança.", "Error canceling charge."));
                    }
                  }}>{tr("Cancelar cobro", "Cancelar cobrança", "Cancel charge")}</Button>
                </div>
                <p className="text-xs text-muted-foreground">{tr("La liberación es automática en cuanto ingrese el pago.", "A liberação é automática assim que o pagamento cair.", "Activation is automatic as soon as payment settles.")}</p>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 flex-wrap">
              {charge.payment_url && (
                <Button asChild><a href={charge.payment_url} target="_blank" rel="noreferrer"><ExternalLink className="size-4 mr-1.5" /> {tr("Pagar con tarjeta", "Pagar com cartão", "Pay with card")}</a></Button>
              )}
              <Button variant="ghost" onClick={async () => {
                try {
                  await cancelFn({ data: { id: charge.id } });
                  setCharge(null);
                  await load();
                } catch (e: any) {
                  toast.error(e?.message || tr("Error al cancelar el cobro.", "Erro ao cancelar cobrança.", "Error canceling charge."));
                }
              }}>
                {tr("Cancelar cobro", "Cancelar cobrança", "Cancel charge")}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-6 space-y-5">
          <div>
            <h2 className="font-semibold text-lg">{tr("Armar pago", "Montar pagamento", "Build payment")}</h2>
            <p className="text-sm text-muted-foreground">{tr("Elige los adicionales. Todo se suma en un solo cobro.", "Escolha os adicionais. Tudo é somado em uma única cobrança.", "Select add-ons. Everything is combined into a single charge.")}</p>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={incluirPlano} onChange={(e) => setIncluirPlano(e.target.checked)} className="size-4" />
            {tr("Incluir mensualidad del plan", "Incluir mensalidade do plano", "Include plan subscription")} ({brl(data.planoValorCents)})
          </label>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.catalogo.map((p: any) => {
              const qtd = cart[p.id] ?? 0;
              return (
                <div key={p.id} className="border rounded-xl p-4 flex flex-col gap-3 h-full">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.nome}</div>
                    {p.descricao && <div className="text-xs text-muted-foreground line-clamp-3 mt-0.5">{p.descricao}</div>}
                    <div className="text-sm font-semibold mt-2">{brl(p.preco_cents)}<span className="text-xs font-normal text-muted-foreground">{tr("/mes", "/mês", "/mo")}</span></div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5">
                    <Button variant="outline" size="icon" className="size-8" aria-label={`${tr("Quitar", "Remover", "Remove")} ${p.nome}`}
                      onClick={() => setCart({ ...cart, [p.id]: Math.max(0, qtd - 1) })}>
                      <Minus className="size-3.5" />
                    </Button>
                    <span className="w-6 text-center text-sm font-medium">{qtd}</span>
                    <Button variant="outline" size="icon" className="size-8" aria-label={`${tr("Agregar", "Adicionar", "Add")} ${p.nome}`}
                      onClick={() => setCart({ ...cart, [p.id]: qtd + 1 })}>
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <Separator />

          <div className="space-y-2">
            {(preview?.items ?? []).map((i: any, idx: number) => (
              <div key={idx} className="flex justify-between text-sm">
                <span>{i.quantidade > 1 ? `${i.quantidade}x ` : ""}{i.nome}</span>
                <span className="text-muted-foreground">{brl(i.total_cents)}</span>
              </div>
            ))}
            <div className="flex justify-between font-bold text-lg pt-2 border-t">
              <span>{tr("Total", "Total", "Total")}</span>
              <span>{brl(preview?.total_cents ?? 0)}</span>
            </div>
          </div>

          <div className="flex gap-2 flex-wrap">
            <Button disabled={!preview?.total_cents || !!gerando} onClick={() => gerar("pix")}>
              {gerando === "pix" ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <QrCode className="size-4 mr-1.5" />}
              {tr("Pagar con PIX", "Pagar com PIX", "Pay with PIX")}
            </Button>
            <Button variant="outline" disabled={!preview?.total_cents || !!gerando} onClick={() => gerar("card")}>
              {gerando === "card" ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <CreditCard className="size-4 mr-1.5" />}
              {tr("Pagar con tarjeta", "Pagar com cartão", "Pay with card")}
            </Button>
          </div>
        </Card>
      )}

    </div>
  );
}
