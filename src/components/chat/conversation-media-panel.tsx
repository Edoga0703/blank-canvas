import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileText, ImageIcon, Mic, Play, Video as VideoIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import { getConversationMedia, type ConversationMediaItem } from "@/lib/chat-media.functions";
import { openMediaLightbox } from "@/components/chat/media-lightbox";

const FILTER_KEYS = ["tudo", "image", "video", "audio", "document"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function resolveMediaType(item: ConversationMediaItem): Exclude<FilterKey, "tudo"> {
  const t = String(item.tipo || "").toLowerCase();
  if (t === "image" || t === "sticker") return "image";
  if (t === "video") return "video";
  if (t === "audio") return "audio";
  if (t === "document") return "document";
  if (item.mime?.startsWith("image/")) return "image";
  if (item.mime?.startsWith("video/")) return "video";
  if (item.mime?.startsWith("audio/")) return "audio";
  return "document";
}

function fmtData(iso: string, locale: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(locale, { day: "2-digit", month: "short" }) +
    " " + d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

function MediaThumb({
  item,
  locale,
  typeLabels,
  sentLabel,
  onClick,
}: {
  item: ConversationMediaItem;
  locale: string;
  typeLabels: Record<Exclude<FilterKey, "tudo">, string>;
  sentLabel: string;
  onClick: () => void;
}) {
  const tipo = resolveMediaType(item);
  const fallbackLabel = typeLabels[tipo];
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onClick}
      title={item.nome || fallbackLabel}
      aria-label={item.nome || fallbackLabel}
      className="group relative aspect-square h-auto w-full overflow-hidden rounded-lg border border-[color:var(--hairline)] bg-[color:var(--panel-2)] p-0"
    >
      {tipo === "image" ? (
        <img
          src={item.url}
          alt={item.nome || fallbackLabel}
          loading="lazy"
          className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]"
        />
      ) : tipo === "video" ? (
        <>
          <video src={item.url} preload="metadata" muted playsInline className="h-full w-full object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/25">
            <Play className="size-7 text-white drop-shadow" />
          </span>
        </>
      ) : tipo === "audio" ? (
        <span className="flex flex-col items-center justify-center gap-1 h-full w-full text-muted-foreground">
          <Mic className="size-7" />
          <span className="text-[10px] font-medium">{fallbackLabel}</span>
        </span>
      ) : (
        <span className="flex flex-col items-center justify-center gap-1 h-full w-full px-2 text-muted-foreground">
          <FileText className="size-7 shrink-0" />
          <span className="text-[10px] font-medium truncate max-w-full">{item.nome || fallbackLabel}</span>
        </span>
      )}
      <span className="absolute bottom-1 left-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white">
        {fmtData(item.data, locale)}
      </span>
      {item.direcao === "out" && (
        <span className="absolute right-1 top-1 rounded-md bg-black/55 px-1 py-0.5 text-[9px] font-semibold uppercase text-white">
          {sentLabel}
        </span>
      )}
    </Button>
  );
}

export function ConversationMediaTab({
  numero,
  contatoNome,
}: {
  numero: string | null;
  contatoNome?: string | null;
}) {
  const { tr, localeCode } = useLanguage();
  const fetchMedia = useServerFn(getConversationMedia);
  const [items, setItems] = useState<ConversationMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filtro, setFiltro] = useState<FilterKey>("tudo");

  const filters: Array<{ key: FilterKey; label: string }> = [
    { key: "tudo", label: tr("Todo", "Tudo", "All") },
    { key: "image", label: tr("Fotos", "Fotos", "Photos") },
    { key: "video", label: tr("Videos", "Vídeos", "Videos") },
    { key: "audio", label: tr("Audios", "Áudios", "Audio") },
    { key: "document", label: tr("Documentos", "Documentos", "Documents") },
  ];

  useEffect(() => {
    if (!numero) return;
    let cancelled = false;
    setLoading(true);
    setItems([]);
    fetchMedia({ data: { numero } })
      .then((r) => { if (!cancelled) setItems((r as ConversationMediaItem[]) ?? []); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numero]);

  const filtered = useMemo(
    () => (filtro === "tudo" ? items : items.filter((i) => resolveMediaType(i) === filtro)),
    [items, filtro],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = { tudo: items.length };
    for (const key of FILTER_KEYS.slice(1)) {
      c[key] = items.filter((i) => resolveMediaType(i) === key).length;
    }
    return c;
  }, [items]);

  const typeLabels: Record<Exclude<FilterKey, "tudo">, string> = {
    image: tr("Imagen", "Imagem", "Image"),
    video: tr("Video", "Vídeo", "Video"),
    audio: tr("Audio", "Áudio", "Audio"),
    document: tr("Documento", "Documento", "Document"),
  };
  const sentLabel = tr("Enviado", "Enviado", "Sent");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <ImageIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate text-xs text-muted-foreground">
              {contatoNome || numero || tr("Archivos de la conversación", "Mídia da conversa", "Conversation media")}
            </span>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            {loading
              ? tr("Cargando…", "Carregando…", "Loading…")
              : items.length === 1
                ? tr("1 archivo", "1 arquivo", "1 file")
                : tr(`${items.length} archivos`, `${items.length} arquivos`, `${items.length} files`)}
          </span>
        </div>

        <>


        <div className="flex gap-1.5 overflow-x-auto border-y border-[color:var(--hairline)] py-2 no-scrollbar">
          {filters.map((f) => (
            <Button
              key={f.key}
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={filtro === f.key}
              onClick={() => setFiltro(f.key)}
              className={cn(
                "h-7 shrink-0 rounded-full px-3 text-[11.5px] font-medium",
                filtro === f.key
                  ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                  : "border-[color:var(--hairline)] text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label} {!loading ? `(${counts[f.key] ?? 0})` : ""}
            </Button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pt-3 pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {loading ? (
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="aspect-square animate-pulse rounded-xl bg-muted" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="grid h-full place-items-center px-6 text-center text-sm text-muted-foreground">
              {items.length === 0
                ? tr(
                    "Todavía no hay archivos en esta conversación.",
                    "Nenhum arquivo nesta conversa ainda.",
                    "No files in this conversation yet.",
                  )
                : tr(
                    "No hay archivos de este tipo en esta conversación.",
                    "Nenhum arquivo deste tipo nesta conversa.",
                    "No files of this type in this conversation.",
                  )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {filtered.map((item) => (
                <MediaThumb
                  key={item.id}
                  item={item}
                  locale={localeCode}
                  typeLabels={typeLabels}
                  sentLabel={sentLabel}
                  onClick={() => openMediaLightbox({ url: item.url, tipo: resolveMediaType(item), nome: item.nome })}
                />
              ))}
            </div>
          )}
        </div>
        </>
    </div>
  );
}
