import { lazy, memo, Suspense, useRef, useState } from "react";
import { X } from "lucide-react";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import {
  LeadDetailsPanel,
  LeadTagsInline,
  type LeadCard,
  type Member,
} from "@/components/crm/lead-drawer";

const GrupoDetailsPanel = lazy(() =>
  import("@/components/chat/grupo-details-panel").then((m) => ({ default: m.GrupoDetailsPanel })),
);
import { useLanguage } from "@/lib/i18n/context";
import type { StageWithTipo } from "@/components/conversas/chat-ui-helpers";

export interface ChatDetailsSidebarProps {
  showDetails: boolean;
  setShowDetails: (v: boolean) => void;
  active: string | null;
  setActive: (v: string | null) => void;
  activeIsGrupo: boolean;
  activeGroup?: { nome: string | null } | null;
  activeConvNome?: string | null;
  activeCard?: LeadCard | null;
  companyId?: string;
  stages: StageWithTipo[];
  members: Member[];
  operationalMode: boolean;
  onRefreshGroups: () => void;
  onLeftGroup: (leftJid: string) => void;
  onOpenPrivate: (numero: string, nome: string | null) => void;
  onRefreshLeadData: (cid: string) => void;
}

export const ChatDetailsSidebar = memo(function ChatDetailsSidebar({
  showDetails,
  setShowDetails,
  active,
  setActive,
  activeIsGrupo,
  activeGroup,
  activeConvNome,
  activeCard,
  companyId,
  stages,
  members,
  operationalMode,
  onRefreshGroups,
  onLeftGroup,
  onOpenPrivate,
  onRefreshLeadData,
}: ChatDetailsSidebarProps) {
  const { t, tr } = useLanguage();
  // Gesto mobile de arrastar para baixo isolado aqui (evita 60 re-renders/s na página ConversasPage)
  const [sheetDrag, setSheetDrag] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const sheetDragRef = useRef(0);

  const onSheetPointerDown = (e: React.PointerEvent) => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) return;
    dragStartY.current = e.clientY;
    sheetDragRef.current = 0;
    setSheetDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onSheetPointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const next = Math.max(0, e.clientY - dragStartY.current);
    sheetDragRef.current = next;
    setSheetDrag(next);
  };
  const onSheetPointerUp = () => {
    if (dragStartY.current === null) return;
    dragStartY.current = null;
    const dragged = sheetDragRef.current;
    sheetDragRef.current = 0;
    setSheetDragging(false);
    setSheetDrag(0);
    if (dragged > 110) setShowDetails(false);
  };

  if (!showDetails || !active) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Fechar detalhes"
        onClick={() => setShowDetails(false)}
        className="cc-details-backdrop fixed inset-0 z-40 bg-black/30 lg:hidden animate-sheet-fade"
      />
      <aside
        style={{
          transform: sheetDrag ? `translateY(${sheetDrag}px)` : undefined,
          transition: sheetDragging ? "none" : "transform .22s ease",
        }}
        className="cc-details animate-sheet-up fixed inset-x-0 bottom-0 z-50 h-[78dvh] rounded-t-2xl shadow-lg flex flex-col bg-card lg:inbox-panel lg:static lg:z-auto lg:h-auto lg:w-full lg:shadow-none overflow-hidden min-w-0 lg:!transform-none"
      >
        <div
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerUp}
          onPointerCancel={onSheetPointerUp}
          className="lg:hidden pt-3 pb-2 grid place-items-center touch-none cursor-grab active:cursor-grabbing"
        >
          <span className="h-1.5 w-12 rounded-full bg-[color:var(--hairline-strong)]" />
        </div>
        <header className="flex items-center justify-between px-5 py-3 lg:py-4 border-b border-[color:var(--hairline)]">
          <h3
            onPointerDown={onSheetPointerDown}
            onPointerMove={onSheetPointerMove}
            onPointerUp={onSheetPointerUp}
            onPointerCancel={onSheetPointerUp}
            className="flex-1 py-2 text-base font-bold text-foreground touch-none lg:touch-auto"
          >
            {activeIsGrupo
              ? tr("Detalles del grupo", "Detalhes do grupo", "Group details")
              : t("chat.lead_details", undefined, tr("Detalles del lead", "Detalhes do lead", "Lead details"))}
          </h3>
          <button
            type="button"
            onClick={() => setShowDetails(false)}
            aria-label={t("common.close")}
            className="size-9 grid place-items-center rounded-full text-muted-foreground hover:bg-[color:var(--panel-2)]"
          >
            <X className="size-4" />
          </button>
        </header>

        {active && activeIsGrupo ? (
          <Suspense fallback={null}>
            <GrupoDetailsPanel
              jid={active}
              companyId={companyId ?? undefined}
              nomeFallback={activeGroup?.nome ?? activeConvNome ?? activeCard?.nome ?? null}
              onGroupUpdated={onRefreshGroups}
              onLeftGroup={onLeftGroup}
              onOpenPrivate={onOpenPrivate}
            />
          </Suspense>
        ) : !active || !activeCard ? (
          <p className="text-xs text-muted-foreground text-center mt-6 px-4">
            {active ? "Sem card CRM para este contato." : "Selecione uma conversa para ver os detalhes."}
          </p>
        ) : (
          <div className="cc-lead-scroll flex-1 overflow-y-auto overflow-x-hidden min-w-0">
            <div className="cc-profile cc-avatar">
              <AvatarViewer
                name={activeCard.nome || activeCard.numero}
                size={52}
                src={activeCard.foto_url ?? undefined}
              />
              <div className="min-w-0">
                <h4>{activeCard.nome || activeCard.numero}</h4>
                <div className="cc-number">{activeCard.numero}</div>
              </div>
              <div className="cc-tags">
                <LeadTagsInline
                  cardId={activeCard.id}
                  tags={activeCard.tags ?? []}
                  onChanged={() => {
                    if (companyId) onRefreshLeadData(companyId);
                  }}
                />
              </div>
            </div>
            {companyId && (
              <div className="min-w-0 [&_*]:min-w-0">
                <LeadDetailsPanel
                  card={activeCard}
                  stages={stages}
                  members={members}
                  companyId={companyId}
                  onChanged={() => {
                    if (companyId) onRefreshLeadData(companyId);
                  }}
                  onDeleted={() => {
                    setActive(null);
                    if (companyId) onRefreshLeadData(companyId);
                  }}
                  hideConversation
                  operationalMode={operationalMode}
                />
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
});
