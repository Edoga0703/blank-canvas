import { useEffect, useRef, useState } from "react";
import { Gauge, Hand, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { LeadDrawer, type LeadCard, type Member } from "@/components/crm/lead-drawer";
import {
  ContactPickerDialog,
  NewConversationDialog,
} from "@/components/conversas/chat-dialogs";
import { useLanguage } from "@/lib/i18n/context";
import type { AtendimentoSituacao } from "@/lib/atendimento-relatorios.functions";
import type { StageWithTipo } from "@/components/conversas/chat-ui-helpers";

export interface RelatorioState {
  solicitacao: string;
  resolucao: string;
  situacao: AtendimentoSituacao;
  pendenteCom: string;
  aiSugerido: boolean;
}

const EMPTY_RELATORIO: RelatorioState = {
  solicitacao: "",
  resolucao: "",
  situacao: "pendente",
  pendenteCom: "",
  aiSugerido: false,
};

export interface ConversasDialogsProps {
  companyId?: string;
  active: string | null;
  activeCard?: LeadCard | null;
  drawerCard: LeadCard | null;
  setDrawerCard: (c: LeadCard | null) => void;
  stages: StageWithTipo[];
  members: Member[];
  operationalMode: boolean;
  onRefreshLeadData: (cid: string) => void;
  newConvOpen: boolean;
  setNewConvOpen: (v: boolean) => void;
  contactPickerOpen: boolean;
  setContactPickerOpen: (v: boolean) => void;
  onStartConversation: (numero: string, nome?: string | null) => void;
  finalizarDialogOpen: boolean;
  setFinalizarDialogOpen: (v: boolean) => void;
  onSuggestRelatorio: (numero: string) => Promise<Partial<RelatorioState>>;
  onFinalizar: (keepOwner: boolean, relatorio?: RelatorioState) => Promise<boolean | void>;
  resumoOpen: boolean;
  setResumoOpen: (v: boolean) => void;
  resumoLoading: boolean;
  resumoTexto: string;
  sentOpen: boolean;
  setSentOpen: (v: boolean) => void;
  sentLoading: boolean;
  sentRes: any;
  takeConfirmOpen: boolean;
  setTakeConfirmOpen: (v: boolean) => void;
  takingChat: boolean;
  setTakingChat: (v: boolean) => void;
  onConfirmTakeChat: (reason?: string) => Promise<void>;
}

export function ConversasDialogs({
  companyId,
  active,
  activeCard,
  drawerCard,
  setDrawerCard,
  stages,
  members,
  operationalMode,
  onRefreshLeadData,
  newConvOpen,
  setNewConvOpen,
  contactPickerOpen,
  setContactPickerOpen,
  onStartConversation,
  finalizarDialogOpen,
  setFinalizarDialogOpen,
  onSuggestRelatorio,
  onFinalizar,
  resumoOpen,
  setResumoOpen,
  resumoLoading,
  resumoTexto,
  sentOpen,
  setSentOpen,
  sentLoading,
  sentRes,
  takeConfirmOpen,
  setTakeConfirmOpen,
  takingChat,
  setTakingChat,
  onConfirmTakeChat,
}: ConversasDialogsProps) {
  const { t, tr } = useLanguage();
  // Estados de formulario aislados aqui para no re-renderizar ConversasPage al escribir
  const [relatorio, setRelatorio] = useState<RelatorioState>(EMPTY_RELATORIO);
  const [relatorioLoading, setRelatorioLoading] = useState(false);
  const [takeConfirmReason, setTakeConfirmReason] = useState("");
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    if (takeConfirmOpen) setTakeConfirmReason("");
  }, [takeConfirmOpen]);

  useEffect(() => {
    // Limpa o registro ao fechar com X ou trocar de chat (mantém o texto se a validação falhar com o modal aberto)
    if (!finalizarDialogOpen) {
      setRelatorio(EMPTY_RELATORIO);
    }
  }, [finalizarDialogOpen]);

  useEffect(() => {
    setRelatorio(EMPTY_RELATORIO);
  }, [active]);

  const handleFinalizarClick = async (keepOwner: boolean) => {
    setRelatorioLoading(true);
    try {
      const ok = await onFinalizar(keepOwner, operationalMode ? relatorio : undefined);
      if (ok !== false && operationalMode) {
        setRelatorio(EMPTY_RELATORIO);
      }
    } finally {
      setRelatorioLoading(false);
    }
  };

  return (
    <>

      {companyId && (
        <LeadDrawer
          card={drawerCard}
          stages={stages}
          members={members}
          companyId={companyId}
          operationalMode={operationalMode}
          onClose={() => setDrawerCard(null)}
          onChanged={() => {
            if (companyId) onRefreshLeadData(companyId);
          }}
        />
      )}

      <NewConversationDialog
        open={newConvOpen}
        onOpenChange={setNewConvOpen}
        onStart={(numero, nome) => {
          setNewConvOpen(false);
          onStartConversation(numero, nome);
        }}
      />

      <ContactPickerDialog
        open={contactPickerOpen}
        onOpenChange={setContactPickerOpen}
        companyId={companyId}
        onPick={(numero, nome) => {
          setContactPickerOpen(false);
          onStartConversation(numero, nome);
        }}
      />

      <Dialog open={finalizarDialogOpen} onOpenChange={setFinalizarDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("chat.finishModalTitle", "Finalizar Atención")}</DialogTitle>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              {operationalMode
                ? t("chat.finishOperationalDesc", "Revisa el registro de esta atención antes de finalizar.")
                : t(
                    "chat.finishStandardDesc",
                    "¿Cómo deseas finalizar esta atención? Elige si quieres seguir siendo el responsable de este lead para próximos contactos.",
                  )}
            </p>
            {operationalMode && (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t("chat.dailyReportTitle", "Registro diario")}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={relatorioLoading}
                    onClick={async () => {
                      if (!active) return;
                      const targetNumero = active;
                      setRelatorioLoading(true);
                      try {
                        const s = await onSuggestRelatorio(targetNumero);
                        if (activeRef.current !== targetNumero) return;
                        setRelatorio((r) => ({ ...r, ...s, aiSugerido: true }));
                      } catch (e: any) {
                        if (activeRef.current !== targetNumero) return;
                        toast.error(e?.message ?? t("chat.aiAnalyzeError", "No se pudo analizar."));
                      } finally {
                        setRelatorioLoading(false);
                      }
                    }}
                  >
                    <Sparkles className="mr-1.5 size-3.5" />
                    {t("chat.suggestWithAi", "Sugerir con IA")}
                  </Button>
                </div>
                <div>
                  <label className="text-xs font-medium">{t("chat.reportClientRequest", "Solicitud del cliente")}</label>
                  <textarea
                    className="mt-1 min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm"
                    value={relatorio.solicitacao}
                    onChange={(e) => setRelatorio({ ...relatorio, solicitacao: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">{t("chat.reportResolution", "Solución o seguimiento")}</label>
                  <textarea
                    className="mt-1 min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm"
                    value={relatorio.resolucao}
                    onChange={(e) => setRelatorio({ ...relatorio, resolucao: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    value={relatorio.situacao}
                    onChange={(e) => setRelatorio({ ...relatorio, situacao: e.target.value as AtendimentoSituacao })}
                  >
                    <option value="resolvido">{t("chat.reportResolved", "Resuelto")}</option>
                    <option value="pendente">{t("chat.reportPending", "Pendiente")}</option>
                  </select>
                  {relatorio.situacao === "pendente" && (
                    <select
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={relatorio.pendenteCom}
                      onChange={(e) => setRelatorio({ ...relatorio, pendenteCom: e.target.value })}
                    >
                      <option value="">{t("chat.reportCurrentOwner", "Responsable actual")}</option>
                      {members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.nome || m.email || t("common.user", "Usuario")}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3">
              <Button
                variant="outline"
                className="justify-start h-auto py-3 px-4 border-emerald-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200"
                disabled={relatorioLoading}
                onClick={() => void handleFinalizarClick(true)}
              >
                <div className="text-left">
                  <div className="font-semibold text-sm">
                    {t("chat.finishKeepOwnerTitle", "Finalizar y mantener como responsable")}
                  </div>
                  <div className="text-[11px] opacity-80">
                    {t("chat.finishKeepOwnerDesc", "El próximo contacto de este lead llegará directo a ti.")}
                  </div>
                </div>
              </Button>
              <Button
                variant="outline"
                className="justify-start h-auto py-3 px-4 border-blue-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                disabled={relatorioLoading}
                onClick={() => void handleFinalizarClick(false)}
              >
                <div className="text-left">
                  <div className="font-semibold text-sm">
                    {t("chat.finishReleaseOwnerTitle", "Finalizar y liberar responsable")}
                  </div>
                  <div className="text-[11px] opacity-80">
                    {t("chat.finishReleaseOwnerDesc", "El lead volverá a triaje (IA o cola) en el próximo contacto.")}
                  </div>
                </div>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resumoOpen} onOpenChange={setResumoOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="size-4" /> {tr("Resumen de la conversación", "Resumo da conversa", "Conversation summary")}
            </DialogTitle>
          </DialogHeader>
          {resumoLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" /> {tr("Analizando la conversación…", "Analisando a conversa…", "Analyzing conversation…")}
            </div>
          ) : (
            <div className="text-sm whitespace-pre-wrap leading-relaxed">{resumoTexto}</div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={sentOpen} onOpenChange={setSentOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Gauge className="size-4" /> {tr("Sentimiento del cliente", "Sentimento do cliente", "Customer sentiment")}
            </DialogTitle>
          </DialogHeader>
          {sentLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" /> {tr("Analizando la conversación…", "Analisando a conversa…", "Analyzing conversation…")}
            </div>
          ) : sentRes ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge
                  className={
                    sentRes.humor === "positivo"
                      ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/30"
                      : sentRes.humor === "negativo"
                        ? "bg-red-500/15 text-red-600 border-red-500/30"
                        : "bg-amber-500/15 text-amber-600 border-amber-500/30"
                  }
                >
                  {sentRes.humor === "positivo"
                    ? tr("Satisfecho", "Satisfeito", "Satisfied")
                    : sentRes.humor === "negativo"
                      ? tr("Insatisfecho", "Insatisfeito", "Dissatisfied")
                      : tr("Neutral", "Neutro", "Neutral")}
                </Badge>
                <span className="text-xs text-muted-foreground">{tr("Nota", "Nota", "Score")} {sentRes.nota}/10</span>
                {sentRes.risco && (
                  <Badge variant="destructive" className="text-[11px]">
                    {tr("Riesgo de pérdida", "Risco de perda", "Churn risk")}
                  </Badge>
                )}
              </div>
              {sentRes.motivo && <p className="text-sm leading-relaxed">{sentRes.motivo}</p>}
              {!!sentRes.sinais?.length && (
                <ul className="space-y-1">
                  {sentRes.sinais.map((s: string, i: number) => (
                    <li key={i} className="text-xs text-muted-foreground border-l-2 border-border pl-2 italic">
                      “{s}”
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={takeConfirmOpen}
        onOpenChange={(o) => {
          if (!takingChat) setTakeConfirmOpen(o);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Hand className="size-4 text-[color:var(--brand)]" />
              {t("chat.takeConfirmTitle", "Tomar chat asignado")}
            </DialogTitle>
            <DialogDescription>
              {`${t("chat.chatBelongsTo", "Este chat es de")} ${
                members.find((m) => m.user_id === activeCard?.owner_id)?.nome ||
                t("chat.anotherAgent", "otro atendente")
              }. ${t(
                "chat.takeConfirmDesc",
                "Si lo tomas, pasará a tu bandeja, se registrará en el chat y se notificará al responsable anterior.",
              )}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label className="text-xs font-medium text-foreground">
              {t("chat.takeReasonLabel", "Motivo (opcional)")}
            </label>
            <Input
              value={takeConfirmReason}
              onChange={(e) => setTakeConfirmReason(e.target.value)}
              placeholder={t(
                "chat.takeReasonPlaceholder",
                "Ej.: Cliente pidió seguimiento urgente / compañero en pausa",
              )}
              maxLength={400}
              disabled={takingChat}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={takingChat} onClick={() => setTakeConfirmOpen(false)}>
              {t("common.cancel", "Cancelar")}
            </Button>
            <Button
              type="button"
              disabled={takingChat}
              className="bg-[color:var(--brand)] text-primary-foreground hover:bg-[color:var(--brand-strong)]"
              onClick={async () => {
                setTakingChat(true);
                try {
                  setTakeConfirmOpen(false);
                  await onConfirmTakeChat(takeConfirmReason.trim() || undefined);
                } finally {
                  setTakingChat(false);
                }
              }}
            >
              {takingChat ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Hand className="size-3.5 mr-1.5" />}
              {t("chat.takeConfirmAction", "Sí, tomar chat")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
