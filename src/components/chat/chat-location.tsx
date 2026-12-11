import { MapPin, ExternalLink, Navigation, Copy, Forward } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { parseLocationText, type ParsedLocation } from "@/lib/location-format";

export { parseLocationText, type ParsedLocation };

export function ChatLocation({
  loc,
  outbound,
  onForward,
}: {
  loc: ParsedLocation;
  outbound?: boolean;
  onForward?: () => void;
}) {
  const { t } = useLanguage();
  const d = 0.004;
  const bbox = `${loc.lng - d},${loc.lat - d},${loc.lng + d},${loc.lat + d}`;
  const embed = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${loc.lat},${loc.lng}`;
  const googleMapsUrl = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
  const wazeUrl = `https://waze.com/ul?ll=${loc.lat},${loc.lng}&navigate=yes`;

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    const copyText = loc.label
      ? `${loc.label} (${loc.lat}, ${loc.lng})\n${googleMapsUrl}`
      : `${loc.lat}, ${loc.lng}\n${googleMapsUrl}`;
    try {
      await navigator.clipboard.writeText(copyText);
      toast.success(t("chat.location_copied", undefined, "Ubicación copiada"));
    } catch {
      toast.error(t("common.copy_failed", undefined, "No se pudo copiar"));
    }
  }

  return (
    <div
      className={`mb-1.5 w-[260px] max-w-full overflow-hidden rounded-xl border ${
        outbound ? "border-white/20 bg-background/95" : "border-black/10 bg-background"
      } text-foreground shadow-sm`}
    >
      <div className="relative">
        <iframe
          title={t("chat.location_received", undefined, "Ubicación")}
          src={embed}
          loading="lazy"
          className="block h-[140px] w-full border-0"
        />
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          title={t("chat.open_google_maps", undefined, "Abrir en Google Maps")}
          aria-label={t("chat.open_google_maps", undefined, "Abrir en Google Maps")}
          className="absolute inset-0 cursor-pointer"
        />
      </div>

      <div className="px-2.5 py-2 space-y-2">
        <div className="flex items-start gap-1.5">
          <MapPin className="size-3.5 shrink-0 text-primary mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-[11.5px] font-semibold leading-tight truncate">
              {loc.label || t("chat.shared_location", undefined, "Ubicación compartida")}
            </div>
            <div className="text-[10px] text-muted-foreground font-mono truncate">
              {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-muted/60 px-2 py-1.5 text-[11px] font-medium text-foreground hover:bg-muted transition"
          >
            <ExternalLink className="size-3 shrink-0 text-primary" />
            <span className="truncate">Google Maps</span>
          </a>

          <a
            href={wazeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-muted/60 px-2 py-1.5 text-[11px] font-medium text-foreground hover:bg-muted transition"
          >
            <Navigation className="size-3 shrink-0 text-sky-500" />
            <span className="truncate">Waze</span>
          </a>

          <button
            type="button"
            onClick={(e) => void handleCopy(e)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-muted/40 px-2 py-1 text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition ${
              onForward ? "" : "col-span-2"
            }`}
          >
            <Copy className="size-3 shrink-0" />
            <span className="truncate">{t("common.copy", undefined, "Copiar")}</span>
          </button>

          {onForward && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onForward();
              }}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-muted/40 px-2 py-1 text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition"
            >
              <Forward className="size-3 shrink-0" />
              <span className="truncate">{t("chat.forward", undefined, "Reenviar")}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
