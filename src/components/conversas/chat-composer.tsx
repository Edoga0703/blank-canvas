import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle, Bot, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, FileText, Forward,
  Hand, Loader2, Lock, MapPin, MessageSquareText, Mic, Package, Paperclip, Plus, Reply, Search,
  Send, Settings2, Smile, Square, Star, Trash2, UserRound, Video as VideoIcon, WifiOff, X,
} from "lucide-react";
import { cn, stripAiMediaAnalysis } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/context";
import { AgentAvatar } from "@/components/agente/agent-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { AiAssistButton } from "@/components/chat/ai-assist-button";
import { QuotedMediaThumb } from "@/components/chat/chat-media";

const SendContactDialog = lazy(() =>
  import("@/components/chat/send-contact-dialog").then((m) => ({ default: m.SendContactDialog })),
);
const SendLocationDialog = lazy(() =>
  import("@/components/chat/send-location-dialog").then((m) => ({ default: m.SendLocationDialog })),
);
const QuickScheduleDialog = lazy(() =>
  import("@/components/agenda/quick-schedule-dialog").then((m) => ({ default: m.QuickScheduleDialog })),
);
const QuickRepliesDialog = lazy(() =>
  import("@/components/chat/quick-replies-dialog").then((m) => ({ default: m.QuickRepliesDialog })),
);
const MediaPreviewDialog = lazy(() =>
  import("@/components/chat/media-preview-dialog").then((m) => ({ default: m.MediaPreviewDialog })),
);
const HsmSendDialog = lazy(() =>
  import("@/components/conversas/hsm-send-dialog").then((m) => ({ default: m.HsmSendDialog })),
);
import { sendWhatsappMedia, sendWhatsappAudio } from "@/lib/whatsapp.functions";
import { toggleQuickReplyFavorito, deleteQuickReply, type QuickReply } from "@/lib/quick-replies.functions";
import { listProdutos, type Produto } from "@/lib/produtos.functions";
import type { MessageTemplate } from "@/lib/templates.functions";
import type { Member } from "@/components/crm/lead-drawer";
import { prepareR2Upload, uploadR2Direct } from "@/lib/storage/r2.functions";
import { MentionSuggestionList } from "./chat-bubbles";
import {
  CANAL_CHAT,
  cleanDisplayText,
  getInstanceVisualMeta,
  instanceMatchesChannel,
  isGrupo,
  type CanalChat,
  type InstanceItem,
  type Msg,
} from "./chat-ui-helpers";

/**
 * Aísla el cronómetro (1Hz) y el medidor de volumen (~15Hz) fuera de Composer
 * para evitar ~60 re-renders/s sobre las 2,000 líneas del composer al grabar audio.
 */
const AudioRecordingWaveform = memo(function AudioRecordingWaveform({
  stream,
  hintText,
}: {
  stream: MediaStream | null;
  hintText: string;
}) {
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);

  useEffect(() => {
    setSecs(0);
    const timer = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [stream]);

  useEffect(() => {
    if (!stream) {
      setLevels([]);
      return;
    }
    let rafId: number | null = null;
    let ctxAudio: AudioContext | null = null;
    let lastPush = 0;
    try {
      const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
      ctxAudio = new AC();
      const source = ctxAudio.createMediaStreamSource(stream);
      const analyser = ctxAudio.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const tick = (now: number) => {
        if (now - lastPush >= 65) {
          lastPush = now;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i]! - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          const level = Math.min(1, rms * 3.2);
          setLevels((prev) => {
            const next = prev.concat(level);
            return next.length > 48 ? next.slice(next.length - 48) : next;
          });
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      /* sin medidor de nivel */
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      try { void ctxAudio?.close(); } catch {}
    };
  }, [stream]);

  return (
    <div className="flex-1 flex items-center gap-2 px-4 py-2.5 rounded-full bg-red-500/10 text-red-500">
      <span className="size-2.5 rounded-full bg-red-500 animate-pulse" />
      <span className="text-[13px] font-semibold tabular-nums">
        {Math.floor(secs / 60).toString().padStart(2, "0")}:{(secs % 60).toString().padStart(2, "0")}
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-[2px] h-7" aria-hidden>
        {Array.from({ length: 48 }).map((_, i) => {
          const lvl = levels[levels.length - 48 + i] ?? 0;
          const h = Math.max(8, Math.round(lvl * 100));
          return (
            <span
              key={i}
              className="flex-1 rounded-full bg-red-500/70 transition-[height] duration-75"
              style={{ height: `${h}%`, minWidth: 2 }}
            />
          );
        })}
      </div>
      <span className="text-[12px] opacity-70 truncate hidden sm:inline">{hintText}</span>
    </div>
  );
});

export const Composer = memo(function Composer({
  active, activeName, isGroup = false, groupReadOnly = false, onOpenGroupSettings, allowedGroupInstanceIds, channel = "whatsapp", templates, quickReplies, onQuickRepliesChanged, sending, onSendText, companyId, iaAtiva, canTakeAssigned = true, takingChat = false, loadingCard = false, onAssumir, onPauseIa, onEncaminhar, replyTo, onCancelReply,
  ownerId, currentUserId, ownerNome, agentTraits, agentAvatarUrl, scheduleTarget, onLocalMedia, onLocalMediaFail,
  instances = [], activeSendInstance, stickyInstance, threadOriginInstance, isLineDisconnected = false, otherConnectedWa = [], canManageConnection = false, onNotifyAdmin, onSelectInstance,
  members = [], onSendInternalNote, onTypingChange, onRefreshRecent, onDraftStateChange, lastIncomingAt = null,
}: {
  active: string;
  activeName: string | null;
  isGroup?: boolean;
  groupReadOnly?: boolean;
  onOpenGroupSettings?: () => void;
  allowedGroupInstanceIds?: string[];
  channel?: CanalChat;
  templates: MessageTemplate[];
  quickReplies: QuickReply[];
  onQuickRepliesChanged?: () => void;
  sending: boolean;
  onSendText: (t: string) => void;
  companyId: string;
  iaAtiva: boolean;
  canTakeAssigned?: boolean;
  takingChat?: boolean;
  loadingCard?: boolean;
  onAssumir: () => void;
  onPauseIa?: () => void;
  onEncaminhar?: () => void;
  replyTo?: Msg | null;
  onCancelReply?: () => void;
  ownerId: string | null;
  currentUserId: string | null;
  ownerNome?: string | null;
  agentTraits?: any;
  agentAvatarUrl?: string;
  scheduleTarget: { numero: string; nome: string | null; cardId?: string };
  onLocalMedia?: (url: string, tipo: string, mime?: string | null) => string;
  onLocalMediaFail?: (id: string) => void;
  instances?: InstanceItem[];
  activeSendInstance?: InstanceItem | null;
  stickyInstance?: InstanceItem | null;
  threadOriginInstance?: InstanceItem | null;
  isLineDisconnected?: boolean;
  otherConnectedWa?: InstanceItem[];
  canManageConnection?: boolean;
  onNotifyAdmin?: () => Promise<void> | void;
  onSelectInstance?: (id: string | null) => void;
  members?: Member[];
  onSendInternalNote?: (body: string, mentionedUserIds: string[]) => Promise<void>;
  onTypingChange?: (isTyping: boolean) => void;
  onRefreshRecent?: () => void;
  onDraftStateChange?: (hasDraft: boolean) => void;
  lastIncomingAt?: string | null;
}) {
  const connectedInstances = (instances || []).filter((i) => (i.status === "connected" || i.status === "open" || i.provider?.startsWith("meta_") || i.provider === "telegram") && !i.paused);
  const waInstances = (instances || []).filter((i) => {
    const up = (i.status === "connected" || i.status === "open") && !i.paused;
    if (!up) return false;
    if (isGroup) {
      const isDapiQr = i.provider === "dapi" || (!i.provider && (i as any).provider_type !== "dapi_official");
      if (!isDapiQr) return false;
      if (allowedGroupInstanceIds && allowedGroupInstanceIds.length > 0) {
        return allowedGroupInstanceIds.includes(i.id);
      }
      return true;
    }
    return instanceMatchesChannel(i, "whatsapp");
  });
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const activeMeta = activeSendInstance ? getInstanceVisualMeta(activeSendInstance.id, activeSendInstance.provider, instances || []) : null;
  const lineBlocked = Boolean(isLineDisconnected && !activeSendInstance);
  const { t: tr, tr: trLang, formatCurrency: fmtCurr, localeCode } = useLanguage();
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [sendingNote, setSendingNote] = useState(false);
  const [lockedNoteOpen, setLockedNoteOpen] = useState(false);

  useEffect(() => {
    setComposerMode("reply");
    setLockedNoteOpen(false);
    setMentionedIds([]);
    setMentionQuery(null);
  }, [active]);


  const sendMediaFn = useServerFn(sendWhatsappMedia);
  const sendAudioFn = useServerFn(sendWhatsappAudio);
  const prepareUploadFn = useServerFn(prepareR2Upload);
  const uploadDirectFn = useServerFn(uploadR2Direct);
  const fetchProdutos = useServerFn(listProdutos);
  const toggleFavFn = useServerFn(toggleQuickReplyFavorito);
  const deleteQrFn = useServerFn(deleteQuickReply);
  const [showQuickPanel, setShowQuickPanel] = useState(false);
  const [agendarOpen, setAgendarOpen] = useState(false);
  const [text, setText] = useState("");
  const [showTpl, setShowTpl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingStream, setRecordingStream] = useState<MediaStream | null>(null);
  const [recLocked, setRecLocked] = useState(false);
  const [holdDy, setHoldDy] = useState(0);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const forcedDocFilesRef = useRef<WeakSet<File>>(new WeakSet());
  const docFileRef = useRef<HTMLInputElement>(null);
  const [stagedProduto, setStagedProduto] = useState<Produto | null>(null);
  const [showProdutos, setShowProdutos] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [hsmOpen, setHsmOpen] = useState(false);
  const isOfficialWaLine =
    !isGroup &&
    channel === "whatsapp" &&
    Boolean(activeSendInstance?.id) &&
    (activeSendInstance?.provider === "oficial_meta" || activeSendInstance?.provider === "dapi_official");
  const isMetaSocialChannel =
    !isGroup && (channel === "instagram" || channel === "messenger");

  const [windowNowMs, setWindowNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!isOfficialWaLine && !isMetaSocialChannel) return;
    setWindowNowMs(Date.now());
    const id = setInterval(() => setWindowNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [isOfficialWaLine, isMetaSocialChannel, lastIncomingAt, activeSendInstance?.id]);

  const windowRemainingMs = useMemo(() => {
    if ((!isOfficialWaLine && !isMetaSocialChannel) || !lastIncomingAt) return 0;
    const ts = Date.parse(lastIncomingAt);
    if (!Number.isFinite(ts)) return 0;
    return Math.max(0, ts + 24 * 60 * 60 * 1000 - windowNowMs);
  }, [isOfficialWaLine, isMetaSocialChannel, lastIncomingAt, windowNowMs]);

  const social7dRemainingMs = useMemo(() => {
    if (!isMetaSocialChannel || !lastIncomingAt) return 0;
    const ts = Date.parse(lastIncomingAt);
    if (!Number.isFinite(ts)) return 0;
    return Math.max(0, ts + 7 * 24 * 60 * 60 * 1000 - windowNowMs);
  }, [isMetaSocialChannel, lastIncomingAt, windowNowMs]);

  const isOutside24hWindow = windowRemainingMs <= 0;
  const isOutsideSocial7dWindow = isMetaSocialChannel && social7dRemainingMs <= 0;
  const windowRemainingLabel = useMemo(() => {
    if (windowRemainingMs <= 0) return "";
    const totalMin = Math.ceil(windowRemainingMs / 60_000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h <= 0) return `${m}m`;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }, [windowRemainingMs]);
  const social7dRemainingLabel = useMemo(() => {
    if (social7dRemainingMs <= 0) return "";
    const totalHours = Math.ceil(social7dRemainingMs / 3_600_000);
    const days = Math.floor(totalHours / 24);
    const hrs = totalHours % 24;
    if (days <= 0) return `${hrs}h`;
    return hrs > 0 ? `${days}d ${hrs}h` : `${days}d`;
  }, [social7dRemainingMs]);
  const isWindowClosingSoon = windowRemainingMs > 0 && windowRemainingMs <= 4 * 60 * 60 * 1000;

  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produtosLoaded, setProdutosLoaded] = useState(false);
  const [prodSearch, setProdSearch] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const hasDraft = Boolean(
      text.trim() ||
      stagedFiles.length > 0 ||
      stagedProduto ||
      pendingFiles.length > 0 ||
      recording
    );
    onDraftStateChange?.(hasDraft);
  }, [text, stagedFiles.length, stagedProduto, pendingFiles.length, recording, onDraftStateChange]);

  const stagedUrls = useMemo(() => {
    return stagedFiles.map((f) => {
      const forceDoc = forcedDocFilesRef.current.has(f);
      const isImg = !forceDoc && f.type.startsWith("image/");
      const isVid = !forceDoc && f.type.startsWith("video/");
      return {
        file: f,
        url: URL.createObjectURL(f),
        isImg,
        isVid,
      };
    });
  }, [stagedFiles]);

  useEffect(() => {
    return () => {
      stagedUrls.forEach((u) => URL.revokeObjectURL(u.url));
    };
  }, [stagedUrls]);

  function removeStagedFile(idx: number) {
    setStagedFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  // Campo no estilo WhatsApp: altura cresce conforme digita (com limite) e acompanha
  // qualquer mudança de texto — inclusive quando a IA preenche ou ao enviar mensagem.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);
  const favoritesRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const holdStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lockedRef = useRef(false);

  async function openProdutos() {
    setShowProdutos(true);
    if (!produtosLoaded) {
      try {
        const list = await fetchProdutos();
        setProdutos((list as Produto[]).filter((p) => p.ativo));
        setProdutosLoaded(true);
      } catch (e: any) {
        toast.error(e?.message ?? trLang("Error al cargar el catálogo", "Falha ao carregar catálogo", "Failed to load catalog"));
      }
    }
  }

  function selectProdutoToStage(p: Produto) {
    setStagedProduto(p);
    setShowProdutos(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setShowQuickPanel((v) => !v);
      } else if (e.key === "Escape") {
        setShowTpl((prev) => {
          if (prev) {
            e.preventDefault();
            return false;
          }
          return prev;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [isMobileWidth, setIsMobileWidth] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const upd = () => setIsMobileWidth(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);

  type PickerItem =
    | { kind: "template"; id: string; atalho: string; preview: string }
    | { kind: "quick"; id: string; atalho: string; preview: string; tipo: QuickReply["tipo"]; qr: QuickReply };

  const filtered = useMemo<PickerItem[]>(() => {
    if (!text.startsWith("/")) return [];
    const q = text.slice(1).toLowerCase();
    const qrItems: PickerItem[] = quickReplies
      .filter((r) =>
        r.atalho.toLowerCase().includes(q) ||
        (r.titulo || "").toLowerCase().includes(q) ||
        (r.texto || "").toLowerCase().includes(q)
      )
      .map((r) => ({
        kind: "quick" as const, id: r.id, atalho: r.atalho,
        preview: r.titulo || r.texto || `[${r.tipo}]`, tipo: r.tipo, qr: r,
      }));
    const tplItems: PickerItem[] = templates
      .filter((t) => t.atalho.toLowerCase().includes(q) || t.texto.toLowerCase().includes(q))
      .map((t) => ({ kind: "template" as const, id: t.id, atalho: t.atalho, preview: t.texto }));
    // Deduplicate quick vs template by atalho
    const seen = new Set(qrItems.map((i) => i.atalho));
    return [...qrItems, ...tplItems.filter((t) => !seen.has(t.atalho))].slice(0, 10);
  }, [text, templates, quickReplies]);

  const favoritos = useMemo(() => quickReplies.filter((r) => r.favorito), [quickReplies]);
  const [favoriteScroll, setFavoriteScroll] = useState({ left: false, right: false });

  const updateFavoriteScroll = useCallback(() => {
    const el = favoritesRef.current;
    if (!el) return;
    setFavoriteScroll({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    const el = favoritesRef.current;
    if (!el) return;
    updateFavoriteScroll();
    const observer = new ResizeObserver(updateFavoriteScroll);
    observer.observe(el);
    el.addEventListener("scroll", updateFavoriteScroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", updateFavoriteScroll);
    };
  }, [favoritos.length, updateFavoriteScroll]);

  async function toggleFavorito(qr: QuickReply) {
    if (!qr.favorito && favoritos.length >= 5) {
      toast.error(trLang("Puedes marcar hasta 5 respuestas rápidas como favoritas", "Você pode favoritar no máximo 5 mensagens rápidas", "You can favorite up to 5 quick replies"));
      return;
    }
    try {
      await toggleFavFn({ data: { id: qr.id, favorito: !qr.favorito } });
      onQuickRepliesChanged?.();
    } catch (e: any) { toast.error(e?.message ?? trLang("Error al marcar como favorito", "Falha ao favoritar", "Failed to favorite")); }
  }

  async function removeQuickReply(qr: QuickReply) {
    const label = qr.titulo || qr.atalho;
    if (!confirm(trLang(`¿Eliminar la respuesta rápida "${label}"?`, `Excluir a mensagem rápida "${label}"?`, `Delete quick reply "${label}"?`))) return;
    try {
      await deleteQrFn({ data: { id: qr.id } });
      toast.success(trLang("Respuesta rápida eliminada", "Mensagem rápida excluída", "Quick reply deleted"));
      onQuickRepliesChanged?.();
    } catch (e: any) { toast.error(e?.message ?? trLang("Error al eliminar", "Falha ao excluir", "Failed to delete")); }
  }

  function resolveQuickReplyVariables(raw: string): string {
    if (!raw || !raw.includes("{{")) return raw;
    const fullName = (activeName || "").trim();
    const cleanPhone = (active || "").replace(/@.*$/, "").trim();
    const displayName = fullName || cleanPhone;
    const firstName = (fullName.split(/\s+/)[0] || cleanPhone).trim();
    return raw.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, rawKey: string) => {
      const key = rawKey.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (key === "nome" || key === "nombre" || key === "name" || key === "cliente" || key === "contato" || key === "contacto") {
        return displayName;
      }
      if (key === "primeiro_nome" || key === "primer_nombre" || key === "first_name" || key === "primeironome" || key === "primernombre") {
        return firstName;
      }
      if (key === "telefone" || key === "telefono" || key === "phone" || key === "numero" || key === "whatsapp" || key === "celular") {
        return cleanPhone;
      }
      return match;
    });
  }

  function insertQuickReply(qr: QuickReply) {
    if (qr.tipo === "texto") {
      setText(resolveQuickReplyVariables(qr.texto || ""));
      setShowQuickPanel(false);
      setShowTpl(false);
      inputRef.current?.focus();
      return;
    }
    // Mídia não é inserida no campo: exige confirmação explícita antes de enviar
    const nome = qr.titulo || qr.media_nome || qr.atalho;
    if (!confirm(trLang(`¿Enviar el archivo "${nome}" ahora a este contacto?`, `Enviar o arquivo "${nome}" agora para este contato?`, `Send file "${nome}" to this contact now?`))) return;
    setShowQuickPanel(false);
    void pickQuickReply(qr);
  }

  async function sendQuickReply(qr: QuickReply) {
    if (qr.tipo === "texto") {
      const t = resolveQuickReplyVariables(qr.texto || "").trim();
      if (!t) return;
      onSendText(t);
      setShowTpl(false);
      return;
    }
    await pickQuickReply(qr);
  }

  async function pickQuickReply(qr: QuickReply) {
    if (lineBlocked) {
      toast.error(trLang("La línea está desconectada. Reconéctala o elige otra línea de WhatsApp.", "A linha está desconectada. Reconecte ou selecione outra linha WhatsApp.", "The line is disconnected. Reconnect or select another WhatsApp line."));
      return;
    }
    if (qr.tipo === "texto") {
      setText(resolveQuickReplyVariables(qr.texto || ""));
      setShowTpl(false);
      inputRef.current?.focus();
      return;
    }
    if (!qr.media_url) { toast.error(trLang("Archivo multimedia sin URL", "Mídia sem URL", "Media missing URL")); return; }
    setBusy(true);
    setShowTpl(false);
    setText("");
    try {
      if (qr.tipo === "audio") {
        await sendAudioFn({
          data: {
            numero: active,
            contatoNome: activeName,
            audio: qr.media_url,
            midiaUrl: qr.media_url,
            mimetype: qr.media_mime ? qr.media_mime.split(";")[0] : undefined,
            instanceId: activeSendInstance?.id ?? undefined,
          },
        });
      } else {
        const mediatype = qr.tipo === "imagem" ? "image" : qr.tipo === "video" ? "video" : "document";
        const resolvedCaption = qr.texto ? resolveQuickReplyVariables(qr.texto) : undefined;
        await sendMediaFn({ data: {
          numero: active, contatoNome: activeName,
          mediatype, media: qr.media_url,
          mimetype: qr.media_mime || "application/octet-stream",
          fileName: qr.media_nome || undefined,
          caption: resolvedCaption,
          midiaUrl: qr.media_url,
          instanceId: activeSendInstance?.id ?? undefined,
        } });
      }
    } catch (e: any) {
      toast.error(e?.message ?? trLang("Error al enviar la respuesta rápida", "Falha ao enviar resposta rápida", "Failed to send quick reply"));
    } finally {
      setBusy(false);
    }
  }

  function handleTextChange(v: string) {
    setText(v);
    setShowTpl(v.startsWith("/"));
  }

  async function submit() {
    if (busy || lineBlocked) return;
    const t = text.trim();
    const hasFiles = stagedFiles.length > 0;
    const hasProd = !!stagedProduto;

    if (!t && !hasFiles && !hasProd) return;

    setShowTpl(false);

    // 1. Envio de produto de catálogo anexado
    if (stagedProduto) {
      const prod = stagedProduto;
      setStagedProduto(null);
      setText("");

      const precoFmt = fmtCurr(Number(prod.preco || 0));
      const parts = [
        `🛍️ *${prod.nome}*`,
        prod.preco ? `💰 ${tr("catalog.price", undefined, "Preço")}: ${precoFmt}` : null,
        prod.categoria ? `📂 ${tr("catalog.category", undefined, "Categoria")}: ${prod.categoria}` : null,
        prod.descricao ? `\n${prod.descricao}` : null,
        t ? `\n💬 ${t}` : null,
      ].filter(Boolean).join("\n");

      const fotoPrincipal = prod.foto_url || (prod.fotos && prod.fotos[0]) || null;
      if (fotoPrincipal) {
        setBusy(true);
        const tmpId = onLocalMedia?.(fotoPrincipal, "image", "image/jpeg") ?? null;
        try {
          await sendMediaFn({
            data: {
              numero: active,
              contatoNome: activeName,
              mediatype: "image",
              media: fotoPrincipal,
              mimetype: "image/jpeg",
              fileName: `${prod.nome.replace(/[^a-zA-Z0-9_\u00C0-\u017F]/g, "_")}.jpg`,
              caption: parts,
              midiaUrl: fotoPrincipal,
              instanceId: activeSendInstance?.id ?? undefined,
            },
          });
          if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 500);

          // Se tiver fotos adicionais no catálogo, envia sequencialmente
          if (prod.fotos && prod.fotos.length > 1) {
            for (let i = 1; i < prod.fotos.length; i++) {
              const extraFoto = prod.fotos[i];
              if (!extraFoto) continue;
              try {
                await sendMediaFn({
                  data: {
                    numero: active,
                    contatoNome: activeName,
                    mediatype: "image",
                    media: extraFoto,
                    mimetype: "image/jpeg",
                    fileName: `${prod.nome.replace(/[^a-zA-Z0-9_\u00C0-\u017F]/g, "_")}_${i + 1}.jpg`,
                    midiaUrl: extraFoto,
                    instanceId: activeSendInstance?.id ?? undefined,
                  },
                });
              } catch (extraErr) {
                console.warn("[submit] Falha ao enviar foto adicional do produto:", extraErr);
              }
            }
          }
        } catch (e: any) {
          if (tmpId) onLocalMediaFail?.(tmpId);
          toast.error(e?.message ?? trLang("Error al enviar el producto", "Falha ao enviar produto", "Failed to send product"));
        } finally {
          setBusy(false);
        }
      } else {
        // Enviar como mensagem de texto formatada
        onSendText(parts);
      }
    }

    // 2. Envio de arquivos/mídias anexados
    if (stagedFiles.length > 0) {
      const filesToSend = [...stagedFiles];
      setStagedFiles([]);
      setText("");
      for (let i = 0; i < filesToSend.length; i++) {
        const file = filesToSend[i]!;
        const captionToSend = (!stagedProduto && i === 0) ? t : "";
        await handleFile(file, captionToSend);
      }
    } else if (!stagedProduto && t) {
      if (composerMode === "note" && onSendInternalNote) {
        setSendingNote(true);
        try {
          await onSendInternalNote(t, mentionedIds);
          setText("");
          setMentionedIds([]);
          setMentionQuery(null);
        } finally {
          setSendingNote(false);
        }
      } else {
        // 3. Apenas texto comum
        onSendText(t);
        setText("");
        onTypingChange?.(false);
      }
    }

    // Mantém o foco no campo, como no WhatsApp: digita → Enter → digita de novo.
    inputRef.current?.focus();
    requestAnimationFrame(() => inputRef.current?.focus());
    setTimeout(() => inputRef.current?.focus(), 80);
  }

  async function uploadToStorage(file: Blob, ext: string, originalName?: string, mimeOverride?: string): Promise<{ url: string; storageKey: string }> {
    const mimeType = mimeOverride || file.type || "application/octet-stream";
    try {
      const target = await prepareUploadFn({ data: {
        fileName: originalName || `archivo.${ext}`,
        mimeType,
        sizeBytes: file.size,
      } });
      const response = await fetch(target.uploadUrl, {
        signal: AbortSignal.timeout(60_000),
        method: "PUT",
        headers: { "Content-Type": target.mimeType },
        body: file,
      });
      if (!response.ok) throw new Error(`R2 rechazó el archivo (${response.status}).`);
      return { url: target.downloadUrl, storageKey: target.storageKey };
    } catch (directErr: any) {
      console.warn("[uploadToStorage] Direct PUT failed, attempting server upload fallback:", directErr?.message);
      const reader = new FileReader();
      const base64Data = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const fallbackTarget = await uploadDirectFn({ data: {
        fileName: originalName || `archivo.${ext}`,
        mimeType,
        base64: base64Data,
      } });
      return { url: fallbackTarget.downloadUrl, storageKey: fallbackTarget.storageKey };
    }
  }

  /** Reduz fotos grandes (câmera de celular) antes de subir. */
  async function compressImage(file: File): Promise<Blob> {
    try {
      const bmp = await createImageBitmap(file);
      const max = 1600;
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size <= 1_200_000) return file;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      const cctx = canvas.getContext("2d");
      if (!cctx) return file;
      cctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
      return blob && blob.size < file.size ? blob : file;
    } catch {
      return file;
    }
  }

  async function handleFile(file: File, caption?: string) {
    if (!active) return;
    setBusy(true);
    const forceDoc = forcedDocFilesRef.current.has(file);
    const isImg = !forceDoc && file.type.startsWith("image/");
    const isVid = !forceDoc && file.type.startsWith("video/");
    const mediatype: "image" | "video" | "document" = forceDoc ? "document" : isImg ? "image" : isVid ? "video" : "document";
    const localUrl = URL.createObjectURL(file);
    const tmpId = onLocalMedia?.(localUrl, mediatype, file.type) ?? null;

    try {
      const payload: Blob = isImg ? await compressImage(file) : file;
      const extMime: Record<string, string> = {
        pfx: "application/x-pkcs12", p12: "application/x-pkcs12", cer: "application/pkix-cert",
        crt: "application/x-x509-ca-cert", pem: "application/x-pem-file", xml: "application/xml",
        ofx: "application/x-ofx", zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
      };
      const fileExt = (file.name.split(".").pop() || "").toLowerCase();
      const mimetype = isImg ? (payload.type || file.type || "image/jpeg") : (file.type || extMime[fileExt] || "application/octet-stream");
      const ext = isImg
        ? (mimetype === "image/jpeg" ? "jpg" : (file.name.split(".").pop() || "jpg"))
        : (file.name.split(".").pop() || (isVid ? "mp4" : "bin"));

      const uploaded = await uploadToStorage(payload, ext, file.name, mimetype);
      // El proveedor descarga una URL corta; Capiversa conserva storageKey para
      // renovar el acceso desde R2 en la bandeja y en cada reintento.
      const media = uploaded.url;

      await sendMediaFn({
        data: {
          numero: active, contatoNome: activeName,
          mediatype, media, mimetype,
          fileName: file.name, caption: (caption ?? text).trim() || undefined,
          midiaUrl: null,
          storageKey: uploaded.storageKey,
          instanceId: activeSendInstance?.id ?? undefined,
        },
      });
      if (caption === undefined) setText("");
      if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 500);
      else URL.revokeObjectURL(localUrl);
    } catch (e: any) {
      if (tmpId) onLocalMediaFail?.(tmpId);
      else URL.revokeObjectURL(localUrl);
      toast.error(e?.message ?? trLang("Error al enviar el archivo", "Falha ao enviar mídia", "Failed to send media"));
    } finally {
      setBusy(false);
    }
  }


  useEffect(() => {
    return () => {
      try {
        if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
          mediaRecRef.current.stop();
        }
      } catch {}
      mediaRecRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      document.body.classList.remove("rec-noselect");
    };
  }, []);

  async function startRecording() {
    stopStream();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
        .find((t) => MediaRecorder.isTypeSupported(t)) || "audio/webm";
      const mr = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.start();
      mediaRecRef.current = mr;
      setRecordingStream(stream);
      setRecording(true);
    } catch (e: any) {
      stopStream();
      toast.error(trLang("No se pudo acceder al micrófono: ", "Não foi possível acessar o microfone: ", "Could not access microphone: ") + (e?.message ?? ""));
    }
  }

  function stopStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecordingStream(null);
    setRecording(false);
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
  }

  async function stopAndSendAudio() {
    const mr = mediaRecRef.current;
    if (!mr) return;
    mediaRecRef.current = null;
    const targetNumero = active;
    const targetName = activeName;
    const targetInstanceId = activeSendInstance?.id ?? undefined;
    const blob: Blob = await new Promise((resolve) => {
      mr.onstop = () => resolve(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
      mr.stop();
    });
    stopStream();

    let sendBlob = blob;
    let type = blob.type || "audio/webm";
    let ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";

    // Convertir WebM a Ogg Opus nativo con mediabunny en el navegador para que WhatsApp lo acepte como nota de voz nativa PTT
    if (!type.includes("ogg")) {
      try {
        const { convertWebmToOggBlob } = await import("@/lib/audio-remux-browser");
        const oggBlob = await convertWebmToOggBlob(blob);
        if (oggBlob && oggBlob.size > 0) {
          sendBlob = oggBlob;
          type = "audio/ogg; codecs=opus";
          ext = "ogg";
        }
      } catch (convErr) {
        console.warn("[stopAndSendAudio] Remux warning:", convErr);
      }
    }

    // Mostra o áudio na conversa na hora; upload e envio seguem em segundo plano.
    const localUrl = URL.createObjectURL(sendBlob);
    const tmpId = onLocalMedia?.(localUrl, "audio", type.split(";")[0]) ?? null;
    void (async () => {
      try {
        const uploaded = await uploadToStorage(sendBlob, ext, `audio.${ext}`, type.split(";")[0]);
        await sendAudioFn({ data: { numero: targetNumero, contatoNome: targetName, audio: uploaded.url, midiaUrl: null, storageKey: uploaded.storageKey, mimetype: type.split(";")[0], instanceId: targetInstanceId } });
        // O áudio real já foi gravado no servidor: remove a prévia local
        // para não ficar duplicado (a cópia local não tem duração).
        if (tmpId) setTimeout(() => onLocalMediaFail?.(tmpId), 400);
        else URL.revokeObjectURL(localUrl);
      } catch (e: any) {
        if (tmpId) onLocalMediaFail?.(tmpId);
        else URL.revokeObjectURL(localUrl);
        toast.error(e?.message ?? trLang("Error al enviar el audio", "Falha ao enviar áudio", "Failed to send audio"));
      }
    })();

  }

  function cancelRecording() {
    try { mediaRecRef.current?.stop(); } catch {}
    mediaRecRef.current = null;
    stopStream();
    chunksRef.current = [];
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
  }

  // --- Segurar para gravar / arrastar pra cima para travar / tocar para travar (estilo WhatsApp) ---
  function onMicPointerDown(e: React.PointerEvent) {
    if (disabled || recording) return;
    if (e.pointerType === "mouse") return; // desktop segue com clique
    e.preventDefault();
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    try { window.getSelection()?.removeAllRanges(); } catch {}
    document.body.classList.add("rec-noselect");
    holdStartRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    lockedRef.current = false;
    setRecLocked(false);
    setHoldDy(0);
    void startRecording();

    let moved = 0;
    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const s = holdStartRef.current;
      if (!s || lockedRef.current) return;
      const dy = s.y - ev.clientY;
      const dx = ev.clientX - s.x;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      setHoldDy(Math.max(0, Math.min(dy, 90)));
      if (dx < -90) {
        cleanup();
        cancelRecording();
        return;
      }
      if (dy > 70) {
        lockedRef.current = true;
        setRecLocked(true);
        setHoldDy(90);
        cleanup();
      }
    };
    const onUp = () => {
      cleanup();
      if (lockedRef.current) return;
      const held = Date.now() - (holdStartRef.current?.t ?? 0);
      setHoldDy(0);
      if (held < 500 && moved < 12) {
        // Toque curto: trava a gravação (aperta e solta, continua gravando)
        lockedRef.current = true;
        setRecLocked(true);
        toast.info(trLang("Grabando… toca enviar cuando termines", "Gravando… toque em enviar quando terminar", "Recording… tap send when finished"));
      } else {
        void stopAndSendAudio();
      }
    };
    const cleanup = () => {
      document.body.classList.remove("rec-noselect");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }



  const disabled = sending || busy || lineBlocked;
  const originLineName =
    threadOriginInstance?.display_name ||
    (threadOriginInstance?.numero ? `+${threadOriginInstance.numero}` : threadOriginInstance?.instance_name) ||
    (channel === "whatsapp" ? "WhatsApp" : CANAL_CHAT[channel]?.label || "WhatsApp");
  const isAlternativeLine = Boolean(
    activeSendInstance &&
      threadOriginInstance &&
      activeSendInstance.id !== threadOriginInstance.id
  );
  const altLineName =
    activeSendInstance?.display_name ||
    (activeSendInstance?.numero ? `+${activeSendInstance.numero}` : activeSendInstance?.instance_name) ||
    "WhatsApp";

  if (loadingCard && !ownerId) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-4">
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] text-[12.5px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-[color:var(--brand)]" />
          <span>{tr("chat.loadingOwnership", "Verificando responsable del chat…")}</span>
        </div>
      </div>
    );
  }

  if (ownerId !== currentUserId) {
    const deOutro = !!ownerId;
    const pickLockedMention = (mb: Member) => {
      setText((prev) => prev.replace(/@([^\s@]*)$/, `@${mb.nome || mb.email || "agente"} `));
      setMentionedIds((prev) => (mb.user_id && !prev.includes(mb.user_id) ? [...prev, mb.user_id] : prev));
      setMentionQuery(null);
    };
    const submitLockedNote = async (e?: React.FormEvent) => {
      e?.preventDefault();
      const body = text.trim();
      if (!body || !onSendInternalNote || sendingNote) return;
      setSendingNote(true);
      try {
        await onSendInternalNote(body, mentionedIds);
        setText("");
        setMentionedIds([]);
        setMentionQuery(null);
        setLockedNoteOpen(false);
      } catch (err: any) {
        toast.error(err?.message ?? tr("chat.noteSaveError", "No se pudo guardar la nota interna"));
      } finally {
        setSendingNote(false);
      }
    };

    return (
      <div className="cc-ownership border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4 space-y-2.5">
        <div className="cc-ownership-card flex flex-wrap items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] shadow-xs">
          <div className="size-9 shrink-0 rounded-full grid place-items-center bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
            <Hand className="size-4" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-[13px] font-semibold text-foreground">
              {deOutro
                ? `${tr("chat.chatBelongsTo", "Este chat es de")} ${ownerNome || tr("chat.anotherAgent", "otro atendente")}`
                : tr("chat.noResponsibleTitle", "Conversación sin responsable")}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {deOutro
                ? canTakeAssigned
                  ? tr("chat.belongsCanTakeHint", "Puedes dejar una nota interna para el equipo o tomar el chat con confirmación.")
                  : tr("chat.belongsReadOnlyHint", "Solo lectura: puedes dejar una nota interna con @mención o pedir transferencia al responsable.")
                : tr("chat.unassignedHint", "Toma esta conversación para empezar a responder directamente al cliente.")}
            </div>
          </div>
          <div className="cc-ownership-actions flex flex-wrap items-center gap-2 shrink-0">
            {(!deOutro || canTakeAssigned) ? (
              <Button size="sm" disabled={takingChat} className="h-8 rounded-full bg-[color:var(--brand)] text-primary-foreground hover:bg-[color:var(--brand-strong)]" onClick={onAssumir}>
                <Hand className="size-3.5 mr-1" /> {deOutro ? tr("chat.takeChatBtn", "Tomar chat") : tr("chat.acceptChatBtn", "Aceptar")}
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <Lock className="size-3" /> {tr("chat.ownerOnlyBadge", "Solo el responsable")}
              </span>
            )}
            {onEncaminhar && (
              <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={onEncaminhar}>
                <Forward className="size-3.5 mr-1" /> {tr("chat.transferBtn", "Transferir")}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (isGroup && groupReadOnly) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4">
        <div className="flex flex-wrap items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-amber-300/60 bg-amber-50/70 dark:bg-amber-950/25 dark:border-amber-800/50">
          <div className="size-9 shrink-0 rounded-full grid place-items-center bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Lock className="size-4" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-[13px] font-semibold text-foreground">
              {tr("chat.group_readonly_title", "Grupo en modo solo lectura")}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {tr("chat.group_readonly_desc", "Las respuestas desde el CRM están desactivadas para este grupo.")}
            </div>
          </div>
          {onOpenGroupSettings && (
            <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={onOpenGroupSettings}>
              <Settings2 className="size-3.5 mr-1" /> {tr("chat.group_configure_btn", "Configurar")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (iaAtiva) {
    return (
      <div className="border-t border-[color:var(--hairline)] bg-[color:var(--panel)] px-3 sm:px-4 py-3 sm:py-4">
        <div className="flex items-center gap-3 px-3 sm:px-4 py-3 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] shadow-xs">
          <div className="size-9 rounded-full grid place-items-center bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] overflow-hidden shrink-0">
            {agentTraits || agentAvatarUrl ? (
              <AgentAvatar traits={agentTraits} avatarUrl={agentAvatarUrl} size={36} />
            ) : (
              <Bot className="size-4.5" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-foreground">
              {ownerId ? `Atención automatizada con ${ownerNome}` : "IA en atención activa"}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              {ownerId ? `El agente está respondiendo automáticamente. Pausa la IA para responder.` : "La IA está atendiendo a este cliente. Pausa la IA para responder manualmente."}
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={takingChat}
            className="h-8 rounded-full shrink-0 border-[color:var(--hairline-strong)] hover:bg-[color:var(--panel)] font-medium"
            onClick={() => {
              if (ownerId === currentUserId && onPauseIa) {
                onPauseIa();
              } else {
                onAssumir();
              }
            }}
          >
            <Hand className="size-3.5 mr-1 text-[color:var(--brand)]" /> Pausar IA
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="cc-composer">
      {isLineDisconnected && (
        <div className="mx-3 sm:mx-4 mt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <WifiOff className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-[12.5px] leading-snug">
              A linha <strong>{originLineName}</strong> está desconectada.{" "}
              <span className="text-amber-800/80 dark:text-amber-200/80">
                Envio bloqueado até reconectar ou escolher outra linha.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {otherConnectedWa.length === 1 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onSelectInstance?.(otherConnectedWa[0]!.id)}
                className="h-7 px-2.5 text-[11.5px] font-semibold border-amber-500/40 bg-background/80 hover:bg-background text-foreground"
              >
                Responder por outra linha WhatsApp
              </Button>
            )}
            {otherConnectedWa.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11.5px] font-semibold border-amber-500/40 bg-background/80 hover:bg-background text-foreground gap-1"
                  >
                    <span>Responder por outra linha WhatsApp</span>
                    <ChevronDown className="size-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 p-1 z-50">
                  {otherConnectedWa.map((inst) => (
                    <DropdownMenuItem
                      key={inst.id}
                      onClick={() => onSelectInstance?.(inst.id)}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer text-[12px]"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold truncate">{inst.display_name || inst.instance_name}</span>
                        {inst.numero && <span className="text-[10px] text-muted-foreground">+{inst.numero}</span>}
                      </div>
                      {(inst.provider === "dapi_official" || inst.provider === "oficial_meta") && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-semibold shrink-0">
                          Oficial
                        </span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canManageConnection ? (
              <Button
                type="button"
                size="sm"
                asChild
                className="h-7 px-2.5 text-[11.5px] font-semibold bg-amber-600 hover:bg-amber-700 text-white"
              >
                <Link to="/app/conexao">Reconectar em Conexões</Link>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={notifyingAdmin}
                onClick={async () => {
                  if (!onNotifyAdmin || notifyingAdmin) return;
                  setNotifyingAdmin(true);
                  try {
                    await onNotifyAdmin();
                  } finally {
                    setNotifyingAdmin(false);
                  }
                }}
                className="h-7 px-2.5 text-[11.5px] font-semibold bg-amber-600 hover:bg-amber-700 text-white"
              >
                {notifyingAdmin ? "Avisando…" : "Avisar administrador"}
              </Button>
            )}
          </div>
        </div>
      )}

      {replyTo && (
        <div role="status" className="cc-quote flex items-center gap-2.5">
          <Reply className="size-3.5 text-[color:var(--brand)] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate text-[color:var(--chat-accent)]">
              {tr("chat.replying_to", "Respondiendo a")}{" "}
              {replyTo.direcao === "saida"
                ? tr("chat.you_badge", "Tú")
                : isGrupo(active)
                  ? (replyTo.contato_nome ?? tr("chat.contact", "Contacto"))
                  : (activeName || replyTo.contato_nome || tr("chat.contact", "Contacto"))}
            </div>
            <div className="text-[12px] text-muted-foreground truncate">
              {stripAiMediaAnalysis(replyTo.texto) || (replyTo.midia_tipo ? `[${replyTo.midia_tipo}]` : "")}
            </div>
          </div>
          {replyTo.midia_tipo && (
            <QuotedMediaThumb
              messageId={replyTo.id}
              tipo={replyTo.midia_tipo}
              url={replyTo.midia_url}
            />
          )}
          <button
            type="button"
            onClick={() => onCancelReply?.()}
            className="size-9 shrink-0 grid place-items-center rounded-full hover:bg-card"
            aria-label={tr("common.cancel", "Cancelar")}
            title={tr("common.cancel", "Cancelar")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}


      {showTpl && filtered.length > 0 && (
        <div className="mx-4 mb-2 mt-2 max-h-56 overflow-auto rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-lg p-1">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground px-2 py-1.5 font-semibold">
            {trLang("Respuestas rápidas · Esc cierra", "Respostas rápidas · Esc fecha", "Quick replies · Esc closes")}
          </div>
          {filtered.map((item) => (
            <button
              key={`${item.kind}-${item.id}`}
              type="button"
              onClick={() => {
                if (item.kind === "quick") {
                  void pickQuickReply(item.qr);
                } else {
                  const tpl = templates.find((t) => t.id === item.id);
                  setText(resolveQuickReplyVariables(tpl?.texto ?? ""));
                  setShowTpl(false);
                  inputRef.current?.focus();
                }
              }}
              className="w-full text-left flex gap-2 px-2 py-2 rounded-md hover:bg-[color:var(--panel-2)] text-sm items-center"
            >
              <code className="text-[11px] bg-muted px-1.5 py-0.5 rounded font-mono shrink-0">/{item.atalho}</code>
              {item.kind === "quick" && item.tipo !== "texto" && (
                <span className="text-[10px] uppercase font-semibold text-[color:var(--brand)] shrink-0">{item.tipo}</span>
              )}
              <span className="truncate text-muted-foreground">{item.preview}</span>
            </button>
          ))}
        </div>
      )}

      {!recording && (
        <div
          data-compact={favoritos.length === 0 && waInstances.length <= 1 && !isGroup && !isOfficialWaLine}
          className="cc-shortcuts flex items-center gap-1.5 min-w-0"
        >
          {(channel === "whatsapp" || !channel) && isGroup && waInstances.length === 1 && (
            <div
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[12px] font-semibold shrink-0"
              title={waInstances[0]?.numero ? `+${waInstances[0].numero}` : undefined}
            >
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: activeMeta?.color || "#10b981" }}
              />
              <span className="text-muted-foreground font-normal hidden sm:inline">{tr("chat.reply_via", "Responder por:")}</span>
              <span className="font-bold truncate max-w-[140px]">
                {waInstances[0]?.display_name || waInstances[0]?.instance_name || "WhatsApp"}
              </span>
            </div>
          )}
          {(channel === "whatsapp" || !channel) && waInstances.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[12px] font-semibold hover:bg-emerald-500/20 transition shadow-sm shrink-0"
                  title={tr("chat.choose_whatsapp_line", "Elegir línea de WhatsApp")}
                >
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: activeMeta?.color || "#10b981" }}
                  />
                  <span className="text-muted-foreground font-normal hidden sm:inline">{tr("chat.reply_via", "Responder por:")}</span>
                  <span className="font-bold truncate max-w-[120px]">
                    {activeSendInstance?.display_name || activeSendInstance?.instance_name || "WhatsApp"}
                  </span>
                  <ChevronDown className="size-3.5 text-muted-foreground ml-0.5 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 p-1 z-50">
                <div className="px-2.5 py-1.5 text-[10.5px] font-bold text-muted-foreground uppercase tracking-wider">
                  {tr("chat.choose_whatsapp_line", "Elegir línea de WhatsApp")}
                </div>
                {waInstances.map((inst: any) => {
                  const meta = getInstanceVisualMeta(inst.id, inst.provider, instances || []);
                  const isSelected = activeSendInstance?.id === inst.id;
                  const isSticky = stickyInstance?.id === inst.id;
                  return (
                    <DropdownMenuItem
                      key={inst.id}
                      onClick={() => onSelectInstance?.(inst.id)}
                      className={cn(
                        "flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer rounded-md text-[12.5px]",
                        isSelected && "bg-accent font-bold"
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: meta?.color || "#10b981" }} />
                        <div className="flex flex-col min-w-0">
                          <span className="truncate">{inst.display_name || inst.instance_name}</span>
                          {inst.numero && <span className="text-[10px] text-muted-foreground">+{inst.numero}</span>}
                        </div>
                      </div>
                      {isSticky && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-semibold shrink-0">
                          {tr("chat.auto_badge", "Automático")}
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowQuickPanel(true)}
            aria-label={tr("chat.quick_replies", "Respuestas Rápidas")}
            title={tr("chat.quick_replies", "Respuestas Rápidas")}
            className="cc-shortcut-button h-8 shrink-0 rounded-full px-2.5 text-[12px]"
          >
            <MessageSquareText className="size-3.5 shrink-0" />
            <span className="whitespace-nowrap">{tr("chat.quick_replies", "Respuestas Rápidas")}</span>
          </Button>
          {isOfficialWaLine && activeSendInstance?.id && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setHsmOpen(true)}
              aria-label={trLang("Plantillas Meta (HSM aprobadas)", "Templates Meta (HSM aprovados)", "Meta Templates (approved HSM)")}
              title={
                isOutside24hWindow
                  ? trLang(
                      "Ventana de 24 h cerrada. Envía una plantilla oficial aprobada por Meta para reabrir el chat.",
                      "Janela de 24h fechada. Envie um template oficial aprovado pela Meta para reabrir o chat.",
                      "24h window closed. Send a Meta approved template to reopen the chat.",
                    )
                  : trLang(
                      `Ventana de 24 h abierta (quedan ${windowRemainingLabel} para mensajes libres). Clic para enviar plantilla Meta.`,
                      `Janela de 24h aberta (restam ${windowRemainingLabel} para mensagens livres). Clique para enviar template Meta.`,
                      `24h window open (${windowRemainingLabel} left for free-form messages). Click to send a Meta template.`,
                    )
              }
              className={`inline-flex items-center gap-1.5 h-8 shrink-0 rounded-full px-3 text-[12px] font-medium border transition disabled:opacity-50 ${
                isOutside24hWindow
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 shadow-xs"
                  : isWindowClosingSoon
                    ? "border-amber-400/50 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20"
              }`}
            >
              <FileText className="size-3.5 shrink-0" />
              <span className="whitespace-nowrap">{trLang("Plantillas Meta", "Templates Meta", "Meta Templates")}</span>
              {isOutside24hWindow ? (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-600/20 text-amber-900 dark:text-amber-200 whitespace-nowrap">
                  {trLang("24h vencida", "24h expirada", "24h expired")}
                </span>
              ) : (
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums whitespace-nowrap ${
                    isWindowClosingSoon
                      ? "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                      : "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  }`}
                >
                  {windowRemainingLabel}
                </span>
              )}
            </button>
          )}
          {isMetaSocialChannel && (
            <span
              title={
                !isOutside24hWindow
                  ? trLang(
                      `Ventana estándar de 24 h abierta (quedan ${windowRemainingLabel}). Después podrás responder hasta 7 días con etiqueta HUMAN_AGENT.`,
                      `Janela padrão de 24h aberta (restam ${windowRemainingLabel}). Depois você poderá responder até 7 dias com a tag HUMAN_AGENT.`,
                      `Standard 24h window open (${windowRemainingLabel} left). Afterwards you can reply for up to 7 days via HUMAN_AGENT.`,
                    )
                  : !isOutsideSocial7dWindow
                    ? trLang(
                        `Ventana de 24 h vencida. Respuesta humana activa con etiqueta HUMAN_AGENT (quedan ${social7dRemainingLabel}).`,
                        `Janela de 24h expirada. Resposta humana ativa com tag HUMAN_AGENT (restam ${social7dRemainingLabel}).`,
                        `24h window expired. Human reply active via HUMAN_AGENT (${social7dRemainingLabel} left).`,
                      )
                    : trLang(
                        "Ventana de 7 días de Meta cerrada. El cliente debe escribir primero para reabrir la conversación.",
                        "Janela de 7 dias da Meta encerrada. O cliente precisa escrever primeiro para reabrir a conversa.",
                        "Meta 7-day window closed. The customer must message first to reopen the thread.",
                      )
              }
              className={`inline-flex items-center gap-1.5 h-8 shrink-0 rounded-full px-3 text-[11.5px] font-medium border ${
                !isOutside24hWindow
                  ? isWindowClosingSoon
                    ? "border-amber-400/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                  : !isOutsideSocial7dWindow
                    ? "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200"
                    : "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
              }`}
            >
              <span className="whitespace-nowrap">
                {!isOutside24hWindow
                  ? trLang("Ventana 24h", "Janela 24h", "24h window")
                  : !isOutsideSocial7dWindow
                    ? "HUMAN_AGENT"
                    : trLang("Ventana 7d vencida", "Janela 7d expirada", "7d window expired")}
              </span>
              {!isOutside24hWindow ? (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums bg-emerald-500/20 whitespace-nowrap">
                  {windowRemainingLabel}
                </span>
              ) : !isOutsideSocial7dWindow ? (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums bg-sky-500/20 whitespace-nowrap">
                  {social7dRemainingLabel}
                </span>
              ) : null}
            </span>
          )}
          <button type="button" onClick={() => favoritesRef.current?.scrollBy({ left: -220, behavior: "smooth" })} className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--hairline)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${favoriteScroll.left ? "visible" : "invisible"}`} aria-label="Ver favoritos anteriores" tabIndex={favoriteScroll.left ? 0 : -1}>
            <ChevronLeft className="size-4" />
          </button>
          <div ref={favoritesRef} className="min-w-0 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1">
          {favoritos.map((qr) => (
            <button
              key={qr.id}
              type="button"
              disabled={busy}
              onClick={() => void sendQuickReply(qr)}
              title={qr.tipo === "texto" ? (qr.texto || "") : (qr.media_nome || qr.tipo)}
              className="inline-flex items-center gap-1.5 shrink-0 max-w-[140px] sm:max-w-[220px] px-2.5 sm:px-3 py-1.5 rounded-full border border-[color:var(--hairline)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] text-[12px] sm:text-[12.5px] font-medium hover:brightness-95 transition disabled:opacity-50"
            >
              <Send className="size-3.5 shrink-0 opacity-70" />
              <span className="truncate">{qr.titulo || `/${qr.atalho}`}</span>
            </button>
          ))}
          </div>
          <button type="button" onClick={() => favoritesRef.current?.scrollBy({ left: 220, behavior: "smooth" })} className={`size-7 shrink-0 rounded-full grid place-items-center border border-[color:var(--hairline)] text-muted-foreground hover:bg-[color:var(--panel-2)] ${favoriteScroll.right ? "visible" : "invisible"}`} aria-label="Ver mais favoritos" tabIndex={favoriteScroll.right ? 0 : -1}>
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}

      {recording ? (
        <div className="px-2.5 sm:px-4 py-2 sm:py-3 flex items-center gap-2 sm:gap-3">
          <button type="button" onClick={cancelRecording} className="size-10 rounded-full grid place-items-center text-red-500 hover:bg-red-500/10" aria-label="Cancelar">
            <Trash2 className="size-4" />
          </button>
          <AudioRecordingWaveform
            stream={recordingStream}
            hintText={
              isMobileWidth && !recLocked
                ? (holdDy > 20
                    ? trLang("↑ Suelta para fijar", "↑ Solte para travar", "↑ Release to lock")
                    : trLang("↑ Desliza para fijar · ← cancelar", "↑ Arraste pra travar · ← cancelar", "↑ Slide to lock · ← cancel"))
                : recLocked
                  ? trLang("Fijado · toca enviar", "Travado · toque em enviar", "Locked · tap send")
                  : trLang("Grabando…", "Gravando…", "Recording…")
            }
          />

          <button
            type="button"
            onClick={() => void stopAndSendAudio()}
            disabled={busy}
            className="size-11 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition"
            aria-label="Enviar áudio"
          >
            <Send className="size-4" />
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
          className="cc-compose-form flex flex-col gap-1.5 relative"
        >
          {/* Dock de anexos e mídias / produto do catálogo em espera (estilo WhatsApp / Telegram) */}
          {(stagedFiles.length > 0 || stagedProduto) && (
            <div className="flex items-center gap-2 overflow-x-auto py-1 px-0.5 mb-1 max-w-full no-scrollbar animate-in fade-in duration-150">
              {/* Produto do catálogo em espera */}
              {stagedProduto && (
                <div className="relative flex items-center gap-2.5 p-1.5 pr-3 rounded-xl bg-card border border-[color:var(--brand)]/40 shadow-sm shrink-0 max-w-[280px]">
                  <div className="size-11 rounded-lg overflow-hidden bg-muted flex items-center justify-center shrink-0 border border-border">
                    {(stagedProduto.foto_url || (stagedProduto.fotos && stagedProduto.fotos[0])) ? (
                      <img
                        src={stagedProduto.foto_url || stagedProduto.fotos![0]}
                        alt={stagedProduto.nome}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="size-5 text-[color:var(--brand)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-semibold text-[color:var(--brand)] uppercase tracking-wider flex items-center gap-1">
                      <Package className="size-3" /> Catálogo
                    </div>
                    <div className="text-xs font-semibold truncate text-foreground">{stagedProduto.nome}</div>
                    <div className="text-[11px] font-bold text-foreground/80">
                      {fmtCurr(Number(stagedProduto.preco || 0))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStagedProduto(null)}
                    className="size-5 rounded-full bg-muted hover:bg-destructive hover:text-destructive-foreground flex items-center justify-center text-muted-foreground transition shrink-0 ml-1"
                    title="Remover produto"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              )}

              {/* Arquivos / Imagens coladas ou anexadas */}
              {stagedUrls.map((item, idx) => (
                <div
                  key={`${item.file.name}-${idx}`}
                  className="relative group flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-card border border-border shadow-sm shrink-0 max-w-[220px]"
                >
                  <div className="size-11 rounded-lg overflow-hidden bg-muted flex items-center justify-center shrink-0 border border-border">
                    {item.isImg ? (
                      <img
                        src={item.url}
                        alt={item.file.name}
                        className="w-full h-full object-cover"
                      />
                    ) : item.isVid ? (
                      <VideoIcon className="size-5 text-[color:var(--brand)]" />
                    ) : (
                      <FileText className="size-5 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate text-foreground" title={item.file.name}>
                      {item.file.name}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {(item.file.size / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeStagedFile(idx)}
                    className="size-5 rounded-full bg-muted hover:bg-destructive hover:text-destructive-foreground flex items-center justify-center text-muted-foreground transition shrink-0"
                    title="Remover anexo"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {isMetaSocialChannel && isOutsideSocial7dWindow && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[11.5px] text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {trLang(
                    "Ventana de 7 días (HUMAN_AGENT) cerrada en Meta. Espera un nuevo mensaje del cliente para responder.",
                    "Janela de 7 dias (HUMAN_AGENT) encerrada na Meta. Aguarde uma nova mensagem do cliente para responder.",
                    "Meta 7-day (HUMAN_AGENT) window closed. Wait for a new message from the customer to reply.",
                  )}
                </span>
              </div>
            </div>
          )}

          {isOfficialWaLine && isOutside24hWindow && !isAlternativeLine && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[11.5px] text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {trLang(
                    "Ventana de 24 h cerrada en WhatsApp Oficial (Meta). Envía una plantilla HSM aprobada para reabrir el chat.",
                    "Janela de 24h encerrada no WhatsApp Oficial (Meta). Envie um template HSM aprovado para reabrir o chat.",
                    "24h window closed on Official WhatsApp (Meta). Send an approved HSM template to reopen the chat.",
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setHsmOpen(true)}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-600 text-white hover:bg-amber-700 transition shrink-0 disabled:opacity-50"
              >
                {trLang("Enviar plantilla HSM", "Enviar template HSM", "Send HSM template")}
              </button>
            </div>
          )}

          {isAlternativeLine && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11.5px] text-sky-900 dark:text-sky-200">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <AlertTriangle className="size-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>
                    {tr("chat.alt_line_sending", "Enviando por")}{" "}
                    <strong>{altLineName}</strong>{" "}
                    {tr("chat.alt_line_diff", "(número diferente del original)")}
                  </span>
                  {isOfficialWaLine && isOutside24hWindow && (
                    <span className="text-[11px] text-sky-800/85 dark:text-sky-200/85">
                      · {tr("chat.alt_line_meta_24h", "API Oficial Meta: fuera de la ventana de 24 h en este número, usa una plantilla aprobada")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isOfficialWaLine && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => setHsmOpen(true)}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-sky-600 text-white hover:bg-sky-700 transition disabled:opacity-50"
                    >
                      {trLang("Enviar plantilla", "Enviar template", "Send template")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectInstance?.(null)}
                    className="text-[11px] font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
                  >
                    {tr("chat.alt_line_back", "Volver")}
                  </button>
                </div>
              </div>
          )}

          <div className="cc-compose-input flex gap-1 items-end w-full">
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                if (list.length) {
                  setStagedFiles((prev) => [...prev, ...list]);
                }
                if (fileRef.current) fileRef.current.value = "";
              }}
            />
            <input
              ref={docFileRef}
              type="file"
              hidden
              multiple
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                if (list.length) {
                  for (const f of list) forcedDocFilesRef.current.add(f);
                  setStagedFiles((prev) => [...prev, ...list]);
                }
                if (docFileRef.current) docFileRef.current.value = "";
              }}
            />
            {pendingFiles.length > 0 && (
              <Suspense fallback={null}>
                <MediaPreviewDialog
                  files={pendingFiles}
                  busy={busy}
                  onRemove={(i) => setPendingFiles((p) => p.filter((_, idx) => idx !== i))}
                  onCancel={() => setPendingFiles([])}
                  onSend={async (caption) => {
                    const list = pendingFiles;
                    setPendingFiles([]);
                    for (let i = 0; i < list.length; i++) {
                      await handleFile(list[i]!, i === 0 ? caption : "");
                    }
                  }}
                />
              </Suspense>
            )}
            <ComposerPlusMenu
              disabled={disabled}
              onAttach={() => fileRef.current?.click()}
              onAttachDocument={() => docFileRef.current?.click()}
              onContact={() => setContactOpen(true)}
              onLocation={() => setLocationOpen(true)}
              onCatalog={() => void openProdutos()}

              onEmoji={(e) => {
                setText((t) => t + e);
                inputRef.current?.focus();
              }}
            />
            {contactOpen && (
              <Suspense fallback={null}>
                <SendContactDialog
                  open={contactOpen}
                  onOpenChange={setContactOpen}
                  numero={active}
                  contatoNome={activeName}
                />
              </Suspense>
            )}
            {locationOpen && (
              <Suspense fallback={null}>
                <SendLocationDialog
                  open={locationOpen}
                  onOpenChange={setLocationOpen}
                  numero={active}
                  contatoNome={activeName}
                  replyToMessageId={replyTo?.id ?? null}
                  instanceId={activeSendInstance?.id ?? null}
                  companyId={companyId}
                  onSent={() => {
                    onCancelReply?.();
                    onRefreshRecent?.();
                  }}
                />
              </Suspense>
            )}

            {!isGroup && (
              <>
                <AiAssistButton
                  numero={active}
                  rascunho={text}
                  disabled={disabled}
                  onTexto={(t) => {
                    setText(t);
                    setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                />

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setAgendarOpen(true)}
                  title={trLang("Agendar mensaje", "Agendar mensagem", "Schedule message")}
                  aria-label={trLang("Agendar mensaje", "Agendar mensagem", "Schedule message")}
                  className="size-10 shrink-0 rounded-full grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)] hover:text-[color:var(--brand)] transition disabled:opacity-50"
                >
                  <CalendarPlus className="size-5" />
                </button>

                {hsmOpen && isOfficialWaLine && activeSendInstance?.id && (
                  <Suspense fallback={null}>
                    <HsmSendDialog
                      open={hsmOpen}
                      onOpenChange={setHsmOpen}
                      instanceId={activeSendInstance.id}
                      instanceLabel={activeSendInstance.display_name || activeSendInstance.instance_name}
                      numero={active}
                      contactName={activeName}
                      onSent={() => {
                        onCancelReply?.();
                        onRefreshRecent?.();
                      }}
                    />
                  </Suspense>
                )}
              </>
            )}

            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => {
                const val = e.target.value;
                handleTextChange(val);
                if (composerMode === "note") {
                  const m = val.match(/@([^\s@]*)$/);
                  setMentionQuery(m ? m[1] : null);
                } else {
                  setMentionQuery(null);
                  onTypingChange?.(Boolean(val.trim()));
                }
              }}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items ?? []);
                const files = items
                  .filter((it) => it.kind === "file")
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => !!f);
                if (!files.length) return;
                e.preventDefault();
                const namedFiles = files.map((f, i) => {
                  if (f.name && f.name !== "image.png") return f;
                  const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
                  return new File([f], `captura-${Date.now()}-${i + 1}.${ext}`, { type: f.type });
                });
                setStagedFiles((prev) => [...prev, ...namedFiles]);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setShowTpl(false);
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); }
              }}

              placeholder={
                lineBlocked
                  ? tr("chat.composer_line_disconnected", "Línea desconectada — reconecta o elige otra línea…")
                  : isMobileWidth
                    ? tr("chat.composer_placeholder_mobile", "Mensaje…  (/ atajos)")
                    : tr("chat.composer_placeholder", "Escribe un mensaje…   (/ para respuestas rápidas)")
              }
              disabled={busy || lineBlocked}
              rows={1}
              wrap="soft"
              lang={localeCode}
              spellCheck={true}
              autoCorrect="on"
              autoCapitalize="sentences"
              className="chat-composer-textarea no-scrollbar flex-1 min-w-0 resize-none overflow-x-hidden overflow-y-auto whitespace-pre-wrap break-words max-h-[150px] min-h-10 bg-transparent px-1 py-2.5 text-base lg:text-sm leading-5 outline-none"
            />

            {(text.trim() || stagedFiles.length > 0 || stagedProduto) ? (
              <button
                type="submit"
                disabled={disabled || busy}
                onMouseDown={(e) => e.preventDefault()}
                className="size-10 sm:size-11 shrink-0 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition disabled:opacity-50 shadow-sm"
                aria-label="Enviar"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            ) : (
              <button
                type="button"
                onPointerDown={onMicPointerDown}
                onClick={(e) => { if (e.detail === 0 || (e.nativeEvent as PointerEvent).pointerType === "mouse") void startRecording(); }}
                onContextMenu={(e) => e.preventDefault()}
                disabled={disabled}
                style={{ touchAction: "none" }}
                className="size-10 sm:size-11 shrink-0 rounded-full grid place-items-center text-primary-foreground bg-[color:var(--brand)] hover:brightness-110 transition disabled:opacity-50 shadow-sm select-none"
                aria-label={trLang("Grabar audio", "Gravar áudio", "Record audio")}
                title={trLang("Grabar audio (mantén y arrastra hacia arriba para fijar)", "Gravar áudio (segure e arraste pra cima para travar)", "Record audio (hold and drag up to lock)")}
              >
                <Mic className="size-4" />
              </button>
            )}
          </div>
        </form>
      )}

      <Dialog open={showProdutos} onOpenChange={setShowProdutos}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="size-5 text-[color:var(--brand)]" /> {trLang("Enviar producto del catálogo", "Enviar produto do catálogo", "Send catalog product")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              placeholder={trLang("Buscar por nombre, SKU, categoría...", "Buscar por nome, SKU, categoria...", "Search by name, SKU, category...")}
              value={prodSearch}
              onChange={(e) => setProdSearch(e.target.value)}
            />
            {!produtosLoaded ? (
              <div className="py-8 text-center text-sm text-muted-foreground">{trLang("Cargando...", "Carregando...", "Loading...")}</div>
            ) : produtos.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {trLang("Ningún producto activo. Regístralo en", "Nenhum produto ativo. Cadastre em", "No active products. Add one in")} <b>{trLang("Catálogo", "Catálogo", "Catalog")}</b>.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[420px] overflow-auto pr-1">
                {produtos
                  .filter((p) => {
                    const q = prodSearch.toLowerCase();
                    return !q || p.nome.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q) || (p.categoria || "").toLowerCase().includes(q);
                  })
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProdutoToStage(p)}
                      className="text-left rounded-lg border border-[color:var(--hairline)] overflow-hidden hover:border-[color:var(--brand)] hover:shadow-sm transition group"
                      title={trLang("Seleccionar producto para enviar", "Selecionar produto para enviar", "Select product to send")}
                    >
                      <div className="aspect-square bg-muted flex items-center justify-center relative overflow-hidden">
                        {(p.foto_url || (p.fotos && p.fotos[0])) ? (
                          <img
                            src={p.foto_url || p.fotos![0]}
                            alt={p.nome}
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                            loading="lazy"
                          />
                        ) : (
                          <Package className="size-8 text-muted-foreground/60" />
                        )}
                        {p.fotos && p.fotos.length > 1 && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/60 text-white backdrop-blur-sm">
                            +{p.fotos.length}
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="text-[12.5px] font-semibold truncate group-hover:text-[color:var(--brand)] transition-colors">{p.nome}</div>
                        <div className="text-[12px] font-bold text-[color:var(--brand)]">
                          {fmtCurr(Number(p.preco || 0))}
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {showQuickPanel && (
        <Suspense fallback={null}>
          <QuickRepliesDialog
            open={showQuickPanel}
            onOpenChange={setShowQuickPanel}
            items={quickReplies}
            onSend={(qr) => void sendQuickReply(qr)}
            onInsert={(qr) => insertQuickReply(qr)}
            onToggleFavorito={(qr) => void toggleFavorito(qr)}
            onDelete={(qr) => void removeQuickReply(qr)}
          />
        </Suspense>
      )}
      {agendarOpen && (
        <Suspense fallback={null}>
          <QuickScheduleDialog
            open={agendarOpen}
            onOpenChange={setAgendarOpen}
            target={scheduleTarget}
          />
        </Suspense>
      )}
    </div>
  );
});


/* =============== Emoji Picker =============== */
export const EMOJI_LIST = [
  "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","😉","😊","😇","🥰","😍","🤩","😘","😗","😚","😙",
  "😋","😛","😜","🤪","😝","🤑","🤗","🤭","🤫","🤔","🤐","🤨","😐","😑","😶","😏","😒","🙄","😬","🤥",
  "😌","😔","😪","🤤","😴","😷","🤒","🤕","🤢","🤮","🥵","🥶","🥴","😵","🤯","🤠","🥳","😎","🤓","🧐",
  "😕","😟","🙁","☹️","😮","😯","😲","😳","🥺","😦","😧","😨","😰","😥","😢","😭","😱","😖","😣","😞",
  "😓","😩","😫","🥱","😤","😡","😠","🤬","👍","👎","👏","🙏","🙌","👌","✌️","🤞","🤝","💪","❤️","🔥",
  "✨","🎉","🎊","💯","✅","❌","⚠️","💰","💵","💸","📌","📎","📷","📱","💻","⏰","🕐","📅","📞","✉️",
];

export function EmojiPickerButton({ onPick, disabled }: { onPick: (e: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey, true); };
  }, [open]);
  return (
    <div ref={wrapRef} className="relative" data-composer-popover={open ? "open" : undefined}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="size-10 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition disabled:opacity-40"
        aria-label="Emoji"
        title="Inserir emoji"
      >
        <Smile className="size-5" />
      </button>
      {open && (
        <div className="absolute bottom-12 left-0 z-30 w-[280px] max-h-[240px] overflow-auto p-2 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl grid grid-cols-8 gap-1">
          {EMOJI_LIST.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => { onPick(e); setOpen(false); }}
              className="size-8 grid place-items-center rounded-md hover:bg-[color:var(--panel-2)] text-lg"
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* =============== Composer Plus Menu (Attach + Catalog + Emoji) =============== */
export function ComposerPlusMenu({
  disabled,
  onAttach,
  onAttachDocument,
  onCatalog,
  onContact,
  onLocation,
  onEmoji,
}: {
  disabled?: boolean;
  onAttach: () => void;
  onAttachDocument?: () => void;
  onCatalog: () => void;
  onContact: () => void;
  onLocation: () => void;

  onEmoji: (e: string) => void;
}) {
  const { t, tr } = useLanguage();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "emoji">("menu");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey, true); };
  }, [open]);

  useEffect(() => { if (!open) setView("menu"); }, [open]);

  return (
    <div ref={wrapRef} className="relative" data-composer-popover={open ? "open" : undefined}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="size-10 rounded-full grid place-items-center text-muted-foreground hover:text-foreground hover:bg-[color:var(--panel-2)] transition disabled:opacity-40"
        aria-label={tr("Más acciones", "Mais ações", "More actions")}
        title={tr("Adjuntar, catálogo o emoji", "Anexar, catálogo ou emoji", "Attach, catalog or emoji")}
      >
        <Plus className={`size-5 transition-transform ${open ? "rotate-45" : ""}`} />
      </button>
      {open && (
        view === "menu" ? (
          <div className="absolute bottom-12 left-0 z-30 min-w-[220px] p-1.5 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl">
            <button
              type="button"
              onClick={() => { setOpen(false); onAttach(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Paperclip className="size-4 text-muted-foreground" />
              <span>{tr("Imagen / Video", "Imagem / Vídeo", "Image / Video")}</span>
            </button>
            {onAttachDocument && (
              <button
                type="button"
                onClick={() => { setOpen(false); onAttachDocument(); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
              >
                <FileText className="size-4 text-muted-foreground" />
                <span>{tr("Documento", "Documento", "Document")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { setOpen(false); onContact(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <UserRound className="size-4 text-muted-foreground" />
              <span>{tr("Contacto", "Contato", "Contact")}</span>
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); onLocation(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <MapPin className="size-4 text-muted-foreground" />
              <span>{t("chat.location", undefined, "Ubicación")}</span>
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); onCatalog(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Package className="size-4 text-muted-foreground" />
              <span>Catálogo</span>
            </button>

            <button
              type="button"
              onClick={() => setView("emoji")}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[color:var(--panel-2)] text-[13.5px]"
            >
              <Smile className="size-4 text-muted-foreground" />
              <span>Emoji</span>
            </button>
          </div>
        ) : (
          <div className="absolute bottom-12 left-0 z-30 w-[280px] max-h-[260px] overflow-auto p-2 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] shadow-xl grid grid-cols-8 gap-1">
            {EMOJI_LIST.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => { onEmoji(e); setOpen(false); }}
                className="size-8 grid place-items-center rounded-md hover:bg-[color:var(--panel-2)] text-lg"
              >
                {e}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
