import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { sendManualLeadConversionFn } from "@/lib/meta-capi.functions";
import { useLanguage } from "@/lib/i18n/context";
import { openMediaLightbox } from "@/components/chat/media-lightbox";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  ExternalLink,
  Copy,
  Send,
  Loader2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Tag,
  Radio,
  Megaphone,
} from "lucide-react";

interface LeadAdReferralCardProps {
  card: any;
  onConversionSent?: () => void;
}

export function LeadAdReferralCard({ card, onConversionSent }: LeadAdReferralCardProps) {
  const { tr } = useLanguage();
  const sendConversion = useServerFn(sendManualLeadConversionFn);
  const [sending, setSending] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<string>("QualifiedLead");
  const [expanded, setExpanded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const extras = card?.campos_extras || {};
  const adRef = extras.ad_referral || null;
  const mediaUrl = adRef?.media_url || adRef?.thumbnail_url || adRef?.image_url || "";

  useEffect(() => {
    setImgFailed(false);
  }, [mediaUrl]);
  const ctwaClid = card?.ctwa_clid || adRef?.ctwa_clid || extras.ctwa_clid || null;
  const fbclid = card?.fbclid || extras.fbclid || extras.browser_tracking?.fbc || null;
  const gclid = card?.gclid || extras.gclid || null;

  const utms = [
    { label: "source", val: card?.utm_source || extras.utm_source },
    { label: "medium", val: card?.utm_medium || extras.utm_medium },
    { label: "campaign", val: card?.utm_campaign || extras.utm_campaign },
    { label: "content", val: card?.utm_content || extras.utm_content },
    { label: "term", val: card?.utm_term || extras.utm_term },
  ].filter((u) => Boolean(u.val));

  const hasTracking = Boolean(
    adRef ||
    ctwaClid ||
    fbclid ||
    gclid ||
    card?.meta_lead_id ||
    utms.length > 0 ||
    card?.canal_entrada === "ads_meta" ||
    card?.canal_entrada === "ads_google"
  );

  if (!hasTracking) {
    return null;
  }

  function copy(text: string, label: string) {
    if (!navigator?.clipboard?.writeText) {
      toast.error(
        tr(
          "No se pudo copiar al portapapeles.",
          "Não foi possível copiar para a área de transferência.",
          "Could not copy to clipboard."
        )
      );
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        toast.success(tr(`${label} copiado`, `${label} copiado`, `${label} copied`));
      })
      .catch(() => {
        toast.error(
          tr(
            "No se pudo copiar al portapapeles.",
            "Não foi possível copiar para a área de transferência.",
            "Could not copy to clipboard."
          )
        );
      });
  }

  async function handleSendManualConversion() {
    setSending(true);
    try {
      const res = await sendConversion({
        data: {
          cardId: card.id,
          eventName: selectedEvent as any,
          value: Number(card.valor) || undefined,
        },
      });

      if (!res.ok) {
        throw new Error(
          res.error ||
            tr(
              "No se pudo enviar el evento a Meta.",
              "Falha ao enviar evento para a Meta.",
              "Failed to send event to Meta."
            )
        );
      }

      toast.success(
        tr(
          `¡Conversión '${selectedEvent}' atribuida con éxito en Meta Ads!`,
          `Conversão '${selectedEvent}' atribuída com sucesso no Meta Ads!`,
          `Conversion '${selectedEvent}' attributed successfully in Meta Ads!`
        )
      );
      if (onConversionSent) onConversionSent();
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "Error al enviar evento CAPI.",
            "Erro no envio CAPI.",
            "Error sending CAPI event."
          )
      );
    } finally {
      setSending(false);
    }
  }

  const headline = adRef?.headline || adRef?.title || "";
  const body = adRef?.body || adRef?.description || "";
  const sourceUrl = adRef?.source_url || (adRef?.source_id ? `https://facebook.com/ads/experience/preview/?source_id=${adRef.source_id}` : "");

  return (
    <div className="rounded-lg border border-blue-500/25 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm">
            <Radio className="size-3.5" />
          </span>
          <div>
            <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              {tr("Rastreo de anuncio Meta Ads", "Rastreamento de Anúncio Meta Ads", "Meta Ads Ad Tracking")}
              {ctwaClid && (
                <span className="rounded bg-blue-600/10 text-blue-700 dark:text-blue-300 px-1.5 py-0.2 text-[10px] font-medium">
                  Click to WhatsApp
                </span>
              )}
            </h4>
            <p className="text-[10px] text-muted-foreground">
              {tr(
                "Lead originado de campaña con atribución Conversions API",
                "Lead originado de campanha com atribuição Conversions API",
                "Lead from a campaign with Conversions API attribution"
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? tr("Ocultar detalles de rastreo", "Ocultar detalhes de rastreamento", "Hide tracking details")
              : tr("Mostrar detalles de rastreo", "Mostrar detalhes de rastreamento", "Show tracking details")
          }
          title={
            expanded
              ? tr("Ocultar detalles", "Ocultar detalhes", "Hide details")
              : tr("Mostrar detalles", "Mostrar detalhes", "Show details")
          }
          className="text-muted-foreground hover:text-foreground text-xs p-1"
        >
          {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
      </div>

      {/* Ad Preview Card */}
      {adRef && (
        <div className="flex gap-3 rounded-md border border-border bg-background p-2.5 items-start">
          {mediaUrl && !imgFailed ? (
            <button
              type="button"
              onClick={() =>
                openMediaLightbox({
                  url: mediaUrl,
                  tipo: "image",
                  nome: headline || tr("Anuncio Meta Ads", "Anúncio Meta Ads", "Meta Ads Ad"),
                })
              }
              title={tr("Ampliar imagen del anuncio", "Ampliar imagem do anúncio", "Expand ad image")}
              className="group relative size-14 shrink-0 overflow-hidden rounded border border-border bg-muted focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            >
              <img
                src={mediaUrl}
                alt={headline || tr("Anuncio", "Anúncio", "Ad")}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                onError={() => setImgFailed(true)}
              />
            </button>
          ) : (
            <div
              className="size-14 shrink-0 rounded border border-border bg-muted/70 flex items-center justify-center text-muted-foreground/70"
              title={tr("Vista previa del anuncio no disponible", "Prévia do anúncio indisponível", "Ad preview unavailable")}
            >
              <Megaphone className="size-5" />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            {headline && <div className="text-xs font-semibold text-foreground truncate">{headline}</div>}
            {body && <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">{body}</p>}
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-muted-foreground">
              {adRef.source_id && <span>ID: <code className="font-mono">{adRef.source_id}</code></span>}
              {sourceUrl && (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                >
                  {tr("Ver anuncio", "Ver anúncio", "View ad")} <ExternalLink className="size-2.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UTMs Tags */}
      {utms.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {utms.map((u) => (
            <span
              key={u.label}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[10px] text-muted-foreground"
            >
              <Tag className="size-2.5 text-primary opacity-70" />
              <strong className="text-foreground">{u.label}:</strong> {u.val}
            </span>
          ))}
        </div>
      )}

      {/* Details & Click IDs (Collapsible) */}
      {expanded && (
        <div className="space-y-2 pt-2 border-t border-border/60 text-[11px]">
          {ctwaClid && (
            <div className="flex items-center justify-between gap-2 p-1.5 rounded bg-background border border-border">
              <span className="text-muted-foreground">CTWA Clid:</span>
              <code className="font-mono text-[10px] truncate max-w-[200px]" title={ctwaClid}>
                {ctwaClid}
              </code>
              <button
                type="button"
                onClick={() => copy(ctwaClid, "CTWA Clid")}
                aria-label={tr("Copiar CTWA Clid", "Copiar CTWA Clid", "Copy CTWA Clid")}
                title={tr("Copiar CTWA Clid", "Copiar CTWA Clid", "Copy CTWA Clid")}
                className="text-muted-foreground hover:text-foreground p-0.5"
              >
                <Copy className="size-3" />
              </button>
            </div>
          )}

          {fbclid && (
            <div className="flex items-center justify-between gap-2 p-1.5 rounded bg-background border border-border">
              <span className="text-muted-foreground">FBCLID:</span>
              <code className="font-mono text-[10px] truncate max-w-[200px]" title={fbclid}>
                {fbclid}
              </code>
              <button
                type="button"
                onClick={() => copy(fbclid, "FBCLID")}
                aria-label={tr("Copiar FBCLID", "Copiar FBCLID", "Copy FBCLID")}
                title={tr("Copiar FBCLID", "Copiar FBCLID", "Copy FBCLID")}
                className="text-muted-foreground hover:text-foreground p-0.5"
              >
                <Copy className="size-3" />
              </button>
            </div>
          )}

          {gclid && (
            <div className="flex items-center justify-between gap-2 p-1.5 rounded bg-background border border-border">
              <span className="text-muted-foreground">GCLID:</span>
              <code className="font-mono text-[10px] truncate max-w-[200px]" title={gclid}>
                {gclid}
              </code>
              <button
                type="button"
                onClick={() => copy(gclid, "GCLID")}
                aria-label={tr("Copiar GCLID", "Copiar GCLID", "Copy GCLID")}
                title={tr("Copiar GCLID", "Copiar GCLID", "Copy GCLID")}
                className="text-muted-foreground hover:text-foreground p-0.5"
              >
                <Copy className="size-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Manual Conversion Action */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
        <select
          value={selectedEvent}
          onChange={(e) => setSelectedEvent(e.target.value)}
          aria-label={tr("Evento de conversión Meta", "Evento de conversão Meta", "Meta conversion event")}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs flex-1 max-w-[195px]"
        >
          <option value="LeadSubmitted">
            {tr("LeadSubmitted (Nuevo Lead)", "LeadSubmitted (Novo Lead)", "LeadSubmitted (New Lead)")}
          </option>
          <option value="QualifiedLead">
            {tr("QualifiedLead (Lead Calificado)", "QualifiedLead (Lead Qualificado)", "QualifiedLead (Qualified Lead)")}
          </option>
          <option value="AppointmentBooked">
            {tr("AppointmentBooked (Cita Agendada)", "AppointmentBooked (Agendamento)", "AppointmentBooked (Appointment Booked)")}
          </option>
          <option value="InitiateCheckout">
            {tr("InitiateCheckout (En Negociación)", "InitiateCheckout (Em Negociação)", "InitiateCheckout (In Negotiation)")}
          </option>
          <option value="OrderCreated">
            {tr("OrderCreated (Pedido Creado)", "OrderCreated (Pedido Criado)", "OrderCreated (Order Created)")}
          </option>
          <option value="Purchase">
            {tr("Purchase (Venta Cerrada)", "Purchase (Venda Fechada)", "Purchase (Closed Sale)")}
          </option>
        </select>

        <Button
          size="sm"
          variant="outline"
          onClick={handleSendManualConversion}
          disabled={sending}
          className="h-8 text-xs gap-1.5 bg-background hover:bg-muted"
        >
          {sending ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3 text-blue-600" />}
          {tr("Atribuir Conversión Meta", "Atribuir Conversão Meta", "Attribute Meta Conversion")}
        </Button>
      </div>
    </div>
  );
}
