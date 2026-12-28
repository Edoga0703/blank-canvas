import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { prepareCatalogR2Upload, uploadR2Direct } from "@/lib/storage/r2.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Upload, Loader2, ImageIcon, X, Star, Plus } from "lucide-react";
import type { Produto } from "@/lib/produtos.functions";
import { useLanguage } from "@/lib/i18n/context";

export function ProdutoEditDialog({
  initial,
  companyId,
  onClose,
  onSaved,
  onSave,
}: {
  initial: Partial<Produto>;
  companyId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
  onSave: (args: { data: any }) => Promise<any>;
}) {
  const { t, tr, currencySymbol } = useLanguage();
  const [nome, setNome] = useState(initial.nome || "");
  const [preco, setPreco] = useState<string>(initial.preco != null ? String(initial.preco) : "");
  const [descricao, setDescricao] = useState(initial.descricao || "");
  const [categoria, setCategoria] = useState(initial.categoria || "");
  const [sku, setSku] = useState(initial.sku || "");
  const [fotos, setFotos] = useState<string[]>(() => {
    if (Array.isArray((initial as any).fotos) && (initial as any).fotos.length > 0) {
      return (initial as any).fotos.filter(Boolean);
    }
    return initial.foto_url ? [initial.foto_url] : [];
  });
  const [fotoUrl, setFotoUrl] = useState(initial.foto_url || "");
  const [ativo, setAtivo] = useState(initial.ativo ?? true);
  const [tipo, setTipo] = useState<"produto" | "servico">((initial.tipo as any) === "servico" ? "servico" : "produto");
  const [duracaoMin, setDuracaoMin] = useState<string>(initial.duracao_min != null ? String(initial.duracao_min) : "30");
  const [agendavel, setAgendavel] = useState<boolean>(initial.agendavel ?? false);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const prepareUploadFn = useServerFn(prepareCatalogR2Upload);
  const directUploadFn = useServerFn(uploadR2Direct);

  function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error(tr("Error al leer el archivo local.", "Falha ao ler arquivo local.", "Failed to read local file.")));
      reader.readAsDataURL(file);
    });
  }

  async function handleUpload(filesInput: FileList | File[]) {
    if (!companyId) { toast.error(tr("Empresa no identificada", "Empresa não identificada", "Company not identified")); return; }
    const list = Array.from(filesInput);
    if (!list.length) return;
    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const f of list) {
        const mimeType = f.type || "image/jpeg";
        if (!mimeType.startsWith("image/")) {
          toast.error(tr("Solo se permiten imágenes.", "Apenas imagens são permitidas.", "Only image files are allowed."));
          continue;
        }
        if (f.size > 25 * 1024 * 1024) {
          toast.error(tr("La imagen supera el máximo de 25 MB.", "A imagem excede o limite de 25 MB.", "Image exceeds the 25 MB limit."));
          continue;
        }
        const target = await prepareUploadFn({
          data: {
            fileName: f.name,
            mimeType,
            sizeBytes: f.size,
          },
        });

        let finalCatalogUrl: string | null = null;
        try {
          const putRes = await fetch(target.uploadUrl, {
            method: "PUT",
            signal: AbortSignal.timeout(30_000),
            headers: { "Content-Type": target.mimeType || mimeType },
            body: f,
          });
          if (putRes.ok) {
            finalCatalogUrl = target.catalogUrl;
          }
        } catch {
          // Fallback via servidor se o CORS do bucket R2 bloquear PUT direto no navegador
        }

        if (!finalCatalogUrl) {
          const base64 = await readFileAsBase64(f);
          const direct = await directUploadFn({
            data: {
              fileName: f.name,
              mimeType,
              base64,
              prefix: "catalog",
            },
          });
          finalCatalogUrl = direct.catalogUrl;
        }

        if (finalCatalogUrl) {
          uploadedUrls.push(finalCatalogUrl);
        }
      }

      setFotos((prev) => [...prev, ...uploadedUrls]);

      if (!fotoUrl && uploadedUrls.length > 0) {
        setFotoUrl(uploadedUrls[0]!);
      }

      if (uploadedUrls.length > 0) {
        toast.success(
          list.length > 1
            ? tr(
                `${uploadedUrls.length} fotos subidas con éxito`,
                `${uploadedUrls.length} fotos carregadas com sucesso`,
                `${uploadedUrls.length} photos uploaded successfully`,
              )
            : tr("Foto subida con éxito", "Foto carregada com sucesso", "Photo uploaded successfully"),
        );
      }
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al subir la foto", "Falha no upload", "Upload failed"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleSetPrincipal(url: string) {
    setFotoUrl(url);
    setFotos((prev) => [url, ...prev.filter((u) => u !== url)]);
    toast.success(tr("Foto principal actualizada", "Foto principal atualizada", "Cover photo updated"));
  }

  function handleRemoveFoto(url: string) {
    const next = fotos.filter((u) => u !== url);
    setFotos(next);
    if (fotoUrl === url) {
      setFotoUrl(next[0] || "");
    }
  }

  function parseLocalePrice(raw: string): number {
    const cleaned = String(raw || "").replace(/[^\d.,-]/g, "").trim();
    if (!cleaned) return 0;
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    let normalized = cleaned;
    if (lastDot !== -1 && lastComma !== -1) {
      normalized = lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
    } else if (lastComma !== -1) {
      normalized = cleaned.replace(",", ".");
    }
    const n = Number(normalized);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  async function submit() {
    if (!nome.trim()) { toast.error(tr("Ingresa el nombre del ítem", "Informe o nome do item", "Enter the item name")); return; }
    setSaving(true);
    try {
      const cover = fotoUrl || fotos[0] || null;
      await onSave({ data: {
        id: initial.id,
        nome: nome.trim(),
        preco: parseLocalePrice(preco),
        descricao: descricao.trim() || null,
        categoria: categoria.trim() || null,
        sku: sku.trim() || null,
        foto_url: cover,
        fotos: fotos.length > 0 ? fotos : (cover ? [cover] : []),
        ativo,
        tipo,
        duracao_min: tipo === "servico" ? Number(duracaoMin) || null : null,
        agendavel: tipo === "servico" ? agendavel : false,
        cor: initial.cor ?? null,
      } });
      toast.success(tr("Guardado", "Salvo", "Saved"));
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  const activePrincipal = fotoUrl || fotos[0] || "";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial.id ? t("catalog.edit_item", undefined, "Editar item") : tipo === "servico" ? t("catalog.new_service", undefined, "Novo serviço") : t("catalog.new_product", undefined, "Novo produto")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>{t("catalog.type", undefined, "Tipo")}</Label>
            <div className="mt-1 inline-flex rounded-xl border border-[color:var(--hairline)] p-1">
              {[["produto", t("catalog.type_product", undefined, "Produto")], ["servico", t("catalog.type_service", undefined, "Serviço")]] .map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTipo(v as any)}
                  className={`px-4 py-1.5 text-xs font-bold rounded-lg transition ${tipo === v ? "bg-[#0B22FE] text-white" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>{t("catalog.item_photos", undefined, "Fotos do item")} {fotos.length > 0 && `(${fotos.length})`}</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="h-7 text-xs gap-1 text-[color:var(--brand)] hover:text-[color:var(--brand)]"
              >
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                {t("catalog.add_photos", undefined, "Adicionar fotos")}
              </Button>
            </div>

            <input
              ref={fileRef}
              type="file"
              hidden
              accept="image/*"
              multiple
              onChange={(e) => {
                if (e.target.files) void handleUpload(e.target.files);
              }}
            />

            {fotos.length === 0 ? (
              <div
                onClick={() => fileRef.current?.click()}
                className="mt-2 border-2 border-dashed border-border hover:border-primary/50 rounded-xl p-4 flex flex-col items-center justify-center gap-2 cursor-pointer transition bg-muted/20 hover:bg-muted/40"
              >
                <div className="size-12 rounded-full bg-muted grid place-items-center text-muted-foreground">
                  {uploading ? <Loader2 className="size-6 animate-spin text-primary" /> : <ImageIcon className="size-6" />}
                </div>
                <div className="text-center">
                  <span className="text-xs font-medium text-foreground">{tr("Haz clic para subir una o más fotos", "Clique para enviar uma ou mais fotos", "Click to upload one or more photos")}</span>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{tr("PNG, JPG o WEBP (múltiples permitidas)", "PNG, JPG ou WEBP (múltiplas permitidas)", "PNG, JPG or WEBP (multiple allowed)")}</p>
                </div>
              </div>
            ) : (
              <div className="mt-2 grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {fotos.map((url, idx) => {
                  const isPrimary = url === activePrincipal || (idx === 0 && !fotoUrl);
                  return (
                    <div
                      key={url + idx}
                      className={`group relative aspect-square rounded-lg overflow-hidden border bg-muted transition ${
                        isPrimary ? "ring-2 ring-primary border-primary" : "border-border"
                      }`}
                    >
                      <img src={url} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                      
                      {isPrimary && (
                        <span className="absolute top-1 left-1 bg-primary text-primary-foreground text-[9px] font-bold px-1.5 py-0.5 rounded shadow flex items-center gap-0.5">
                          <Star className="size-2.5 fill-current" /> {tr("Portada", "Capa", "Cover")}
                        </span>
                      )}

                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 p-1">
                        {!isPrimary && (
                          <button
                            type="button"
                            onClick={() => handleSetPrincipal(url)}
                            title={tr("Establecer como portada", "Tornar foto de capa", "Set as cover photo")}
                            className="size-7 rounded-full bg-background/90 text-foreground hover:bg-primary hover:text-white grid place-items-center transition"
                          >
                            <Star className="size-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveFoto(url)}
                          title={tr("Eliminar foto", "Remover foto", "Remove photo")}
                          className="size-7 rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90 grid place-items-center transition"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="aspect-square rounded-lg border-2 border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary transition bg-muted/10 hover:bg-muted/30"
                >
                  {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  <span className="text-[10px] font-medium">+ Foto</span>
                </button>
              </div>
            )}
          </div>

          <div>
            <Label>{t("catalog.name", undefined, "Nome")} *</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tr("Ej: Plan Premium Anual", "Ex: Pneu Aro 15 175/65", "e.g. Annual Premium Plan")} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t("catalog.price", undefined, "Preço")} ({currencySymbol})</Label>
              <Input value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="299.90" inputMode="decimal" />
            </div>
            <div>
              <Label>{t("catalog.category", undefined, "Categoria")}</Label>
              <Input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder={tr("Ej: Servicios", "Ex: Pneus", "e.g. Services")} />
            </div>
          </div>

          <div>
            <Label>{t("catalog.sku", undefined, "SKU / Código (opcional)")}</Label>
            <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="PN-175-65-15" />
          </div>

          {tipo === "servico" && (
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <Label>{t("catalog.duration", undefined, "Duração (minutos)")}</Label>
                <Input value={duracaoMin} onChange={(e) => setDuracaoMin(e.target.value)} inputMode="numeric" placeholder="30" />
              </div>
              <label className="flex items-center gap-2 h-10 text-sm font-medium cursor-pointer">
                <input type="checkbox" checked={agendavel} onChange={(e) => setAgendavel(e.target.checked)} className="size-4 accent-[#0B22FE]" />
                {t("catalog.allow_scheduling", undefined, "Permitir agendamento")}
              </label>
            </div>
          )}

          <div>
            <Label>{t("catalog.description", undefined, "Descrição")}</Label>
            <Textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} placeholder={tr("Detalles del producto, características, beneficios, garantía...", "Detalhes do produto, medidas, marca, garantia...", "Product details, features, benefits, warranty...")} />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[color:var(--hairline)] px-3 py-2">
            <div>
              <div className="text-sm font-medium">{t("catalog.active_item", undefined, "Item ativo")}</div>
              <div className="text-[12px] text-muted-foreground">{t("catalog.inactive_desc", undefined, "Itens inativos ficam ocultos das listagens.")}</div>
            </div>
            <Switch checked={ativo} onCheckedChange={setAtivo} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("common.cancel", undefined, "Cancelar")}</Button>
          <Button onClick={submit} disabled={saving || uploading || !nome.trim()}>
            {saving && <Loader2 className="size-4 animate-spin mr-2" />}
            {t("common.save", undefined, "Salvar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
