import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, GripVertical, ArrowUp, ArrowDown, Eye } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { saveLeadForm, leadFormOptions } from "@/lib/lead-forms.functions";
import {
  DEFAULT_FIELDS,
  DEFAULT_THEME,
  slugifyForm,
  type FormField,
  type FormFieldType,
  type FormTheme,
  type LeadFormRow,
} from "@/lib/lead-forms-types";

type Draft = Partial<LeadFormRow>;

export function FormBuilderDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial: LeadFormRow | null;
  onSaved: () => void;
}) {
  const { tr } = useLanguage();
  const save = useServerFn(saveLeadForm);
  const loadOpts = useServerFn(leadFormOptions);
  const [opts, setOpts] = useState<{ pipelines: any[]; stages: any[]; team: any[] }>({ pipelines: [], stages: [], team: [] });
  const [saving, setSaving] = useState(false);
  const [d, setD] = useState<Draft>({});

  const TIPOS: { v: FormFieldType; l: string }[] = [
    { v: "texto", l: tr("Texto", "Texto", "Text") },
    { v: "email", l: tr("Correo electrónico", "E-mail", "Email") },
    { v: "telefone", l: tr("Teléfono / WhatsApp", "Telefone/WhatsApp", "Phone / WhatsApp") },
    { v: "numero", l: tr("Número", "Número", "Number") },
    { v: "data", l: tr("Fecha", "Data", "Date") },
    { v: "select", l: tr("Lista de opciones", "Lista de opções", "Dropdown options") },
    { v: "textarea", l: tr("Texto largo", "Texto longo", "Long text") },
    { v: "checkbox", l: tr("Aceptación", "Aceite", "Checkbox") },
  ];

  useEffect(() => {
    if (!open) return;
    setD(
      initial
        ? { ...initial, theme: { ...DEFAULT_THEME, ...(initial.theme ?? {}) }, campos: initial.campos?.length ? initial.campos : DEFAULT_FIELDS }
        : {
            nome: "",
            slug: "",
            ativo: true,
            owner_mode: "fila",
            pos_envio: "mensagem",
            theme: { ...DEFAULT_THEME },
            campos: [...DEFAULT_FIELDS],
            mensagem_sucesso: tr(
              "¡Recibimos tus datos! Muy pronto nos pondremos en contacto.",
              "Recebemos seus dados. Em breve entraremos em contato!",
              "We received your details. We will get in touch soon!",
            ),
            tags: [],
          },
    );
    loadOpts().then((r: any) => setOpts(r)).catch(() => {});
  }, [open, initial]);

  const theme = (d.theme ?? DEFAULT_THEME) as FormTheme;
  const campos = (d.campos ?? []) as FormField[];
  const setTheme = (patch: Partial<FormTheme>) => setD((p) => ({ ...p, theme: { ...theme, ...patch } }));
  const setCampos = (c: FormField[]) => setD((p) => ({ ...p, campos: c }));

  function addCampo() {
    setCampos([
      ...campos,
      { id: `c${Date.now().toString(36)}`, tipo: "texto", label: tr("Nuevo campo", "Novo campo", "New field"), obrigatorio: false, mapeia: null },
    ]);
  }
  function move(i: number, dir: -1 | 1) {
    const arr = [...campos];
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setCampos(arr);
  }

  const stagesOfPipe = opts.stages.filter((s) => s.pipeline_id === d.pipeline_id);

  async function handleSave() {
    if (!campos.some((c) => c.mapeia === "numero")) {
      toast.error(
        tr(
          "Incluye un campo de WhatsApp (mapeado como teléfono del lead).",
          "Inclua um campo de WhatsApp (mapeado como telefone do lead).",
          "Include a WhatsApp field (mapped as the lead's phone).",
        ),
      );
      return;
    }
    if (d.pos_envio === "redirect") {
      const target = (d.redirect_url ?? "").trim();
      let validRedirect = false;
      try {
        const parsed = new URL(target);
        validRedirect = parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        validRedirect = false;
      }
      if (!validRedirect) {
        toast.error(
          tr(
            "Ingresa una URL de destino válida que comience con https:// o http://.",
            "Informe uma URL de destino válida começando com https:// ou http://.",
            "Enter a valid destination URL starting with https:// or http://.",
          ),
        );
        return;
      }
    }
    const cleanCampos = campos.map((c) =>
      c.tipo === "select"
        ? { ...c, opcoes: (c.opcoes ?? []).map((s) => s.trim()).filter(Boolean) }
        : c,
    );
    const cleanTheme: FormTheme = {
      ...theme,
      bullets: (theme.bullets ?? []).map((s) => s.trim()).filter(Boolean),
    };
    const cleanTags = (d.tags ?? []).map((s) => s.trim()).filter(Boolean);
    const cleanValor =
      typeof d.valor_padrao === "number" && Number.isFinite(d.valor_padrao) && d.valor_padrao >= 0
        ? d.valor_padrao
        : null;
    const payload: Draft = {
      ...d,
      campos: cleanCampos,
      theme: cleanTheme,
      tags: cleanTags,
      valor_padrao: cleanValor,
      redirect_url: d.pos_envio === "redirect" ? (d.redirect_url ?? "").trim() : d.redirect_url,
    };
    setSaving(true);
    try {
      await save({ data: payload as any });
      toast.success(tr("Formulario guardado", "Formulário salvo", "Form saved"));
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Falha ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  const origin = "https://capiconversa.com";
  const slugPreview = slugifyForm(d.slug || d.nome || "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {initial
              ? tr("Editar formulario", "Editar formulário", "Edit form")
              : tr("Nuevo formulario", "Novo formulário", "New form")}
          </DialogTitle>
        </DialogHeader>

        <div className="grid lg:grid-cols-[1fr_360px] gap-4 overflow-hidden flex-1 min-h-0">
          <div className="overflow-y-auto pr-1 min-h-0">
            <Tabs defaultValue="campos">
              <TabsList className="w-full justify-start overflow-x-auto no-scrollbar flex-nowrap">
                <TabsTrigger value="campos">{tr("Campos", "Campos", "Fields")}</TabsTrigger>
                <TabsTrigger value="aparencia">{tr("Apariencia", "Aparência", "Appearance")}</TabsTrigger>
                <TabsTrigger value="destino">{tr("Destino", "Destino", "Destination")}</TabsTrigger>
                <TabsTrigger value="pos">{tr("Post-envío", "Pós-envio", "After submit")}</TabsTrigger>
              </TabsList>

              <TabsContent value="campos" className="space-y-3 mt-4">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>{tr("Nombre interno", "Nome interno", "Internal name")}</Label>
                    <Input
                      value={d.nome ?? ""}
                      onChange={(e) => setD((p) => ({ ...p, nome: e.target.value }))}
                      placeholder={tr("Campaña Black Friday", "Campanha Black Friday", "Black Friday Campaign")}
                    />
                  </div>
                  <div>
                    <Label>{tr("Enlace público", "Link público", "Public link")}</Label>
                    <Input value={d.slug ?? ""} onChange={(e) => setD((p) => ({ ...p, slug: e.target.value }))} placeholder="black-friday" />
                    <p className="text-[11px] text-muted-foreground mt-1 truncate">{origin}/f/{slugPreview || "..."}</p>
                  </div>
                </div>

                {campos.map((c, i) => (
                  <div key={c.id} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <GripVertical className="size-4 text-muted-foreground shrink-0" />
                      <Input
                        className="h-8"
                        value={c.label}
                        onChange={(e) => setCampos(campos.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={i === 0}
                        title={tr("Subir campo", "Mover para cima", "Move up")}
                        aria-label={tr("Subir campo", "Mover para cima", "Move up")}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={i === campos.length - 1}
                        title={tr("Bajar campo", "Mover para baixo", "Move down")}
                        aria-label={tr("Bajar campo", "Mover para baixo", "Move down")}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title={tr("Eliminar campo", "Remover campo", "Remove field")}
                        aria-label={tr("Eliminar campo", "Remover campo", "Remove field")}
                        onClick={() => setCampos(campos.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="size-3.5 text-red-600" />
                      </Button>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <Select value={c.tipo} onValueChange={(v) => setCampos(campos.map((x, j) => (j === i ? { ...x, tipo: v as FormFieldType } : x)))}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent>{TIPOS.map((t) => <SelectItem key={t.v} value={t.v}>{t.l}</SelectItem>)}</SelectContent>
                      </Select>
                      <Select
                        value={c.mapeia ?? "nenhum"}
                        onValueChange={(v) => setCampos(campos.map((x, j) => (j === i ? { ...x, mapeia: v === "nenhum" ? null : (v as any) } : x)))}
                      >
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nenhum">{tr("Campo extra", "Campo extra", "Extra field")}</SelectItem>
                          <SelectItem value="nome">{tr("Nombre del lead", "Nome do lead", "Lead name")}</SelectItem>
                          <SelectItem value="numero">{tr("WhatsApp del lead", "WhatsApp do lead", "Lead WhatsApp")}</SelectItem>
                          <SelectItem value="email">{tr("Correo del lead", "E-mail do lead", "Lead email")}</SelectItem>
                        </SelectContent>
                      </Select>
                      <label className="flex items-center gap-2 text-xs">
                        <Switch checked={c.obrigatorio} onCheckedChange={(v) => setCampos(campos.map((x, j) => (j === i ? { ...x, obrigatorio: v } : x)))} />
                        {tr("Obligatorio", "Obrigatório", "Required")}
                      </label>
                    </div>
                    <Input
                      className="h-8"
                      placeholder={tr("Texto de ayuda dentro del campo (opcional)", "Dica dentro do campo (opcional)", "Field placeholder hint (optional)")}
                      value={c.placeholder ?? ""}
                      onChange={(e) => setCampos(campos.map((x, j) => (j === i ? { ...x, placeholder: e.target.value } : x)))}
                    />
                    {c.tipo === "select" && (
                      <Input
                        className="h-8"
                        placeholder={tr("Opciones separadas por coma", "Opções separadas por vírgula", "Comma-separated options")}
                        value={(c.opcoes ?? []).join(",")}
                        onChange={(e) =>
                          setCampos(campos.map((x, j) => (j === i ? { ...x, opcoes: e.target.value.split(",") } : x)))
                        }
                      />
                    )}
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={addCampo}>
                  <Plus className="size-4 mr-1" /> {tr("Agregar campo", "Adicionar campo", "Add field")}
                </Button>
              </TabsContent>

              <TabsContent value="aparencia" className="space-y-3 mt-4">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>{tr("Diseño", "Layout", "Layout")}</Label>
                    <Select value={theme.layout} onValueChange={(v) => setTheme({ layout: v as any })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="centralizado">{tr("Centrado", "Centralizado", "Centered")}</SelectItem>
                        <SelectItem value="dividido">{tr("Dividido (dos columnas)", "Dividido (duas colunas)", "Split (two columns)")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{tr("Bordes", "Cantos", "Corners")}</Label>
                    <Select value={theme.arredondamento} onValueChange={(v) => setTheme({ arredondamento: v as any })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="suave">{tr("Suave", "Suave", "Soft")}</SelectItem>
                        <SelectItem value="medio">{tr("Medio", "Médio", "Medium")}</SelectItem>
                        <SelectItem value="pill">{tr("Muy redondeado", "Bem arredondado", "Pill")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{tr("Color principal", "Cor principal", "Primary color")}</Label>
                    <Input type="color" value={theme.corPrimaria} onChange={(e) => setTheme({ corPrimaria: e.target.value })} className="h-10 p-1" />
                  </div>
                  <div>
                    <Label>{tr("Color de fondo", "Cor de fundo", "Background color")}</Label>
                    <Input type="color" value={theme.corFundo} onChange={(e) => setTheme({ corFundo: e.target.value })} className="h-10 p-1" />
                  </div>
                </div>
                <div>
                  <Label>{tr("Logo (URL de la imagen)", "Logo (URL da imagem)", "Logo (image URL)")}</Label>
                  <Input value={theme.logoUrl ?? ""} onChange={(e) => setTheme({ logoUrl: e.target.value })} placeholder="https://..." />
                </div>
                <div>
                  <Label>{tr("Imagen de fondo (URL, opcional)", "Imagem de fundo (URL, opcional)", "Background image (URL, optional)")}</Label>
                  <Input value={theme.imagemFundo ?? ""} onChange={(e) => setTheme({ imagemFundo: e.target.value })} placeholder="https://..." />
                </div>
                <div>
                  <Label>{tr("Título", "Título", "Title")}</Label>
                  <Input value={theme.titulo} onChange={(e) => setTheme({ titulo: e.target.value })} />
                </div>
                <div>
                  <Label>{tr("Subtítulo", "Subtítulo", "Subtitle")}</Label>
                  <Textarea rows={2} value={theme.subtitulo ?? ""} onChange={(e) => setTheme({ subtitulo: e.target.value })} />
                </div>
                <div>
                  <Label>{tr("Beneficios (uno por línea)", "Benefícios (um por linha)", "Benefits (one per line)")}</Label>
                  <Textarea
                    rows={3}
                    value={(theme.bullets ?? []).join("\n")}
                    onChange={(e) => setTheme({ bullets: e.target.value.split("\n") })}
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>{tr("Texto del botón", "Texto do botão", "Button text")}</Label>
                    <Input value={theme.textoBotao} onChange={(e) => setTheme({ textoBotao: e.target.value })} />
                  </div>
                  <div>
                    <Label>{tr("Pie de página", "Rodapé", "Footer")}</Label>
                    <Input value={theme.rodape ?? ""} onChange={(e) => setTheme({ rodape: e.target.value })} />
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="destino" className="space-y-3 mt-4">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>{tr("Embudo", "Funil", "Pipeline")}</Label>
                    <Select value={d.pipeline_id ?? ""} onValueChange={(v) => setD((p) => ({ ...p, pipeline_id: v, stage_id: null }))}>
                      <SelectTrigger><SelectValue placeholder={tr("Embudo predeterminado", "Funil padrão", "Default pipeline")} /></SelectTrigger>
                      <SelectContent>{opts.pipelines.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{tr("Etapa", "Etapa", "Stage")}</Label>
                    <Select value={d.stage_id ?? ""} onValueChange={(v) => setD((p) => ({ ...p, stage_id: v }))}>
                      <SelectTrigger><SelectValue placeholder={tr("Primera etapa", "Primeira etapa", "First stage")} /></SelectTrigger>
                      <SelectContent>{stagesOfPipe.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{tr("Responsable", "Responsável", "Owner")}</Label>
                    <Select value={d.owner_mode ?? "fila"} onValueChange={(v) => setD((p) => ({ ...p, owner_mode: v as any }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fila">{tr("Cola de distribución", "Fila de distribuição", "Distribution queue")}</SelectItem>
                        <SelectItem value="fixo">{tr("Persona fija", "Pessoa fixa", "Fixed owner")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {d.owner_mode === "fixo" && (
                    <div>
                      <Label>{tr("Quién recibe", "Quem recebe", "Assigned to")}</Label>
                      <Select value={d.owner_id ?? ""} onValueChange={(v) => setD((p) => ({ ...p, owner_id: v }))}>
                        <SelectTrigger><SelectValue placeholder={tr("Selecciona", "Selecione", "Select")} /></SelectTrigger>
                        <SelectContent>{opts.team.map((u) => <SelectItem key={u.user_id} value={u.user_id}>{u.nome ?? u.user_id}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                  <div>
                    <Label>{tr("Valor predeterminado de la oportunidad", "Valor padrão da oportunidade", "Default deal value")}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={d.valor_padrao ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = Number(raw);
                        setD((p) => ({ ...p, valor_padrao: raw !== "" && Number.isFinite(num) && num >= 0 ? num : null }));
                      }}
                    />
                  </div>
                  <div>
                    <Label>{tr("Etiquetas (separadas por coma)", "Tags (separadas por vírgula)", "Tags (comma-separated)")}</Label>
                    <Input
                      value={(d.tags ?? []).join(",")}
                      onChange={(e) => setD((p) => ({ ...p, tags: e.target.value.split(",") }))}
                    />
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="pos" className="space-y-3 mt-4">
                <div>
                  <Label>{tr("Al enviar", "Ao enviar", "On submit")}</Label>
                  <Select value={d.pos_envio ?? "mensagem"} onValueChange={(v) => setD((p) => ({ ...p, pos_envio: v as any }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mensagem">{tr("Mostrar mensaje de agradecimiento", "Mostrar mensagem de agradecimento", "Show thank-you message")}</SelectItem>
                      <SelectItem value="redirect">{tr("Redirigir a una página", "Redirecionar para uma página", "Redirect to a page")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {d.pos_envio === "redirect" ? (
                  <div>
                    <Label>{tr("URL de destino", "URL de destino", "Destination URL")}</Label>
                    <Input
                      value={d.redirect_url ?? ""}
                      onChange={(e) => setD((p) => ({ ...p, redirect_url: e.target.value }))}
                      placeholder={tr("https://tusitio.com/gracias", "https://seusite.com/obrigado", "https://yoursite.com/thanks")}
                    />
                  </div>
                ) : (
                  <div>
                    <Label>{tr("Mensaje de agradecimiento", "Mensagem de agradecimento", "Thank-you message")}</Label>
                    <Textarea rows={2} value={d.mensagem_sucesso ?? ""} onChange={(e) => setD((p) => ({ ...p, mensagem_sucesso: e.target.value }))} />
                  </div>
                )}
                <div className="rounded-lg border p-3 space-y-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <Switch checked={!!d.wa_auto_enviar} onCheckedChange={(v) => setD((p) => ({ ...p, wa_auto_enviar: v }))} />
                    {tr("Enviar WhatsApp automático al lead", "Enviar WhatsApp automático para o lead", "Send automatic WhatsApp to lead")}
                  </label>
                  {d.wa_auto_enviar && (
                    <Textarea
                      rows={3}
                      value={d.wa_mensagem ?? ""}
                      onChange={(e) => setD((p) => ({ ...p, wa_mensagem: e.target.value }))}
                      placeholder={tr(
                        "¡Hola {{nome}}! Recibimos tu contacto y enseguida te atenderemos.",
                        "Olá {{nome}}, recebemos seu contato e já vamos te atender!",
                        "Hi {{nome}}, we received your request and will assist you shortly!",
                      )}
                    />
                  )}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={d.ativo ?? true} onCheckedChange={(v) => setD((p) => ({ ...p, ativo: v }))} />
                  {tr("Formulario activo", "Formulário ativo", "Active form")}
                </label>
              </TabsContent>
            </Tabs>
          </div>

          <div className="hidden lg:block overflow-y-auto rounded-xl border bg-muted/30 p-3 min-h-0">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
              <Eye className="size-3.5" /> {tr("Vista previa", "Pré-visualização", "Preview")}
            </div>
            <Preview theme={theme} campos={campos} />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
          <Button type="button" onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="size-4 mr-1.5 animate-spin" />} {tr("Guardar formulario", "Salvar formulário", "Save form")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const RADIUS: Record<string, string> = { suave: "0.5rem", medio: "1rem", pill: "1.75rem" };

function Preview({ theme, campos }: { theme: FormTheme; campos: FormField[] }) {
  const radius = RADIUS[theme.arredondamento] ?? RADIUS.medio;
  return (
    <div
      className="rounded-xl p-4"
      style={
        theme.imagemFundo
          ? { backgroundImage: `url(${theme.imagemFundo})`, backgroundSize: "cover" }
          : { background: theme.corFundo }
      }
    >
      <div className="bg-white shadow p-4" style={{ borderRadius: radius, color: theme.corTexto }}>
        {theme.logoUrl && <img src={theme.logoUrl} alt="" className="h-7 mb-3 object-contain" />}
        <div className="font-bold text-base leading-tight">{theme.titulo}</div>
        {theme.subtitulo && <div className="text-[11px] opacity-70 mt-1">{theme.subtitulo}</div>}
        <div className="space-y-2 mt-3">
          {campos.map((c) => (
            <div key={c.id}>
              <div className="text-[10px] font-semibold opacity-70">{c.label}</div>
              <div className="h-8 border border-slate-200 bg-slate-50" style={{ borderRadius: radius }} />
            </div>
          ))}
        </div>
        <div
          className="mt-3 h-9 grid place-items-center text-white text-xs font-semibold"
          style={{ background: theme.corPrimaria, borderRadius: radius }}
        >
          {theme.textoBotao}
        </div>
        {theme.rodape && <div className="text-[9px] text-center opacity-60 mt-2">{theme.rodape}</div>}
      </div>
    </div>
  );
}
