import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AudioLines, Download, FileText, ImageOff, Loader2, Maximize2, RefreshCw, Video } from "lucide-react";
import { resolveChatMediaUrl } from "@/lib/chat-media.functions";
import { transcribeChatAudio } from "@/lib/transcribe.functions";
import { useCapacidadeAtiva } from "@/hooks/use-capacidades";
import { WhatsappAudio } from "@/components/chat/whatsapp-audio";
import { useLanguage } from "@/lib/i18n/context";

type Props = {
  messageId: string;
  tipo: string;
  url: string | null;
  nome?: string | null;
  outbound?: boolean;
  onOpen?: (media: { url: string; tipo: string; nome?: string | null }) => void;
};

const EPHEMERAL_MEDIA_HOST_RE = /(?:backblazeb2\.com|d-api-media|media\.d-api\.cloud|lookaside\.fbsbx\.com|cdninstagram\.com|fbcdn\.net)/i;

function needsChatMediaProxy(url: string | null | undefined): boolean {
  if (!url) return true;
  return EPHEMERAL_MEDIA_HOST_RE.test(url);
}

/**
 * Renderiza imagem/vídeo/áudio/sticker/documento do chat.
 * Usa /api/public/chat-media con cookie HttpOnly de sesión (sin 401 en chats antiguos)
 * y mantiene recuperación segura vía server function si hay error puntual.
 */
export function ChatMedia({ messageId, tipo, url, nome, outbound, onOpen }: Props) {
  const { t, tr } = useLanguage();
  const resolveFn = useServerFn(resolveChatMediaUrl);
  const initialSrc = url && !needsChatMediaProxy(url)
    ? url
    : messageId
      ? `/api/public/chat-media?id=${encodeURIComponent(messageId)}`
      : null;
  const [src, setSrc] = useState<string | null>(initialSrc);
  const [resolvedTipo, setResolvedTipo] = useState(tipo);
  const [loading, setLoading] = useState(!initialSrc);
  const [failed, setFailed] = useState(false);
  const [serverChecked, setServerChecked] = useState(Boolean(initialSrc));

  const attempts = useRef(0);
  const recoverGen = useRef(0);
  const MAX_AUTO = 2;

  async function recover(manual = false) {
    if (!manual && attempts.current >= MAX_AUTO) {
      setFailed(true);
      setLoading(false);
      return;
    }
    if (manual) attempts.current = 0;
    attempts.current += 1;
    const gen = ++recoverGen.current;
    setLoading(true);
    setFailed(false);
    try {
      const res: any = await resolveFn({ data: { messageId } });
      if (gen !== recoverGen.current) return;
      if (res?.url) {
        setSrc(res.url);
        if (res.tipo) setResolvedTipo(res.tipo);
        setLoading(false);
        setFailed(false);
        setServerChecked(true);
        return;
      }
    } catch (err) {
      if (gen === recoverGen.current) console.error("[ChatMedia] recover error:", err);
    }
    if (gen !== recoverGen.current) return;
    setServerChecked(true);
    setLoading(false);
    setFailed(true);
  }

  useEffect(() => {
    attempts.current = 0;
    setServerChecked(false);
    // URLs efímeras/sin CORS (D-API, Backblaze B2, Meta lookaside/CDN) pasan directo por nuestro
    // proxy /api/public/chat-media (autenticado por cookie HttpOnly y respaldado/auto-curado en R2).
    if (url && !needsChatMediaProxy(url)) {
      setSrc(url);
      setLoading(false);
      setFailed(false);
      setServerChecked(true);
    } else if (messageId) {
      setSrc(`/api/public/chat-media?id=${encodeURIComponent(messageId)}`);
      setLoading(false);
      setFailed(false);
      setServerChecked(true);
    } else {
      void recover(true);
    }
    return () => { recoverGen.current += 1; };
  }, [url, messageId]);

  if (loading) {
    return (
      <div className="mb-1.5 flex items-center gap-2 rounded-md bg-black/10 px-2 py-1.5 text-[12px]">
        <Loader2 className="size-4 animate-spin" /> {t("chat.recovering_media", undefined, "Recuperando mídia…")}
      </div>
    );
  }

  if (failed || !src) {
    const exhausted = (tipo === "unknown" || tipo === "sticker") && (serverChecked || attempts.current >= MAX_AUTO);
    if (exhausted && tipo === "unknown") {
      return (
        <div className="mb-1 flex items-center gap-1.5 rounded-md bg-black/5 px-2.5 py-1.5 text-[12px] italic opacity-75">
          <span>{t("chat.unsupported_message", undefined, "Mensaje no soportado")}</span>
        </div>
      );
    }
    return (
      <button
        type="button"
        onClick={() => void recover(true)}
        className="mb-1.5 flex items-center gap-2 rounded-md bg-black/10 px-2 py-1.5 text-[12px] hover:bg-black/20"
      >
        <ImageOff className="size-4 shrink-0" />
        <span>{exhausted ? t("chat.unsupported_message", undefined, "Mensagem não suportada") : t("chat.media_unavailable", undefined, "Mídia indisponível")}</span>
        <RefreshCw className="size-3 opacity-70" />
      </button>
    );
  }

  if (resolvedTipo === "sticker") {
    return (
      <div className="mb-1.5 -mx-1 select-none flex items-center justify-start">
        <img
          src={src}
          alt={nome ?? "Sticker"}
          className="size-36 object-contain bg-transparent rounded-none drop-shadow-sm pointer-events-auto cursor-pointer hover:scale-105 transition-transform"
          loading="lazy"
          onClick={() => onOpen?.({ url: src!, tipo: "sticker", nome: nome ?? "Sticker" })}
          onError={() => void recover()}
        />
      </div>
    );
  }

  if (resolvedTipo === "audio") {
    return (
      <div className="mb-1.5 -mx-1">
        <WhatsappAudio src={src} outbound={!!outbound} onError={() => void recover()} />
        <TranscribeButton messageId={messageId} />
      </div>
    );
  }

  if (resolvedTipo === "image") {
    return (
      <button
        type="button"
        onClick={() => onOpen?.({ url: src!, tipo: "image", nome })}
        className="block mb-1.5 -mx-1 -mt-1 cursor-zoom-in"
      >
        <img
          src={src}
          alt={nome ?? tr("Imagen", "Imagem", "Image")}
          loading="lazy"
          className="rounded-lg max-h-64 w-auto"
          onError={() => void recover()}
        />
      </button>
    );
  }

  if (resolvedTipo === "video") {
    return (
      <div className="relative block w-full mb-1.5 -mx-1 -mt-1">
        <video
          src={src}
          controls
          playsInline
          className="rounded-lg max-h-64 w-full"
          onError={() => void recover()}
        />
        <button
          type="button"
          title={tr("Abrir en pantalla completa", "Abrir em tela cheia", "Open fullscreen")}
          onClick={() => onOpen?.({ url: src!, tipo: "video", nome })}
          className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70"
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>
    );
  }

  // Documentos (PDF, DOCX, etc.): Força download sem bloqueios de navegação ou CORS
  const fileName = nome || tr("archivo", "arquivo", "file");

  function handleDocumentClick(e: React.MouseEvent) {
    if (src && src.startsWith("data:")) {
      e.preventDefault();
      try {
        const parts = src.split(",");
        const rawBase64 = parts[1] || "";
        const byteString = atob(rawBase64);
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++) {
          ia[i] = byteString.charCodeAt(i);
        }
        const blob = new Blob([ab], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
      } catch (err) {
        console.warn("[ChatMedia] Blob download error, falling back:", err);
      }
    }
  }

  const downloadHref = src.startsWith("data:")
    ? "#"
    : src.includes("/api/public/chat-media")
    ? `${src}${src.includes("?") ? "&" : "?"}download=1&filename=${encodeURIComponent(fileName)}`
    : src.includes("/storage/v1/object/sign/")
    ? `${src}${src.includes("?") ? "&" : "?"}download=${encodeURIComponent(fileName)}`
    : src;

  return (
    <a
      href={downloadHref}
      download={fileName}
      onClick={handleDocumentClick}
      target={src.startsWith("http") ? "_blank" : undefined}
      rel="noreferrer"
      className="flex items-center gap-2 mb-1.5 px-2.5 py-2 rounded-md bg-black/10 hover:bg-black/20 cursor-pointer transition-colors"
      title={tr(`Descargar ${fileName}`, `Baixar ${fileName}`, `Download ${fileName}`)}
    >
      <FileText className="size-4 shrink-0 text-red-500" />
      <span className="truncate text-[12px] font-medium">{fileName}</span>
      <Download className="size-3.5 shrink-0 opacity-70 ml-auto" />
    </a>
  );
}

/** Botão "Transcrever" exibido sob os áudios quando o plugin ia-voz está instalado. */
function TranscribeButton({ messageId }: { messageId: string }) {
  const { tr } = useLanguage();
  const ativo = useCapacidadeAtiva("ia-voz");
  const transcribeFn = useServerFn(transcribeChatAudio);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (!ativo) return null;
  if (text) {
    return (
      <p className="mt-1 rounded-md bg-black/10 px-2 py-1.5 text-[12px] whitespace-pre-wrap">
        {text}
      </p>
    );
  }
  return (
    <div className="mt-1">
      <button
        type="button"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          setErro(null);
          try {
            const res: any = await transcribeFn({ data: { messageId } });
            if (res?.text) setText(res.text);
            else setErro(tr("No se pudo transcribir.", "Não consegui transcrever.", "Could not transcribe."));
          } catch (e: any) {
            setErro(e?.message?.slice(0, 120) || tr("Error al transcribir.", "Falha ao transcrever.", "Failed to transcribe."));
          } finally {
            setLoading(false);
          }
        }}
        className="flex items-center gap-1.5 rounded-md bg-black/10 px-2 py-1 text-[11px] font-medium hover:bg-black/20 disabled:opacity-60"
      >
        {loading ? <Loader2 className="size-3 animate-spin" /> : <AudioLines className="size-3" />}
        {loading ? tr("Transcribiendo…", "Transcrevendo…", "Transcribing…") : tr("Transcribir", "Transcrever", "Transcribe")}
      </button>
      {erro && <p className="mt-1 text-[11px] text-red-500">{erro}</p>}
    </div>
  );
}

/**
 * Miniatura compacta (40x40) para el bloque de mensaje citado en burbujas y compositor.
 * Usa /api/public/chat-media con cookie HttpOnly cuando la URL es efímera o ausente.
 */
export function QuotedMediaThumb({
  messageId,
  tipo,
  url,
}: {
  messageId?: string | null;
  tipo: string;
  url?: string | null;
}) {
  const resolveFn = useServerFn(resolveChatMediaUrl);
  const initialThumb = url && !needsChatMediaProxy(url)
    ? url
    : messageId
      ? `/api/public/chat-media?id=${encodeURIComponent(messageId)}`
      : null;
  const [src, setSrc] = useState<string | null>(initialThumb);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (url && !needsChatMediaProxy(url)) {
      setSrc(url);
      return () => { alive = false; };
    }
    if (messageId) {
      setSrc(`/api/public/chat-media?id=${encodeURIComponent(messageId)}`);
      return () => { alive = false; };
    }
    setSrc(null);
    return () => { alive = false; };
  }, [messageId, tipo, url]);

  const handleThumbError = () => {
    if (messageId && !failed) {
      void resolveFn({ data: { messageId } })
        .then((res: any) => {
          if (res?.url && res.url !== src) setSrc(res.url);
          else setFailed(true);
        })
        .catch(() => setFailed(true));
    } else {
      setFailed(true);
    }
  };

  if (tipo === "image" || tipo === "sticker") {
    if (src && !failed) {
      return (
        <img
          src={src}
          alt={tipo === "sticker" ? "Sticker" : "Imagen citada"}
          onError={handleThumbError}
          className="size-10 rounded-md object-cover shrink-0 bg-black/10"
        />
      );
    }
    return (
      <div className="size-10 rounded-md shrink-0 bg-black/15 grid place-items-center">
        <ImageOff className="size-4 opacity-70" />
      </div>
    );
  }

  if (tipo === "video") {
    if (src && !failed) {
      return (
        <div className="relative size-10 rounded-md overflow-hidden shrink-0 bg-black/30">
          <video
            src={src}
            muted
            playsInline
            preload="metadata"
            onError={() => setFailed(true)}
            className="size-full object-cover"
          />
          <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
            <Video className="size-3.5" />
          </span>
        </div>
      );
    }
    return (
      <div className="size-10 rounded-md shrink-0 bg-black/15 grid place-items-center">
        <Video className="size-4 opacity-80" />
      </div>
    );
  }

  if (tipo === "audio") {
    return (
      <div className="size-10 rounded-md shrink-0 bg-black/15 grid place-items-center">
        <AudioLines className="size-4 opacity-80" />
      </div>
    );
  }

  return (
    <div className="size-10 rounded-md shrink-0 bg-black/15 grid place-items-center">
      <FileText className="size-4 opacity-80" />
    </div>
  );
}
