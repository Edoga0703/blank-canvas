import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { getSectorRouting, encaminharCard, type RoutingData } from "@/lib/sectors.functions";
import { useLanguage } from "@/lib/i18n/context";

const MANTER = "__manter__";
const NENHUM = "__nenhum__";
const AUTOMATICO = "__automatico__";

export function EncaminharDialog({
  open,
  onOpenChange,
  numero,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  numero: string | null;
  onDone?: (r: { department_id: string | null; stage_id: string | null; owner_id: string | null }) => void;
}) {
  const { t } = useLanguage();
  const loadRouting = useServerFn(getSectorRouting);
  const encaminhar = useServerFn(encaminharCard);

  const [routing, setRouting] = useState<RoutingData | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [setorId, setSetorId] = useState<string>("");
  const [pipelineId, setPipelineId] = useState<string>("");
  const [stageId, setStageId] = useState<string>("");
  const [ownerId, setOwnerId] = useState<string>(MANTER);
  const [requerAceite, setRequerAceite] = useState(true);
  const ownerEhPessoa = ownerId !== MANTER && ownerId !== NENHUM && ownerId !== AUTOMATICO;

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    loadRouting()
      .then((r: any) => {
        setRouting(r);
        // Sempre começa no primeiro funil disponível.
        const first = r?.pipelines?.[0];
        if (first) {
          setPipelineId(first.id);
          setStageId(first.stages?.[0]?.id ?? "");
        }
      })
      .catch((e: any) => toast.error(e?.message ?? t("chat.transfer_load_error", undefined, "Error al cargar sectores")))
      .finally(() => setLoading(false));
  }, [open, loadRouting]);

  const setor = useMemo(
    () => routing?.sectors.find((s) => s.id === setorId) ?? null,
    [routing, setorId],
  );
  /** Usuários do setor; se o setor não tiver ninguém vinculado, mostra toda a equipe. */
  const responsaveis = useMemo(() => {
    const doSetor = setor?.membros ?? [];
    return doSetor.length > 0 ? doSetor : routing?.members ?? [];
  }, [setor, routing]);

  const pipeline = useMemo(
    () => routing?.pipelines.find((p) => p.id === pipelineId) ?? null,
    [routing, pipelineId],
  );

  // Ao escolher o setor, sugere o funil vinculado (quando ele ainda existir).
  useEffect(() => {
    if (!setor || !routing) return;
    const vinculado = routing.pipelines.find((p) => p.id === setor.pipeline_id);
    const alvo = vinculado ?? routing.pipelines[0];
    if (alvo) {
      setPipelineId(alvo.id);
      setStageId(alvo.stages[0]?.id ?? "");
    }
    setOwnerId(MANTER);
  }, [setorId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pipeline) return;
    if (!pipeline.stages.some((s) => s.id === stageId)) {
      setStageId(pipeline.stages[0]?.id ?? "");
    }
  }, [pipelineId]); // eslint-disable-line react-hooks/exhaustive-deps

  const salvar = async () => {
    if (!numero) return;
    setSaving(true);
    try {
      const automatico = ownerId === AUTOMATICO;
      const payload = {
        numero,
        department_id: setorId || undefined,
        stage_id: stageId || null,
        owner_id: ownerId === MANTER ? undefined : automatico || ownerId === NENHUM ? null : ownerId,
        assignment_mode: automatico ? "automatic" as const : "manual" as const,
        requer_aceite: ownerEhPessoa && requerAceite,
      };
      const result = await encaminhar({ data: payload });
      toast.success(
        (result as any)?.pendente
          ? t("chat.transfer_sent_invite", undefined, "Invitación enviada. El agente debe aceptar para asumir.")
          : t("chat.transfer_done", undefined, "Atención transferida"),
      );
      onDone?.({
        department_id: payload.department_id ?? null,
        stage_id: payload.stage_id,
        owner_id: result.owner_id,
      });
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? t("chat.transfer_error", undefined, "Error al transferir"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-lg:max-h-[92dvh] max-lg:overflow-y-auto max-lg:overscroll-contain max-sm:gap-3 max-sm:p-4">
        <DialogHeader>
          <DialogTitle>{t("chat.transfer_title", undefined, "Transferir atención")}</DialogTitle>
          <DialogDescription>{t("chat.transfer_desc", undefined, "Elige el sector, la etapa del embudo y el responsable.")}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            {(routing?.sectors?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <Label>{t("chat.transfer_sector", undefined, "Sector (opcional)")}</Label>
                <Select value={setorId} onValueChange={setSetorId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("chat.transfer_sector_placeholder", undefined, "Selecciona el sector")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(routing?.sectors ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={`space-y-1.5 ${(routing?.pipelines?.length ?? 0) > 1 ? "" : "hidden"}`}>
              <Label>{t("chat.transfer_pipeline", undefined, "Embudo")}</Label>
              <Select value={pipelineId} onValueChange={setPipelineId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("chat.transfer_pipeline_placeholder", undefined, "Selecciona el embudo")} />
                </SelectTrigger>
                <SelectContent>
                  {(routing?.pipelines ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>{t("chat.transfer_stage", undefined, "Etapa")}</Label>
              <Select value={stageId} onValueChange={setStageId} disabled={!pipeline}>
                <SelectTrigger>
                  <SelectValue placeholder={t("chat.transfer_stage_placeholder", undefined, "Selecciona la etapa")} />
                </SelectTrigger>
                <SelectContent>
                  {(pipeline?.stages ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>{t("chat.transfer_owner", undefined, "Responsable")}</Label>
              <Select value={ownerId} onValueChange={setOwnerId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("chat.transfer_owner_placeholder", undefined, "Selecciona el agente")} />
                </SelectTrigger>
                <SelectContent>
                  {!routing?.manualDistribution && setorId && (
                    <SelectItem value={AUTOMATICO}>{t("chat.transfer_auto", undefined, "Distribuir automáticamente")}</SelectItem>
                  )}
                  <SelectItem value={MANTER}>{t("chat.transfer_keep", undefined, "Mantener responsable actual")}</SelectItem>
                  <SelectItem value={NENHUM}>{t("chat.transfer_none", undefined, "Sin responsable")}</SelectItem>
                  {responsaveis.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {m.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {setor && setor.membros.length === 0 && (
                <p className="text-[11.5px] text-muted-foreground">
                  {t("chat.transfer_sector_empty", undefined, "Ningún usuario vinculado a este sector — mostrando todo el equipo.")}
                </p>
              )}
            </div>

            {ownerEhPessoa && (
              <label className="flex items-start gap-3 rounded-xl border p-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[color:var(--brand-text)]"
                  checked={requerAceite}
                  onChange={(e) => setRequerAceite(e.target.checked)}
                />
                <span className="text-sm">
                  <span className="font-medium">{t("chat.transfer_require_accept", undefined, "Pedir aceptación del agente")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t("chat.transfer_require_accept_desc", undefined, "La conversación aparece como invitación en \"Mías\" y solo pasa a ser suya después de aceptar.")}
                  </span>
                </span>
              </label>
            )}
          </div>
        )}

        <DialogFooter className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-2 max-sm:[&_button]:min-h-11">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel", undefined, "Cancelar")}
          </Button>
          <Button onClick={() => void salvar()} disabled={saving || (!setorId && !stageId && ownerId === MANTER)}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("chat.transfer_submit", undefined, "Transferir")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
