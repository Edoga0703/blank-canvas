import { lazy, memo, Suspense, useCallback, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useDroppable, useDraggable } from "@dnd-kit/core";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import {
  Plus, MoreHorizontal, Sparkles, Pencil, Trash2, Zap, Clock, Lock,
  ArrowRightLeft, Bot, Eye, EyeOff, Forward, Coins, Pause,
  RefreshCw, User as UserIcon, Star, Target, CalendarPlus,
} from "lucide-react";
import { type LeadCard, type Member } from "@/components/crm/lead-drawer";
import { type KanbanStage } from "@/components/crm/crm-kanban-types";
import { CANAL_LABEL, CANAL_COLOR, type CanalEntrada } from "@/lib/tracking-utils";
import { resolveStageAiMeta } from "@/lib/crm-stage-meta";
import { useLanguage } from "@/lib/i18n/context";

const QuickScheduleDialog = lazy(() =>
  import("@/components/agenda/quick-schedule-dialog").then((m) => ({ default: m.QuickScheduleDialog })),
);
const EncaminharDialog = lazy(() =>
  import("@/components/chat/encaminhar-dialog").then((m) => ({ default: m.EncaminharDialog })),
);

export function Column({ stage, count, total, onToggleValor, children, onEdit, onDelete, onAutomacao, onSetTipo, onLimpar, onRetorno, allowAutomacao, onAdd, isDefault, isEmpty, onOpenCopilot, onReanalisar }:
  { stage: KanbanStage; count: number; total?: number; onToggleValor?: (v: boolean) => void; children: React.ReactNode; onEdit: () => void; onDelete: () => void; onAutomacao: () => void; onSetTipo: (t: "normal" | "ganho" | "perda" | "formulario" | "sem-formulario") => void; onLimpar?: () => void; onRetorno?: () => void; allowAutomacao: boolean; onAdd: () => void; isDefault?: boolean; isEmpty: boolean; onOpenCopilot?: () => void; onReanalisar?: () => void }) {
  const { setNodeRef: setColRef, isOver } = useDroppable({ id: `col:${stage.id}` });
  const { attributes, listeners, setNodeRef: setHandleRef } = useDraggable({ id: `stage:${stage.id}` });
  const { t, tr, translateDefaultStageName, formatCurrency } = useLanguage();
  const tipo = (stage as any).tipo ?? "normal";
  const entradaForm = !!(stage as any).entrada_formulario;
  const mostrarValor = (stage as any).mostrar_valor !== false;
  const stageMeta = resolveStageAiMeta(stage as any);
  const isAiLocked = stageMeta.bloqueada_para_ia;
  const hasAiCriteria = Boolean(stageMeta.criterio_ia);

  return (
    <div ref={setColRef} id={`kcol-${stage.id}`}
      className={`flex flex-col rounded-lg border bg-card h-full min-h-0 transition-colors snap-start shrink-0 w-[85vw] max-w-[320px] sm:w-[300px] ${
        isOver ? "border-[var(--brand)]/60 ring-2 ring-[var(--brand)]/20" : "border-[color:var(--hairline)]"
      }`}>
      <div ref={setHandleRef} {...attributes} {...listeners} data-kanban-header
        className="px-3.5 pt-3 pb-2.5 cursor-grab">
        <div className="flex items-center gap-2">
        <span className="size-2.5 rounded-full shrink-0" style={{ background: stage.cor }} />
        <b className="font-display text-[13.5px] truncate flex-1">{translateDefaultStageName(stage.nome)}</b>
        <span className="text-[11px] font-semibold text-muted-foreground bg-[color:var(--panel-2)] px-2 py-0.5 rounded-md min-w-[22px] text-center leading-5">{count}</span>
        {isDefault && <span className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground bg-[color:var(--panel-2)] px-1.5 py-0.5 rounded">{t("common.default", undefined, "Padrão")}</span>}
        {tipo === "ganho" && <span className="text-[9px] font-bold uppercase tracking-wide text-[#22B85F] bg-[#22B85F]/12 px-1.5 py-0.5 rounded">{t("crm.stage_won", undefined, "Ganho")}</span>}
        {tipo === "perda" && <span className="text-[9px] font-bold uppercase tracking-wide text-[#FF5A5A] bg-[#FF5A5A]/12 px-1.5 py-0.5 rounded">{t("crm.stage_lost", undefined, "Perda")}</span>}
        {entradaForm && <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--brand)] bg-[var(--brand)]/12 px-1.5 py-0.5 rounded">{t("crm.form", undefined, "Formulário")}</span>}
        {hasAiCriteria && (
          <span className="text-[9px] font-bold uppercase tracking-wide text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-help" title={stageMeta.criterio_ia}>
            <Sparkles className="size-2.5 text-primary" />IA
          </span>
        )}
        {isAiLocked && <span className="text-[9px] font-bold uppercase tracking-wide text-amber-700 bg-amber-500/10 border border-amber-200/60 px-1.5 py-0.5 rounded flex items-center gap-0.5" title={t("crm.stage_locked_alert", undefined, "Esta etapa está protegida contra movimentos automáticos de IA.")}><Lock className="size-2.5" />{t("crm.stage_locked_badge", undefined, "Bloqueada")}</span>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="text-muted-foreground hover:text-foreground p-1 rounded-md" onPointerDown={(e) => e.stopPropagation()}>
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {allowAutomacao && <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onEdit, 0); }}><Pencil className="size-3.5 mr-2" />{t("crm.rename_color", undefined, "Renombrar / Color")}</DropdownMenuItem>}
            {allowAutomacao && <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onAutomacao, 0); }}><Zap className="size-3.5 mr-2" />{t("crm.automation", undefined, "Automatización")}</DropdownMenuItem>}
            {allowAutomacao && onReanalisar && (
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onReanalisar, 0); }}>
                <Sparkles className="size-3.5 mr-2 text-primary" />
                {t("crm.reanalyze_column", undefined, "Re-analizar columna")} ({count})
              </DropdownMenuItem>
            )}
            {allowAutomacao && onOpenCopilot && (
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onOpenCopilot, 0); }}>
                <Sparkles className="size-3.5 mr-2 text-blue-600" />
                {t("crm.train_stage_copilot", undefined, "Entrenar etapa con IA")}
              </DropdownMenuItem>
            )}
            {onToggleValor && (
              <DropdownMenuItem onClick={() => onToggleValor(!mostrarValor)}>
                <Coins className="size-3.5 mr-2" />{mostrarValor ? t("crm.hide_total_value", undefined, "Ocultar valor total") : t("crm.show_total_value", undefined, "Mostrar valor total")}
              </DropdownMenuItem>
            )}
            {allowAutomacao && tipo !== "ganho" && <DropdownMenuItem onClick={() => onSetTipo("ganho")}>🏆 {t("crm.mark_as_won", undefined, "Marcar como Ganado")}</DropdownMenuItem>}
            {allowAutomacao && tipo === "perda" && onRetorno && (
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onRetorno, 0); }}>
                <RefreshCw className="size-3.5 mr-2" />{tr("Ruta de retorno", "Rota de retorno", "Return route")}
              </DropdownMenuItem>
            )}
            {allowAutomacao && tipo === "perda" && onLimpar && (
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTimeout(onLimpar, 0); }}>
                <Trash2 className="size-3.5 mr-2" />{tr("Limpiar columna", "Limpar coluna", "Clear column")}
              </DropdownMenuItem>
            )}
            {allowAutomacao && tipo !== "perda" && <DropdownMenuItem onClick={() => onSetTipo("perda")}>❌ {t("crm.mark_as_lost", undefined, "Marcar como Pérdida")}</DropdownMenuItem>}
            {allowAutomacao && tipo === "normal" && !entradaForm && <DropdownMenuItem onClick={() => onSetTipo("formulario")}>📝 {t("crm.mark_as_form", undefined, "Marcar como Formulario")}</DropdownMenuItem>}
            {allowAutomacao && entradaForm && <DropdownMenuItem onClick={() => onSetTipo("sem-formulario")}>📝 {t("crm.remove_form_mark", undefined, "Quitar marca de Formulario")}</DropdownMenuItem>}
            {allowAutomacao && tipo !== "normal" && <DropdownMenuItem onClick={() => onSetTipo("normal")}>↺ {t("crm.back_to_normal", undefined, "Volver a Normal")}</DropdownMenuItem>}
            {allowAutomacao && <DropdownMenuItem onClick={onDelete} className="text-destructive"><Trash2 className="size-3.5 mr-2" />{t("crm.delete_stage", undefined, "Eliminar etapa")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
        {mostrarValor && (total ?? 0) > 0 && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#22B85F]/12 px-2.5 py-1.5">
            <Coins className="size-3.5 text-[#159A4C] shrink-0" />
            <span className="font-display text-[15px] font-extrabold leading-none tabular-nums text-[#159A4C]">
              {formatCurrency(total ?? 0)}
            </span>
          </div>
        )}
      </div>

      <div data-kanban-list className="flex-1 px-3 pb-2 space-y-2 overflow-y-auto overscroll-contain">
        {children}
        {isEmpty && (
          <div className="flex flex-col items-center justify-center gap-2 mt-4 rounded-xl border border-dashed border-[color:var(--hairline)] py-6 px-3 text-center select-none">
            <span className="grid place-items-center size-10 rounded-full bg-[color:var(--panel-2)] text-muted-foreground">
              <UserIcon className="size-5" />
            </span>
            <span className="text-[12px] text-muted-foreground">{t("crm.no_contacts", undefined, "Sin contactos")}</span>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onAdd}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={tr(`Agregar lead en la etapa ${translateDefaultStageName(stage.nome)}`, `Adicionar lead na etapa ${translateDefaultStageName(stage.nome)}`, `Add lead in stage ${translateDefaultStageName(stage.nome)}`)}
        className="flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground hover:text-[var(--brand)] hover:bg-[var(--brand-soft)]/40 border-t border-[color:var(--hairline)] py-2.5 rounded-b-lg transition-colors">
        <Plus className="size-3.5" /> {t("crm.new_opportunity", undefined, tr("Nueva oportunidad", "Nova oportunidade", "New opportunity"))}
      </button>

    </div>
  );
}


export const KCard = memo(function KCard({
  card,
  isPaused,
  owner,
  onSelect,
  onMove,
  slaHoras,
}: {
  card: LeadCard;
  isPaused: boolean;
  owner?: Member;
  onSelect: (c: LeadCard) => void;
  onMove?: (c: LeadCard) => void;
  slaHoras?: number | null;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id });
  const iaActive = !isPaused;
  const handleMoveClick = useCallback(() => onMove?.(card), [onMove, card]);

  return (
    <div ref={setNodeRef} {...attributes} {...listeners} data-kanban-card
      onClick={() => { if (!isDragging) onSelect(card); }}
      className={cn("cursor-grab", isDragging && "opacity-40")}
      style={{
        touchAction: "manipulation",
        WebkitUserSelect: "none",
        userSelect: "none",
        WebkitTouchCallout: "none",
      }}>
      <CardBody card={card} isPaused={isPaused} owner={owner} onMove={onMove ? handleMoveClick : undefined} iaActive={iaActive} slaHoras={slaHoras} />

    </div>
  );
});


export const CardBody = memo(function CardBody({
  card,
  isPaused,
  owner,
  dragging,
  onMove,
  iaActive,
  slaHoras,
}: {
  card: LeadCard;
  isPaused: boolean;
  owner?: Member;
  dragging?: boolean;
  onMove?: () => void;
  iaActive?: boolean;
  slaHoras?: number | null;
}) {
  const { t, tr, formatCurrency, formatDate, formatTime } = useLanguage();
  const time = new Date(card.ultima_em);
  const navigate = useNavigate();
  const iaOn = !isPaused;
  const canal = (card as any).canal_entrada as CanalEntrada | undefined;
  const canalNome = ((card as any).canal_custom as string | null) || (canal ? CANAL_LABEL[canal] : "");
  const temValor = card.valor != null && Number(card.valor) > 0;
  const [agendarOpen, setAgendarOpen] = useState(false);
  const [encaminharOpen, setEncaminharOpen] = useState(false);

  const slaAtraso = (() => {
    if (!slaHoras || slaHoras <= 0) return null;
    const base = (card as any).entrou_stage_em || card.ultima_em;
    if (!base) return null;
    const horas = (Date.now() - new Date(base).getTime()) / 3600000;
    if (horas <= slaHoras) return null;
    const atraso = horas - slaHoras;
    return atraso >= 24 ? `${Math.floor(atraso / 24)}d atrasado` : `${Math.max(1, Math.floor(atraso))}h atrasado`;
  })();


  return (
    <div className={`group relative overflow-hidden rounded-lg border bg-card pl-4 pr-2.5 py-2.5 transition-all ${
      dragging ? "shadow-2xl ring-2 ring-[var(--brand)]/40 rotate-1 border-[var(--brand)]/40" : "border-[var(--border)] shadow-sm hover:shadow-md hover:border-[var(--brand)]/30"
    }`}>
      {/* barra lateral de destaque */}
      <span
        className="absolute left-0 top-0 bottom-0 w-[5px]"
        style={{ background: canal && CANAL_COLOR[canal] ? CANAL_COLOR[canal] : "var(--brand)" }}
      />



      {/* topo: avatar + nome + telefone + ações */}
      <div className="flex items-center gap-2.5">
        <InitialsAvatar name={card.nome || card.numero} src={card.foto_url} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[13px] font-semibold leading-tight truncate tracking-tight">
              {card.nome || card.numero}
            </span>
            {(card as any).tipo_contato === "cliente" && (
              <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" aria-label="Cliente" />
            )}
          </div>
          <div className="text-[11px] text-muted-foreground tabular-nums truncate leading-tight">
            {String(card.numero || "").startsWith("manual:")
              ? tr("Sin teléfono", "Sem telefone", "No phone")
              : card.numero}
          </div>
        </div>
        {temValor && (
          <span className="shrink-0 font-display font-bold text-[13px] text-[var(--brand-text)] tabular-nums leading-tight">
            {formatCurrency(Number(card.valor))}
          </span>
        )}
      </div>

      {/* Banner de sugestão da IA */}
      {(() => {
        const diag = (card as any).diag_sugerida_id
          ? { etapa_sugerida_id: (card as any).diag_sugerida_id, etapa_sugerida_nome: (card as any).diag_sugerida_nome }
          : (card as any).campos_extras?.ultimo_diagnostico_ia;
        if (diag?.etapa_sugerida_id && diag.etapa_sugerida_id !== card.stage_id) {
          return (
            <div className="mt-1.5 mb-1 flex items-center gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/25 px-2 py-1 text-[11px] text-amber-800 dark:text-amber-300">
              <Sparkles className="size-3 shrink-0 text-amber-600 animate-pulse" />
              <span className="truncate">
                <span className="font-semibold">{t("crm.ai_suggests", undefined, "IA sugiere")}:</span> {diag.etapa_sugerida_nome}
              </span>
            </div>
          );
        }
        return null;
      })()}

      {/* Próxima ação comercial sugerida */}
      {card.proxima_acao && (
        <div className="mt-1.5 mb-1 flex items-center gap-1.5 rounded bg-muted/60 px-2 py-1 text-[11px] text-muted-foreground border border-border/40" title={card.proxima_acao}>
          <Target className="size-3 shrink-0 text-emerald-600" />
          <span className="truncate">{card.proxima_acao}</span>
        </div>
      )}

      {/* etiquetas + ações rápidas */}
      {(card.tags?.length > 0 || iaOn || canal || slaAtraso || !dragging) && (
        <div className="flex items-center justify-between gap-2 mt-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {slaAtraso && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 px-2 py-0.5 text-[10.5px] font-bold leading-none shrink-0">
                <Clock className="size-3" /> {slaAtraso}
              </span>
            )}
            {iaOn && (
              <span className="text-[10.5px] font-semibold text-[var(--brand-text)] bg-[var(--brand)]/10 px-2 py-0.5 rounded-full inline-flex items-center gap-1 leading-none">
                <Sparkles className="size-3 shrink-0" /> IA
              </span>
            )}
            {canal && CANAL_LABEL[canal] && (
              <span
                title={canalNome}
                className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center leading-none max-w-[120px]"
                style={{ color: CANAL_COLOR[canal], backgroundColor: `${CANAL_COLOR[canal]}1A` }}
              >
                <span className="truncate">{canalNome}</span>
              </span>
            )}
            {card.tags?.map((t) => (
              <span key={t} className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground leading-none max-w-[120px] truncate">{t}</span>
            ))}
          </div>
          {!dragging && (
            <div className="shrink-0 flex items-center gap-0.5 opacity-50 group-hover:opacity-100 transition-opacity">
              {onMove && (
                <button
                  type="button"
                  title={tr("Mover a otra etapa", "Mover para outra etapa", "Move to another stage")}
                  aria-label={tr("Mover a otra etapa", "Mover para outra etapa", "Move to another stage")}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); onMove(); }}
                  className="lg:hidden grid place-items-center size-7 rounded-full text-muted-foreground hover:text-[var(--brand-text)] hover:bg-[var(--brand)]/12 transition-colors"
                >
                  <ArrowRightLeft className="size-4" />
                </button>
              )}
              {card.numero && (
                <button
                  type="button"
                  title={tr("Abrir conversación", "Abrir conversa no WhatsApp", "Open conversation")}
                  aria-label={tr("Abrir conversación", "Abrir conversa", "Open conversation")}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate({ to: "/app/conversas", search: { n: card.numero } });
                  }}
                  className="grid place-items-center size-7 rounded-full text-[#25D366] hover:bg-[#25D366]/12 transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden>
                    <path d="M12.04 2c-5.5 0-9.96 4.46-9.96 9.96 0 1.76.46 3.48 1.34 5L2 22l5.2-1.36a9.9 9.9 0 0 0 4.84 1.24h.01c5.5 0 9.96-4.46 9.96-9.96 0-2.66-1.04-5.16-2.92-7.04A9.88 9.88 0 0 0 12.04 2Zm0 1.84c2.17 0 4.2.84 5.74 2.38a8.06 8.06 0 0 1 2.38 5.74c0 4.48-3.64 8.12-8.12 8.12a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.08.8.82-3-.19-.31a8.05 8.05 0 0 1-1.24-4.3c0-4.48 3.64-8.12 8.12-8.12Zm-3.2 4.2c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.68 2.68 4.16 3.64 2.06.8 2.48.64 2.92.6.44-.04 1.44-.58 1.64-1.16.2-.58.2-1.06.14-1.16-.06-.1-.22-.16-.46-.28-.24-.12-1.44-.72-1.66-.8-.22-.08-.38-.12-.54.12-.16.24-.62.8-.76.96-.14.16-.28.18-.52.06-.24-.12-1.02-.38-1.94-1.2-.72-.64-1.2-1.42-1.34-1.66-.14-.24-.02-.36.1-.48.11-.11.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.32-.76-1.8-.2-.46-.4-.4-.54-.4h-.52Z" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                title="Agendar"
                aria-label="Agendar"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); setAgendarOpen(true); }}
                className="grid place-items-center size-7 rounded-full text-[var(--brand-text)] hover:bg-[var(--brand)]/12 transition-colors"
              >
                <CalendarPlus className="size-4" />
              </button>
              <button
                type="button"
                title={tr("Transferir atención", "Encaminhar atendimento", "Transfer conversation")}
                aria-label={tr("Transferir atención", "Encaminhar atendimento", "Transfer conversation")}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); setEncaminharOpen(true); }}
                className="grid place-items-center size-7 rounded-full text-[var(--brand-text)] hover:bg-[var(--brand)]/12 transition-colors"
              >
                <Forward className="size-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* última mensagem (entrada ou saída) */}
      {card.ultima_mensagem && (
        <p className="text-muted-foreground text-[12px] mt-2 line-clamp-1 leading-snug border-l-2 border-[var(--border)] pl-2">
          {(card as any).ultima_direcao === "saida" && (
            <span className="font-medium text-foreground/70">{tr("Tú: ", "Você: ", "You: ")}</span>
          )}
          {card.ultima_mensagem}
        </p>
      )}

      {/* rodapé: valor | responsável + data */}
      <div className="flex items-center gap-2 mt-2.5 pt-2 border-t border-[var(--border)]">
        <InitialsAvatar name={iaOn ? "Agente IA" : (owner?.nome || "Humano")} size={20} />
        <span className="text-[11.5px] font-medium truncate min-w-0 flex-1 leading-tight">
          {iaOn ? "Agente IA" : (owner?.nome || "Humano")}
        </span>
        <span className="text-[10.5px] text-muted-foreground tabular-nums truncate leading-tight shrink-0">
          {formatDate(time, { day: "2-digit", month: "short" })} • {formatTime(time, { hour: "2-digit", minute: "2-digit" })}
        </span>
        {iaActive && <Bot className="size-3.5 text-[var(--brand)] shrink-0" />}
      </div>

      <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        {agendarOpen && (
          <Suspense fallback={null}>
            <QuickScheduleDialog
              open={agendarOpen}
              onOpenChange={setAgendarOpen}
              target={{ numero: card.numero, nome: card.nome, cardId: card.id }}
            />
          </Suspense>
        )}

        {encaminharOpen && (
          <Suspense fallback={null}>
            <EncaminharDialog
              open={encaminharOpen}
              onOpenChange={setEncaminharOpen}
              numero={card.numero}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
});




