import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Loader2,
  ListOrdered,
  MessageSquare,
  UserCheck,
  UserX,
  ArrowUp,
  ArrowDown,
  Trash2,
  Pause,
  Play,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  getDefaultQueue,
  updateMemberStatus,
  updateQueueOrder,
  removeMemberFromQueue,
} from "@/lib/distribution.functions";

export function DistribuicaoTab() {
  const { tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const fetchQueue = useServerFn(getDefaultQueue);
  const setStatus = useServerFn(updateMemberStatus);
  const setOrder = useServerFn(updateQueueOrder);
  const removeMember = useServerFn(removeMemberFromQueue);

  const [queue, setQueue] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    setLoading(true);
    try {
      const data = await fetchQueue();
      setQueue(data);
    } catch (e: any) {
      toast.error(tr("Error al cargar la cola: ", "Erro ao carregar fila: ", "Failed to load queue: ") + e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  const moveMember = async (index: number, direction: "up" | "down") => {
    if (!queue) return;
    const newMembers = [...queue.members];
    const targetIndex = direction === "up" ? index - 1 : index + 1;

    if (targetIndex < 0 || targetIndex >= newMembers.length) return;

    // Swap items
    [newMembers[index], newMembers[targetIndex]] = [newMembers[targetIndex], newMembers[index]];

    // Update local state
    const updatedMembers = newMembers.map((m: any, idx) => ({ ...m, ordem: idx }));
    setQueue({ ...queue, members: updatedMembers });

    try {
      await setOrder({
        data: {
          queueId: queue.id,
          memberOrders: updatedMembers.map((m) => ({ memberId: m.id, ordem: m.ordem })),
        },
      });
    } catch (e: any) {
      toast.error(tr("Error al guardar el orden: ", "Erro ao salvar ordem: ", "Failed to save order: ") + e.message);
      reload();
    }
  };

  const handleToggle = async (memberId: string, currentStatus: boolean) => {
    try {
      await setStatus({ data: { memberId, ativo: !currentStatus } });
      setQueue({
        ...queue,
        members: queue.members.map((m: any) =>
          m.id === memberId ? { ...m, ativo: !currentStatus } : m
        ),
      });
      toast.success(
        currentStatus
          ? tr("Distribución pausada", "Distribuição pausada", "Distribution paused")
          : tr("Distribución activada", "Distribuição ativada", "Distribution enabled")
      );
    } catch (e: any) {
      toast.error(tr("Error al cambiar el estado: ", "Erro ao alterar status: ", "Failed to update status: ") + e.message);
    }
  };

  const handleRemove = async (memberId: string) => {
    const ok = await confirmDialog({
      title: tr("¿Quitar este miembro de la cola?", "Remover este membro da fila?", "Remove this member from the queue?"),
      description: tr(
        "Dejará de recibir nuevos leads asignados automáticamente hasta que lo vuelvas a agregar.",
        "Ele deixará de receber novos leads atribuídos automaticamente até ser adicionado novamente.",
        "They will stop receiving automatically assigned leads until added back."
      ),
      confirmLabel: tr("Quitar", "Remover", "Remove"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeMember({ data: { memberId } });
      setQueue({
        ...queue,
        members: queue.members.filter((m: any) => m.id !== memberId),
      });
      toast.success(tr("Miembro quitado de la cola", "Membro removido da fila", "Member removed from queue"));
    } catch (e: any) {
      toast.error(tr("Error al quitar el miembro: ", "Erro ao remover membro: ", "Failed to remove member: ") + e.message);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 gap-4">
        <Loader2 className="size-10 animate-spin text-primary opacity-50" />
        <p className="text-sm text-muted-foreground animate-pulse">
          {tr("Cargando cola única...", "Carregando fila única...", "Loading distribution queue...")}
        </p>
      </div>
    );
  }

  if (!queue) {
    return (
      <Card className="p-16 text-center border-dashed bg-muted/10 flex flex-col items-center gap-6 rounded-2xl">
        <div className="size-20 rounded-full bg-primary/5 flex items-center justify-center">
          <ListOrdered className="size-10 text-primary/40" />
        </div>
        <div className="max-w-md space-y-2">
          <h3 className="text-lg font-semibold text-foreground">
            {tr("Cola no inicializada", "Fila não inicializada", "Queue not initialized")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Espera un momento mientras el sistema configura tu cola única de distribución.",
              "Aguarde um momento enquanto o sistema configura sua fila única de distribuição.",
              "Please wait a moment while the system sets up your distribution queue."
            )}
          </p>
        </div>
        <Button onClick={reload} variant="outline" className="rounded-xl px-8">
          {tr("Intentar de nuevo", "Tentar Novamente", "Try again")}
        </Button>
      </Card>
    );
  }

  return (
    <div className="flex justify-center w-full">
      <div className="space-y-6 w-full max-w-4xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-muted/30 p-4 rounded-xl border border-border/50">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {tr("Distribución de Equipo", "Distribuição de Equipe", "Team Distribution")}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              {tr(
                "Define el orden de prioridad y quién está disponible para recibir nuevos leads.",
                "Defina a ordem de prioridade e quem está disponível para receber novos leads.",
                "Set the priority order and who is available to receive new leads."
              )}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="secondary" className="bg-primary/5 text-primary border-none font-bold px-3 py-1">
              {tr("MODO", "MODO", "MODE")}:{" "}
              {queue.strategy === "round_robin"
                ? tr("ROTACIÓN (ROUND ROBIN)", "RODÍZIO (ROUND ROBIN)", "ROUND ROBIN")
                : tr("SECUENCIAL", "SEQUENCIAL", "SEQUENTIAL")}
            </Badge>
          </div>
        </div>

        <div className="space-y-3">
          {queue.members.map((m: any, idx: number) => {
            const online =
              m.profile?.last_seen_at &&
              Date.now() - new Date(m.profile.last_seen_at).getTime() < 5 * 60 * 1000;
            const isFirst = idx === 0;
            const isLast = idx === queue.members.length - 1;
            const memberName = m.profile?.nome || tr("Usuario", "Usuário", "User");

            return (
              <Card
                key={m.id}
                className="p-4 relative group overflow-hidden transition-all duration-200 rounded-xl border border-border/50 shadow-sm bg-card hover:bg-muted/50"
              >
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <Avatar className="size-12 border-2 border-background shadow-md">
                      <AvatarImage src={m.profile?.avatar_url} />
                      <AvatarFallback className="font-bold bg-primary/10 text-primary">
                        {m.profile?.nome?.charAt(0) || "?"}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full ring-2 ring-background shadow-sm ${
                        online ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                      title={online ? tr("En línea", "Online", "Online") : tr("Desconectado", "Offline", "Offline")}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-base truncate text-foreground">
                        {memberName}
                      </h3>
                      <span className="text-[10px] font-bold font-mono text-primary bg-primary/5 px-2 py-0.5 rounded-full border border-primary/10 whitespace-nowrap">
                        {tr("ORDEN", "ORDEM", "ORDER")} {idx + 1}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <MessageSquare className="size-3" />
                      {m.leads_count || 0} {tr("leads atendidos", "leads atendidos", "leads handled")}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0 ml-4">
                    <div className="flex items-center gap-1">
                      {!isFirst && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-lg hover:bg-primary/10 hover:text-primary transition-colors"
                          onClick={() => moveMember(idx, "up")}
                          aria-label={tr(`Subir prioridad de ${memberName}`, `Subir prioridade de ${memberName}`, `Move ${memberName} up`)}
                        >
                          <ArrowUp className="size-4" />
                        </Button>
                      )}
                      {!isLast && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-lg hover:bg-primary/10 hover:text-primary transition-colors"
                          onClick={() => moveMember(idx, "down")}
                          aria-label={tr(`Bajar prioridad de ${memberName}`, `Descer prioridade de ${memberName}`, `Move ${memberName} down`)}
                        >
                          <ArrowDown className="size-4" />
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-lg hover:bg-amber-500/10 hover:text-amber-500 transition-colors"
                        onClick={() => handleToggle(m.id, m.ativo)}
                        title={m.ativo ? tr("Pausar", "Pausar", "Pause") : tr("Activar", "Ativar", "Enable")}
                        aria-label={
                          m.ativo
                            ? tr(`Pausar distribución para ${memberName}`, `Pausar distribuição para ${memberName}`, `Pause distribution for ${memberName}`)
                            : tr(`Activar distribución para ${memberName}`, `Ativar distribuição para ${memberName}`, `Enable distribution for ${memberName}`)
                        }
                      >
                        {m.ativo ? <Pause className="size-4" /> : <Play className="size-4" />}
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-lg hover:bg-destructive/10 hover:text-destructive transition-colors"
                        onClick={() => handleRemove(m.id)}
                        aria-label={tr(`Quitar a ${memberName} de la cola`, `Remover ${memberName} da fila`, `Remove ${memberName} from queue`)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="hidden xs:flex items-center gap-2 ml-2">
                      <Switch
                        checked={m.ativo}
                        onCheckedChange={() => handleToggle(m.id, m.ativo)}
                        className="data-[state=checked]:bg-emerald-500"
                        aria-label={tr(`Disponibilidad de ${memberName}`, `Disponibilidade de ${memberName}`, `Availability for ${memberName}`)}
                      />
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>

        {queue.members.length === 0 && (
          <div className="p-12 text-center text-sm text-muted-foreground bg-muted/10 border border-dashed rounded-2xl italic">
            {tr(
              "No hay usuarios disponibles para distribución en esta empresa.",
              "Nenhum usuário disponível para distribuição nesta empresa.",
              "No users available for distribution in this company."
            )}
          </div>
        )}
      </div>
      {ConfirmModal}
    </div>
  );
}
