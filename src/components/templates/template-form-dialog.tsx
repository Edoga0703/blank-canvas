import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveHsmTemplate, type HsmButton, type HsmListItem } from "@/lib/hsm-templates.functions";
import { useLanguage } from "@/lib/i18n/context";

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
  const [headerConteudo, setHeaderConteudo] = useState(initial?.header_conteudo ?? "");
  const [corpo, setCorpo] = useState(initial?.corpo ?? "");
  const [rodape, setRodape] = useState(initial?.rodape ?? "");
  const [botoes, setBotoes] = useState<HsmButton[]>((initial?.botoes as HsmButton[]) ?? []);
  const [instanceId, setInstanceId] = useState<string>(initial?.instance_id ?? (instances[0]?.id ?? ""));

  useEffect(() => {
    if (!open) return;
    setNome(initial?.nome ?? "");
    setCategoria(initial?.categoria ?? "MARKETING");
    setIdioma(initial?.idioma ?? "es");
    setHeaderTipo(initial?.header_tipo ?? "NONE");
    setHeaderConteudo(initial?.header_conteudo ?? "");
    setCorpo(initial?.corpo ?? "");
    setRodape(initial?.rodape ?? "");
    setBotoes((initial?.botoes as HsmButton[]) ?? []);
    setInstanceId(initial?.instance_id ?? (instances[0]?.id ?? ""));
  }, [open, initial, instances]);

  function addBotao() {
    if (botoes.length >= 3) return;
    setBotoes([...botoes, { type: "QUICK_REPLY", texto: "" }]);
  }

  async function submit(sendToMeta: boolean) {
    setSaving(true);
    try {
      await save({ data: {
        id: initial?.id,
        instance_id: instanceId || null,
        nome, categoria, idioma,
        header_tipo: headerTipo,
        header_conteudo: headerTipo === "NONE" ? null : headerConteudo,
        corpo, rodape: rodape || null,
        botoes,
        submitToMeta: sendToMeta,
      } });
      toast.success(
        sendToMeta
          ? tr("Enviado para aprobación", "Enviado para aprovação", "Submitted for approval")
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
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial?.id
              ? tr("Editar plantilla", "Editar Template", "Edit Template")
              : tr("Nueva plantilla", "Novo Template", "New Template")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label htmlFor="tpl-name">{tr("Nombre de la plantilla *", "Nome do Template *", "Template name *")}</Label>
            <Input
              id="tpl-name"
              value={nome}
              onChange={(e) => setNome(e.target.value.toLowerCase())}
              placeholder={tr("ej: confirmacion_pedido", "ex: confirmacao_pedido", "e.g. order_confirmation")}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("Solo letras minúsculas, números y guion bajo", "Apenas letras minúsculas, números e underscore", "Lowercase letters, numbers, and underscores only")}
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
              <Select value={idioma} onValueChange={setIdioma}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="es">{tr("Español", "Espanhol", "Spanish")}</SelectItem>
                  <SelectItem value="pt_BR">{tr("Portugués (BR)", "Português (BR)", "Portuguese (BR)")}</SelectItem>
                  <SelectItem value="en">{tr("Inglés", "Inglês", "English")}</SelectItem>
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
                placeholder={tr("Título del encabezado (hasta 60 caracteres)", "Título do header (até 60 caracteres)", "Header title (up to 60 characters)")}
                maxLength={60}
              />
            )}
            {headerTipo === "MEDIA" && (
              <Input
                className="mt-2"
                value={headerConteudo}
                onChange={(e) => setHeaderConteudo(e.target.value)}
                placeholder={tr("URL de la imagen/video/documento", "URL da imagem/vídeo/documento", "Image/video/document URL")}
              />
            )}
          </div>

          <div>
            <Label htmlFor="tpl-body">{tr("Cuerpo del mensaje *", "Corpo da Mensagem *", "Message body *")}</Label>
            <Textarea
              id="tpl-body"
              rows={5}
              value={corpo}
              onChange={(e) => setCorpo(e.target.value)}
              placeholder={tr("¡Hola {{1}}! Tu compra por {{2}} fue confirmada.", "Olá {{1}}! Sua compra no valor de {{2}} foi confirmada.", "Hi {{1}}! Your order for {{2}} has been confirmed.")}
              maxLength={1024}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {tr("Usa {{1}}, {{2}}, etc. para variables. Máximo 1024 caracteres.", "Use {{1}}, {{2}} etc para variáveis. Máximo 1024 caracteres.", "Use {{1}}, {{2}}, etc. for variables. Up to 1024 characters.")}
            </p>
          </div>

          <div>
            <Label htmlFor="tpl-footer">{tr("Pie de mensaje (opcional)", "Rodapé (opcional)", "Footer (optional)")}</Label>
            <Input
              id="tpl-footer"
              value={rodape}
              onChange={(e) => setRodape(e.target.value)}
              placeholder={tr("Texto del pie...", "Texto do rodapé...", "Footer text...")}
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
                <div className="grid grid-cols-[110px_1fr_auto] gap-2 items-center">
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
                    placeholder={b.type === "URL" ? tr("https://tusitio.com/oferta", "https://seusite.com/oferta", "https://yoursite.com/offer") : tr("+584121234567", "+5511999999999", "+15551234567")}
                    className="h-8 text-xs"
                  />
                )}
              </div>
            ))}
          </div>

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
          <Button type="button" onClick={() => void submit(true)} disabled={saving || !instanceId}>
            {saving && <Loader2 className="size-4 animate-spin mr-1.5" />} {tr("Enviar a Meta", "Enviar para Meta", "Submit to Meta")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
