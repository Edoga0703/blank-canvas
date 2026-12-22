import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLanguage, pickText } from "@/lib/i18n/context";
import { generateWorkflowDraftWithAiFn } from "@/lib/automations/functions";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (workflowId: string) => void;
}

export function AiWorkflowGeneratorModal({ open, onOpenChange, onCreated }: Props) {
  const { language } = useLanguage();
  const generateDraft = useServerFn(generateWorkflowDraftWithAiFn);
  const [prompt, setPrompt] = useState("");
  const [channel, setChannel] = useState<"whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram">("whatsapp");
  const [loading, setLoading] = useState(false);

  const examples = [
    pickText(
      language,
      "Cuando llegue un mensaje con 'precio', enviar bienvenida, mostrar menú con 2 opciones (Ventas y Soporte) y etiquetar al lead.",
      "Quando chegar uma mensagem com 'preço', enviar boas-vindas, mostrar menu com 2 opções (Vendas e Suporte) e aplicar tag no lead.",
      "When a message contains 'price', send a welcome message, show a 2-option menu (Sales and Support), and tag the lead.",
    ),
    pickText(
      language,
      "Enviar mensaje inicial, esperar respuesta hasta 2 horas; si responde etiquetar 'interesado', si no responde enviar recordatorio.",
      "Enviar mensagem inicial, aguardar resposta até 2 horas; se responder aplicar tag 'interessado', se não responder enviar lembrete.",
      "Send an opening message, wait up to 2 hours for a reply; if replied tag 'interested', otherwise send a reminder.",
    ),
    pickText(
      language,
      "Validar horario comercial; si está abierto asignar por round-robin al equipo, si está cerrado responder con nuestro horario.",
      "Validar horário comercial; se estiver aberto distribuir via round-robin para a equipe, se fechado responder com o horário.",
      "Check business hours; if open assign via round-robin to the team, if closed reply with business hours.",
    ),
  ];

  async function handleGenerate() {
    if (prompt.trim().length < 10 || loading) return;
    setLoading(true);
    try {
      const res = await generateDraft({
        data: { prompt: prompt.trim(), channel, language },
      });
      toast.success(
        pickText(
          language,
          `Borrador "${res.name}" generado con ${res.nodeCount} nodos.`,
          `Rascunho "${res.name}" gerado com ${res.nodeCount} nós.`,
          `Draft "${res.name}" generated with ${res.nodeCount} nodes.`,
        ),
      );
      setPrompt("");
      onOpenChange(false);
      onCreated(res.workflowId);
    } catch (e: any) {
      toast.error(
        e?.message ||
          pickText(
            language,
            "No se pudo generar el flujo con IA.",
            "Não foi possível gerar o fluxo com IA.",
            "Could not generate workflow with AI.",
          ),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!loading) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-[var(--brand)]" />
            {pickText(language, "Crear flujo con IA", "Criar fluxo com IA", "Create workflow with AI")}
          </DialogTitle>
          <DialogDescription>
            {pickText(
              language,
              "Describe qué quieres automatizar y la IA armará un borrador validado listo para editar.",
              "Descreva o que deseja automatizar e a IA montará um rascunho validado pronto para editar.",
              "Describe what you want to automate and AI will build a validated draft ready to edit.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>{pickText(language, "Canal principal", "Canal principal", "Primary channel")}</Label>
            <Select value={channel} onValueChange={(v) => setChannel(v as any)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
                <SelectItem value="instagram_dm">Instagram DM</SelectItem>
                <SelectItem value="facebook_messenger">Facebook Messenger</SelectItem>
                <SelectItem value="telegram">Telegram</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>{pickText(language, "¿Qué debe hacer este flujo?", "O que este fluxo deve fazer?", "What should this workflow do?")}</Label>
            <Textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={examples[0]}
              disabled={loading}
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              {pickText(language, "Ejemplos rápidos:", "Exemplos rápidos:", "Quick examples:")}
            </p>
            <div className="flex flex-col gap-1.5">
              {examples.map((ex, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={loading}
                  onClick={() => setPrompt(ex)}
                  className="text-left text-xs px-2.5 py-1.5 rounded-md border border-border hover:bg-muted/60 transition-colors line-clamp-2"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="size-4 shrink-0 mt-0.5" />
            <span>
              {pickText(
                language,
                "Siempre se guarda en borrador con 'parar al responder' activo. Nada se enviará a contactos reales hasta que lo revises y publiques.",
                "Sempre salvo como rascunho com 'parar ao responder' ativo. Nada será enviado a contatos reais até você revisar e publicar.",
                "Always saved as a draft with 'stop on reply' enabled. Nothing is sent to real contacts until you review and publish.",
              )}
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {pickText(language, "Cancelar", "Cancelar", "Cancel")}
          </Button>
          <Button onClick={handleGenerate} disabled={loading || prompt.trim().length < 10} className="gap-1.5">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {loading
              ? pickText(language, "Generando...", "Gerando...", "Generating...")
              : pickText(language, "Generar borrador", "Gerar rascunho", "Generate draft")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
