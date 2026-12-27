import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { createWorkflowFn } from "@/lib/automations/functions";
import { deriveChannelsForInstance } from "@/components/automacoes/quick-rules-modal";
import { useLanguage } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  Loader2,
  Sparkles,
  ArrowRight,
  AlertTriangle,
  Check,
  CheckCircle2,
} from "lucide-react";

interface TemplateConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: any;
  connections: { instances: any[]; stages: any[]; pipelines: any[] };
  onCreated: (workflowId: string) => Promise<void>;
}

export function TemplateConfigModal({
  open,
  onOpenChange,
  template,
  connections,
  onCreated,
}: TemplateConfigModalProps) {
  const { t, tr } = useLanguage();
  const createWorkflow = useServerFn(createWorkflowFn);

  const navigate = useNavigate();
  const [title, setTitle] = useState(template.title);
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [selectedStageId, setSelectedStageId] = useState("");
  const [selectedInstanceId, setSelectedInstanceId] = useState("");
  const [customText, setCustomText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Validar canal conectado
  const availableInstances = useMemo(() => {
    const isConn = (i: any) => !i.status || ["connected", "open", "ativo", "ready"].includes(String(i.status).toLowerCase());
    if (template.channelRequired === "meta") {
      return (connections.instances || []).filter((i: any) => {
        const p = String(i.provider || "").toLowerCase();
        return (p === "meta_instagram" || p === "meta_messenger" || p === "instagram" || p === "messenger") && isConn(i);
      });
    }
    if (template.channelRequired === "whatsapp_or_meta") {
      return (connections.instances || []).filter((i: any) => {
        const p = String(i.provider || "").toLowerCase();
        return p !== "telegram" && isConn(i);
      });
    }
    return (connections.instances || []).filter(isConn);
  }, [connections.instances, template.channelRequired]);

  const availableStages = useMemo(() => {
    if (!selectedPipelineId) return connections.stages || [];
    return (connections.stages || []).filter((s: any) => s.pipeline_id === selectedPipelineId);
  }, [connections.stages, selectedPipelineId]);

  useEffect(() => {
    setTitle(template.title);
    setCustomText("");
    setSelectedInstanceId(availableInstances[0]?.id || "");
    setSelectedPipelineId(connections.pipelines[0]?.id || "");
    setSelectedStageId("");
  }, [template.id]);

  useEffect(() => {
    if (availableInstances.length > 0 && !selectedInstanceId) {
      setSelectedInstanceId(availableInstances[0].id);
    }
    if (connections.pipelines.length > 0 && !selectedPipelineId) {
      setSelectedPipelineId(connections.pipelines[0].id);
    }
  }, [availableInstances, connections.pipelines, selectedInstanceId, selectedPipelineId]);

  useEffect(() => {
    if (!selectedPipelineId) return;
    if (availableStages.length > 0 && !availableStages.some((s: any) => s.id === selectedStageId)) {
      setSelectedStageId(availableStages[0].id);
    }
  }, [availableStages, selectedPipelineId, selectedStageId]);

  const channelMissing = availableInstances.length === 0 && template.channelRequired !== "any";

  async function handleApplyTemplate() {
    if (channelMissing) {
      toast.error(t("automations.channel_not_connected", undefined, tr("Conecta una cuenta para este canal antes de publicar.", "Conecte uma conta para este canal antes de publicar.", "Connect an account for this channel before publishing.")));
      return;
    }
    const needsStage = template.id !== "keyword_responder";
    if (needsStage && !selectedStageId) {
      toast.error(t("automations.select_stage", undefined, tr("Selecciona una etapa del CRM", "Selecione uma etapa do CRM", "Select a CRM stage")));
      return;
    }

    setSubmitting(true);
    try {
      let initialGraph: any = null;

      if (template.id === "comment_to_dm") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const isInstagram = selectedInst?.provider === "meta_instagram" || selectedInst?.provider === "instagram";
        const isFacebook = selectedInst?.provider === "meta_messenger" || selectedInst?.provider === "facebook";
        const channels = isInstagram ? ["instagram"] : isFacebook ? ["facebook"] : ["instagram", "facebook"];

        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_comment",
              type: "meta.comment_received",
              name: tr("Comentario en Instagram/Facebook", "Comentário no Instagram/Facebook", "Instagram/Facebook Comment"),
              version: 1,
              position: { x: 250, y: 50 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                channels,
                ignoreNestedReplies: true,
                oncePerUserPerPost: true,
              },
            },
            {
              id: "crm_ensure",
              type: "crm.ensure_lead",
              name: tr("Asegurar Lead en CRM", "Garantir Lead no CRM", "Ensure CRM Lead"),
              version: 1,
              position: { x: 250, y: 200 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                stageId: selectedStageId || undefined,
                tag: "lead-comentario",
              },
            },
            {
              id: "meta_dm",
              type: "meta.send_private_reply",
              name: tr("Enviar Respuesta Privada (DM Meta)", "Enviar Resposta Privada (DM Meta)", "Send Private Reply (Meta DM)"),
              version: 1,
              position: { x: 250, y: 350 },
              config: {
                message:
                  customText.trim() ||
                  tr(
                    "¡Hola {{lead_name}}! Vi tu comentario y te envié toda la información por aquí.",
                    "Olá {{lead_name}}! Vi seu comentário e te mandei as informações por aqui.",
                    "Hi {{lead_name}}! I saw your comment and sent the details right here."
                  ),
              },
            },
            {
              id: "meta_reply",
              type: "meta.reply_comment",
              name: tr("Responder Comentario Público", "Responder Comentário Público", "Reply Public Comment"),
              version: 1,
              position: { x: 250, y: 500 },
              config: {
                message: tr("¡Te envié los detalles por privado! 🚀", "Te enviei os detalhes no seu direct! 🚀", "I sent you the details via DM! 🚀"),
                variants: [
                  tr("¡Te envié los detalles por privado! 🚀", "Te enviei os detalhes no seu direct! 🚀", "I sent you the details via DM! 🚀"),
                  tr("¡Acabo de escribirte por mensaje privado! 📩", "Acabei de te chamar por mensagem privada! 📩", "Just sent you a private message! 📩"),
                  tr("¡Listo! Revisa tus mensajes privados ✨", "Prontinho! Dá uma olhada no seu direct ✨", "All set! Check your direct messages ✨"),
                ],
                minDelaySeconds: 5,
                maxDelaySeconds: 25,
                delaySeconds: 0,
              },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_comment", sourcePort: "next", target: "crm_ensure", targetPort: "input" },
            { id: "e2", source: "crm_ensure", sourcePort: "next", target: "meta_dm", targetPort: "input" },
            { id: "e3", source: "meta_dm", sourcePort: "next", target: "meta_reply", targetPort: "input" },
          ],
          settings: { reentry: "allow", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "quick_rule" },
        };
      } else if (template.id === "keyword_responder") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const channels = selectedInst ? deriveChannelsForInstance(selectedInst) : ["whatsapp", "instagram_dm", "facebook_messenger"];
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_kw",
              type: "messaging.inbound_received",
              name: tr("Mensaje Recibido (Palabra Clave)", "Mensagem Recebida (Palavra-Chave)", "Inbound Message (Keyword)"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                keywords: tr("precio, catalogo, catálogo, valor, info", "preço, preco, catalogo, catálogo, valor, info", "price, pricing, catalog, info").split(",").map((s) => s.trim()),
                channels,
                conversationType: "direct",
              },
            },
            {
              id: "send_kw_reply",
              type: "messaging.send_text",
              name: tr("Enviar Respuesta Inmediata", "Enviar Resposta Imediata", "Send Immediate Reply"),
              version: 1,
              position: { x: 250, y: 240 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola! Aquí tienes nuestro catálogo con valores y detalles: https://",
                    "Olá! Segue nosso catálogo com valores e detalhes: https://",
                    "Hi! Here is our catalog with pricing and details: https://"
                  ),
                connectionPolicy: "same_as_trigger",
              },
            },
            {
              id: "add_kw_tag",
              type: "crm.add_tag",
              name: tr("Agregar Etiqueta de Interés", "Adicionar Tag de Interesse", "Add Interest Tag"),
              version: 1,
              position: { x: 250, y: 400 },
              config: { tag: tr("interes-catalogo", "interesse-catalogo", "catalog-interest") },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_kw", sourcePort: "next", target: "send_kw_reply", targetPort: "input" },
            { id: "e2", source: "send_kw_reply", sourcePort: "next", target: "add_kw_tag", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "canvas" },
        };
      } else if (template.id === "welcome_triage") {
        const selectedInst = (connections.instances || []).find((i: any) => i.id === selectedInstanceId);
        const channels = selectedInst ? deriveChannelsForInstance(selectedInst) : ["whatsapp", "instagram_dm", "facebook_messenger", "telegram"];
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_inbound",
              type: "messaging.inbound_received",
              name: tr("Mensaje Recibido", "Mensagem Recebida", "Inbound Message"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                connectionMode: selectedInstanceId ? "selected" : "any",
                instanceIds: selectedInstanceId ? [selectedInstanceId] : [],
                channels,
                conversationType: "direct",
              },
            },
            {
              id: "welcome_msg",
              type: "messaging.send_text",
              name: tr("Bienvenida", "Boas-vindas", "Welcome"),
              version: 1,
              position: { x: 250, y: 220 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola! Bienvenido a nuestra empresa. ¿Cómo podemos ayudarte hoy?",
                    "Olá! Seja bem-vindo à nossa empresa. Como podemos te ajudar hoje?",
                    "Hi! Welcome to our company. How can we help you today?"
                  ),
                connectionPolicy: "same_as_trigger",
              },
            },
            {
              id: "move_stage",
              type: "crm.move_card_to_stage",
              name: tr("Mover a Triaje", "Mover para Triagem", "Move to Triage"),
              version: 1,
              position: { x: 250, y: 360 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                stageId: selectedStageId || undefined,
              },
            },
            {
              id: "handoff_ai",
              type: "messaging.handoff_to_ai",
              name: tr("Derivar a IA", "Derivar para IA", "Handoff to AI"),
              version: 1,
              position: { x: 250, y: 500 },
              config: {},
            },
          ],
          edges: [
            { id: "e1", source: "trigger_inbound", sourcePort: "next", target: "welcome_msg", targetPort: "input" },
            { id: "e2", source: "welcome_msg", sourcePort: "next", target: "move_stage", targetPort: "input" },
            { id: "e3", source: "move_stage", sourcePort: "next", target: "handoff_ai", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", maxRuntimeSeconds: 86400, maxSteps: 100, ui_mode: "canvas" },
        };
      } else {
        // followup_24h — usa conexión específica si el usuario eligió una
        initialGraph = {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_stage_changed",
              type: "crm.card_stage_changed",
              name: tr("Lead Entró en Propuesta", "Lead Entrou em Proposta", "Lead Entered Proposal"),
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                pipelineId: selectedPipelineId || undefined,
                toStageId: selectedStageId || undefined,
              },
            },
            {
              id: "wait_24h",
              type: "control.wait_duration",
              name: tr("Esperar 24 Horas", "Aguardar 24 Horas", "Wait 24 Hours"),
              version: 1,
              position: { x: 250, y: 220 },
              config: {
                unit: "hours",
                amount: 24,
              },
            },
            {
              id: "followup_msg",
              type: "messaging.send_text",
              name: tr("Mensaje de Follow-up 24h", "Mensagem de Follow-up 24h", "24h Follow-up Message"),
              version: 1,
              position: { x: 250, y: 360 },
              config: {
                text:
                  customText.trim() ||
                  tr(
                    "¡Hola {{lead_name}}! ¿Todo bien? Paso por aquí para saber si pudiste revisar nuestra propuesta comercial.",
                    "Olá {{lead_name}}! Tudo bem? Passando para saber se conseguiu avaliar nossa proposta comercial.",
                    "Hi {{lead_name}}! Just checking in to see if you had a chance to review our proposal."
                  ),
                connectionPolicy: selectedInstanceId ? "specific" : "same_as_trigger",
                ...(selectedInstanceId ? { specificInstanceId: selectedInstanceId } : {}),
              },
            },
            {
              id: "add_followup_tag",
              type: "crm.add_tag",
              name: tr("Marcar Follow-up", "Marcar Follow-up", "Tag Follow-up"),
              version: 1,
              position: { x: 250, y: 500 },
              config: { tag: "followup-enviado" },
            },
          ],
          edges: [
            { id: "e1", source: "trigger_stage_changed", sourcePort: "next", target: "wait_24h", targetPort: "input" },
            { id: "e2", source: "wait_24h", sourcePort: "next", target: "followup_msg", targetPort: "input" },
            { id: "e3", source: "followup_msg", sourcePort: "next", target: "add_followup_tag", targetPort: "input" },
          ],
          settings: { reentry: "deny_while_active", stopOnContactReply: true, maxRuntimeSeconds: 86400 * 3, maxSteps: 100, ui_mode: "canvas" },
        };
      }

      let createdId = "";
      let savedAsDraftFallback = false;
      try {
        const res = await createWorkflow({
          data: {
            name: title.trim(),
            description: template.description,
            initialGraph,
            ui_mode: initialGraph.settings.ui_mode || "canvas",
            publishImmediately: true,
          },
        });
        createdId = res.id;
        toast.success(t("automations.create_success", undefined, tr("¡Plantilla activada con éxito!", "Modelo ativado com sucesso!", "Template activated!")));
      } catch {
        const draftRes = await createWorkflow({
          data: {
            name: title.trim(),
            description: template.description,
            initialGraph,
            ui_mode: initialGraph.settings.ui_mode || "canvas",
            publishImmediately: false,
          },
        });
        createdId = draftRes.id;
        savedAsDraftFallback = true;
        toast.warning(
          tr(
            "Guardado como borrador para completar la configuración.",
            "Salvo como rascunho para concluir a configuração.",
            "Saved as draft to finish configuration.",
          ),
        );
      }

      onOpenChange(false);
      await onCreated(createdId);
      if (savedAsDraftFallback && createdId) {
        navigate({ to: "/app/automacoes/$workflowId", params: { workflowId: createdId } });
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al configurar la plantilla", "Erro ao configurar modelo", "Failed to configure template"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <template.icon className="size-5 text-[var(--brand)]" />
            <span className="text-xs font-semibold text-[var(--brand)] uppercase tracking-wider">
              {template.badge}
            </span>
          </div>
          <DialogTitle>{template.title}</DialogTitle>
          <DialogDescription>{template.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {channelMissing && (
            <div className="p-3 bg-rose-500/10 border border-rose-300 rounded-xl text-xs text-rose-800 dark:text-rose-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="size-4" />
                {t("automations.channel_required", undefined, tr("Canal Requerido", "Canal Necessário", "Channel Required"))}
              </p>
              <p>{t("automations.channel_not_connected", undefined, tr("Ninguna cuenta conectada para este canal.", "Nenhuma conta conectada para este canal.", "No account connected for this channel."))}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tpl-name">{t("automations.rule_name", undefined, tr("Nombre del Flujo", "Nome do Fluxo", "Workflow Name"))}</Label>
            <Input id="tpl-name" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          {availableInstances.length > 0 && (
            <div className="space-y-2">
              <Label>{t("automations.select_channel", undefined, tr("Selecciona la Conexión", "Selecione a Conexão", "Select Connection"))}</Label>
              <Select value={selectedInstanceId} onValueChange={setSelectedInstanceId}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Selecciona la conexión", "Selecione a conexão", "Select connection")} />
                </SelectTrigger>
                <SelectContent>
                  {availableInstances.map((inst: any) => (
                    <SelectItem key={inst.id} value={inst.id}>
                      {inst.display_name || inst.instance_name} ({inst.provider})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {template.id !== "keyword_responder" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{t("automations.select_pipeline", undefined, tr("Embudo de Ventas", "Funil de Vendas", "Sales Pipeline"))}</Label>
                <Select value={selectedPipelineId} onValueChange={(v) => {
                  setSelectedPipelineId(v);
                  setSelectedStageId("");
                }}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Embudo", "Funil", "Pipeline")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(connections.pipelines || []).map((pipe: any) => (
                      <SelectItem key={pipe.id} value={pipe.id}>
                        {pipe.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>{t("automations.select_stage", undefined, tr("Etapa en CRM", "Etapa no CRM", "CRM Stage"))}</Label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Etapa", "Etapa", "Stage")} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableStages.map((stage: any) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tpl-text">{tr("Texto del Mensaje Principal", "Texto da Mensagem Principal", "Main Message Text")}</Label>
            <Textarea
              id="tpl-text"
              rows={3}
              placeholder={tr("Escribe el mensaje que se enviará automáticamente...", "Digite a mensagem que será enviada automaticamente...", "Type the automatic message...")}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t("common.cancel", undefined, "Cancelar")}
          </Button>
          <Button
            onClick={handleApplyTemplate}
            disabled={submitting || channelMissing}
            className="bg-[var(--brand)] text-white hover:bg-[var(--brand)]/90"
          >
            {submitting ? <Loader2 className="size-4 animate-spin mr-2" /> : <Check className="size-4 mr-2" />}
            {t("automations.publish_template", undefined, tr("Publicar Automatización", "Publicar Automação", "Publish Automation"))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

