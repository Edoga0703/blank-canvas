import { useEffect, useState } from "react";
import { X, Download, ZoomIn, ZoomOut, FileText, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { WhatsappAudio } from "@/components/chat/whatsapp-audio";
import { useLanguage } from "@/lib/i18n/context";

export type LightboxMedia = { url: string; tipo: string; nome?: string | null };

const EVENT = "chat:lightbox";

/** Abre a mídia em um visualizador dentro do próprio sistema. */
export function openMediaLightbox(media: LightboxMedia) {
  window.dispatchEvent(new CustomEvent<LightboxMedia>(EVENT, { detail: media }));
}

function ToolbarButton({
  onClick,
  title,
  children,
  active,
  as: Component = "button",
  ...props
}: {
  onClick?: () => void;
  title: string;
  children: React.ReactNode;
  active?: boolean;
  as?: React.ElementType;
} & Record<string, any>) {
  return (
    <Component
      onClick={onClick}
      title={title}
      className={cn(
        "grid size-9 place-items-center rounded-full transition-colors",
        "text-foreground/70 hover:bg-muted hover:text-foreground",
        active && "bg-primary/10 text-primary"
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

export function MediaLightbox() {
  const { tr } = useLanguage();
  const [media, setMedia] = useState<LightboxMedia | null>(null);
  const [zoom, setZoom] = useState(1);
  const [open, setOpen] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setMedia((e as CustomEvent<LightboxMedia>).detail);
      setZoom(1);
      setOpen(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener(EVENT, onOpen as EventListener);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener(EVENT, onOpen as EventListener);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Chrome bloquea data:application/pdf dentro de <iframe>; convertimos a Blob URL temporal
  useEffect(() => {
    if (!open || !media?.url || !media.url.startsWith("data:application/pdf")) {
      setPdfBlobUrl(null);
      return;
    }
    let objUrl: string | null = null;
    try {
      const comma = media.url.indexOf(",");
      if (comma !== -1) {
        const bin = atob(media.url.slice(comma + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        objUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        setPdfBlobUrl(objUrl);
      }
    } catch {
      setPdfBlobUrl(null);
    }
    return () => {
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [open, media?.url]);

  const lowerName = String(media?.nome || "").toLowerCase();
  const lowerUrl = String(media?.url || "").toLowerCase();
  const isPdf =
    lowerName.endsWith(".pdf") ||
    lowerUrl.includes(".pdf") ||
    lowerUrl.startsWith("data:application/pdf");
  const isImage = !isPdf && (media?.tipo === "image" || media?.tipo === "sticker");
  const isVideo = media?.tipo === "video";
  const isAudio = media?.tipo === "audio";
  const isDocument = !isImage && !isVideo && !isAudio;

  const fileName = media?.nome || tr("archivo", "arquivo", "file");
  const downloadHref = !media?.url
    ? "#"
    : media.url.includes("/api/public/chat-media")
      ? `${media.url}${media.url.includes("?") ? "&" : "?"}download=1&filename=${encodeURIComponent(fileName)}`
      : media.url;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className={cn(
          "flex max-h-[92vh] w-[calc(100%-1rem)] max-w-4xl flex-col gap-0 overflow-hidden border bg-background p-0 shadow-2xl sm:w-[calc(100%-2rem)]",
          "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        )}
        overlayClassName="bg-black/70 backdrop-blur-md"
        hideClose
      >
        <DialogHeader className="border-b bg-muted/40 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="flex min-w-0 items-center gap-2 text-xs font-medium sm:text-sm sm:text-base">
              <span className="truncate">
                {media?.nome ?? tr("Ver multimedia", "Visualizar mídia", "View media")}
              </span>
            </DialogTitle>
            <DialogDescription className="sr-only">
              {tr(
                "Vista ampliada del archivo multimedia seleccionado.",
                "Visualização ampliada da mídia selecionada.",
                "Expanded view of the selected media file.",
              )}
            </DialogDescription>
            <div className="flex shrink-0 items-center gap-1">
              {isImage && (
                <>
                  <ToolbarButton
                    title={tr("Alejar", "Reduzir", "Zoom out")}
                    onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  >
                    <ZoomOut className="size-4" />
                  </ToolbarButton>
                  <ToolbarButton
                    title={tr("Acercar", "Ampliar", "Zoom in")}
                    onClick={() => setZoom((z) => Math.min(4, z + 0.25))}
                  >
                    <ZoomIn className="size-4" />
                  </ToolbarButton>
                </>
              )}
              <ToolbarButton
                as="a"
                title={tr("Descargar", "Baixar", "Download")}
                href={downloadHref}
                download={fileName}
                target="_blank"
                rel="noreferrer"
              >
                <Download className="size-4" />
              </ToolbarButton>
              <ToolbarButton title={tr("Cerrar", "Fechar", "Close")} onClick={() => setOpen(false)}>
                <X className="size-4" />
              </ToolbarButton>
            </div>
          </div>
        </DialogHeader>

        <div
          className="relative flex min-h-0 flex-1 overflow-auto bg-black/5 p-2 sm:p-5"
          onClick={(e) => e.stopPropagation()}
        >
          {isVideo ? (
            <video
              src={media?.url}
              controls
              autoPlay
              playsInline
              className="m-auto max-h-[60vh] sm:max-h-[70vh] w-full max-w-full rounded-xl object-contain"
            />
          ) : isAudio && media?.url ? (
            <div className="m-auto w-full max-w-xl rounded-lg border bg-background p-4 shadow-sm">
              <WhatsappAudio src={media.url} outbound={false} />
            </div>
          ) : isDocument && media?.url ? (
            isPdf ? (
              <div className="m-auto flex w-full flex-col gap-3">
                <iframe
                  src={pdfBlobUrl || media.url}
                  title={fileName}
                  className="h-[65vh] w-full rounded-xl border bg-white"
                />
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button asChild size="sm" variant="outline">
                    <a href={pdfBlobUrl || media.url} target="_blank" rel="noreferrer">
                      <ExternalLink className="mr-1.5 size-4" />
                      {tr("Abrir en nueva pestaña", "Abrir em nova aba", "Open in new tab")}
                    </a>
                  </Button>
                  <Button asChild size="sm">
                    <a href={pdfBlobUrl || downloadHref} download={fileName} target="_blank" rel="noreferrer">
                      <Download className="mr-1.5 size-4" />
                      {tr("Descargar PDF", "Baixar PDF", "Download PDF")}
                    </a>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="m-auto flex max-w-md flex-col items-center gap-4 rounded-xl border bg-background p-8 text-center shadow-sm">
                <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <FileText className="size-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold break-all">{fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {tr(
                      "Vista previa del documento no disponible en el navegador. Puedes descargarlo para abrirlo.",
                      "Visualização do documento indisponível no navegador. Baixe o arquivo para abrir.",
                      "Document preview is not available in the browser. Download the file to open it.",
                    )}
                  </p>
                </div>
                <Button asChild size="sm">
                  <a href={downloadHref} download={fileName} target="_blank" rel="noreferrer">
                    <Download className="mr-1.5 size-4" />
                    {tr("Descargar archivo", "Baixar arquivo", "Download file")}
                  </a>
                </Button>
              </div>
            )
          ) : (
            <img
              src={media?.url}
              alt={media?.nome ?? tr("Imagen", "Imagem", "Image")}
              style={{ maxHeight: `${(zoom > 1 ? 70 : 60) * zoom}vh`, maxWidth: zoom > 1 ? "none" : undefined }}
              className="m-auto max-h-[60vh] sm:max-h-[70vh] max-w-full rounded-xl object-contain transition-[max-height] duration-200 ease-out"
            />
          )}
        </div>

        {isImage && (
          <div className="flex items-center justify-center gap-2 border-t bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            <span>Zoom {Math.round(zoom * 100)}%</span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
