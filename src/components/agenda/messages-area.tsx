import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  CalendarClock, Send, AlertTriangle, Ban, MoreVertical, Search, X, MessageSquare, ExternalLink,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import {
  StatusBadge, fmtData, fmtDataHora, fmtHora, iniciais, mesmoDia,
  type Item, type Profissional,
} from "./shared";

type Props = {
  mensagens: Item[];
  compromissos: Item[];
  profissionais: Profissional[];
  podeEditar: boolean;
  onNova: () => void;
  onEditar: (m: Item) => void;
  onAcao: (m: Item, acao: "cancelar" | "reenviar" | "enviar_agora" | "duplicar") => void;
  onExcluir: (m: Item) => void;
};

export function MessagesArea({
  mensagens, compromissos, profissionais, podeEditar, onNova, onEditar, onAcao, onExcluir,
}: Props) {
  const { tr } = useLanguage();
  const [aba, setAba] = useState<"fila" | "calendario" | "historico">("fila");
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState("todos");
  const [resp, setResp] = useState("todos");
  const [selecionada, setSelecionada] = useState<Item | null>(null);
  const [confirmarExcluir, setConfirmarExcluir] = useState<Item | null>(null);

  const hoje = new Date();
  const metricas = useMemo(() => ({
    programadas: mensagens.filter((m) => m.status === "pendente").length,
    enviadasHoje: mensagens.filter((m) => m.enviado_em && mesmoDia(new Date(m.enviado_em), hoje)).length,
    falhas: mensagens.filter((m) => m.status === "erro").length,
    canceladas: mensagens.filter((m) => m.status === "cancelado").length,
  }), [mensagens]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return mensagens.filter((m) => {
      if (aba === "fila" && !["pendente", "processando", "rascunho"].includes(m.status)) return false;
      if (aba === "historico" && ["pendente", "rascunho"].includes(m.status)) return false;
      if (status !== "todos" && m.status !== status) return false;
      if (resp !== "todos" && m.profissional_id !== resp) return false;
      if (q && !(`${m.nome_lead || ""} ${m.numero} ${m.mensagem}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [mensagens, aba, busca, status, resp]);

  const porDia = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const m of filtradas) {
      const k = fmtData(m.agendado_para);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(m);
    }
    return Array.from(map.entries());
  }, [filtradas]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Metric icon={CalendarClock} label={tr("Programados", "Programadas", "Scheduled")} valor={metricas.programadas} cor="text-violet-600" />
        <Metric icon={Send} label={tr("Enviados hoy", "Enviadas hoje", "Sent today")} valor={metricas.enviadasHoje} cor="text-emerald-600" />
        <Metric icon={AlertTriangle} label={tr("Fallidos", "Falhas", "Failed")} valor={metricas.falhas} cor="text-red-600" />
        <Metric icon={Ban} label={tr("Cancelados", "Canceladas", "Canceled")} valor={metricas.canceladas} cor="text-muted-foreground" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={aba} onValueChange={(v: any) => setAba(v)}>
          <TabsList className="h-8">
            <TabsTrigger value="fila" className="text-xs">{tr("Cola", "Fila", "Queue")}</TabsTrigger>
            <TabsTrigger value="calendario" className="text-xs">{tr("Calendario", "Calendário", "Calendar")}</TabsTrigger>
            <TabsTrigger value="historico" className="text-xs">{tr("Historial", "Histórico", "History")}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button size="sm" onClick={onNova}>
          <MessageSquare className="w-4 h-4 mr-1" /> {tr("Programar mensaje", "Programar mensagem", "Schedule message")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            className="pl-8 h-8 text-xs"
            aria-label={tr("Buscar mensajes", "Buscar mensagens", "Search messages")}
            placeholder={tr("Buscar por nombre, teléfono o contenido", "Buscar por nome, telefone ou conteúdo", "Search by name, phone or content")}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[140px] text-xs" aria-label={tr("Estado", "Status", "Status")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">{tr("Todos los estados", "Todos os status", "All statuses")}</SelectItem>
            <SelectItem value="pendente">{tr("Programado", "Programada", "Scheduled")}</SelectItem>
            <SelectItem value="enviado">{tr("Enviado", "Enviada", "Sent")}</SelectItem>
            <SelectItem value="erro">{tr("Falló", "Falhou", "Failed")}</SelectItem>
            <SelectItem value="cancelado">{tr("Cancelado", "Cancelada", "Canceled")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={resp} onValueChange={setResp}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label={tr("Responsable", "Responsável", "Owner")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">{tr("Todos los responsables", "Todos responsáveis", "All owners")}</SelectItem>
            {profissionais.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-lg border bg-card divide-y max-h-[55vh] overflow-auto">
          {filtradas.length === 0 && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {tr("No hay mensajes en esta vista.", "Nenhuma mensagem nesta visualização.", "No messages in this view.")}
            </div>
          )}
          {aba === "calendario"
            ? porDia.map(([dia, linhas]) => (
                <div key={dia}>
                  <div className="bg-muted/40 px-3 py-1.5 text-xs font-semibold">{dia}</div>
                  {linhas.map((m) => <LinhaMensagem key={m.id} m={m} onSelect={setSelecionada} selecionada={selecionada?.id === m.id} />)}
                </div>
              ))
            : filtradas.map((m) => <LinhaMensagem key={m.id} m={m} onSelect={setSelecionada} selecionada={selecionada?.id === m.id} />)}
        </div>

        <aside className="rounded-lg border bg-card p-3">
          {!selecionada ? (
            <p className="text-sm text-muted-foreground">
              {tr("Selecciona un mensaje para ver los detalles.", "Selecione uma mensagem para ver os detalhes.", "Select a message to view details.")}
            </p>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{selecionada.nome_lead || tr("Sin nombre", "Sem nome", "Unnamed")}</p>
                  <p className="text-xs text-muted-foreground">{selecionada.numero}</p>
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Cerrar", "Fechar", "Close")} onClick={() => setSelecionada(null)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <StatusBadge item={selecionada} />
              <div className="rounded-md bg-muted/50 p-2 text-[13px] whitespace-pre-wrap">{selecionada.mensagem}</div>
              <dl className="space-y-1 text-xs">
                <Info termo={tr("Fecha y hora", "Data e hora", "Date & time")} valor={fmtDataHora(selecionada.agendado_para)} />
                {selecionada.enviado_em && <Info termo={tr("Enviado el", "Enviada em", "Sent at")} valor={fmtDataHora(selecionada.enviado_em)} />}
                <Info termo={tr("Canal", "Canal", "Channel")} valor={selecionada.canal || "WhatsApp"} />
                <Info
                  termo={tr("Cita", "Compromisso", "Appointment")}
                  valor={compromissos.find((c) => c.id === (selecionada.appointment_id || ""))?.titulo || "—"}
                />
                <Info
                  termo={tr("Responsable", "Responsável", "Owner")}
                  valor={profissionais.find((p) => p.user_id === selecionada.profissional_id)?.nome || "—"}
                />
                {(selecionada.erro || selecionada.motivo_falha) && (
                  <Info termo={tr("Motivo del error", "Motivo da falha", "Failure reason")} valor={selecionada.erro || selecionada.motivo_falha || ""} />
                )}
              </dl>
              {podeEditar && (
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" onClick={() => onAcao(selecionada, "enviar_agora")}>
                    <Send className="w-4 h-4 mr-1" /> {tr("Enviar ahora", "Enviar agora", "Send now")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => onEditar(selecionada)}>{tr("Editar", "Editar", "Edit")}</Button>
                  <Button size="sm" variant="outline" onClick={() => onAcao(selecionada, "duplicar")}>{tr("Duplicar", "Duplicar", "Duplicate")}</Button>
                  <Button size="sm" variant="outline" onClick={() => onAcao(selecionada, "cancelar")}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
                  {selecionada.numero && (
                    <Button size="sm" variant="outline" asChild className="col-span-2">
                      <a href={`/app/conversas?numero=${selecionada.numero}`}>
                        <ExternalLink className="w-4 h-4 mr-1" /> {tr("Abrir conversación", "Abrir conversa", "Open chat")}
                      </a>
                    </Button>
                  )}
                  <Button size="sm" variant="destructive" className="col-span-2" onClick={() => setConfirmarExcluir(selecionada)}>
                    {tr("Eliminar", "Excluir", "Delete")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      <AlertDialog open={!!confirmarExcluir} onOpenChange={(v) => !v && setConfirmarExcluir(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("¿Eliminar mensaje?", "Excluir mensagem?", "Delete message?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("El mensaje programado se eliminará definitivamente.", "A mensagem programada será removida definitivamente.", "The scheduled message will be permanently removed.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Volver", "Voltar", "Back")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const m = confirmarExcluir;
              setConfirmarExcluir(null);
              setSelecionada(null);
              if (m) onExcluir(m);
            }}>{tr("Eliminar", "Excluir", "Delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  function LinhaMensagem({ m, onSelect, selecionada: sel }: { m: Item; onSelect: (i: Item) => void; selecionada: boolean }) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(m)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(m);
          }
        }}
        className={`flex items-center gap-2 px-3 py-2 hover:bg-muted/50 cursor-pointer ${sel ? "bg-primary/5" : ""}`}
      >
        <span className="w-7 h-7 shrink-0 rounded-full bg-muted grid place-items-center text-[10px] font-semibold">
          {iniciais(m.nome_lead)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium truncate">{m.nome_lead || tr("Sin nombre", "Sem nome", "Unnamed")}</span>
            <span className="text-[11px] text-muted-foreground">{fmtData(m.agendado_para)} {fmtHora(m.agendado_para)}</span>
          </div>
          <p className="text-xs text-muted-foreground truncate">{m.mensagem}</p>
        </div>
        <StatusBadge item={m} className="hidden sm:inline-flex" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Acciones del mensaje", "Ações da mensagem", "Message actions")} onClick={(e) => e.stopPropagation()}>
              <MoreVertical className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={() => onSelect(m)}>{tr("Ver detalles", "Ver detalhes", "View details")}</DropdownMenuItem>
            {podeEditar && <DropdownMenuItem onClick={() => onEditar(m)}>{tr("Editar", "Editar", "Edit")}</DropdownMenuItem>}
            {podeEditar && <DropdownMenuItem onClick={() => onAcao(m, "enviar_agora")}>{tr("Enviar ahora", "Enviar agora", "Send now")}</DropdownMenuItem>}
            {podeEditar && <DropdownMenuItem onClick={() => onAcao(m, "duplicar")}>{tr("Duplicar", "Duplicar", "Duplicate")}</DropdownMenuItem>}
            {podeEditar && m.status === "erro" && <DropdownMenuItem onClick={() => onAcao(m, "reenviar")}>{tr("Intentar de nuevo", "Tentar novamente", "Retry")}</DropdownMenuItem>}
            {podeEditar && <DropdownMenuItem onClick={() => onAcao(m, "cancelar")}>{tr("Cancelar", "Cancelar", "Cancel")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }
}

function Metric({ icon: Icon, label, valor, cor }: { icon: any; label: string; valor: number; cor: string }) {
  return (
    <div className="rounded-lg border bg-card p-3 flex items-center gap-3">
      <span className={`w-9 h-9 rounded-lg bg-muted grid place-items-center ${cor}`}>
        <Icon className="w-4 h-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-bold leading-none">{valor}</p>
      </div>
    </div>
  );
}

function Info({ termo, valor }: { termo: string; valor: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{termo}</dt>
      <dd className="text-right">{valor}</dd>
    </div>
  );
}
