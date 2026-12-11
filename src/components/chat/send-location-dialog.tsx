import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bookmark, Crosshair, ExternalLink, Link2, Loader2, MapPin, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/context";
import { sendWhatsappLocation } from "@/lib/whatsapp.functions";

type SavedPlace = {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
};

/**
 * Extrae latitud/longitud desde enlaces de Google Maps (@lat,lng, ?q=lat,lng, !3dLAT!4dLNG, ?ll=lat,lng)
 * o coordenadas escritas directamente ("-23.5505, -46.6333").
 */
export function parseCoordsFromInput(raw: string): { lat: number; lng: number } | null {
  const s = String(raw || "").trim();
  if (!s) return null;

  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i,
    /[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/i,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i,
    /\/search\/(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/i,
    /(-?\d{1,2}\.\d{3,})[,\s]+(-?\d{1,3}\.\d{3,})/,
  ];

  for (const rx of patterns) {
    const m = s.match(rx);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function getStorageKey(companyId?: string | null) {
  return `capiversa_saved_locations_${companyId || "default"}`;
}

export function SendLocationDialog({
  open,
  onOpenChange,
  numero,
  contatoNome,
  replyToMessageId,
  instanceId,
  companyId,
  onSent,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  numero: string;
  contatoNome?: string | null;
  replyToMessageId?: string | null;
  instanceId?: string | null;
  companyId?: string | null;
  onSent?: () => void;
}) {
  const { t } = useLanguage();
  const sendLocFn = useServerFn(sendWhatsappLocation);

  const [linkInput, setLinkInput] = useState("");
  const [latStr, setLatStr] = useState("");
  const [lngStr, setLngStr] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [locating, setLocating] = useState(false);
  const [sending, setSending] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);

  useEffect(() => {
    if (!open) {
      setLinkInput("");
      setLatStr("");
      setLngStr("");
      setName("");
      setAddress("");
      setLocating(false);
      return;
    }
    try {
      const raw = localStorage.getItem(getStorageKey(companyId));
      const parsed = raw ? JSON.parse(raw) : [];
      setSavedPlaces(Array.isArray(parsed) ? parsed : []);
    } catch {
      setSavedPlaces([]);
    }
  }, [open, companyId]);

  const parsedLat = Number(latStr.replace(",", "."));
  const parsedLng = Number(lngStr.replace(",", "."));
  const hasValidCoords =
    latStr.trim() !== "" &&
    lngStr.trim() !== "" &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  function handleLinkOrCoordsChange(val: string) {
    setLinkInput(val);
    const coords = parseCoordsFromInput(val);
    if (coords) {
      setLatStr(coords.lat.toFixed(6));
      setLngStr(coords.lng.toFixed(6));
    }
  }

  function handleUseCurrentLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error(t("chat.geolocation_unsupported", undefined, "Tu navegador no soporta geolocalización."));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatStr(pos.coords.latitude.toFixed(6));
        setLngStr(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success(t("chat.location_detected", undefined, "Ubicación detectada."));
      },
      (err) => {
        setLocating(false);
        toast.error(
          err.code === 1
            ? t("chat.location_permission_denied", undefined, "Permiso de ubicación denegado en el navegador.")
            : t("chat.location_detect_failed", undefined, "No se pudo obtener tu ubicación actual."),
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function saveCurrentPlace() {
    if (!hasValidCoords) return;
    const label = name.trim() || address.trim() || `${parsedLat.toFixed(4)}, ${parsedLng.toFixed(4)}`;
    const next: SavedPlace[] = [
      {
        id: `${Date.now()}`,
        name: label,
        address: address.trim() || undefined,
        lat: parsedLat,
        lng: parsedLng,
      },
      ...savedPlaces.filter((p) => !(Math.abs(p.lat - parsedLat) < 0.0001 && Math.abs(p.lng - parsedLng) < 0.0001)),
    ].slice(0, 6);
    setSavedPlaces(next);
    try {
      localStorage.setItem(getStorageKey(companyId), JSON.stringify(next));
      toast.success(t("chat.location_saved", undefined, "Ubicación guardada en frecuentes."));
    } catch {
      // noop
    }
  }

  function removeSavedPlace(id: string) {
    const next = savedPlaces.filter((p) => p.id !== id);
    setSavedPlaces(next);
    try {
      localStorage.setItem(getStorageKey(companyId), JSON.stringify(next));
    } catch {
      // noop
    }
  }

  async function handleSend() {
    if (!hasValidCoords || sending) return;
    setSending(true);
    try {
      await sendLocFn({
        data: {
          numero,
          contatoNome: contatoNome ?? null,
          latitude: parsedLat,
          longitude: parsedLng,
          name: name.trim() || null,
          address: address.trim() || null,
          replyToMessageId: replyToMessageId ?? null,
          instanceId: instanceId ?? null,
        },
      });
      toast.success(t("chat.location_sent", undefined, "Ubicación enviada"));
      onSent?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? t("chat.location_send_error", undefined, "No se pudo enviar la ubicación"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" />
            <span>{t("chat.send_location_title", undefined, "Enviar ubicación")}</span>
          </DialogTitle>
          <DialogDescription>
            {t(
              "chat.send_location_desc",
              undefined,
              "Usa tu ubicación actual, pega un enlace de Google Maps o ingresa las coordenadas manualmente.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUseCurrentLocation}
              disabled={locating}
              className="w-full justify-center gap-2"
            >
              {locating ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4 text-primary" />}
              <span>{t("chat.use_my_location", undefined, "Usar mi ubicación actual")}</span>
            </Button>
          </div>

          {savedPlaces.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("chat.saved_locations", undefined, "Ubicaciones frecuentes")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {savedPlaces.map((p) => (
                  <div
                    key={p.id}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 pl-2.5 pr-1 py-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLatStr(p.lat.toFixed(6));
                        setLngStr(p.lng.toFixed(6));
                        setName(p.name);
                        setAddress(p.address || "");
                      }}
                      className="inline-flex items-center gap-1 hover:text-primary font-medium truncate max-w-[160px]"
                    >
                      <MapPin className="size-3 shrink-0 text-primary" />
                      <span className="truncate">{p.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSavedPlace(p.id)}
                      className="p-0.5 rounded-full text-muted-foreground hover:text-destructive"
                      title={t("common.delete", undefined, "Eliminar")}
                    >
                      <Trash2 className="size-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11.5px] font-medium text-foreground">
              {t("chat.paste_maps_link", undefined, "Pegar enlace de Google Maps o coordenadas")}
            </label>
            <div className="relative">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                value={linkInput}
                onChange={(e) => handleLinkOrCoordsChange(e.target.value)}
                placeholder="https://maps.google.com/?q=-23.5505,-46.6333"
                className="pl-9 h-9 text-[12.5px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-foreground">
                {t("chat.latitude", undefined, "Latitud")}
              </label>
              <Input
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
                placeholder="-23.550520"
                className="h-9 font-mono text-[12px]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-foreground">
                {t("chat.longitude", undefined, "Longitud")}
              </label>
              <Input
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
                placeholder="-46.633308"
                className="h-9 font-mono text-[12px]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11.5px] font-medium text-foreground">
              {t("chat.location_name_opt", undefined, "Nombre del lugar (opcional)")}
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("chat.location_name_ph", undefined, "Ej: Sucursal Centro")}
              className="h-9 text-[12.5px]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11.5px] font-medium text-foreground">
              {t("chat.location_address_opt", undefined, "Dirección (opcional)")}
            </label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("chat.location_address_ph", undefined, "Ej: Av. Paulista, 1000")}
              className="h-9 text-[12.5px]"
            />
          </div>

          {hasValidCoords && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11.5px]">
              <a
                href={`https://www.google.com/maps?q=${parsedLat},${parsedLng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-primary hover:underline font-medium"
              >
                <ExternalLink className="size-3.5" />
                <span>{t("chat.preview_google_maps", undefined, "Verificar en Google Maps")}</span>
              </a>
              <button
                type="button"
                onClick={saveCurrentPlace}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground font-medium"
              >
                <Bookmark className="size-3" />
                <span>{t("common.save", undefined, "Guardar")}</span>
              </button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel", undefined, "Cancelar")}
          </Button>
          <Button type="button" disabled={!hasValidCoords || sending} onClick={() => void handleSend()}>
            {sending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {t("chat.send_location_btn", undefined, "Enviar ubicación")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
