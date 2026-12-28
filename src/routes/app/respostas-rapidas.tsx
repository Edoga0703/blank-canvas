import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useLanguage } from "@/lib/i18n/context";
import { listQuickReplies, saveQuickReply, deleteQuickReply, toggleQuickReplyFavorito, type QuickReply, type QuickReplyTipo } from "@/lib/quick-replies.functions";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Zap, Plus, Trash2, Pencil, Upload, FileText, Image as ImageIcon, Video, Mic, Search, Loader2, Star, MessageSquare, Square, X, Eye, EyeOff, Shield } from "lucide-react";
import { HelpTip } from "@/components/help-tip";
import { brand } from "@/config/brand";

const SENSITIVE_KEYWORD_RE = /\b(pix|chave|cuenta|conta|banco|clabe|cbu|cvu|iban|zelle|binance|usdt|trc20|cpf|cnpj|tarjeta|cart[aã]o|cvv|senha|contrase[nñ]a|password|token|api[_-]?key|secret)\b/i;
const SENSITIVE_NUMBER_RE = /(?:\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b(?:\d[ -]?){13,19}\b|\b\d{10,22}\b)/g;

function hasSensitivePreview(text?: string | null): boolean {
  if (!text) return false;
  SENSITIVE_NUMBER_RE.lastIndex = 0;
  return SENSITIVE_KEYWORD_RE.test(text) || SENSITIVE_NUMBER_RE.test(text);
}

function maskSensitivePreview(text: string): string {
  let out = text.replace(SENSITIVE_NUMBER_RE, (m) => {
    const digits = m.replace(/\D/g, "");
    const tail = digits.length >= 4 ? digits.slice(-4) : "";
    return tail ? `••••${tail}` : "••••";
  });
  if (SENSITIVE_KEYWORD_RE.test(out)) {
    out = out
      .replace(/([a-zA-Z0-9._%+-]{2})[a-zA-Z0-9._%+-]*(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, "$1•••$2")
      .replace(/(:\s*)([^\s,;]{5,})/g, "$1••••");
  }
  return out;
}

import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/respostas-rapidas")({
  beforeLoad: ({ context }) => requirePermission(context, "conversas.view"),
  head: () => ({ meta: [{ title: `${brand.name} — Respuestas Rápidas` }] }),
  component: Page,
});

function Page() {
  const { t, tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const ctx = Route.useRouteContext() as any;
  const companyId = ctx?.company?.id as string | undefined;
  const list = useServerFn(listQuickReplies);
  const save = useServerFn(saveQuickReply);
  const del = useServerFn(deleteQuickReply);
  const toggleFav = useServerFn(toggleQuickReplyFavorito);

  const TIPOS: { value: QuickReplyTipo; label: string; icon: any }[] = [
    { value: "texto", label: t("quick_replies.tab_text", undefined, "Texto"), icon: FileText },
    { value: "imagem", label: t("quick_replies.tab_image", undefined, "Imagem"), icon: ImageIcon },
    { value: "video", label: t("quick_replies.tab_video", undefined, "Vídeo"), icon: Video },
    { value: "audio", label: t("quick_replies.tab_voice", undefined, "Áudio"), icon: Mic },
    { value: "documento", label: t("quick_replies.tab_file", undefined, "Documento"), icon: FileText },
  ];

  const TABS: { value: string; label: string; icon: any }[] = [
    { value: "todos", label: t("quick_replies.tab_all", undefined, "Todos"), icon: Zap },
    { value: "favoritos", label: t("quick_replies.tab_favorites", undefined, "Favoritos"), icon: Star },
    { value: "texto", label: t("quick_replies.tab_text", undefined, "Texto"), icon: MessageSquare },
    { value: "audio", label: t("quick_replies.tab_voice", undefined, "Voz"), icon: Mic },
    { value: "imagem", label: t("quick_replies.tab_image", undefined, "Imagem"), icon: ImageIcon },
    { value: "documento", label: t("quick_replies.tab_file", undefined, "Arquivo"), icon: FileText },
    { value: "video", label: t("quick_replies.tab_video", undefined, "Vídeo"), icon: Video },
  ];

  const [rows, setRows] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<string>("todos");
  const [editing, setEditing] = useState<Partial<QuickReply> | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  async function reload() {
    setLoading(true);
    try { setRows(await list()); } catch (e: any) { toast.error(e?.message ?? tr("Error al cargar", "Erro ao carregar", "Failed to load")); }
    finally { setLoading(false); }
  }
  useEffect(() => { void reload(); }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: rows.length, favoritos: rows.filter((r) => r.favorito).length };
    for (const r of rows) c[r.tipo] = (c[r.tipo] ?? 0) + 1;
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => tab === "todos" || (tab === "favoritos" ? r.favorito : r.tipo === tab))
      .filter((r) =>
        !q ||
        r.atalho.toLowerCase().includes(q) ||
        (r.titulo || "").toLowerCase().includes(q) ||
        (r.texto || "").toLowerCase().includes(q) ||
        (r.categoria || "").toLowerCase().includes(q),
      )
      .sort((a, b) => Number(b.favorito) - Number(a.favorito) || (a.titulo || a.atalho).localeCompare(b.titulo || b.atalho));
  }, [rows, search, tab]);

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: t("quick_replies.delete_confirm", undefined, tr("¿Eliminar esta respuesta rápida?", "Excluir esta resposta rápida?", "Delete this quick reply?")),
      description: tr(
        "Dejará de aparecer como atajo en el chat.",
        "Ela deixará de aparecer como atalho no chat.",
        "It will no longer appear as a chat shortcut."
      ),
      confirmLabel: tr("Eliminar", "Excluir", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    try { await del({ data: { id } }); toast.success(t("common.deleted", undefined, tr("Eliminado", "Excluído", "Deleted"))); void reload(); }
    catch (e: any) { toast.error(e?.message ?? tr("Error al eliminar", "Erro ao excluir", "Failed to delete")); }
  }

  async function handleFav(r: QuickReply) {
    if (!r.favorito && rows.filter((item) => item.favorito).length >= 5) {
      toast.error(t("quick_replies.max_favorites_error", undefined, "Você pode favoritar no máximo 5 mensagens rápidas"));
      return;
    }
    setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, favorito: !x.favorito } : x)));
    try { await toggleFav({ data: { id: r.id, favorito: !r.favorito } }); }
    catch (e: any) { toast.error(e?.message ?? "Erro"); void reload(); }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight flex items-center gap-2">
            {t("quick_replies.title", undefined, "Respostas Rápidas")} <HelpTip text={t("quick_replies.help_tip", undefined, "Crie mensagens prontas (texto, voz, imagem, arquivo ou vídeo). As favoritas viram atalhos no rodapé do chat.")} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("quick_replies.subtitle", undefined, "Use /atalho ou Ctrl + / no chat. Favoritas aparecem como botão logo acima do campo de digitação.")}
          </p>
        </div>
        <Button onClick={() => setEditing({ tipo: "texto", categoria: tr("General", "Geral", "General") })} className="gap-2">
          <Plus className="size-4" /> {t("quick_replies.add", undefined, "Adicionar")}
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {TABS.map((tabItem) => {
          const I = tabItem.icon;
          const active = tab === tabItem.value;
          return (
            <button
              key={tabItem.value}
              type="button"
              onClick={() => setTab(tabItem.value)}
              className={`flex flex-col items-center gap-1.5 py-3 rounded-2xl border transition ${
                active
                  ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                  : "border-[color:var(--hairline)] bg-[color:var(--panel)] hover:bg-[color:var(--panel-2)]"
              }`}
            >
              <I className="size-4" />
              <span className="text-[12px] font-semibold">{tabItem.label}</span>
              <span className="text-[11px] text-muted-foreground">{counts[tabItem.value] ?? 0}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] overflow-hidden">
        <div className="p-4 border-b border-[color:var(--hairline)]">
          <div className="relative">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("quick_replies.search_placeholder", undefined, "Buscar por título, atalho ou categoria")} className="pl-9 h-11 rounded-xl" />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground p-8"><Loader2 className="size-4 animate-spin" /> {t("common.loading", undefined, "Carregando...")}</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground text-sm">
            {t("quick_replies.empty_title", undefined, "Nenhuma mensagem rápida aqui. Clique em Adicionar para criar.")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[color:var(--panel-2)] text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3 font-semibold">{t("common.name", undefined, "Título")}</th>
                  <th className="px-5 py-3 font-semibold w-[110px]">{t("quick_replies.tab_favorites", undefined, "Favorito")}</th>
                  <th className="px-5 py-3 font-semibold w-[180px]">{t("quick_replies.category", undefined, "Categoria")}</th>
                  <th className="px-5 py-3 font-semibold w-[140px] text-right">{t("common.actions", undefined, "Ações")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--hairline)]">
                {filtered.map((r) => {
                  const T = TIPOS.find((t) => t.value === r.tipo)?.icon ?? FileText;
                  const isSensitive = r.tipo === "texto" && hasSensitivePreview(r.texto);
                  const isRevealed = !!revealedIds[r.id];
                  const previewText =
                    r.tipo === "texto"
                      ? isSensitive && !isRevealed
                        ? tr("Contenido protegido — haz clic en el ojo para ver", "Conteúdo protegido — clique no olho para ver", "Protected content — click the eye icon to view")
                        : r.texto
                      : r.media_nome || tr("(archivo multimedia)", "(mídia)", "(media)");
                  return (
                    <tr key={r.id} className="hover:bg-[color:var(--panel-2)] transition">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <T className="size-4 text-muted-foreground shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-medium truncate">{r.titulo || `/${r.atalho}`}</span>
                              {isSensitive && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 text-[10px] font-medium shrink-0"
                                  title={tr("Contiene datos bancarios o sensibles ocultos en la vista previa", "Contém dados bancários ou sensíveis ocultos na prévia", "Contains sensitive or payment data masked in preview")}
                                >
                                  <Shield className="size-2.5" />
                                  {tr("Protegido", "Protegido", "Protected")}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground max-w-[460px]">
                              <span className="truncate">{previewText}</span>
                              {isSensitive && (
                                <button
                                  type="button"
                                  onClick={() => setRevealedIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
                                  className="inline-flex items-center shrink-0 text-muted-foreground hover:text-foreground transition"
                                  title={
                                    isRevealed
                                      ? tr("Ocultar datos sensibles", "Ocultar dados sensíveis", "Hide sensitive data")
                                      : tr("Mostrar contenido completo", "Mostrar conteúdo completo", "Reveal full content")
                                  }
                                >
                                  {isRevealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        {r.favorito ? (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-amber-300 text-amber-600">{t("common.yes", undefined, "Sim")}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-muted-foreground truncate">
                        {r.categoria && r.categoria !== "Geral" ? r.categoria : tr("General", "Geral", "General")}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            title={
                              r.favorito
                                ? tr("Quitar de favoritos", "Remover dos favoritos", "Remove from favorites")
                                : tr("Marcar como favorito", "Favoritar", "Add to favorites")
                            }
                            onClick={() => void handleFav(r)}
                          >
                            <Star className={`size-4 ${r.favorito ? "fill-amber-400 text-amber-400" : ""}`} />
                          </Button>
                          <Button size="icon" variant="ghost" title={t("common.edit", undefined, "Editar")} onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>
                          <Button size="icon" variant="ghost" title={t("common.delete", undefined, "Excluir")} onClick={() => handleDelete(r.id)}><Trash2 className="size-4 text-red-500" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <EditDialog
          initial={editing}
          companyId={companyId}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void reload(); }}
          onSave={save}
        />
      )}
      {ConfirmModal}
    </div>
  );
}

function EditDialog({
  initial, companyId, onClose, onSaved, onSave,
}: {
  initial: Partial<QuickReply>;
  companyId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
  onSave: (args: { data: any }) => Promise<any>;
}) {
  const { t, tr } = useLanguage();
  const [atalho, setAtalho] = useState(initial.atalho || "");
  const [titulo, setTitulo] = useState(initial.titulo || "");
  const [categoria, setCategoria] = useState(
    !initial.categoria || initial.categoria === "Geral"
      ? tr("General", "Geral", "General")
      : initial.categoria,
  );
  const [tipo, setTipo] = useState<QuickReplyTipo>((initial.tipo as QuickReplyTipo) || "texto");
  const [texto, setTexto] = useState(initial.texto || "");
  const [mediaUrl, setMediaUrl] = useState(initial.media_url || "");
  const [mediaMime, setMediaMime] = useState(initial.media_mime || "");
  const [mediaNome, setMediaNome] = useState(initial.media_nome || "");
  const [uploading, setUploading] = useState(false);
  const [converting, setConverting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [recLevels, setRecLevels] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const cancelledRecRef = useRef(false);

  const TIPOS: { value: QuickReplyTipo; label: string; icon: any }[] = [
    { value: "texto", label: t("quick_replies.tab_text", undefined, "Texto"), icon: FileText },
    { value: "imagem", label: t("quick_replies.tab_image", undefined, "Imagem"), icon: ImageIcon },
    { value: "video", label: t("quick_replies.tab_video", undefined, "Vídeo"), icon: Video },
    { value: "audio", label: t("quick_replies.tab_voice", undefined, "Áudio"), icon: Mic },
    { value: "documento", label: t("quick_replies.tab_file", undefined, "Documento"), icon: FileText },
  ];

  function stopMicResources() {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      void audioCtxRef.current?.close();
    } catch {}
    audioCtxRef.current = null;
    setRecLevels([]);
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setRecording(false);
  }

  useEffect(() => {
    return () => {
      cancelledRecRef.current = true;
      try {
        if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
          mediaRecRef.current.stop();
        }
      } catch {}
      stopMicResources();
    };
  }, []);

  useEffect(() => {
    if (tipo !== "audio" && recording) {
      cancelVoiceRecording();
    }
  }, [tipo]);

  function startLevelMeter(stream: MediaStream) {
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastPush = 0;
      const tick = (now: number) => {
        if (!audioCtxRef.current) return;
        if (now - lastPush >= 85) {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            const v = Math.abs(data[i] - 128) / 128;
            if (v > peak) peak = v;
          }
          const norm = Math.min(1, Math.max(0.08, peak * 3.2));
          setRecLevels((prev) => [...prev.slice(-27), norm]);
          lastPush = now;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* sem medidor de nível */
    }
  }

  async function startVoiceRecording() {
    if (recording || uploading || converting) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      cancelledRecRef.current = false;
      const mime =
        ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) =>
          MediaRecorder.isTypeSupported(m),
        ) || "audio/webm";
      const mr = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.start(150);
      mediaRecRef.current = mr;
      setRecording(true);
      setRecSecs(0);
      setRecLevels([]);
      startLevelMeter(stream);
      recTimerRef.current = setInterval(() => setRecSecs((s) => s + 1), 1000);
    } catch (e: any) {
      toast.error(`${t("quick_replies.mic_error", undefined, "Não foi possível acessar o microfone")}: ${e?.message ?? ""}`);
    }
  }

  function cancelVoiceRecording() {
    cancelledRecRef.current = true;
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
        mediaRecRef.current.stop();
      }
    } catch {}
    mediaRecRef.current = null;
    chunksRef.current = [];
    stopMicResources();
  }

  async function stopAndSaveRecording() {
    const mr = mediaRecRef.current;
    if (!mr) return;
    cancelledRecRef.current = false;
    const blob: Blob = await new Promise((resolve) => {
      mr.onstop = () => resolve(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
      mr.stop();
    });
    mediaRecRef.current = null;
    stopMicResources();
    if (cancelledRecRef.current || blob.size === 0) return;

    let finalBlob = blob;
    let finalMime = (blob.type || "audio/webm").split(";")[0];
    let ext = finalMime.includes("ogg") ? "ogg" : finalMime.includes("mp4") ? "m4a" : "webm";

    if (!finalMime.includes("ogg")) {
      setConverting(true);
      try {
        const { convertWebmToOggBlob } = await import("@/lib/audio-remux-browser");
        const oggBlob = await convertWebmToOggBlob(blob);
        if (oggBlob && oggBlob.size > 0) {
          finalBlob = oggBlob;
          finalMime = "audio/ogg";
          ext = "ogg";
        }
      } catch (convErr) {
        console.warn("[QuickReplyAudio] Remux warning:", convErr);
      } finally {
        setConverting(false);
      }
    }

    const recordedFile = new File([finalBlob], `nota-de-voz-${Date.now()}.${ext}`, { type: finalMime });
    await handleUpload(recordedFile);
  }

  async function handleUpload(f: File) {
    if (!companyId) { toast.error("Empresa não identificada"); return; }
    setUploading(true);
    try {
      let uploadFile: File = f;
      const rawMime = (f.type || "application/octet-stream").split(";")[0];
      if (tipo === "audio" && (rawMime.includes("webm") || f.name.toLowerCase().endsWith(".webm"))) {
        setConverting(true);
        try {
          const { convertWebmToOggBlob } = await import("@/lib/audio-remux-browser");
          const oggBlob = await convertWebmToOggBlob(f);
          if (oggBlob && oggBlob.size > 0) {
            const baseName = f.name.replace(/\.[^.]+$/, "");
            uploadFile = new File([oggBlob], `${baseName}.ogg`, { type: "audio/ogg" });
          }
        } catch {
          /* fallback para arquivo original */
        } finally {
          setConverting(false);
        }
      }

      const cleanMime = (uploadFile.type || "application/octet-stream").split(";")[0];
      const ext = uploadFile.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "bin";
      const path = `${companyId}/quick-replies/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("chat-media").upload(path, uploadFile, { contentType: cleanMime });
      if (error) throw error;
      const { data } = await supabase.storage.from("chat-media").createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
      setMediaUrl(data?.signedUrl ?? "");
      setMediaMime(cleanMime);
      setMediaNome(uploadFile.name);
      toast.success(t("publications.upload_success", undefined, "Upload concluído"));
    } catch (e: any) {
      toast.error(e?.message ?? "Falha no upload");
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    setSaving(true);
    try {
      await onSave({ data: {
        id: initial.id, atalho, titulo, categoria, tipo, favorito: !!initial.favorito,
        texto: tipo === "texto" ? texto : null,
        media_url: tipo === "texto" ? null : mediaUrl,
        media_mime: tipo === "texto" ? null : mediaMime,
        media_nome: tipo === "texto" ? null : mediaNome,
      } });
      toast.success(t("common.saved", undefined, "Salvo"));
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  const acceptForTipo = tipo === "imagem" ? "image/*" : tipo === "video" ? "video/*" : tipo === "audio" ? "audio/*" : "application/pdf,.doc,.docx,.xls,.xlsx,.txt";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial.id ? t("quick_replies.edit_title", undefined, "Editar resposta rápida") : t("quick_replies.new_title", undefined, "Nova resposta rápida")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t("quick_replies.shortcut", undefined, "Atalho")}</Label>
              <div className="flex items-center">
                <span className="text-muted-foreground px-2">/</span>
                <Input
                  value={atalho}
                  onChange={(e) => setAtalho(e.target.value.toLowerCase())}
                  placeholder={tr("bienvenida", "boasvindas", "welcome")}
                />
              </div>
            </div>
            <div>
              <Label>{t("quick_replies.category", undefined, "Categoria")}</Label>
              <Input
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder={tr("General", "Geral", "General")}
              />
            </div>
          </div>
          <div>
            <Label>{t("quick_replies.display_title", undefined, "Título (opcional)")}</Label>
            <Input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder={tr("Ej.: Saludo inicial", "Ex: Saudação inicial", "e.g., Initial greeting")}
            />
          </div>
          <div>
            <Label>{t("quick_replies.message_type", undefined, "Tipo")}</Label>
            <div className="grid grid-cols-5 gap-1.5 mt-1">
              {TIPOS.map((tipoItem) => {
                const I = tipoItem.icon;
                const active = tipo === tipoItem.value;
                return (
                  <button key={tipoItem.value} type="button" onClick={() => setTipo(tipoItem.value)}
                    className={`flex flex-col items-center gap-1 py-2 rounded-lg border text-[11px] transition ${active ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]" : "border-[color:var(--hairline)] hover:bg-muted"}`}>
                    <I className="size-4" />
                    {tipoItem.label}
                  </button>
                );
              })}
            </div>
          </div>

          {tipo === "texto" ? (
            <div>
              <Label>{t("quick_replies.content", undefined, "Texto")}</Label>
              <Textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={6}
                placeholder={tr("¡Hola {{nombre}}! ¿Cómo puedo ayudarte?", "Olá {{nome}}! Como posso ajudar?", "Hi {{name}}! How can I help you?")}
              />
              <div className="text-[11px] text-muted-foreground mt-1">
                {tr("Puedes usar variables:", "Você pode usar variáveis:", "You can use variables:")}{" "}
                <code>{tr("{{nombre}}", "{{nome}}", "{{name}}")}</code>{" "}
                <code>{tr("{{telefono}}", "{{telefone}}", "{{phone}}")}</code>
              </div>
            </div>
          ) : tipo === "audio" ? (
            <div className="space-y-3">
              <Label>{t("quick_replies.tab_voice", undefined, "Voz")}</Label>
              <input ref={fileRef} type="file" hidden accept="audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }} />

              {recording ? (
                <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                      <span className="text-xs font-semibold text-red-500">
                        {t("quick_replies.recording_voice", undefined, "Gravando nota de voz...")}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                      {`${Math.floor(recSecs / 60)}:${String(recSecs % 60).padStart(2, "0")}`}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 h-8 px-1 overflow-hidden">
                    {Array.from({ length: 28 }).map((_, i) => {
                      const lvl = recLevels[i] ?? 0.12;
                      return (
                        <span
                          key={i}
                          className="flex-1 rounded-full bg-red-500/80 transition-all duration-75"
                          style={{ height: `${Math.max(15, Math.round(lvl * 100))}%` }}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={cancelVoiceRecording} className="gap-1.5 text-muted-foreground">
                      <X className="size-3.5" />
                      {t("quick_replies.cancel_recording", undefined, "Cancelar")}
                    </Button>
                    <Button type="button" size="sm" onClick={() => void stopAndSaveRecording()} className="gap-1.5 bg-red-600 hover:bg-red-700 text-white">
                      <Square className="size-3 fill-current" />
                      {t("quick_replies.stop_recording", undefined, "Parar e usar")}
                    </Button>
                  </div>
                </div>
              ) : converting || uploading ? (
                <div className="flex items-center gap-2 rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] p-3 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-[color:var(--brand)] shrink-0" />
                  <span>
                    {converting
                      ? t("quick_replies.converting_voice", undefined, "Otimizando nota de voz (PTT)...")
                      : t("common.loading", undefined, "Carregando...")}
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={() => void startVoiceRecording()}
                      className="gap-2 bg-[color:var(--brand)] text-primary-foreground hover:opacity-90"
                    >
                      <Mic className="size-4" />
                      {mediaUrl
                        ? t("quick_replies.re_record", undefined, "Gravar novamente")
                        : t("quick_replies.record_voice", undefined, "Gravar nota de voz")}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} className="gap-2">
                      <Upload className="size-4" />
                      {t("quick_replies.or_upload_audio", undefined, "Ou enviar arquivo de áudio")}
                    </Button>
                  </div>

                  {mediaUrl && (
                    <div className="rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel-2)] p-2.5 space-y-2">
                      <audio controls src={mediaUrl} className="w-full h-9" />
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="truncate">🎙️ {mediaNome || "nota-de-voz.ogg"}</span>
                        <button
                          type="button"
                          onClick={() => { setMediaUrl(""); setMediaMime(""); setMediaNome(""); }}
                          className="text-red-500 hover:underline shrink-0 font-medium"
                        >
                          {t("quick_replies.remove_audio", undefined, "Remover áudio")}
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    {t("quick_replies.voice_ptt_hint", undefined, "Salvo como nota de voz nativa (OGG Opus) para ser enviada a qualquer cliente como gravada na hora.")}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div>
              <Label>{t("quick_replies.tab_file", undefined, "Arquivo")}</Label>
              <input ref={fileRef} type="file" hidden accept={acceptForTipo} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }} />
              <div className="mt-1 space-y-2">
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                  {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  {mediaUrl ? t("quick_replies.replace_file_btn", undefined, "Trocar arquivo") : t("quick_replies.upload_file_btn", undefined, "Selecionar arquivo")}
                </Button>
                {mediaUrl && (
                  <div className="text-[12px] text-muted-foreground truncate">📎 {mediaNome || mediaUrl}</div>
                )}
              </div>
              <div>
                <Label className="mt-3 block">{t("quick_replies.caption_optional", undefined, "Legenda (opcional)")}</Label>
                <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} placeholder={t("quick_replies.caption_placeholder", undefined, "Texto que acompanha a mídia")} />
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("common.cancel", undefined, "Cancelar")}</Button>
          <Button onClick={submit} disabled={saving || uploading || recording || converting}>
            {saving && <Loader2 className="size-4 animate-spin mr-2" />}
            {t("common.save", undefined, "Salvar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
