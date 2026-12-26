// src/components/automations/canvas/WorkflowNodeCards.tsx
// Tarjetas memoizadas de nodos para React Flow + auto-layout por altura real + 100% i18n (ES/PT/EN).
import { memo, useEffect } from "react";
import { Handle, Position, useUpdateNodeInternals, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { Badge } from "@/components/ui/badge";
import { useLanguage, getSavedCurrency } from "@/lib/i18n/context";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bell,
  Bot,
  BrainCircuit,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Edit,
  FileCheck2,
  FileText,
  FormInput,
  GitBranch,
  GitFork,
  Globe,
  Hourglass,
  Image,
  ListChecks,
  MessageCircle,
  MessageSquare,
  MessageSquareQuote,
  Plus,
  Radio,
  Send,
  Share2,
  ShoppingBag,
  Shuffle,
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  UserCheck,
  UserPlus,
  Webhook,
  X,
  Zap,
} from "lucide-react";

export function resolveReactFlowNodeType(type: string): string {
  if (
    type.startsWith("messaging.inbound") ||
    type.startsWith("crm.card") ||
    type.startsWith("telegram.business_message") ||
    type.startsWith("telegram.channel_") ||
    type === "meta.comment_received" ||
    type === "webhook.inbound" ||
    type === "form.submitted" ||
    type === "meta.lead_ad_received" ||
    type.startsWith("appointment.")
  ) {
    return "triggerNode";
  }
  if (type === "condition.router") return "routerNode";
  if (type === "control.split_ab") return "splitNode";
  if (type === "control.business_hours") return "businessHoursNode";
  if (type === "ai.classify_and_route") return "aiClassifierNode";
  if (type.startsWith("condition.")) return "conditionNode";
  if (type === "messaging.send_interactive") return "interactiveNode";
  if (type === "messaging.collect_input") return "collectNode";
  if (type.startsWith("control.wait") || type.startsWith("messaging.wait")) return "waitNode";
  if (type === "control.end") return "endNode";
  return "actionNode";
}

function NodeStatsBadge({
  stats,
  errors,
}: {
  stats?: { succeeded: number; waiting: number; failed: number } | null;
  errors?: string[];
}) {
  const hasStats = Boolean(stats && (stats.succeeded > 0 || stats.waiting > 0 || stats.failed > 0));
  const hasErrors = Boolean(errors && errors.length > 0);
  if (!hasStats && !hasErrors) return null;

  return (
    <div className="absolute -top-3 right-3 flex items-center gap-1.5 z-10 pointer-events-none">
      {hasErrors && (
        <div
          title={errors!.join(" · ")}
          className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-sm text-[10px] font-semibold"
        >
          <AlertTriangle className="size-2.5" />
          <span>{errors!.length}</span>
        </div>
      )}
      {hasStats && (
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-background border shadow-sm text-[10px] font-mono">
          {stats!.succeeded > 0 && (
            <span className="text-emerald-600 font-semibold flex items-center gap-0.5">✓ {stats!.succeeded}</span>
          )}
          {stats!.waiting > 0 && (
            <span className="text-sky-600 font-semibold flex items-center gap-0.5">⏳ {stats!.waiting}</span>
          )}
          {stats!.failed > 0 && (
            <span className="text-rose-600 font-semibold flex items-center gap-0.5">✕ {stats!.failed}</span>
          )}
        </div>
      )}
    </div>
  );
}

const TriggerNodeCard = memo(function TriggerNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const type = String(data.type || "");
  const cfg = (data.config as any) || {};
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;

  const isMsg = type === "messaging.inbound_received";
  const isCardCreated = type === "crm.card_created";
  const isStage = type === "crm.card_stage_changed";
  const isOwner = type === "crm.card_owner_changed";
  const isTag = type === "crm.card_tags_changed";
  const isTgMsg = type === "telegram.business_message_received";
  const isTgPost = type === "telegram.channel_post_published";
  const isTgComment = type === "telegram.channel_comment_received";
  const isMetaComment = type === "meta.comment_received";
  const isWebhookInbound = type === "webhook.inbound";
  const isFormSubmitted = type === "form.submitted";
  const isMetaLeadAd = type === "meta.lead_ad_received";
  const isAppointmentCreated = type === "appointment.created";
  const isAppointmentStatus = type === "appointment.status_changed";

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-2 relative group transition-all border-t-4 border-t-indigo-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-indigo-500 ring-2 ring-indigo-500/25 shadow-md"
            : "border-border hover:border-indigo-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isMsg && <MessageSquare className="size-4 shrink-0" />}
          {isCardCreated && <UserPlus className="size-4 shrink-0" />}
          {isStage && <ArrowRightLeft className="size-4 shrink-0" />}
          {isOwner && <UserCheck className="size-4 shrink-0" />}
          {isTag && <Tag className="size-4 shrink-0" />}
          {isTgMsg && <Send className="size-4 text-sky-500 shrink-0" />}
          {isTgPost && <Radio className="size-4 text-sky-500 shrink-0" />}
          {isTgComment && <MessageCircle className="size-4 text-sky-500 shrink-0" />}
          {isMetaComment && <MessageSquareQuote className="size-4 text-fuchsia-600 shrink-0" />}
          {isWebhookInbound && <Webhook className="size-4 text-purple-600 shrink-0" />}
          {isFormSubmitted && <FileText className="size-4 text-emerald-600 shrink-0" />}
          {isMetaLeadAd && <Target className="size-4 text-blue-600 shrink-0" />}
          {isAppointmentCreated && <Calendar className="size-4 text-indigo-600 shrink-0" />}
          {isAppointmentStatus && <CalendarCheck className="size-4 text-teal-600 shrink-0" />}
          <span className="truncate">{String(data.name || tr("Disparador", "Gatilho", "Trigger"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 shrink-0">
          {tr("Inicio", "Início", "Start")}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2 leading-relaxed">
        {isMsg
          ? tr(
              `Mensaje entrante (${(cfg.channels || []).join(", ") || "todos los canales"})`,
              `Mensagem recebida (${(cfg.channels || []).join(", ") || "todos os canais"})`,
              `Inbound message (${(cfg.channels || []).join(", ") || "all channels"})`
            )
          : isCardCreated
            ? tr("Cuando entra un nuevo lead al CRM", "Quando um novo lead entra no CRM", "When a new lead enters the CRM")
            : isStage
              ? tr("Cuando el lead cambia de etapa", "Quando o lead muda de etapa", "When a lead changes stage")
              : isOwner
                ? tr("Cuando cambia el asesor asignado", "Na reatribuição de vendedor", "When assigned owner changes")
                : isTag
                  ? tr("Al agregar o quitar etiquetas", "Ao modificar tags", "When tags are updated")
                  : isTgMsg
                    ? tr("Mensaje directo en Telegram Business", "Mensagem direta no Telegram Business", "Direct message on Telegram Business")
                    : isTgPost
                      ? tr("Nueva publicación en canal Telegram", "Nova publicação no canal Telegram", "New Telegram channel post")
                      : isTgComment
                        ? tr("Nuevo comentario en canal Telegram", "Novo comentário em post do Telegram", "New Telegram channel comment")
                        : isMetaComment
                          ? tr(
                              `Comentario IG/FB (${(cfg.keywords || []).length > 0 ? (cfg.keywords || []).join(", ") : "cualquier post"})`,
                              `Comentário IG/FB (${(cfg.keywords || []).length > 0 ? (cfg.keywords || []).join(", ") : "qualquer post"})`,
                              `IG/FB comment (${(cfg.keywords || []).length > 0 ? (cfg.keywords || []).join(", ") : "any post"})`
                            )
                          : isWebhookInbound
                            ? tr("Al recibir POST en webhook seguro", "Ao receber POST em webhook seguro", "On incoming POST to secure webhook")
                            : isFormSubmitted
                              ? tr("Al enviarse un formulario público", "Ao enviar formulário público", "On public form submission")
                              : isMetaLeadAd
                                ? tr("Al recibir un Lead Ad de Meta", "Com anúncio de lead da Meta", "On new Meta Lead Ad")
                                : isAppointmentCreated
                                  ? tr("Al crearse una cita en Agenda", "Ao agendar compromisso na agenda", "On new appointment created")
                                  : isAppointmentStatus
                                    ? tr(
                                        `Al cambiar estado de cita (${cfg.toStatus || "cualquiera"})`,
                                        `Ao alterar status de agendamento (${cfg.toStatus || "qualquer"})`,
                                        `On appointment status change (${cfg.toStatus || "any"})`
                                      )
                                    : tr("Disparador de automatización", "Gatilho de automação", "Automation trigger")}
      </p>

      <div className="pt-1 flex flex-col items-center">
        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 tracking-wider uppercase mb-1">
          {tr("Siguiente paso", "Próximo passo", "Next step")}
        </span>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        id="next"
        className="!w-4 !h-4 !bg-indigo-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />
      {onAddNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddNext(id, "next");
          }}
          title={tr("Agregar siguiente paso", "Adicionar próximo passo", "Add next step")}
          className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 bg-indigo-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-indigo-700 hover:scale-110 transition-all z-10"
        >
          <Plus className="size-3" />
        </button>
      )}
    </div>
  );
});

const ActionNodeCard = memo(function ActionNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const type = String(data.type || "");
  const cfg = (data.config as any) || {};
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;

  const isText = type === "messaging.send_text";
  const isMove = type === "crm.move_card_to_stage";
  const isAi = type === "messaging.handoff_to_ai";
  const isHuman = type === "messaging.route_to_human";
  const isAddTag = type === "crm.add_tag";
  const isTgReply = type === "telegram.send_business_reply";
  const isTgPublish = type === "telegram.publish_to_channel";
  const isTgHuman = type === "telegram.route_to_human";
  const isEnsureLead = type === "crm.ensure_lead";
  const isMetaPrivateReply = type === "meta.send_private_reply";
  const isMetaReplyComment = type === "meta.reply_comment";
  const isSendMedia = type === "messaging.send_media";
  const isSendTemplate = type === "messaging.send_template";
  const isRemoveTag = type === "crm.remove_tag";
  const isAssignCard = type === "crm.assign_card";
  const isCrmUpdateField = type === "crm.update_field";
  const isCrmRoundRobin = type === "crm.round_robin_assign";
  const isInternalNotify = type === "internal.notify";
  const isHttpWebhook = type === "http.webhook";
  const isAiExtract = type === "ai.extract_fields";
  const isMetaCapi = type === "meta.capi_event";
  const isCatalogProduct = type === "messaging.send_catalog_product";
  const isQuickReply = type === "messaging.send_quick_reply";
  const isToggleAi = type === "messaging.toggle_ai_agent";
  const isTerminal = isHuman || isTgHuman;

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-2 relative group transition-all border-t-4 ${
        isTerminal ? "border-t-rose-500" : isAi || isToggleAi ? "border-t-indigo-500" : "border-t-emerald-500"
      } ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-emerald-500 ring-2 ring-emerald-500/25 shadow-md"
            : "border-border hover:border-emerald-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-emerald-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isText && <Send className="size-4 shrink-0" />}
          {isMove && <ArrowRightLeft className="size-4 shrink-0" />}
          {isAi && <Bot className="size-4 text-indigo-600 shrink-0" />}
          {isHuman && <UserCheck className="size-4 text-rose-600 shrink-0" />}
          {isAddTag && <Tag className="size-4 shrink-0" />}
          {isTgReply && <Send className="size-4 text-sky-500 shrink-0" />}
          {isTgPublish && <Share2 className="size-4 text-sky-500 shrink-0" />}
          {isTgHuman && <UserCheck className="size-4 text-rose-500 shrink-0" />}
          {isEnsureLead && <UserPlus className="size-4 text-indigo-600 shrink-0" />}
          {isMetaPrivateReply && <Send className="size-4 text-fuchsia-600 shrink-0" />}
          {isMetaReplyComment && <MessageSquareQuote className="size-4 text-pink-600 shrink-0" />}
          {isSendMedia && <Image className="size-4 text-emerald-600 shrink-0" />}
          {isSendTemplate && <FileCheck2 className="size-4 text-emerald-600 shrink-0" />}
          {isRemoveTag && <Tag className="size-4 text-rose-500 shrink-0" />}
          {isAssignCard && <UserCheck className="size-4 text-teal-600 shrink-0" />}
          {isCrmUpdateField && <Edit className="size-4 text-indigo-600 shrink-0" />}
          {isCrmRoundRobin && <UserCheck className="size-4 text-teal-600 shrink-0" />}
          {isInternalNotify && <Bell className="size-4 text-amber-600 shrink-0" />}
          {isHttpWebhook && <Globe className="size-4 text-cyan-600 shrink-0" />}
          {isAiExtract && <BrainCircuit className="size-4 text-purple-600 shrink-0" />}
          {isMetaCapi && <TrendingUp className="size-4 text-emerald-600 shrink-0" />}
          {isCatalogProduct && <ShoppingBag className="size-4 text-emerald-600 shrink-0" />}
          {isQuickReply && <Zap className="size-4 text-amber-500 shrink-0" />}
          {isToggleAi && <Bot className="size-4 text-indigo-600 shrink-0" />}
          <span className="truncate">{String(data.name || tr("Acción", "Ação", "Action"))}</span>
        </div>
        {isTerminal ? (
          <Badge variant="outline" className="text-[9px] bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 shrink-0">
            {tr("Pausa Bot", "Pausa Bot", "Pause Bot")}
          </Badge>
        ) : (
          <Badge variant="outline" className="text-[9px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 shrink-0">
            {tr("Acción", "Ação", "Action")}
          </Badge>
        )}
      </div>

      <p className="text-muted-foreground line-clamp-2 leading-relaxed">
        {isText
          ? cfg.text || tr("Enviar mensaje...", "Enviar mensagem...", "Send message...")
          : isMove
            ? tr("Mover lead de etapa...", "Mover lead para etapa...", "Move lead to stage...")
            : isAi
              ? tr("Entregar al Agente IA conversacional", "Derivar para IA Conversacional", "Handoff to conversational AI")
              : isHuman
                ? tr("Pausa el bot y notifica al equipo (Terminal)", "Pausa bot e notifica atendente (Terminal)", "Pauses bot & alerts team (Terminal)")
                : isAddTag
                  ? `${tr("Agregar etiqueta", "Adicionar tag", "Add tag")}: "${cfg.tag || "..."}"`
                  : isTgReply
                    ? `Telegram: ${cfg.text || tr("Responder en Business...", "Responder em Business...", "Business reply...")}`
                    : isTgPublish
                      ? `Telegram: ${cfg.text || tr("Publicar en canal...", "Publicar no canal...", "Publish to channel...")}`
                      : isTgHuman
                        ? tr("Telegram: Pausa bot y deriva a humano (Terminal)", "Telegram: Pausa bot e deriva para atendente (Terminal)", "Telegram: Handoff to human (Terminal)")
                        : isEnsureLead
                          ? `${tr("Asegurar lead en CRM", "Garantir lead no CRM", "Ensure CRM lead")} (${cfg.tag || tr("sin etiqueta", "sem tag", "no tag")})`
                          : isMetaPrivateReply
                            ? `DM Meta: "${cfg.message?.slice(0, 36) || tr("Enviar mensaje privado...", "Enviar mensagem privada...", "Send private reply...")}"`
                            : isMetaReplyComment
                              ? tr(
                                  `Respuesta pública (${(cfg.variants || []).length > 0 ? `${(cfg.variants || []).length} variantes` : cfg.message?.slice(0, 24) || "Comentario"})`,
                                  `Resposta pública (${(cfg.variants || []).length > 0 ? `${(cfg.variants || []).length} variações` : cfg.message?.slice(0, 24) || "Comentário"})`,
                                  `Public reply (${(cfg.variants || []).length > 0 ? `${(cfg.variants || []).length} variants` : cfg.message?.slice(0, 24) || "Comment"})`
                                )
                              : isSendMedia
                                ? `${tr("Multimedia", "Mídia", "Media")}: ${cfg.mediaType || "file"} (${cfg.caption?.slice(0, 24) || cfg.mediaUrl?.slice(0, 24) || "URL"})`
                                : isSendTemplate
                                  ? `HSM: ${cfg.templateName || tr("Plantilla WhatsApp", "Template WhatsApp", "WhatsApp Template")}`
                                  : isRemoveTag
                                    ? `${tr("Quitar etiqueta", "Remover tag", "Remove tag")}: "${cfg.tag || "..."}"`
                                    : isAssignCard
                                      ? `${tr("Asignar responsable", "Atribuir responsável", "Assign owner")}: ${cfg.ownerId ? tr("Definido", "Definido", "Set") : tr("Sin asignar", "Não selecionado", "Unset")}`
                                      : isCrmUpdateField
                                        ? `${tr("Actualizar campo", "Atualizar campo", "Update field")}: ${cfg.field || "custom"}`
                                        : isCrmRoundRobin
                                          ? tr("Distribuir lead por Round-Robin", "Distribuir lead por Round Robin", "Round-robin lead assignment")
                                          : isInternalNotify
                                            ? `${tr("Notificación", "Notificação", "Notify")}: ${cfg.title || tr("Alerta", "Alerta", "Alert")}`
                                            : isHttpWebhook
                                              ? `${cfg.method || "POST"} ${cfg.url || "https://..."}`
                                              : isAiExtract
                                                ? tr(
                                                    `IA: Extraer ${(cfg.fields || []).length || 1} campo(s) al CRM`,
                                                    `IA: Extrair ${(cfg.fields || []).length || 1} campo(s) p/ CRM`,
                                                    `AI: Extract ${(cfg.fields || []).length || 1} CRM field(s)`
                                                  )
                                                : isMetaCapi
                                                  ? `Meta CAPI: ${cfg.eventName || "Lead"} (${cfg.currency || getSavedCurrency()} ${cfg.valueTemplate ?? 0})`
                                                  : isCatalogProduct
                                                    ? cfg.productId
                                                      ? tr("Enviar ficha de producto del catálogo", "Enviar ficha de produto do catálogo", "Send catalog product card")
                                                      : tr("Selecciona un producto...", "Selecione um produto...", "Select a product...")
                                                    : isQuickReply
                                                      ? cfg.quickReplyId
                                                        ? tr("Enviar respuesta rápida guardada", "Enviar resposta rápida salva", "Send saved quick reply")
                                                        : tr("Selecciona una respuesta rápida...", "Selecione uma resposta rápida...", "Select a quick reply...")
                                                      : isToggleAi
                                                        ? cfg.mode === "resume"
                                                          ? tr("Reanudar Agente IA (continúa el flujo)", "Retomar Agente IA (continua o fluxo)", "Resume AI Agent (flow continues)")
                                                          : tr("Pausar Agente IA (continúa el flujo)", "Pausar Agente IA (continua o fluxo)", "Pause AI Agent (flow continues)")
                                                        : tr("Acción configurada", "Ação configurada", "Configured action")}
      </p>

      {!isTerminal ? (
        <>
          <div className="pt-1 flex flex-col items-center">
            <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tracking-wider uppercase mb-1">
              {tr("Siguiente paso", "Próximo passo", "Next step")}
            </span>
          </div>
          <Handle
            type="source"
            position={Position.Bottom}
            id="next"
            className="!w-4 !h-4 !bg-emerald-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "next");
              }}
              title={tr("Agregar siguiente paso", "Adicionar próximo passo", "Add next step")}
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 bg-emerald-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-emerald-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      ) : (
        <div className="pt-1 text-center text-[10px] text-muted-foreground italic">
          {tr("Finaliza el flujo y transfiere el control.", "Finaliza este fluxo e transfere o controle.", "Ends flow and hands off control.")}
        </div>
      )}
    </div>
  );
});

const ConditionNodeCard = memo(function ConditionNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const cfg = (data.config as any) || {};
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const firstRule = Array.isArray(cfg.rules) && cfg.rules.length > 0 ? cfg.rules[0] : null;
  const varLabel = firstRule?.variable || cfg.variable || cfg.field || "trigger.text";
  const opLabel = firstRule?.operator || cfg.operator || "contains";
  const valLabel = firstRule?.value ?? cfg.value ?? "";

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-2 relative group transition-all border-t-4 border-t-amber-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-amber-500 ring-2 ring-amber-500/25 shadow-md"
            : "border-border hover:border-amber-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-amber-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <GitBranch className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Condición (Sí / No)", "Condição (Sim / Não)", "Condition (If / Else)"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 shrink-0">
          {tr("Decisión", "Decisão", "Branch")}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2 font-mono text-[11px]">
        {tr("Si", "Se", "If")} {varLabel} {opLabel} &quot;{valLabel}&quot;
      </p>

      <div className="pt-2 pb-1 flex justify-between items-center text-[11px] font-bold">
        <span className="text-emerald-600 pl-4">{tr("Sí", "Sim", "Yes")}</span>
        <span className="text-rose-600 pr-4">{tr("No", "Não", "No")}</span>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        id="true"
        style={{ left: "28%" }}
        className="!w-4 !h-4 !bg-emerald-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />
      {onAddNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddNext(id, "true");
          }}
          title={tr("Agregar paso para Sí", "Adicionar ação para Sim", "Add step for Yes")}
          className="absolute -bottom-8 left-[28%] -translate-x-1/2 size-5 bg-emerald-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-emerald-700 hover:scale-110 transition-all z-10"
        >
          <Plus className="size-3" />
        </button>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        id="false"
        style={{ left: "72%" }}
        className="!w-4 !h-4 !bg-rose-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />
      {onAddNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddNext(id, "false");
          }}
          title={tr("Agregar paso para No", "Adicionar ação para Não", "Add step for No")}
          className="absolute -bottom-8 left-[72%] -translate-x-1/2 size-5 bg-rose-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-rose-700 hover:scale-110 transition-all z-10"
        >
          <Plus className="size-3" />
        </button>
      )}
    </div>
  );
});

const WaitNodeCard = memo(function WaitNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const isReply = data.type === "messaging.wait_for_reply";
  const cfg = (data.config as any) || {};
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-2 relative group transition-all border-t-4 border-t-sky-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-sky-500 ring-2 ring-sky-500/25 shadow-md"
            : "border-border hover:border-sky-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-sky-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-sky-600 dark:text-sky-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isReply ? <Hourglass className="size-4 shrink-0" /> : <Clock className="size-4 shrink-0" />}
          <span className="truncate">{String(data.name || tr("Esperar", "Aguardar", "Wait"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 shrink-0">
          {tr("Espera", "Espera", "Wait")}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2">
        {isReply
          ? tr(
              `Esperar respuesta del cliente (límite: ${cfg.timeoutMinutes || 60}m)`,
              `Aguardar resposta do cliente (tempo limite: ${cfg.timeoutMinutes || 60}m)`,
              `Wait for contact reply (timeout: ${cfg.timeoutMinutes || 60}m)`
            )
          : tr(
              `Esperar ${cfg.amount || 10} ${cfg.unit || "minutes"}`,
              `Esperar ${cfg.amount || 10} ${cfg.unit || "minutes"}`,
              `Wait ${cfg.amount || 10} ${cfg.unit || "minutes"}`
            )}
      </p>

      {isReply ? (
        <>
          <div className="pt-2 pb-1 flex justify-between items-center text-[11px] font-bold">
            <span className="text-sky-600 pl-3">{tr("Respondió", "Respondeu", "Replied")}</span>
            <span className="text-amber-600 pr-2">{tr("Sin respuesta", "Tempo esgotado", "Timed out")}</span>
          </div>

          <Handle
            type="source"
            position={Position.Bottom}
            id="reply"
            style={{ left: "28%" }}
            className="!w-4 !h-4 !bg-sky-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "reply");
              }}
              title={tr("Agregar paso si respondió", "Adicionar ação se respondeu", "Add step on reply")}
              className="absolute -bottom-8 left-[28%] -translate-x-1/2 size-5 bg-sky-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-sky-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}

          <Handle
            type="source"
            position={Position.Bottom}
            id="timeout"
            style={{ left: "72%" }}
            className="!w-4 !h-4 !bg-amber-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "timeout");
              }}
              title={tr("Agregar paso por tiempo agotado", "Adicionar ação por tempo esgotado", "Add step on timeout")}
              className="absolute -bottom-8 left-[72%] -translate-x-1/2 size-5 bg-amber-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-amber-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      ) : (
        <>
          <div className="pt-1 flex flex-col items-center">
            <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 tracking-wider uppercase mb-1">
              {tr("Después de esperar", "Após espera", "After wait")}
            </span>
          </div>
          <Handle
            type="source"
            position={Position.Bottom}
            id="next"
            className="!w-4 !h-4 !bg-sky-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "next");
              }}
              title={tr("Agregar siguiente paso", "Adicionar próximo passo", "Add next step")}
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 bg-sky-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-sky-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      )}
    </div>
  );
});

const InteractiveNodeCard = memo(function InteractiveNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const options = Array.isArray(cfg.options) && cfg.options.length > 0
    ? cfg.options
    : Array.isArray(cfg.buttons) && cfg.buttons.length > 0
      ? cfg.buttons
      : [{ id: "opt_1", label: tr("Opción 1", "Opção 1", "Option 1") }, { id: "opt_2", label: tr("Opción 2", "Opção 2", "Option 2") }];
  const hasQuickReply = options.some((o: any) => !o?.type || o.type === "quick_reply");
  const updateNodeInternals = useUpdateNodeInternals();
  const portsSig = `${hasQuickReply ? "qr" : "cta"}:${options.map((item: any) => String(item.id || "")).join("|")}`;
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsSig, updateNodeInternals]);

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-80 text-xs space-y-3 relative transition-all border-t-4 border-t-indigo-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-indigo-500 ring-2 ring-indigo-500/25 shadow-md"
            : "border-border hover:border-indigo-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-indigo-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListChecks className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Menú / Botones", "Menu / Botões", "Menu / Buttons"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 shrink-0">
          {tr("Interactivo", "Interativo", "Interactive")}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2 italic">
        {cfg.bodyText || tr("Elige una de las opciones...", "Escolha uma das opções...", "Choose an option...")}
      </p>

      <div className="space-y-2 pt-1 border-t border-border/50">
        <span className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase">
          {tr("Ramas por opción", "Ramos por opção", "Option branches")} ({options.length})
        </span>
        {options.map((opt: any, idx: number) => (
          <div
            key={opt.id}
            className="flex items-center justify-between p-2 rounded-lg bg-indigo-500/5 border border-indigo-200/50 dark:border-indigo-900/50 relative"
          >
            <div className="flex items-center gap-1.5 truncate max-w-[195px]">
              <span className="size-4 rounded-full bg-indigo-500 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {idx + 1}
              </span>
              <span className="font-medium truncate">{opt.label || `${tr("Opción", "Opção", "Option")} ${idx + 1}`}</span>
            </div>
            <div className="flex items-center gap-1">
              <Handle
                type="source"
                position={Position.Right}
                id={opt.id}
                className="!w-3.5 !h-3.5 !bg-indigo-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
              />
              {onAddNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddNext(id, opt.id);
                  }}
                  className="size-5 rounded-full bg-indigo-100 hover:bg-indigo-200 dark:bg-indigo-950 dark:hover:bg-indigo-900 text-indigo-600 flex items-center justify-center transition-colors"
                  title={`${tr("Conectar rama para", "Conectar ramo para", "Connect branch for")} "${opt.label}"`}
                >
                  <Plus className="size-3" />
                </button>
              )}
            </div>
          </div>
        ))}

        {hasQuickReply ? (
          <>
            <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-500/5 border border-slate-200/50 dark:border-slate-800 text-muted-foreground">
              <span className="text-[11px]">{tr("Otra respuesta (Fallback)", "Outra resposta (Fallback)", "Other reply (Fallback)")}</span>
              <div className="flex items-center gap-1">
                <Handle
                  type="source"
                  position={Position.Right}
                  id="fallback"
                  className="!w-3.5 !h-3.5 !bg-slate-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
                />
                {onAddNext && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddNext(id, "fallback");
                    }}
                    className="size-4 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 flex items-center justify-center transition-colors"
                    title={tr("Conectar fallback", "Conectar fallback", "Connect fallback")}
                  >
                    <Plus className="size-2.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="pt-1 flex flex-col items-center">
              <span className="text-[9px] font-semibold text-amber-600 tracking-wider uppercase mb-1">
                {tr("Tiempo agotado", "Tempo esgotado", "Timeout")} ({cfg.timeoutMinutes || 60}m)
              </span>
            </div>
          </>
        ) : (
          <div className="pt-1 flex flex-col items-center">
            <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 tracking-wider uppercase mb-1">
              {tr("Siguiente paso (CTA sin espera)", "Próximo passo (CTA sem espera)", "Next step (CTA no wait)")}
            </span>
          </div>
        )}
      </div>

      {hasQuickReply ? (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="timeout"
            className="!w-4 !h-4 !bg-amber-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "timeout");
              }}
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 rounded-full bg-amber-600 text-white hover:bg-amber-700 flex items-center justify-center shadow-md transition-all z-10"
              title={tr("Conectar rama de tiempo agotado", "Conectar ramo de timeout", "Connect timeout branch")}
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      ) : (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="next"
            className="!w-4 !h-4 !bg-indigo-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "next");
              }}
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 rounded-full bg-indigo-600 text-white hover:bg-indigo-700 flex items-center justify-center shadow-md transition-all z-10"
              title={tr("Agregar siguiente paso", "Adicionar próximo passo", "Add next step")}
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      )}
    </div>
  );
});

const CollectInputNodeCard = memo(function CollectInputNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const vType = cfg.validationType || "text";
  const targetField = cfg.targetField === "custom" ? (cfg.customFieldKey || "campo_extra") : (cfg.targetField || "custom");

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-80 text-xs space-y-3 relative transition-all border-t-4 border-t-teal-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-teal-500 ring-2 ring-teal-500/25 shadow-md"
            : "border-border hover:border-teal-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-teal-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-teal-600 dark:text-teal-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FormInput className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Capturar Dato", "Capturar Dado", "Collect Input"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-200 shrink-0">
          CRM: {targetField}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2 italic">
        {cfg.promptText || tr("Por favor, ingresa tu dato...", "Por favor, digite seu dado...", "Please enter your info...")}
      </p>

      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
        <span className="font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">{tr("Validación:", "Validação:", "Validation:")}</span>
        <Badge variant="secondary" className="text-[9px] font-mono capitalize">
          {vType}
        </Badge>
      </div>

      <div className="space-y-2 pt-1 border-t border-border/50">
        <div className="flex items-center justify-between p-2 rounded-lg bg-emerald-500/5 border border-emerald-200/50 dark:border-emerald-900/50">
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5 text-emerald-600" /> {tr("Dato válido (Guardado)", "Dado válido (Salvo)", "Valid input (Saved)")}
          </span>
          <div className="flex items-center gap-1">
            <Handle
              type="source"
              position={Position.Right}
              id="valid"
              className="!w-3.5 !h-3.5 !bg-emerald-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
            />
            {onAddNext && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddNext(id, "valid");
                }}
                className="size-5 rounded-full bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center transition-colors"
                title={tr("Conectar rama de dato válido", "Conectar ramo válido", "Connect valid branch")}
              >
                <Plus className="size-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-rose-500/5 border border-rose-200/50 dark:border-rose-900/50">
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
            <X className="size-3.5 text-rose-600" /> {tr("Inválido", "Inválido", "Invalid")} ({cfg.maxRetries ?? 2}x)
          </span>
          <div className="flex items-center gap-1">
            <Handle
              type="source"
              position={Position.Right}
              id="invalid"
              className="!w-3.5 !h-3.5 !bg-rose-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
            />
            {onAddNext && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddNext(id, "invalid");
                }}
                className="size-5 rounded-full bg-rose-100 hover:bg-rose-200 dark:bg-rose-950 text-rose-600 flex items-center justify-center transition-colors"
                title={tr("Conectar rama de dato inválido", "Conectar ramo inválido", "Connect invalid branch")}
              >
                <Plus className="size-3" />
              </button>
            )}
          </div>
        </div>

        <div className="pt-1 flex flex-col items-center">
          <span className="text-[9px] font-semibold text-amber-600 tracking-wider uppercase mb-1">
            {tr("Tiempo agotado", "Tempo esgotado", "Timeout")} ({cfg.timeoutMinutes || 60}m)
          </span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        id="timeout"
        className="!w-4 !h-4 !bg-amber-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />
      {onAddNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddNext(id, "timeout");
          }}
          className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 rounded-full bg-amber-600 text-white hover:bg-amber-700 flex items-center justify-center shadow-md transition-all z-10"
          title={tr("Conectar rama de tiempo agotado", "Conectar ramo de timeout", "Connect timeout branch")}
        >
          <Plus className="size-3" />
        </button>
      )}
    </div>
  );
});

const RouterNodeCard = memo(function RouterNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const branches = Array.isArray(cfg.branches) && cfg.branches.length > 0
    ? cfg.branches
    : [{ id: "branch_1", label: tr("Ruta 1", "Rota 1", "Branch 1"), logic: "AND", rules: [{ variable: "trigger.text", operator: "contains", value: "" }] }];
  const updateNodeInternals = useUpdateNodeInternals();
  const portsSig = branches.map((item: any) => String(item.id || "")).join("|");
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsSig, updateNodeInternals]);

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-80 text-xs space-y-3 relative transition-all border-t-4 border-t-purple-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-purple-500 ring-2 ring-purple-500/25 shadow-md"
            : "border-border hover:border-purple-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-purple-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-purple-600 dark:text-purple-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <GitFork className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Router (AND / OR)", "Roteador (AND / OR)", "Router (AND / OR)"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 shrink-0">
          {tr("Router", "Roteador", "Router")}
        </Badge>
      </div>

      <p className="text-muted-foreground text-[11px]">
        {branches.length} {branches.length === 1 ? tr("ruta condicional", "ramo condicional", "branch") : tr("rutas condicionales", "ramos condicionais", "branches")} + {tr("Si no (Else)", "Senão (Else)", "Else")}
      </p>

      <div className="space-y-2 pt-1 border-t border-border/50">
        {branches.map((b: any, idx: number) => (
          <div
            key={b.id}
            className="flex items-center justify-between p-2 rounded-lg bg-purple-500/5 border border-purple-200/50 dark:border-purple-900/50 relative"
          >
            <div className="flex items-center gap-1.5 truncate max-w-[190px]">
              <span className="size-4 rounded-full bg-purple-500 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {idx + 1}
              </span>
              <span className="font-medium truncate">{b.label || `${tr("Ruta", "Rota", "Branch")} ${idx + 1}`}</span>
              <span className="text-[9px] text-muted-foreground font-mono">({b.logic || "AND"})</span>
            </div>
            <div className="flex items-center gap-1">
              <Handle
                type="source"
                position={Position.Right}
                id={b.id}
                className="!w-3.5 !h-3.5 !bg-purple-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
              />
              {onAddNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddNext(id, b.id);
                  }}
                  title={`${tr("Agregar paso a", "Adicionar passo ao", "Add step to")} ${b.label}`}
                  className="size-4 bg-purple-600 text-white rounded-full flex items-center justify-center hover:bg-purple-700 transition-all ml-1 shadow-sm"
                >
                  <Plus className="size-2.5" />
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="flex items-center justify-between p-2 rounded-lg bg-muted/40 border border-border/60 relative">
          <span className="font-semibold text-muted-foreground">{tr("Si no (Else)", "Senão (Else)", "Else")}</span>
          <div className="flex items-center gap-1">
            <Handle
              type="source"
              position={Position.Right}
              id="else"
              className="!w-3.5 !h-3.5 !bg-zinc-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
            />
            {onAddNext && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddNext(id, "else");
                }}
                title={tr("Agregar paso a Si no (Else)", "Adicionar passo ao Senão (Else)", "Add step to Else")}
                className="size-4 bg-zinc-600 text-white rounded-full flex items-center justify-center hover:bg-zinc-700 transition-all ml-1 shadow-sm"
              >
                <Plus className="size-2.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

const SplitAbNodeCard = memo(function SplitAbNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const variants = Array.isArray(cfg.variants) && cfg.variants.length > 0
    ? cfg.variants
    : [
        { id: "variant_a", label: "Variante A", weight: 50 },
        { id: "variant_b", label: "Variante B", weight: 50 },
      ];
  const updateNodeInternals = useUpdateNodeInternals();
  const portsSig = variants.map((item: any) => String(item.id || "")).join("|");
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsSig, updateNodeInternals]);

  const totalWeight = variants.reduce((sum: number, v: any) => sum + (Number(v.weight) || 0), 0);

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-3 relative transition-all border-t-4 border-t-teal-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-teal-500 ring-2 ring-teal-500/25 shadow-md"
            : "border-border hover:border-teal-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-teal-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-teal-600 dark:text-teal-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shuffle className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Test A/B (Split)", "Teste A/B (Split)", "A/B Split"))}</span>
        </div>
        <Badge
          variant="outline"
          className={`text-[9px] shrink-0 ${
            totalWeight === 100
              ? "bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-200"
              : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-300"
          }`}
        >
          {totalWeight === 100 ? "Split A/B" : `${tr("Suma", "Soma", "Sum")}: ${totalWeight}%`}
        </Badge>
      </div>

      <div className="space-y-2 pt-1 border-t border-border/50">
        {variants.map((v: any) => (
          <div
            key={v.id}
            className="flex items-center justify-between p-2 rounded-lg bg-teal-500/5 border border-teal-200/50 dark:border-teal-900/50 relative"
          >
            <span className="font-medium truncate">
              {v.label} ({v.weight}%)
            </span>
            <div className="flex items-center gap-1">
              <Handle
                type="source"
                position={Position.Right}
                id={v.id}
                className="!w-3.5 !h-3.5 !bg-teal-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
              />
              {onAddNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddNext(id, v.id);
                  }}
                  title={`${tr("Agregar paso para", "Adicionar passo para", "Add step for")} ${v.label}`}
                  className="size-4 bg-teal-600 text-white rounded-full flex items-center justify-center hover:bg-teal-700 transition-all ml-1 shadow-sm"
                >
                  <Plus className="size-2.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

const BusinessHoursNodeCard = memo(function BusinessHoursNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const isBranch = cfg.mode !== "wait_until_open";
  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, isBranch, updateNodeInternals]);

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-72 text-xs space-y-3 relative transition-all border-t-4 border-t-blue-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-blue-500 ring-2 ring-blue-500/25 shadow-md"
            : "border-border hover:border-blue-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-blue-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-blue-600 dark:text-blue-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("Horario Comercial", "Horário Comercial", "Business Hours"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 shrink-0">
          {isBranch ? tr("Bifurcar", "Ramificar", "Branch") : tr("Esperar", "Aguardar", "Wait")}
        </Badge>
      </div>

      <p className="text-muted-foreground line-clamp-2">
        {cfg.useCompanyHours !== false
          ? tr("Horario configurado de la empresa", "Horário de atendimento da empresa", "Company business hours")
          : `${cfg.startHour || "09:00"} – ${cfg.endHour || "18:00"}`}
      </p>

      {isBranch ? (
        <>
          <div className="pt-2 pb-1 flex justify-between items-center text-[11px] font-bold">
            <span className="text-emerald-600 pl-3">{tr("Abierto", "Aberto", "Open")}</span>
            <span className="text-rose-600 pr-3">{tr("Cerrado", "Fechado", "Closed")}</span>
          </div>

          <Handle
            type="source"
            position={Position.Bottom}
            id="open"
            style={{ left: "28%" }}
            className="!w-4 !h-4 !bg-emerald-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "open");
              }}
              title={tr("Agregar paso para Abierto", "Adicionar ação para Aberto", "Add step for Open")}
              className="absolute -bottom-8 left-[28%] -translate-x-1/2 size-5 bg-emerald-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-emerald-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}

          <Handle
            type="source"
            position={Position.Bottom}
            id="closed"
            style={{ left: "72%" }}
            className="!w-4 !h-4 !bg-rose-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "closed");
              }}
              title={tr("Agregar paso para Cerrado", "Adicionar ação para Fechado", "Add step for Closed")}
              className="absolute -bottom-8 left-[72%] -translate-x-1/2 size-5 bg-rose-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-rose-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      ) : (
        <>
          <div className="pt-1 flex flex-col items-center">
            <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 tracking-wider uppercase mb-1">
              {tr("Al abrir", "Após abertura", "When open")}
            </span>
          </div>
          <Handle
            type="source"
            position={Position.Bottom}
            id="next"
            className="!w-4 !h-4 !bg-blue-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
          />
          {onAddNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddNext(id, "next");
              }}
              title={tr("Agregar siguiente paso al abrir", "Adicionar próximo passo após abertura", "Add next step when open")}
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 size-5 bg-blue-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-blue-700 hover:scale-110 transition-all z-10"
            >
              <Plus className="size-3" />
            </button>
          )}
        </>
      )}
    </div>
  );
});

const AiClassifierNodeCard = memo(function AiClassifierNodeCard({ data, id, selected }: NodeProps) {
  const { tr } = useLanguage();
  const onAddNext = (data as any)?.onAddNext;
  const errors: string[] | undefined = (data as any)?.validationErrors;
  const cfg = (data.config as any) || {};
  const intents: Array<{ id: string; label: string; description?: string }> =
    Array.isArray(cfg.intents) && cfg.intents.length > 0
      ? cfg.intents
      : [{ id: "intent_1", label: tr("Interés / Compra", "Interesse / Compra", "Purchase intent") }];
  const updateNodeInternals = useUpdateNodeInternals();
  const portsSig = intents.map((item: any) => String(item.id || "")).join("|");
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsSig, updateNodeInternals]);

  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-80 text-xs space-y-3 relative transition-all border-t-4 border-t-purple-500 ${
        errors?.length
          ? "border-rose-500 ring-2 ring-rose-500/30"
          : selected
            ? "border-purple-500 ring-2 ring-purple-500/25 shadow-md"
            : "border-border hover:border-purple-400"
      }`}
    >
      <NodeStatsBadge stats={(data as any)?.stats} errors={errors} />
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-purple-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />

      <div className="flex items-center justify-between text-purple-600 dark:text-purple-400 font-semibold gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="size-4 shrink-0" />
          <span className="truncate">{String(data.name || tr("IA: Clasificar Intención", "IA: Classificar Intenção", "AI: Classify Intent"))}</span>
        </div>
        <Badge variant="outline" className="text-[9px] bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 shrink-0">
          {tr("IA Router", "IA Roteador", "AI Router")}
        </Badge>
      </div>

      <p className="text-muted-foreground text-[11px] line-clamp-2">
        {cfg.sourceText || "{{trigger.text}}"} ({tr("Confianza mín.", "Confiança mín.", "Min conf.")}: {((cfg.minConfidence ?? 0.6) * 100).toFixed(0)}%)
      </p>

      <div className="space-y-2 pt-1 border-t border-border/50">
        <span className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase">
          {tr("Intenciones", "Intenções", "Intents")} ({intents.length})
        </span>
        {intents.map((intent, idx) => (
          <div
            key={intent.id}
            className="flex items-center justify-between p-2 rounded-lg bg-purple-500/5 border border-purple-200/50 dark:border-purple-900/50 relative"
          >
            <div className="flex items-center gap-1.5 truncate max-w-[190px]">
              <span className="size-4 rounded-full bg-purple-500 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {idx + 1}
              </span>
              <span className="font-medium truncate">{intent.label || `${tr("Intención", "Intenção", "Intent")} ${idx + 1}`}</span>
            </div>
            <div className="flex items-center gap-1">
              <Handle
                type="source"
                position={Position.Right}
                id={intent.id}
                className="!w-3.5 !h-3.5 !bg-purple-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
              />
              {onAddNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddNext(id, intent.id);
                  }}
                  className="size-5 rounded-full bg-purple-100 hover:bg-purple-200 dark:bg-purple-950 dark:hover:bg-purple-900 text-purple-600 flex items-center justify-center transition-colors"
                  title={`${tr("Conectar rama para", "Conectar ramo para", "Connect branch for")} "${intent.label}"`}
                >
                  <Plus className="size-3" />
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-500/5 border border-slate-200/50 dark:border-slate-800 text-muted-foreground">
          <span className="text-[11px] font-medium">{tr("Otra intención (Fallback)", "Outra intenção (Fallback)", "Other intent (Fallback)")}</span>
          <div className="flex items-center gap-1">
            <Handle
              type="source"
              position={Position.Right}
              id="fallback"
              className="!w-3.5 !h-3.5 !bg-slate-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
            />
            {onAddNext && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddNext(id, "fallback");
                }}
                className="size-4 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 flex items-center justify-center transition-colors"
                title={tr("Conectar fallback", "Conectar fallback", "Connect fallback")}
              >
                <Plus className="size-2.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

const EndNodeCard = memo(function EndNodeCard({ selected }: NodeProps) {
  const { tr } = useLanguage();
  return (
    <div
      className={`border bg-card rounded-2xl p-4 shadow-sm w-56 text-xs space-y-2 relative text-center transition-all border-t-4 border-t-slate-500 ${
        selected ? "border-slate-500 ring-2 ring-slate-500/25 shadow-md" : "border-border hover:border-slate-400"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="input"
        className="!w-4 !h-4 !bg-slate-500 !border-2 !border-white !z-20 hover:!ring-4 hover:!ring-indigo-400/40 cursor-crosshair rounded-full shadow-sm"
      />
      <div className="flex items-center justify-center gap-2 text-slate-700 dark:text-slate-300 font-semibold">
        <CheckCircle2 className="size-4" />
        <span>{tr("Fin del Flujo", "Fim do Fluxo", "End Flow")}</span>
      </div>
      <p className="text-[10px] text-muted-foreground">
        {tr("Libera el control y finaliza la ejecución.", "Libera o controle e encerra a execução.", "Releases control and ends execution.")}
      </p>
    </div>
  );
});

export const WORKFLOW_NODE_TYPES = {
  triggerNode: TriggerNodeCard,
  actionNode: ActionNodeCard,
  conditionNode: ConditionNodeCard,
  routerNode: RouterNodeCard,
  splitNode: SplitAbNodeCard,
  businessHoursNode: BusinessHoursNodeCard,
  aiClassifierNode: AiClassifierNodeCard,
  waitNode: WaitNodeCard,
  delayNode: WaitNodeCard,
  interactiveNode: InteractiveNodeCard,
  collectNode: CollectInputNodeCard,
  endNode: EndNodeCard,
};

function estimateNodeHeight(node: Node): number {
  const measured = (node as any).measured?.height;
  if (typeof measured === "number" && measured > 60) return measured;
  const cfg = (node.data?.config as any) || {};
  if (node.type === "interactiveNode") {
    const count = Array.isArray(cfg.options) ? cfg.options.length : 2;
    return 190 + count * 44;
  }
  if (node.type === "routerNode") {
    const count = Array.isArray(cfg.branches) ? cfg.branches.length : 1;
    return 170 + count * 44;
  }
  if (node.type === "aiClassifierNode") {
    const count = Array.isArray(cfg.intents) ? cfg.intents.length : 2;
    return 190 + count * 44;
  }
  if (node.type === "collectNode") return 280;
  if (node.type === "splitNode") {
    const count = Array.isArray(cfg.variants) ? cfg.variants.length : 2;
    return 120 + count * 44;
  }
  return 165;
}

export function computeAutoLayout(nodes: Node[], edges: Edge[]): Node[] {
  if (nodes.length === 0) return nodes;

  const inDegree: Record<string, number> = {};
  const childrenMap: Record<string, string[]> = {};
  const nodeById = new Map<string, Node>(nodes.map((n) => [n.id, n]));

  nodes.forEach((n) => {
    inDegree[n.id] = 0;
    childrenMap[n.id] = [];
  });

  edges.forEach((e) => {
    if (inDegree[e.target] !== undefined) {
      inDegree[e.target] = (inDegree[e.target] || 0) + 1;
    }
    if (childrenMap[e.source]) {
      childrenMap[e.source].push(e.target);
    }
  });

  const levels: Record<string, number> = {};
  const queue: Array<{ id: string; level: number }> = [];

  nodes.forEach((n) => {
    if (n.type === "triggerNode" || (inDegree[n.id] || 0) === 0) {
      levels[n.id] = 0;
      queue.push({ id: n.id, level: 0 });
    }
  });

  if (queue.length === 0 && nodes.length > 0) {
    levels[nodes[0].id] = 0;
    queue.push({ id: nodes[0].id, level: 0 });
  }

  const visited = new Set<string>();
  while (queue.length > 0) {
    const { id, level } = queue.shift()!;
    visited.add(id);
    for (const childId of childrenMap[id] || []) {
      const nextLevel = Math.max(levels[childId] || 0, level + 1);
      levels[childId] = nextLevel;
      if (!visited.has(childId)) {
        queue.push({ id: childId, level: nextLevel });
      }
    }
  }

  nodes.forEach((n) => {
    if (levels[n.id] === undefined) levels[n.id] = 0;
  });

  const levelGroups: Record<number, string[]> = {};
  nodes.forEach((n) => {
    const lvl = levels[n.id] || 0;
    if (!levelGroups[lvl]) levelGroups[lvl] = [];
    levelGroups[lvl].push(n.id);
  });

  const sortedLevels = Object.keys(levelGroups)
    .map(Number)
    .sort((a, b) => a - b);

  const positionMap: Record<string, { x: number; y: number }> = {};
  let currentY = 60;
  const VERTICAL_GAP = 72;
  const HORIZONTAL_STEP = 360;

  for (const lvl of sortedLevels) {
    const nodeIds = levelGroups[lvl];
    const count = nodeIds.length;
    const startX = 340 - ((count - 1) * HORIZONTAL_STEP) / 2;
    let maxRowHeight = 160;

    nodeIds.forEach((id, idx) => {
      const nodeObj = nodeById.get(id);
      if (nodeObj) {
        maxRowHeight = Math.max(maxRowHeight, estimateNodeHeight(nodeObj));
      }
      positionMap[id] = {
        x: Math.round(startX + idx * HORIZONTAL_STEP),
        y: Math.round(currentY),
      };
    });

    currentY += maxRowHeight + VERTICAL_GAP;
  }

  return nodes.map((n) => ({
    ...n,
    position: positionMap[n.id] || n.position,
  }));
}
