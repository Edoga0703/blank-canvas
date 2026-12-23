import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getDetalhesCompromisso, setStatusCompromisso, excluirItem } from "@/lib/agenda.functions";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import {
  Calendar, Clock, Phone, Building2, User, MapPin, Video, MessageSquare,
  Check, CheckCheck, UserX, Ban, Pencil, Trash2, History, ExternalLink,
} from "lucide-react";
import {
  MODALIDADES, StatusBadge, fmtDataHora, fmtHora, fimItem, duracaoItem,
  type Item, type Profissional,
} from "./shared";

type Props = {
  itemId: string | null;
  onOpenChange: (v: boolean) => void;
  profissionais: Profissional[];
  podeEditar: boolean;
  onEditar: (item: Item) => void;
  onAlterado: () => void;
};

function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function DetailPanel({ itemId, onOpenChange, profissionais, podeEditar, onEditar, onAlterado }: Props) {
  const { tr, localeCode } = useLanguage();
  const _det = useServerFn(getDetalhesCompromisso);
  const _status = useServerFn(setStatusCompromisso);
  const _del = useServerFn(excluirItem);
  const [dados, setDados] = useState<any>(null);
  const [carregando, setCarregando] = useState(false);
  const [mutando, setMutando] = useState(false);
  const [confirmar, setConfirmar] = useState<null | "cancelar" | "excluir">(null);

  useEffect(() => {
    if (!itemId) { setDados(null); return; }
    let vivo = true;
    setCarregando(true);
    _det({ data: { id: itemId } } as any)
      .then((r: any) => { if (vivo) setDados(r); })
      .catch((e: any) => toast.error(e?.message || tr("No se pudieron abrir los detalles", "Não foi possível abrir os detalhes", "Could not load details")))
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [itemId]);

  const item: Item | null = dados?.item ?? null;

  async function mudarStatus(status: string) {
    if (!itemId || mutando) return;
    setMutando(true);
    try {
      await _status({ data: { id: itemId, status } } as any);
      toast.success(tr("Estado actualizado", "Status atualizado", "Status updated"));
      const r: any = await _det({ data: { id: itemId } } as any);
      setDados(r);
      onAlterado();
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo actualizar", "Não foi possível atualizar", "Could not update"));
    } finally {
      setMutando(false);
    }
  }

  async function excluir() {
    if (!itemId || mutando) return;
    setMutando(true);
    try {
      await _del({ data: { id: itemId } } as any);
      toast.success(tr("Cita eliminada", "Compromisso excluído", "Appointment deleted"));
      onOpenChange(false);
      onAlterado();
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo eliminar", "Não foi possível excluir", "Could not delete"));
    } finally {
      setMutando(false);
    }
  }

  const resp = profissionais.find((p) => p.user_id === item?.profissional_id);
  const mensagens = Array.isArray(dados?.mensagens) ? dados.mensagens : [];
  const historico = Array.isArray(dados?.historico) ? dados.historico : [];
  const modalidadeLabel = (m: string) => {
    const map: Record<string, string> = {
      presencial: tr("Presencial", "Presencial", "In person"),
      ligacao: tr("Llamada", "Ligação", "Phone call"),
      video: tr("Videollamada", "Videochamada", "Video call"),
      whatsapp: "WhatsApp",
      outro: tr("Otro", "Outro", "Other"),
    };
    return map[m] || MODALIDADES.find((x) => x.value === m)?.label || m;
  };

  return (
    <>
      <Sheet open={!!itemId} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 flex-wrap">
              {item?.nome_lead || item?.titulo || tr("Cita", "Compromisso", "Appointment")}
              {item && <StatusBadge item={item} />}
            </SheetTitle>
          </SheetHeader>

          {carregando && (
            <div role="status" aria-live="polite" aria-label={tr("Cargando detalles...", "Carregando detalhes...", "Loading details...")} className="space-y-2 py-4">
              <Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-24 w-full" />
            </div>
          )}

          {!carregando && item && (
            <div className="space-y-4 py-4 text-sm">
              {item.titulo && <p className="text-muted-foreground">{item.titulo}</p>}

              <div className="space-y-2">
                <Linha icon={Calendar} texto={new Date(item.agendado_para).toLocaleDateString(localeCode, { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} />
                <Linha icon={Clock} texto={`${fmtHora(item.agendado_para)} – ${fmtHora(fimItem(item))} (${duracaoItem(item)} min)`} />
                {item.numero && <Linha icon={Phone} texto={item.numero} />}
                {item.empresa_nome && <Linha icon={Building2} texto={item.empresa_nome} />}
                <Linha
                  icon={User}
                  texto={`${tr("Responsable", "Responsável", "Owner")}: ${resp?.nome || tr("Agenda de la empresa", "Agenda da empresa", "Company calendar")}`}
                />
                {item.modalidade && (
                  <Linha icon={Video} texto={modalidadeLabel(item.modalidade)} />
                )}
                {item.local && <Linha icon={MapPin} texto={item.local} />}
                {isSafeHttpUrl(item.link_reuniao) && (
                  <a href={item.link_reuniao.trim()} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-primary hover:underline">
                    <ExternalLink className="w-4 h-4" /> {tr("Abrir enlace de la reunión", "Abrir link da reunião", "Open meeting link")}
                  </a>
                )}
              </div>

              {item.mensagem && (
                <div className="rounded-md border bg-muted/40 p-2 text-[13px] whitespace-pre-wrap">{item.mensagem}</div>
              )}
              {item.observacoes_internas && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">{tr("Notas internas", "Observações internas", "Internal notes")}</p>
                  <p className="text-[13px] whitespace-pre-wrap">{item.observacoes_internas}</p>
                </div>
              )}
              {item.tags && item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {item.tags.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
                </div>
              )}

              <Separator />
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> {tr("Mensajes relacionados", "Mensagens relacionadas", "Related messages")}
                </p>
                {mensagens.length === 0 && (
                  <p className="text-xs text-muted-foreground">{tr("No hay mensajes vinculados.", "Nenhuma mensagem vinculada.", "No linked messages.")}</p>
                )}
                <div className="space-y-1.5">
                  {mensagens.map((m: any) => (
                    <div key={m.id} className="rounded-md border p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium truncate">{m.titulo || tr("Mensaje", "Mensagem", "Message")}</span>
                        <StatusBadge item={{ tipo: "mensagem", status: m.status }} className="text-[10px]" />
                      </div>
                      <p className="text-[11px] text-muted-foreground">{fmtDataHora(m.agendado_para)}</p>
                      {m.erro && <p className="text-[11px] text-red-600">{m.erro}</p>}
                    </div>
                  ))}
                </div>
              </div>

              <Separator />
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                  <History className="w-3.5 h-3.5" /> {tr("Historial", "Histórico", "History")}
                </p>
                {historico.length === 0 && (
                  <p className="text-xs text-muted-foreground">{tr("Sin cambios registrados.", "Sem alterações registradas.", "No changes recorded.")}</p>
                )}
                <ul className="space-y-1">
                  {historico.map((h: any) => (
                    <li key={h.id} className="text-[11px] text-muted-foreground">
                      {fmtDataHora(h.created_at)} — {h.acao}
                    </li>
                  ))}
                </ul>
              </div>

              {podeEditar && (
                <>
                  <Separator />
                  <div className="grid grid-cols-2 gap-2">
                    {item.card_id && (
                      <Button variant="outline" size="sm" asChild>
                        <a href={`/app/crm?card=${encodeURIComponent(item.card_id)}`}>{tr("Abrir contacto", "Abrir contato", "Open contact")}</a>
                      </Button>
                    )}
                    {item.numero && (
                      <Button variant="outline" size="sm" asChild>
                        <a href={`/app/conversas?numero=${encodeURIComponent(item.numero)}`}>{tr("Abrir conversación", "Abrir conversa", "Open chat")}</a>
                      </Button>
                    )}
                    <Button type="button" variant="outline" size="sm" disabled={mutando} onClick={() => mudarStatus("confirmado")}>
                      <Check className="w-4 h-4 mr-1" /> {tr("Confirmar", "Confirmar", "Confirm")}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={mutando} onClick={() => onEditar(item)}>
                      <Pencil className="w-4 h-4 mr-1" /> {tr("Editar", "Editar", "Edit")}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={mutando} onClick={() => mudarStatus("concluido")}>
                      <CheckCheck className="w-4 h-4 mr-1" /> {tr("Completar", "Concluir", "Complete")}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={mutando} onClick={() => mudarStatus("falta")}>
                      <UserX className="w-4 h-4 mr-1" /> {tr("Marcar inasistencia", "Marcar falta", "Mark no-show")}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={mutando} onClick={() => setConfirmar("cancelar")}>
                      <Ban className="w-4 h-4 mr-1" /> {tr("Cancelar", "Cancelar", "Cancel")}
                    </Button>
                    <Button type="button" variant="destructive" size="sm" disabled={mutando} onClick={() => setConfirmar("excluir")}>
                      <Trash2 className="w-4 h-4 mr-1" /> {tr("Eliminar", "Excluir", "Delete")}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={!!confirmar} onOpenChange={(v) => !v && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmar === "excluir"
                ? tr("¿Eliminar cita?", "Excluir compromisso?", "Delete appointment?")
                : tr("¿Cancelar cita?", "Cancelar compromisso?", "Cancel appointment?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === "excluir"
                ? tr(
                    "La cita se eliminará de la agenda y de Google Calendar. Esta acción no se puede deshacer.",
                    "O compromisso será removido da agenda e do Google Agenda. Esta ação não pode ser desfeita.",
                    "The appointment will be removed from the calendar and Google Calendar. This action cannot be undone."
                  )
                : tr(
                    "La cita quedará marcada como cancelada y saldrá de la agenda activa.",
                    "O compromisso ficará marcado como cancelado e sai da agenda ativa.",
                    "The appointment will be marked as canceled and removed from the active schedule."
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Volver", "Voltar", "Back")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const acao = confirmar;
                setConfirmar(null);
                if (acao === "excluir") excluir();
                else mudarStatus("cancelado");
              }}
            >
              {tr("Confirmar", "Confirmar", "Confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Linha({ icon: Icon, texto }: { icon: any; texto: string }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" aria-hidden="true" />
      <span>{texto}</span>
    </div>
  );
}
