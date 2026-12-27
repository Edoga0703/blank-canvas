import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveHsmTemplate, type HsmButton, type HsmListItem } from "@/lib/hsm-templates.functions";
import { extractTemplateVariableIndices, renderCampaignHsmPreview } from "@/lib/campaign-hsm";
import { useLanguage } from "@/lib/i18n/context";

const META_LANGUAGES: Array<{ code: string; labelEs: string; labelPt: string; labelEn: string }> = [
  { code: "es", labelEs: "Español", labelPt: "Espanhol", labelEn: "Spanish" },
  { code: "es_MX", labelEs: "Español (México)", labelPt: "Espanhol (México)", labelEn: "Spanish (Mexico)" },
  { code: "es_ES", labelEs: "Español (España)", labelPt: "Espanhol (Espanha)", labelEn: "Spanish (Spain)" },
  { code: "es_AR", labelEs: "Español (Argentina)", labelPt: "Espanhol (Argentina)", labelEn: "Spanish (Argentina)" },
  { code: "pt_BR", labelEs: "Portugués (Brasil)", labelPt: "Português (Brasil)", labelEn: "Portuguese (Brazil)" },
  { code: "pt_PT", labelEs: "Portugués (Portugal)", labelPt: "Português (Portugal)", labelEn: "Portuguese (Portugal)" },
  { code: "en", labelEs: "Inglés", labelPt: "Inglês", labelEn: "English" },
  { code: "en_US", labelEs: "Inglés (EE. UU.)", labelPt: "Inglês (EUA)", labelEn: "English (US)" },
];

function normalizeButtons(raw: any): HsmButton[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 3).map((b: any) => {
    const rawType = String(b?.type || "QUICK_REPLY").toUpperCase();
    const type: HsmButton["type"] =
      rawType === "PHONE_NUMBER"
        ? "PHONE"
        : rawType === "URL" || rawType === "PHONE" || rawType === "QUICK_REPLY"
          ? rawType
          : "QUICK_REPLY";
    return {
      type,
      texto: String(b?.texto ?? ""),
      valor: String(b?.valor ?? ""),
      ...(Array.isArray(b?.example) && b.example.length ? { example: b.example } : {}),
    };
  });
}

export function TemplateFormDialog({
  open, onOpenChange, initial, instances, onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial?: Partial<HsmListItem> | null;
  instances: { id: string; instance_name: string; display_name: string | null; numero: string | null }[];
  onSaved: () => void;
}) {
  const { tr } = useLanguage();
  const CAT_LABEL: Record<string, string> = {
    MARKETING: tr("Marketing", "Marketing", "Marketing"),
    UTILITY: tr("Utilidad", "Utilidade", "Utility"),
    AUTHENTICATION: tr("Autenticación", "Autenticação", "Authentication"),
  };

  const save = useServerFn(saveHsmTemplate);
  const [saving, setSaving] = useState(false);
  const [nome, setNome] = useState(initial?.nome ?? "");
  const [categoria, setCategoria] = useState<string>(initial?.categoria ?? "MARKETING");
  const [idioma, setIdioma] = useState(initial?.idioma ?? "es");
  const [headerTipo, setHeaderTipo] = useState<string>(initial?.header_tipo ?? "NONE");
  const [headerFormat, setHeaderFormat] = useState<"IMAGE" | "VIDEO" | "DOCUMENT">(
    initial?.header_format === "VIDEO" || initial?.header_format === "DOCUMENT" ? initial.header_format : "IMAGE",
  );
  const [headerConteudo, setHeaderConteudo] = useState(initial?.header_conteudo ?? "");
  const [corpo, setCorpo] = useState(initial?.corpo ?? "");
  const [rodape, setRodape] = useState(initial?.rodape ?? "");
  const [botoes, setBotoes] = useState<HsmButton[]>(normalizeButtons(initial?.botoes));
  const [variaveis, setVariaveis] = useState<Record<string, string>>(
    initial?.variaveis && typeof initial.variaveis === "object" ? { ...initial.variaveis } : {},
  );
  const [instanceId, setInstanceId] = useState<string>(initial?.instance_id ?? (instances[0]?.id ?? ""));

  useEffect(() => {
    if (!open) return;
    setNome(initial?.nome ?? "");
    setCategoria(initial?.categoria ?? "MARKETING");
    setIdioma(initial?.idioma ?? "es");
    setHeaderTipo(initial?.header_tipo ?? "NONE");
    setHeaderFormat(
      initial?.header_format === "VIDEO" || initial?.header_format === "DOCUMENT" ? initial.header_format : "IMAGE",
    );
    setHeaderConteudo(initial?.header_conteudo ?? "");
    setCorpo(initial?.corpo ?? "");
    setRodape(initial?.rodape ?? "");
    setBotoes(normalizeButtons(initial?.botoes));
    setVariaveis(initial?.variaveis && typeof initial.variaveis === "object" ? { ...initial.variaveis } : {});
    setInstanceId(initial?.instance_id ?? (instances[0]?.id ?? ""));
  }, [open, initial, instances]);

  const bodyVarIndices = useMemo(() => extractTemplateVariableIndices(corpo), [corpo]);
  const hasHeaderVar = headerTipo === "TEXT" && /\{\{\s*1\s*\}\}/.test(headerConteudo);
  const languageOptions = useMemo(() => {
    const exists = META_LANGUAGES.some((l) => l.code === idioma);
    if (exists || !idioma) return META_LANGUAGES;
    return [...META_LANGUAGES, { code: idioma, labelEs: idioma, labelPt: idioma, labelEn: idioma }];
  }, [idioma]);

  const previewBody = useMemo(
    () =>
      renderCampaignHsmPreview({
        template: {
          nome,
          idioma,
          corpo,
          header_tipo: headerTipo,
          header_format: headerTipo === "MEDIA" ? headerFormat : headerTipo === "TEXT" ? "TEXT" : null,
          header_conteudo: headerConteudo || null,
          variaveis,
          botoes,
        },
        hsmVariables: variaveis,
        contactName: variaveis["1"] || "María",
        contactPhone: "+584141234567",
      }),
    [nome, idioma, corpo, headerTipo, headerFormat, headerConteudo, variaveis, botoes],
  );

  const previewHeader = useMemo(() => {
    if (headerTipo !== "TEXT" || !headerConteudo) return "";
    return headerConteudo.replace(/\{\{\s*1\s*\}\}/g, variaveis.header_1 || "María");
  }, [headerTipo, headerConteudo, variaveis.header_1]);

  const isMediaHeaderBlockedForMeta = headerTipo === "MEDIA" && !initial?.meta_template_id;

  function addBotao() {
    if (botoes.length >= 3) return;
    setBotoes([...botoes, { type: "QUICK_REPLY", texto: "" }]);
  }

  async function submit(sendToMeta: boolean) {
    if (saving) return;
    if (sendToMeta && isMediaHeaderBlockedForMeta) {
      toast.error(
        tr(
          "Las plantillas con encabezado multimedia deben crearse en Meta WhatsApp Manager y sincronizarse con «Sincronizar con Meta».",
          "Templates com cabeçalho de mídia devem ser criados no Meta WhatsApp Manager e importados via «Sincronizar com a Meta».",
          "Templates with media headers must be created in Meta WhatsApp Manager and imported via «Sync with Meta».",
        ),
      );
      return;
    }
    setSaving(true);
    try {
      const cleanVars: Record<string, string> = {};
      if (hasHeaderVar && variaveis.header_1?.trim()) {
        cleanVars.header_1 = variaveis.header_1.trim();
      }
      for (const idx of bodyVarIndices) {
        const key = String(idx);
        const val = String(variaveis[key] ?? "").trim();
        if (val) cleanVars[key] = val;
      }

      const res: any = await save({
        data: {
          id: initial?.id,
          instance_id: instanceId || null,
          nome,
          categoria,
          idioma,
          header_tipo: headerTipo,
          header_format: headerTipo === "MEDIA" ? headerFormat : headerTipo === "TEXT" ? "TEXT" : null,
          header_conteudo: headerTipo === "NONE" ? null : headerConteudo,
          corpo,
          rodape: rodape || null,
          botoes,
          variaveis: cleanVars,
          submitToMeta: sendToMeta,
        },
      });

      if (res?.ok === false || res?.metaError) {
        toast.error(
          res?.metaError ||
            tr(
              "Meta rechazó la plantilla. Revisa el error y corrígela antes de reenviar.",
              "A Meta rejeitou o template. Revise o erro e corrija antes de reenviar.",
              "Meta rejected the template. Review the error and fix it before resubmitting.",
            ),
        );
        onSaved();
        return;
      }

      toast.success(
        sendToMeta
          ? tr("Enviado a Meta para aprobación", "Enviado para a Meta para aprovação", "Submitted to Meta for approval")
          : tr("Guardado como borrador", "Salvo como rascunho", "Saved as draft"),
      );
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial?.id
              ? tr("Editar plantilla", "Editar Template", "Edit Template")
              : tr("Nueva plantilla", "Novo Template", "New Template")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5">
          <div>
            <Label htmlFor="tpl-name">{tr("Nombre de la plantilla *", "Nome do Template *", "Template name *")}</Label>
            <Input
              id="tpl-name"
              value={nome}
              disabled={Boolean(initial?.meta_template_id)}
              onChange={(e) => setNome(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))}
              placeholder={tr("ej: confirmacion_pedido", "ex: confirmacao_pedido", "e.g. order_confirmation")}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {initial?.meta_template_id
                ? tr("El nombre y el idioma no se pueden cambiar una vez enviada a Meta.", "O nome e o idioma não podem ser alterados após o envio à Meta.", "Name and language cannot be changed after submitting to Meta.")
                : tr("Solo letras minúsculas, números y guion bajo (3 a 512 caracteres).", "Apenas letras minúsculas, números e underscore (3 a 512 caracteres).", "Lowercase letters, numbers, and underscores only (3 to 512 characters).")}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{tr("Categoría *", "Categoria *", "Category *")}</Label>
              <Select value={categoria} onValueChange={setCategoria}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CAT_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{tr("Idioma", "Idioma", "Language")}</Label>
              <Select value={idioma} onValueChange={setIdioma} disabled={Boolean(initial?.meta_template_id)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {languageOptions.map((l) => (
                    <SelectItem key={l.code} value={l.code}>
                      {tr(l.labelEs, l.labelPt, l.labelEn)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label>{tr("Tipo de encabezado", "Tipo de Header", "Header type")}</Label>
            <Select value={headerTipo} onValueChange={setHeaderTipo}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">{tr("Ninguno", "Nenhum", "None")}</SelectItem>
                <SelectItem value="TEXT">{tr("Texto", "Texto", "Text")}</SelectItem>
                <SelectItem value="MEDIA">{tr("Multimedia", "Mídia", "Media")}</SelectItem>
              </SelectContent>
            </Select>
            {headerTipo === "TEXT" && (
              <Input
                className="mt-2"
                value={headerConteudo}
                onChange={(e) => setHeaderConteudo(e.target.value)}
                placeholder={tr("Título del encabezado (hasta 60 caracteres, admite {{1}})", "Título do header (até 60 caracteres, aceita {{1}})", "Header title (up to 60 characters, supports {{1}})")}
                maxLength={60}
              />
            )}
            {headerTipo === "MEDIA" && (
              <div className="mt-2 space-y-2">
                <Select value={headerFormat} onValueChange={(v: any) => setHeaderFormat(v)}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="IMAGE">{tr("Imagen (JPG/PNG)", "Imagem (JPG/PNG)", "Image (JPG/PNG)")}</SelectItem>
                    <SelectItem value="VIDEO">{tr("Video (MP4)", "Vídeo (MP4)", "Video (MP4)")}</SelectItem>
                    <SelectItem value="DOCUMENT">{tr("Documento (PDF)", "Documento (PDF)", "Document (PDF)")}</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={headerConteudo}
                  onChange={(e) => setHeaderConteudo(e.target.value)}
                  placeholder={tr("URL pública de ejemplo por defecto (opcional)", "URL pública padrão de exemplo (opcional)", "Default public media URL (optional)")}
                />
                {isMediaHeaderBlockedForMeta && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                    <span>
                      {tr(
                        "Meta requiere subir el archivo de muestra desde WhatsApp Manager para crear plantillas con encabezado multimedia. Puedes guardarla como borrador aquí o crearla en Meta y traerla con «Sincronizar con Meta».",
                        "A Meta exige enviar o arquivo de exemplo pelo WhatsApp Manager para criar templates com mídia no cabeçalho. Você pode salvar como rascunho aqui ou criar na Meta e importar com «Sincronizar com a Meta».",
                        "Meta requires uploading a sample media file in WhatsApp Manager to create media-header templates. Save as a draft here or create it in Meta and import it via «Sync with Meta».",
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="tpl-body">{tr("Cuerpo del mensaje *", "Corpo da Mensagem *", "Message body *")}</Label>
            <Textarea
              id="tpl-body"
              rows={4}
              value={corpo}
              onChange={(e) => setCorpo(e.target.value)}
              placeholder={tr("¡Hola {{1}}! Tu compra por {{2}} fue confirmada.", "Olá {{1}}! Sua compra no valor de {{2}} foi confirmada.", "Hi {{1}}! Your order for {{2}} has been confirmed.")}
              maxLength={1024}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("Usa {{1}}, {{2}}, etc. para variables. Máximo 1024 caracteres.", "Use {{1}}, {{2}} etc para variáveis. Máximo 1024 caracteres.", "Use {{1}}, {{2}}, etc. for variables. Up to 1024 characters.")}
            </p>
          </div>

          {(hasHeaderVar || bodyVarIndices.length > 0) && (
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <div className="text-xs font-semibold">
                {tr("Ejemplos de variables (requerido por Meta para aprobar)", "Exemplos de variáveis (exigido pela Meta para aprovação)", "Variable examples (required by Meta for approval)")}
              </div>
              {hasHeaderVar && (
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <span className="text-xs font-mono text-muted-foreground">Header {`{{1}}`}</span>
                  <Input
                    className="h-8 text-xs"
                    value={variaveis.header_1 ?? ""}
                    onChange={(e) => setVariaveis((p) => ({ ...p, header_1: e.target.value }))}
                    placeholder={tr("Ej.: María", "Ex.: Maria", "E.g.: Maria")}
                  />
                </div>
              )}
              {bodyVarIndices.map((idx) => (
                <div key={idx} className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <span className="text-xs font-mono text-muted-foreground">{`{{${idx}}}`}</span>
                  <Input
                    className="h-8 text-xs"
                    value={variaveis[String(idx)] ?? ""}
                    onChange={(e) => setVariaveis((p) => ({ ...p, [String(idx)]: e.target.value }))}
                    placeholder={
                      idx === 1
                        ? tr("Ej.: María (nombre del cliente)", "Ex.: Maria (nome do cliente)", "E.g.: Maria (customer name)")
                        : tr(`Valor de ejemplo para {{${idx}}}`, `Valor de exemplo para {{${idx}}}`, `Sample value for {{${idx}}}`)
                    }
                  />
                </div>
              ))}
            </div>
          )}

          <div>
            <Label htmlFor="tpl-footer">{tr("Pie de mensaje (opcional)", "Rodapé (opcional)", "Footer (optional)")}</Label>
            <Input
              id="tpl-footer"
              value={rodape}
              onChange={(e) => setRodape(e.target.value)}
              placeholder={tr("Texto del pie (sin variables)...", "Texto do rodapé (sem variáveis)...", "Footer text (no variables)...")}
              maxLength={60}
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>{tr("Botones (hasta 3)", "Botões (até 3)", "Buttons (up to 3)")}</Label>
              <Button type="button" size="sm" variant="ghost" onClick={addBotao} disabled={botoes.length >= 3}>
                <Plus className="size-3.5 mr-1" /> {tr("Agregar botón", "Adicionar botão", "Add button")}
              </Button>
            </div>
            {botoes.length === 0 && (
              <p className="text-[11px] text-muted-foreground mt-1">
                {tr("No hay botones agregados. Los botones aparecen debajo del mensaje.", "Nenhum botão adicionado. Botões aparecem abaixo da mensagem.", "No buttons added. Buttons appear below the message.")}
              </p>
            )}
            {botoes.map((b, i) => (
              <div key={i} className="space-y-1.5 mt-2">
                <div className="grid grid-cols-[115px_1fr_auto] gap-2 items-center">
                  <Select value={b.type} onValueChange={(v: any) => {
                    const copy = [...botoes]; copy[i] = { ...copy[i], type: v }; setBotoes(copy);
                  }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="QUICK_REPLY">{tr("Respuesta", "Resposta", "Quick Reply")}</SelectItem>
                      <SelectItem value="URL">{tr("Enlace", "Link", "Link")}</SelectItem>
                      <SelectItem value="PHONE">{tr("Teléfono", "Telefone", "Phone")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input value={b.texto} onChange={(e) => {
                    const copy = [...botoes]; copy[i] = { ...copy[i], texto: e.target.value }; setBotoes(copy);
                  }} placeholder={tr("Texto del botón", "Texto do botão", "Button text")} maxLength={25} />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={tr("Eliminar botón", "Remover botão", "Remove button")}
                    onClick={() => setBotoes(botoes.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="size-4 text-red-500" />
                  </Button>
                </div>
                {(b.type === "URL" || b.type === "PHONE") && (
                  <Input
                    value={b.valor ?? ""}
                    onChange={(e) => {
                      const copy = [...botoes]; copy[i] = { ...copy[i], valor: e.target.value }; setBotoes(copy);
                    }}
                    placeholder={b.type === "URL" ? tr("https://tusitio.com/oferta/{{1}}", "https://seusite.com/oferta/{{1}}", "https://yoursite.com/offer/{{1}}") : tr("+584121234567", "+5511999999999", "+15551234567")}
                    className="h-8 text-xs"
                  />
                )}
              </div>
            ))}
          </div>

          {corpo.trim() && (
            <div>
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1.5">
                {tr("Vista previa en WhatsApp", "Preview no WhatsApp", "WhatsApp preview")}
              </p>
              <div className="rounded-lg p-3" style={{ background: "#e5ddd5" }}>
                <div className="bg-white rounded-lg p-2.5 max-w-[340px] shadow-sm">
                  {headerTipo === "TEXT" && previewHeader && (
                    <p className="font-semibold text-sm text-slate-900 mb-1">{previewHeader}</p>
                  )}
                  {headerTipo === "MEDIA" && (
                    <div className="rounded bg-slate-100 h-20 grid place-items-center text-[11px] text-slate-500 mb-2">
                      📎 {headerFormat}
                    </div>
                  )}
                  <p className="text-sm whitespace-pre-wrap text-slate-800">{previewBody}</p>
                  {rodape && <p className="text-[11px] text-slate-500 mt-1">{rodape}</p>}
                  <p className="text-[10px] text-slate-400 text-right mt-1">12:34</p>
                  {botoes.length > 0 && (
                    <div className="mt-1.5 border-t pt-1 space-y-1">
                      {botoes.map((b, i) => (
                        <div key={i} className="text-center py-1 text-xs font-medium text-sky-600 border-t first:border-t-0">
                          {b.texto || tr("Botón", "Botão", "Button")}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div>
            <Label>{tr("Enviar a Meta API mediante conexión *", "Enviar para Meta API via conexão *", "Submit to Meta API via connection *")}</Label>
            <Select value={instanceId} onValueChange={setInstanceId}>
              <SelectTrigger><SelectValue placeholder={tr("Seleccionar conexión oficial", "Selecionar conexão oficial", "Select official connection")} /></SelectTrigger>
              <SelectContent>
                {instances.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    {tr("No hay conexiones de API Oficial disponibles", "Nenhuma conexão API Oficial disponível", "No Official API connections available")}
                  </div>
                )}
                {instances.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.display_name || c.instance_name}{c.numero ? ` · ${c.numero}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("La plantilla se enviará para aprobación en el panel de Meta al guardar.", "O template será enviado para aprovação no painel da Meta ao salvar.", "The template will be submitted to Meta for approval when saved.")}
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {tr("Cancelar", "Cancelar", "Cancel")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void submit(false)} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin mr-1.5" />} {tr("Guardar borrador", "Salvar rascunho", "Save draft")}
          </Button>
          <Button type="button" onClick={() => void submit(true)} disabled={saving || !instanceId || isMediaHeaderBlockedForMeta}>
            {saving && <Loader2 className="size-4 animate-spin mr-1.5" />} {tr("Enviar a Meta", "Enviar para Meta", "Submit to Meta")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
