import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { FileUp, Loader2, RefreshCw, Search, Send } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import {
  listApprovedHsmForInstance,
  sendHsmTemplateToChat,
  syncHsmTemplatesFromMeta,
} from "@/lib/hsm-templates.functions";
import { uploadCampaignMedia } from "@/lib/campaigns.functions";
import {
  extractTemplateVariableIndices,
  renderCampaignHsmPreview,
  type ApprovedHsmTemplate,
} from "@/lib/campaign-hsm";

type HsmItem = ApprovedHsmTemplate & { id: string; categoria?: string | null };

export function HsmSendDialog({
  open,
  onOpenChange,
  instanceId,
  instanceLabel,
  numero,
  contactName,
  onSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  instanceId: string;
  instanceLabel?: string | null;
  numero: string;
  contactName?: string | null;
  onSent?: () => void;
}) {
  const { tr } = useLanguage();
  const listFn = useServerFn(listApprovedHsmForInstance);
  const syncFn = useServerFn(syncHsmTemplatesFromMeta);
  const sendFn = useServerFn(sendHsmTemplateToChat);
  const uploadFn = useServerFn(uploadCampaignMedia);

  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [templates, setTemplates] = useState<HsmItem[]>([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [vars, setVars] = useState<Record<string, string>>({});
  const [mediaUrl, setMediaUrl] = useState<string>("");
  const [mediaType, setMediaType] = useState<string>("");
  const [mediaName, setMediaName] = useState<string>("");

  async function loadTemplates() {
    if (!instanceId) return;
    setLoading(true);
    try {
      const res: any = await listFn({ data: { instanceId } });
      const arr: HsmItem[] = Array.isArray(res) ? res : [];
      setTemplates(arr);
      if (arr.length > 0 && !arr.some((x) => x.id === selectedId)) {
        selectTemplate(arr[0]!);
      }
    } catch {
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }

  function selectTemplate(tpl: HsmItem) {
    setSelectedId(tpl.id);
    const nextVars: Record<string, string> = {};
    const tplVars =
      tpl.variaveis && typeof tpl.variaveis === "object" && !Array.isArray(tpl.variaveis)
        ? (tpl.variaveis as Record<string, string>)
        : {};
    if (String(tpl.header_tipo || "").toUpperCase() === "TEXT" && /\{\{\s*1\s*\}\}/.test(String(tpl.header_conteudo || ""))) {
      nextVars.header_1 = contactName || tplVars.header_1 || "";
    }
    for (const idx of extractTemplateVariableIndices(tpl.corpo || "")) {
      const k = String(idx);
      nextVars[k] = idx === 1 ? (contactName || tplVars[k] || "") : (tplVars[k] || "");
    }
    const botoes = Array.isArray(tpl.botoes) ? tpl.botoes : [];
    botoes.forEach((b, idx) => {
      const kind = String(b?.tipo || b?.type || "").toUpperCase();
      const url = String(b?.url || b?.valor || "");
      if (kind === "URL" && /\{\{\s*1\s*\}\}/.test(url)) {
        nextVars[`button_${idx}`] = String(b?.example?.[0] || "");
      }
    });
    setVars(nextVars);
    setMediaUrl(tpl.header_tipo === "MEDIA" && /^https?:\/\//i.test(String(tpl.header_conteudo || "")) ? String(tpl.header_conteudo) : "");
    setMediaType((tpl.header_format || "image").toLowerCase());
    setMediaName("");
  }

  useEffect(() => {
    if (!open) return;
    setSearch("");
    void loadTemplates();
  }, [open, instanceId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        String(t.nome || "").toLowerCase().includes(q) ||
        String(t.corpo || "").toLowerCase().includes(q),
    );
  }, [templates, search]);

  const selected = templates.find((t) => t.id === selectedId) ?? null;
  const bodyIndices = useMemo(() => (selected ? extractTemplateVariableIndices(selected.corpo || "") : []), [selected]);
  const hasHeaderVar = Boolean(
    selected &&
      String(selected.header_tipo || "").toUpperCase() === "TEXT" &&
      /\{\{\s*1\s*\}\}/.test(String(selected.header_conteudo || "")),
  );
  const needsMedia = Boolean(
    selected && ["MEDIA", "IMAGE", "VIDEO", "DOCUMENT"].includes(String(selected.header_tipo || "").toUpperCase()),
  );
  const dynamicUrlButtons = useMemo(() => {
    if (!selected || !Array.isArray(selected.botoes)) return [];
    return selected.botoes
      .map((btn, idx) => ({ btn, idx }))
      .filter(({ btn }) => {
        const kind = String(btn?.tipo || btn?.type || "").toUpperCase();
        const url = String(btn?.url || btn?.valor || "");
        return kind === "URL" && /\{\{\s*1\s*\}\}/.test(url);
      });
  }, [selected]);

  const previewText = useMemo(() => {
    if (!selected) return "";
    return renderCampaignHsmPreview({
      template: selected,
      hsmVariables: vars,
      contactName: contactName || "Cliente",
      contactPhone: numero,
    });
  }, [selected, vars, contactName, numero]);

  async function handleSync() {
    if (syncing || !instanceId) return;
    setSyncing(true);
    try {
      const r: any = await syncFn({ data: { instanceId } });
      if (r?.ok) {
        toast.success(
          tr(
            `${r.imported} plantilla(s) sincronizada(s) desde Meta`,
            `${r.imported} template(s) sincronizado(s) da Meta`,
            `${r.imported} template(s) synced from Meta`,
          ),
        );
        if (Array.isArray(r.errors) && r.errors.length > 0) {
          toast.warning(r.errors[0]);
        }
        await loadTemplates();
      } else {
        toast.info(r?.reason || tr("Sincronización no disponible", "Sincronização indisponível", "Sync unavailable"));
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al sincronizar con Meta", "Erro ao sincronizar com a Meta", "Failed to sync with Meta"));
    } finally {
      setSyncing(false);
    }
  }

  async function handleUpload(file: File) {
    if (uploading) return;
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result || ""));
        reader.readAsDataURL(file);
      });
      const res: any = await uploadFn({
        data: { fileName: file.name, mime: file.type || "application/octet-stream", base64 },
      });
      const mime = String(file.type || "").toLowerCase();
      setMediaUrl(res.url);
      setMediaType(mime.startsWith("video/") ? "video" : mime === "application/pdf" ? "document" : "image");
      setMediaName(file.name);
      toast.success(tr("Archivo listo", "Arquivo pronto", "File ready"));
    } catch (e: any) {
      toast.error(e?.message || tr("Error al subir archivo", "Erro ao enviar arquivo", "Upload failed"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSend() {
    if (!selected || sending) return;
    if (needsMedia && !mediaUrl.trim()) {
      toast.error(
        tr(
          "Esta plantilla requiere un archivo o URL pública en el encabezado.",
          "Este template exige um arquivo ou URL pública no cabeçalho.",
          "This template requires a file or public URL in the header.",
        ),
      );
      return;
    }
    setSending(true);
    try {
      await sendFn({
        data: {
          instanceId,
          templateId: selected.id,
          numero,
          contatoNome: contactName || null,
          hsmVariables: vars,
          mediaUrl: needsMedia ? mediaUrl.trim() : null,
          mediaType: needsMedia ? mediaType || (selected.header_format || "image").toLowerCase() : null,
        },
      });
      toast.success(tr("Plantilla HSM enviada", "Template HSM enviado", "HSM template sent"));
      onSent?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al enviar plantilla", "Erro ao enviar template", "Failed to send template"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle>
              {tr("Enviar plantilla aprobada (Meta)", "Enviar template aprovado (Meta)", "Send approved template (Meta)")}
            </DialogTitle>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" disabled={syncing} onClick={() => void handleSync()}>
              <RefreshCw className={`size-3 ${syncing ? "animate-spin" : ""}`} />
              {tr("Sincronizar", "Sincronizar", "Sync")}
            </Button>
          </div>
          <DialogDescription>
            {tr(
              `Destinatario: ${contactName || numero}${instanceLabel ? ` · Línea: ${instanceLabel}` : ""}`,
              `Destinatário: ${contactName || numero}${instanceLabel ? ` · Linha: ${instanceLabel}` : ""}`,
              `Recipient: ${contactName || numero}${instanceLabel ? ` · Line: ${instanceLabel}` : ""}`,
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-10 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : templates.length === 0 ? (
          <div className="py-8 text-center space-y-3 text-sm text-muted-foreground">
            <p>
              {tr(
                "No hay plantillas HSM aprobadas en esta conexión oficial.",
                "Não há templates HSM aprovados nesta conexão oficial.",
                "No approved HSM templates found for this official connection.",
              )}
            </p>
            <div className="flex items-center justify-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={syncing} onClick={() => void handleSync()}>
                <RefreshCw className={`size-3.5 mr-1 ${syncing ? "animate-spin" : ""}`} />
                {tr("Sincronizar desde Meta", "Sincronizar da Meta", "Sync from Meta")}
              </Button>
              <a
                href="/app/templates"
                className="inline-flex items-center px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium"
              >
                {tr("Ir a Plantillas", "Ir para Templates", "Go to Templates")}
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="relative">
              <Search className="size-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                className="pl-8 h-9 text-xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr("Buscar plantilla aprobada...", "Buscar template aprovado...", "Search approved template...")}
              />
            </div>

            <div className="max-h-36 overflow-y-auto rounded-lg border divide-y">
              {filtered.map((tpl) => {
                const active = tpl.id === selectedId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => selectTemplate(tpl)}
                    className={`w-full text-left px-3 py-2 text-xs transition ${
                      active ? "bg-primary/10 text-foreground" : "hover:bg-muted/60 text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground truncate">{tpl.nome}</span>
                      <span className="text-[10px] uppercase opacity-75 shrink-0">
                        {tpl.idioma || "es"}{tpl.categoria ? ` · ${tpl.categoria}` : ""}
                      </span>
                    </div>
                    <p className="truncate text-[11px] opacity-80 mt-0.5">{tpl.corpo}</p>
                  </button>
                );
              })}
            </div>

            {selected && (
              <>
                {needsMedia && (
                  <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold">
                        {tr(
                          `Encabezado (${selected.header_format || "MEDIA"}) *`,
                          `Cabeçalho (${selected.header_format || "MEDIA"}) *`,
                          `Header (${selected.header_format || "MEDIA"}) *`,
                        )}
                      </Label>
                      <label className="inline-flex items-center gap-1 text-xs font-medium text-primary cursor-pointer hover:underline">
                        {uploading ? <Loader2 className="size-3 animate-spin" /> : <FileUp className="size-3" />}
                        {tr("Subir archivo", "Enviar arquivo", "Upload file")}
                        <input
                          type="file"
                          className="hidden"
                          accept={
                            selected.header_format === "VIDEO"
                              ? "video/mp4,video/quicktime"
                              : selected.header_format === "DOCUMENT"
                                ? "application/pdf"
                                : "image/jpeg,image/png,image/webp"
                          }
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUpload(f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <Input
                      className="h-8 text-xs"
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder="https://..."
                    />
                    {mediaName && <p className="text-[11px] text-emerald-600">✓ {mediaName}</p>}
                  </div>
                )}

                {(hasHeaderVar || bodyIndices.length > 0 || dynamicUrlButtons.length > 0) && (
                  <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                    <Label className="text-xs font-semibold">
                      {tr("Variables", "Variáveis", "Variables")}
                    </Label>
                    {hasHeaderVar && (
                      <div className="grid grid-cols-[90px_1fr] items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground">Header {`{{1}}`}</span>
                        <Input
                          className="h-8 text-xs"
                          value={vars.header_1 ?? ""}
                          onChange={(e) => setVars((p) => ({ ...p, header_1: e.target.value }))}
                        />
                      </div>
                    )}
                    {bodyIndices.map((idx) => (
                      <div key={idx} className="grid grid-cols-[90px_1fr] items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground">{`{{${idx}}}`}</span>
                        <Input
                          className="h-8 text-xs"
                          value={vars[String(idx)] ?? ""}
                          onChange={(e) => setVars((p) => ({ ...p, [String(idx)]: e.target.value }))}
                          placeholder={idx === 1 ? (contactName || tr("Nombre", "Nome", "Name")) : tr("Valor...", "Valor...", "Value...")}
                        />
                      </div>
                    ))}
                    {dynamicUrlButtons.map(({ idx }) => (
                      <div key={`button_${idx}`} className="grid grid-cols-[90px_1fr] items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground">URL #{idx + 1}</span>
                        <Input
                          className="h-8 text-xs"
                          value={vars[`button_${idx}`] ?? ""}
                          onChange={(e) => setVars((p) => ({ ...p, [`button_${idx}`]: e.target.value }))}
                          placeholder={tr("Sufijo URL...", "Sufixo URL...", "URL suffix...")}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">
                    {tr("Vista previa", "Prévia", "Preview")}
                  </p>
                  <div className="rounded-lg p-3" style={{ background: "#e5ddd5" }}>
                    <div className="bg-white rounded-lg p-2.5 shadow-sm">
                      {needsMedia && (
                        <div className="rounded bg-slate-100 h-14 grid place-items-center text-[11px] text-slate-500 mb-1.5">
                          📎 {selected.header_format || "MEDIA"}
                        </div>
                      )}
                      {String(selected.header_tipo || "").toUpperCase() === "TEXT" && selected.header_conteudo && (
                        <p className="font-semibold text-sm text-slate-900 mb-1">
                          {String(selected.header_conteudo).replace(/\{\{\s*1\s*\}\}/g, vars.header_1 || contactName || "Cliente")}
                        </p>
                      )}
                      <p className="text-sm whitespace-pre-wrap text-slate-800">{previewText}</p>
                      <p className="text-[10px] text-slate-400 text-right mt-1">12:34</p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={sending} onClick={() => onOpenChange(false)}>
            {tr("Cancelar", "Cancelar", "Cancel")}
          </Button>
          <Button type="button" disabled={sending || !selected} onClick={() => void handleSend()}>
            {sending ? <Loader2 className="size-4 animate-spin mr-1.5" /> : <Send className="size-4 mr-1.5" />}
            {tr("Enviar plantilla", "Enviar template", "Send template")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
