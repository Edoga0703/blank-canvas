import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Bot, Eye, History, Loader2, Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import type { AgentTipo } from "@/components/agente/agent-ui-primitives";

export interface AgentInlineDialogsProps {
  previewDialogOpen: boolean;
  setPreviewDialogOpen: (open: boolean) => void;
  promptPreview: string;

  historyDialogOpen: boolean;
  setHistoryDialogOpen: (open: boolean) => void;
  loadingAuditLogs: boolean;
  auditLogs: any[];

  teachOpen: boolean;
  setTeachOpen: (open: boolean) => void;
  teachText: string;
  setTeachText: (v: string) => void;
  teachSaving: boolean;
  onSaveTeach: () => void;

  correctOpen: boolean;
  setCorrectOpen: (open: boolean) => void;
  correctIdeal: string;
  setCorrectIdeal: (v: string) => void;
  correctSaving: boolean;
  onSubmitCorrection: () => void;

  newAgentOpen: boolean;
  setNewAgentOpen: (open: boolean) => void;
  newAgentName: string;
  setNewAgentName: (v: string) => void;
  newAgentTipo: AgentTipo;
  setNewAgentTipo: (v: AgentTipo) => void;
  descricao: string;
  setDescricao: (v: string) => void;
  saving: boolean;
  onCreateNewAgent: () => void;
}

export function AgentInlineDialogs({
  previewDialogOpen,
  setPreviewDialogOpen,
  promptPreview,
  historyDialogOpen,
  setHistoryDialogOpen,
  loadingAuditLogs,
  auditLogs,
  teachOpen,
  setTeachOpen,
  teachText,
  setTeachText,
  teachSaving,
  onSaveTeach,
  correctOpen,
  setCorrectOpen,
  correctIdeal,
  setCorrectIdeal,
  correctSaving,
  onSubmitCorrection,
  newAgentOpen,
  setNewAgentOpen,
  newAgentName,
  setNewAgentName,
  newAgentTipo,
  setNewAgentTipo,
  descricao,
  setDescricao,
  saving,
  onCreateNewAgent,
}: AgentInlineDialogsProps) {
  const { t, tr, localeCode } = useLanguage();

  return (
    <>
      <Dialog open={previewDialogOpen} onOpenChange={setPreviewDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="size-5 text-[var(--brand)]" /> {t("ai.preview_system_prompt", undefined, "Vista previa del System Prompt")}
            </DialogTitle>
            <DialogDescription>
              {t("ai.preview_system_prompt_desc", undefined, "Prompt completo compilado con las directrices de la empresa, productos, reglas estrictas y variables activas.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-auto bg-slate-900 text-slate-100 p-4 rounded-xl font-mono text-xs whitespace-pre-wrap select-all">
            {promptPreview || t("ai.loading_agent_guidelines", undefined, "Cargando directrices del agente...")}
          </div>
          <DialogFooter className="flex justify-between items-center sm:justify-between pt-2">
            <span className="text-xs text-muted-foreground font-mono">
              ~{Math.round((promptPreview?.length || 0) / 4)} {t("ai.estimated_tokens", undefined, "tokens estimados")}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(promptPreview);
                  toast.success(t("ai.prompt_copied", undefined, "¡Prompt copiado al portapapeles!"));
                }}
              >
                {t("ai.copy_prompt", undefined, "Copiar Prompt")}
              </Button>
              <Button size="sm" onClick={() => setPreviewDialogOpen(false)}>{t("common.close", undefined, "Cerrar")}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyDialogOpen} onOpenChange={setHistoryDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="size-5 text-[var(--brand)]" /> {t("ai.audit_history_title", undefined, "Historial de Acciones de la IA")}
            </DialogTitle>
            <DialogDescription>
              {t("ai.audit_history_desc", undefined, "Últimas ejecuciones, disparos de reglas y cambios de entrenamiento auditados.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-auto divide-y">
            {loadingAuditLogs ? (
              <div className="py-12 text-center text-muted-foreground">{t("common.loading", undefined, "Cargando auditoría...")}</div>
            ) : auditLogs.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">{t("ai.no_audit_actions", undefined, "Ninguna acción registrada en el historial reciente.")}</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">{log.acao}</p>
                    <p className="text-xs text-muted-foreground">{log.detalhes?.descricao || log.detalhes?.message || JSON.stringify(log.detalhes || {})}</p>
                  </div>
                  <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString(localeCode)}
                  </span>
                </div>
              ))
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button size="sm" onClick={() => setHistoryDialogOpen(false)}>{t("common.close", undefined, "Cerrar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={teachOpen} onOpenChange={setTeachOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("ai.teach_new_thing", undefined, "Enseñar algo nuevo a la IA")}</DialogTitle>
            <DialogDescription>
              {t("ai.teach_new_thing_desc", undefined, "Añade información específica que el agente deba conocer. Esto se adjuntará a la base de conocimiento.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{tr("¿Qué quieres enseñar a la IA?", "O que você quer ensinar?", "What do you want to teach the AI?")}</Label>
              <Textarea
                value={teachText}
                onChange={(e) => setTeachText(e.target.value)}
                placeholder={tr("Ej: A partir de hoy aceptamos pagos por Zelle, Binance Pay y transferencias en moneda local con 5% de descuento.", "Ex: A partir de hoje aceitamos Pix com 5% de desconto.", "Ex: Starting today we accept Zelle, Binance Pay, and local transfers with 5% off.")}
                rows={6}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTeachOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button onClick={onSaveTeach} disabled={teachSaving}>
              {teachSaving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Plus className="size-4 mr-2" />}
              {tr("Guardar Conocimiento", "Salvar Conhecimento", "Save Knowledge")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={correctOpen} onOpenChange={setCorrectOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{tr("Corregir respuesta del agente", "Corrigir resposta do agente", "Correct agent reply")}</DialogTitle>
            <DialogDescription>
              {tr("Escribe cómo debería haber respondido el agente para que aprenda con este ejemplo.", "Escreva como o agente deveria ter respondido para que ele aprenda com este exemplo.", "Write how the agent should have replied so it learns from this example.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{tr("Respuesta ideal", "Resposta ideal", "Ideal reply")}</Label>
              <Textarea
                value={correctIdeal}
                onChange={(e) => setCorrectIdeal(e.target.value)}
                placeholder={tr("Escribe la respuesta ideal...", "Digite a resposta perfeita...", "Write the ideal reply...")}
                rows={6}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCorrectOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button onClick={onSubmitCorrection} disabled={correctSaving}>
              {correctSaving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Save className="size-4 mr-2" />}
              {tr("Guardar Corrección", "Salvar Correção", "Save Correction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newAgentOpen} onOpenChange={setNewAgentOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("ai.configure_new_agent", undefined, "Configurar nuevo agente")}</DialogTitle>
            <DialogDescription>
              {t("ai.configure_new_agent_desc", undefined, "Sigue los pasos a continuación para crear un agente personalizado para tu negocio.")}
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="base" className="w-full mt-4">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="base">{t("ai.tab_identity", undefined, "Identidad")}</TabsTrigger>
              <TabsTrigger value="objetivo">{t("ai.tab_objective", undefined, "Objetivo")}</TabsTrigger>
              <TabsTrigger value="avatar">{t("ai.tab_avatar", undefined, "Avatar")}</TabsTrigger>
            </TabsList>

            <TabsContent value="base" className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{t("ai.agent_name", undefined, "Nombre del Agente")}</Label>
                <Input
                  value={newAgentName}
                  onChange={(e) => setNewAgentName(e.target.value)}
                  placeholder={t("ai.agent_name_placeholder", undefined, "Ej: Lía, Max, Sofía...")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("ai.agent_type", undefined, "Tipo de Agente")}</Label>
                <Select value={newAgentTipo} onValueChange={(v) => setNewAgentTipo(v as AgentTipo)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="qualificacao">{t("ai.agent_type_qualificacao_option", undefined, "Calificación / Ventas")}</SelectItem>
                    <SelectItem value="followup">{t("ai.agent_type_followup_option", undefined, "Follow-up / Reenganche")}</SelectItem>
                    <SelectItem value="posvenda">{t("ai.agent_type_posvenda_option", undefined, "Postventa / Soporte")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </TabsContent>

            <TabsContent value="objetivo" className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{t("ai.business_description", undefined, "Descripción del Negocio")}</Label>
                <Textarea
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder={t("ai.business_description_placeholder", undefined, "Cuéntanos un poco sobre lo que hace tu empresa y lo que este agente debe hacer...")}
                  rows={6}
                />
              </div>
            </TabsContent>

            <TabsContent value="avatar" className="space-y-4 py-4">
              <div className="flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-xl bg-slate-50">
                <Bot className="size-12 text-slate-300 mb-4" />
                <p className="text-sm text-slate-500 text-center">
                  {t("ai.avatar_after_create_hint", undefined, "Después de crear el agente, podrás usar el generador de avatares para darle una identidad visual única.")}
                </p>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="mt-6">
            <Button variant="outline" onClick={() => setNewAgentOpen(false)}>{t("common.cancel", undefined, "Cancelar")}</Button>
            <Button onClick={onCreateNewAgent} disabled={saving || !newAgentName.trim()}>
              {saving ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Plus className="size-4 mr-2" />}
              {t("ai.create_agent", undefined, "Crear Agente")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
