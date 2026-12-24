import { normalizePhone } from "@/lib/br-phone";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Copy, Loader2, QrCode, RefreshCw, Smartphone, Wifi } from "lucide-react";
import { toast } from "sonner";
import { checkWhatsappStatus, connectWhatsapp } from "@/lib/whatsapp.functions";
import { useLanguage } from "@/lib/i18n/context";

type Props = {
  open: boolean;
  instanceName: string | null;
  initialQr?: string | null;
  onOpenChange: (open: boolean) => void;
  onConnected?: () => void;
};

type Mode = "qr" | "phone";

function formatPhoneInternational(raw: string) {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  const d = trimmed.replace(/\D/g, "").slice(0, 15);
  if (!d) return hasPlus ? "+" : "";
  return hasPlus ? `+${d}` : d;
}

export function QrCodeDialog({ open, instanceName, initialQr, onOpenChange, onConnected }: Props) {
  const { tr } = useLanguage();
  const check = useServerFn(checkWhatsappStatus);
  const connect = useServerFn(connectWhatsapp);
  const [mode, setMode] = useState<Mode>("qr");
  const [qr, setQr] = useState<string | null>(initialQr && initialQr.startsWith("data:image/") ? initialQr : null);
  const [status, setStatus] = useState<string>("connecting");
  const [refreshing, setRefreshing] = useState(false);
  const [phone, setPhone] = useState("");
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [requestingCode, setRequestingCode] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    setQr(initialQr && initialQr.startsWith("data:image/") ? initialQr : null);
    setStatus("connecting");
    setPairCode(null);
    setPhone("");
    setMode("qr");
  }, [instanceName, initialQr]);

  useEffect(() => {
    if (!open || !instanceName) {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const r: any = await check({ data: { instanceName } });
        if (cancelled) return;
        if (r?.qrBase64 && typeof r.qrBase64 === "string") {
          const formatted = r.qrBase64.startsWith("data:image/")
            ? r.qrBase64
            : (r.qrBase64.startsWith("iVBOR") || r.qrBase64.startsWith("/9j/") ? `data:image/png;base64,${r.qrBase64}` : r.qrBase64);
          setQr(formatted);
        }
        if (r?.status) setStatus(r.status);
        if (r?.status === "connected") {
          cancelled = true;
          if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
          toast.success(tr("¡WhatsApp conectado con éxito!", "WhatsApp conectado com sucesso!", "WhatsApp connected successfully!"));
          onConnected?.();
          onOpenChange(false);
        }
      } catch {}
      finally {
        inFlight = false;
      }
    };
    void tick();
    pollRef.current = setInterval(() => { void tick(); }, 2500);
    return () => {
      cancelled = true;
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [open, instanceName]);

  async function refreshQr() {
    if (!instanceName) return;
    setRefreshing(true);
    setQr(null);
    try {
      const r: any = await connect({ data: { instanceName, createNew: false } });
      const currentQr = r?.qrBase64;
      if (currentQr && typeof currentQr === "string") {
        const formatted = currentQr.startsWith("data:image/")
          ? currentQr
          : (currentQr.startsWith("iVBOR") || currentQr.startsWith("/9j/") ? `data:image/png;base64,${currentQr}` : currentQr);
        setQr(formatted);
        toast.message(tr("Código QR actualizado.", "QR Code atualizado.", "QR code refreshed."));
      } else {
        const s: any = await check({ data: { instanceName } });
        if (s?.qrBase64 && typeof s.qrBase64 === "string") {
          const formatted = s.qrBase64.startsWith("data:image/")
            ? s.qrBase64
            : (s.qrBase64.startsWith("iVBOR") || s.qrBase64.startsWith("/9j/") ? `data:image/png;base64,${s.qrBase64}` : s.qrBase64);
          setQr(formatted);
          toast.message(tr("Código QR actualizado.", "QR Code atualizado.", "QR code refreshed."));
        }
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al actualizar el QR", "Falha ao atualizar QR", "Failed to refresh QR code"));
    } finally { setRefreshing(false); }
  }

  async function requestPairingCode() {
    if (!instanceName) return;
    const normalized = normalizePhone(phone);
    if (!normalized || normalized.length < 9) {
      toast.error(tr("Ingresa un número válido con código de país.", "Informe um número válido com código de país.", "Enter a valid phone number with country code."));
      return;
    }
    setRequestingCode(true);
    setPairCode(null);
    try {
      let lastQr: string | null = null;
      // Alguns servidores demoram a emitir o código; tenta por alguns segundos.
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!openRef.current) return;
        const r: any = await connect({ data: { instanceName, createNew: false, phone: normalized } });
        if (!openRef.current) return;
        if (r?.qrBase64) lastQr = r.qrBase64;
        const code = r?.pairingCode || null;
        if (code) {
          setPairCode(String(code));
          return;
        }
        if (r?.state === "open" || r?.state === "connected") {
          toast.success(tr("WhatsApp ya está conectado.", "WhatsApp já está conectado.", "WhatsApp is already connected."));
          return;
        }
        if (r?.error) {
          toast.error(r.error);
          return;
        }
        await new Promise((res) => setTimeout(res, 2500));
      }
      if (!openRef.current) return;
      // Servidor não emite código de pareamento: cai para o QR Code automaticamente.
      if (lastQr) setQr(lastQr);
      setMode("qr");
      toast.message(tr("Este servidor no genera código de 8 dígitos. Usa el código QR abajo.", "Este servidor não entrega código de 8 dígitos. Use o QR Code abaixo.", "This server does not provide an 8-digit code. Use the QR code below."));
    } catch (e: any) {
      toast.error(e?.message || tr("Error al generar el código", "Falha ao gerar código", "Failed to generate code"));
    } finally { setRequestingCode(false); }
  }

  function copyCode() {
    if (!pairCode) return;
    navigator.clipboard
      .writeText(pairCode)
      .then(() => toast.success(tr("¡Código copiado!", "Código copiado!", "Code copied!")))
      .catch(() => toast.error(tr("No se pudo copiar el código.", "Não foi possível copiar o código.", "Could not copy the code.")));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <div className="size-8 rounded-md bg-primary/10 text-primary flex items-center justify-center">
              <QrCode className="size-4" />
            </div>
            {tr("Conectar WhatsApp", "Conectar WhatsApp", "Connect WhatsApp")}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            aria-pressed={mode === "qr"}
            onClick={() => setMode("qr")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${mode === "qr" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <QrCode className="size-3.5" /> {tr("Código QR", "QR Code", "QR Code")}
          </button>
          <button
            type="button"
            aria-pressed={mode === "phone"}
            onClick={() => setMode("phone")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${mode === "phone" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Smartphone className="size-3.5" /> {tr("Número de WhatsApp", "Número do WhatsApp", "WhatsApp Number")}
          </button>
        </div>

        {mode === "qr" ? (
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="bg-white p-3 rounded-xl border w-fit shadow-xs">
              {qr && qr.startsWith("data:image/") ? (
                <img
                  src={qr}
                  alt="QR Code WhatsApp"
                  className="size-64 object-contain rounded-md"
                  onError={() => setQr(null)}
                />
              ) : (
                <div className="size-64 flex flex-col items-center justify-center text-muted-foreground gap-3">
                  <Loader2 className="size-8 animate-spin text-primary" />
                  <span className="text-xs font-medium text-center">
                    {tr("Generando código QR…", "Gerando QR Code…", "Generating QR code…")}
                    <br />
                    <span className="text-[11px] text-muted-foreground font-normal">
                      {tr("Preparando conexión…", "Preparando conexão…", "Preparing connection…")}
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="text-center space-y-1">
              <div className="text-sm font-medium">{tr("Abre WhatsApp y escanea el código QR", "Abra o WhatsApp e escaneie o QR Code", "Open WhatsApp and scan the QR code")}</div>
              <div className="text-xs text-muted-foreground flex items-center justify-center gap-1.5">
                <Loader2 className="size-3 animate-spin" />
                {tr("Verificando conexión automáticamente…", "Verificando conexão automaticamente…", "Checking connection automatically…")}
              </div>
            </div>

            <div className="flex gap-2 w-full">
              <Button type="button" variant="outline" className="flex-1" onClick={refreshQr} disabled={refreshing || !instanceName}>
                {refreshing ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <RefreshCw className="size-4 mr-1.5" />}
                {tr("Actualizar QR", "Atualizar QR", "Refresh QR")}
              </Button>
              <Button
                type="button"
                className="flex-1"
                onClick={async () => {
                  if (!instanceName) return;
                  try {
                    const r: any = await check({ data: { instanceName } });
                    if (r?.status === "connected") {
                      toast.success(tr("¡WhatsApp conectado!", "WhatsApp conectado!", "WhatsApp connected!"));
                      onConnected?.();
                      onOpenChange(false);
                    } else {
                      toast.message(tr("Aún no conectado. Escanea el código QR.", "Ainda não conectado. Escaneie o QR Code.", "Not connected yet. Scan the QR code."));
                    }
                  } catch (e: any) { toast.error(e?.message || tr("Error al verificar", "Erro ao verificar", "Error checking status")); }
                }}
                disabled={!instanceName}
              >
                <Wifi className="size-4 mr-1.5" /> {tr("Verificar", "Verificar", "Check")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 py-2">
            <div className="space-y-1.5">
              <label htmlFor="qr-phone-input" className="text-xs font-medium text-muted-foreground">
                {tr("Número de WhatsApp (con código de país, ej. +58 412 1234567)", "Número do WhatsApp (com DDI/DDD, ex: +55 11 99999-0000)", "WhatsApp number (with country code, e.g. +1 555 123 4567)")}
              </label>
              <Input
                id="qr-phone-input"
                value={formatPhoneInternational(phone)}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={tr("+58 412 1234567", "+55 11 99999-0000", "+1 555 123 4567")}
                inputMode="tel"
                maxLength={18}
                disabled={!!pairCode}
              />
            </div>

            {pairCode ? (
              <div className="flex flex-col items-center gap-3">
                <div className="rounded-xl border bg-muted/40 px-6 py-4 flex items-center gap-3">
                  <span className="text-2xl font-bold tracking-[0.3em] font-mono">{pairCode}</span>
                  <Button type="button" variant="ghost" size="icon" onClick={copyCode} aria-label={tr("Copiar código", "Copiar código", "Copy code")}>
                    <Copy className="size-4" />
                  </Button>
                </div>
                <div className="text-center space-y-1">
                  <div className="text-sm font-medium">{tr("Ingresa este código en tu WhatsApp", "Digite este código no seu WhatsApp", "Enter this code in your WhatsApp")}</div>
                  <div className="text-xs text-muted-foreground leading-relaxed">
                    {tr("En el teléfono: WhatsApp → Dispositivos vinculados → Vincular un dispositivo →", "No celular: WhatsApp → Aparelhos conectados → Conectar aparelho →", "On your phone: WhatsApp → Linked devices → Link a device →")}<br />
                    <span className="font-medium">{tr("'Vincular con el número de teléfono'", "'Conectar com número de telefone'", "'Link with phone number instead'")}</span>
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center justify-center gap-1.5 pt-1">
                    <Loader2 className="size-3 animate-spin" />
                    {tr("Verificando conexión automáticamente…", "Verificando conexão automaticamente…", "Checking connection automatically…")}
                  </div>
                </div>
                <Button type="button" variant="outline" className="w-full" onClick={() => setPairCode(null)} disabled={requestingCode}>
                  <RefreshCw className="size-4 mr-1.5" /> {tr("Generar otro código", "Gerar outro código", "Generate another code")}
                </Button>
              </div>
            ) : (
              <>
                <div className="text-xs text-muted-foreground leading-relaxed">
                  {tr("Recibirás un código de 8 dígitos para ingresar en el WhatsApp del número indicado, en ", "Você receberá um código de 8 dígitos para digitar no WhatsApp do número informado, em ", "You will receive an 8-digit code to enter in WhatsApp for that number, under ")}
                  <span className="font-medium">{tr("Dispositivos vinculados → Vincular un dispositivo", "Aparelhos conectados → Conectar aparelho", "Linked devices → Link a device")}</span>.
                </div>
                <Button type="button" className="w-full" onClick={requestPairingCode} disabled={requestingCode || !instanceName}>
                  {requestingCode ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <Smartphone className="size-4 mr-1.5" />}
                  {tr("Generar código de vinculación", "Gerar código de pareamento", "Generate pairing code")}
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
