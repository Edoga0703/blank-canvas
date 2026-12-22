import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CalendarDays, Clock, MessageSquare, AlertTriangle, MoreVertical, ExternalLink, PlugZap,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import {
  StatusBadge, fimItem, fmtData, fmtDataHora, fmtHora, iniciais, mesmoDia,
  type Item, type Profissional, type Servico,
} from "./shared";
import { EmptyAgenda } from "./list-view";

type Props = {
  compromissos: Item[];
  mensagens: Item[];
  profissionais: Profissional[];
  servicos: Servico[];
  integracoes: { whatsapp: boolean; google: boolean; outlook: boolean; meet: boolean; zoom: boolean };
  podeEditar: boolean;
  onIrPara: (area: "agenda" | "mensagens", filtro?: string) => void;
  onAbrir: (i: Item) => void;
  onEditar: (i: Item) => void;
  onStatus: (i: Item, status: string) => void;
  onCriar: () => void;
  onNovaMensagem: () => void;
};

export function Overview({
  compromissos, mensagens, profissionais, servicos, integracoes, podeEditar,
  onIrPara, onAbrir, onEditar, onStatus, onCriar, onNovaMensagem,
}: Props) {
  const { tr } = useLanguage();
  const agora = new Date();
  const fallbackAppt = tr("Cita", "Compromisso", "Appointment");

  const doDia = useMemo(
    () => compromissos.filter((c) => mesmoDia(new Date(c.agendado_para), agora) && c.status !== "cancelado"),
    [compromissos],
  );
  const proximos = useMemo(
    () => compromissos
      .filter((c) => new Date(c.agendado_para) >= agora && c.status !== "cancelado")
      .slice(0, 8),
    [compromissos],
  );
  const programadas = mensagens.filter((m) => m.status === "pendente");

  const atencao = useMemo(() => {
    const out: { id: string; tipo: string; texto: string; acao?: () => void }[] = [];
    for (const c of compromissos) {
      if (c.status === "aguardando" && new Date(c.agendado_para) >= agora) {
        out.push({ id: `nc-${c.id}`, tipo: tr("Sin confirmar", "Não confirmado", "Unconfirmed"), texto: `${c.nome_lead || c.titulo || fallbackAppt} · ${fmtDataHora(c.agendado_para)}`, acao: () => onAbrir(c) });
      }
      if (["agendado", "aguardando", "confirmado"].includes(c.status) && fimItem(c) < agora) {
        out.push({ id: `at-${c.id}`, tipo: tr("Atrasado", "Atrasado", "Overdue"), texto: `${c.nome_lead || c.titulo || fallbackAppt} · ${fmtDataHora(c.agendado_para)}`, acao: () => onAbrir(c) });
      }
      if (c.status === "falta") {
        out.push({ id: `fa-${c.id}`, tipo: tr("Inasistencia", "Falta", "No-show"), texto: `${c.nome_lead || c.titulo || fallbackAppt} · ${fmtData(c.agendado_para)}`, acao: () => onAbrir(c) });
      }
    }
    // Conflitos: sobreposição no mesmo profissional
    const ativos = compromissos.filter((c) => !["cancelado", "falta"].includes(c.status));
    for (let i = 0; i < ativos.length; i++) {
      for (let j = i + 1; j < ativos.length; j++) {
        const a = ativos[i]!, b = ativos[j]!;
        if ((a.profissional_id || null) !== (b.profissional_id || null)) continue;
        if (new Date(a.agendado_para) < fimItem(b) && fimItem(a) > new Date(b.agendado_para)) {
          out.push({
            id: `cf-${a.id}-${b.id}`,
            tipo: tr("Conflicto", "Conflito", "Conflict"),
            texto: `${a.titulo || a.nome_lead || fallbackAppt} ${tr("y", "e", "and")} ${b.titulo || b.nome_lead || fallbackAppt} ${tr("el", "em", "on")} ${fmtDataHora(a.agendado_para)}`,
            acao: () => onAbrir(a),
          });
        }
      }
    }
    for (const m of mensagens.filter((x) => x.status === "erro")) {
      out.push({
        id: `er-${m.id}`,
        tipo: tr("Error de envío", "Falha de envio", "Delivery failure"),
        texto: `${m.nome_lead || m.numero} · ${m.erro || m.motivo_falha || tr("Error al enviar", "Erro no envio", "Send error")}`,
      });
    }
    if (!integracoes.whatsapp) {
      out.push({
        id: "int-wa",
        tipo: tr("Integración", "Integração", "Integration"),
        texto: tr(
          "WhatsApp no conectado — los mensajes programados no se enviarán.",
          "WhatsApp não conectado — mensagens programadas não serão enviadas.",
          "WhatsApp not connected — scheduled messages will not be sent."
        ),
      });
    }
    return out.slice(0, 20);
  }, [compromissos, mensagens, integracoes, tr]);

  const proximo = proximos[0];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card
          icon={CalendarDays} titulo={tr("Hoy", "Hoje", "Today")} cor="text-primary"
          valor={String(doDia.length)} sub={tr("citas del día", "compromissos do dia", "appointments today")}
          onClick={() => onIrPara("agenda", "hoje")}
        />
        <Card
          icon={Clock} titulo={tr("Próxima", "Próximo", "Next")} cor="text-sky-600"
          valor={proximo ? fmtHora(proximo.agendado_para) : "—"}
          sub={proximo ? (proximo.nome_lead || proximo.titulo || fallbackAppt) : tr("ninguna agendada", "nenhum agendado", "none scheduled")}
          onClick={() => proximo && onAbrir(proximo)}
        />
        <Card
          icon={MessageSquare} titulo={tr("Mensajes programados", "Mensagens programadas", "Scheduled messages")} cor="text-violet-600"
          valor={String(programadas.length)} sub={tr("en espera de envío", "aguardando envio", "awaiting delivery")}
          onClick={() => onIrPara("mensagens")}
        />
        <Card
          icon={AlertTriangle} titulo={tr("Atención", "Atenção", "Attention")} cor="text-amber-600"
          valor={String(atencao.length)} sub={tr("alertas por revisar", "ocorrências para revisar", "items to review")}
          onClick={() => onIrPara("agenda")}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="rounded-lg border bg-card">
          <header className="flex items-center justify-between border-b px-3 py-2">
            <h2 className="text-sm font-semibold">{tr("Próximas citas", "Próximos compromissos", "Upcoming appointments")}</h2>
            <Button variant="link" size="sm" className="h-6 text-xs" onClick={() => onIrPara("agenda")}>{tr("Ver agenda", "Ver agenda", "View calendar")}</Button>
          </header>
          {proximos.length === 0 ? (
            <div className="p-4"><EmptyAgenda onCriar={onCriar} onMensagem={onNovaMensagem} /></div>
          ) : (
            <ul className="divide-y">
              {proximos.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                  <div className="w-14 shrink-0 text-center">
                    <div className="text-sm font-semibold">{fmtHora(c.agendado_para)}</div>
                    <div className="text-[10px] text-muted-foreground">{fmtData(c.agendado_para).slice(0, 5)}</div>
                  </div>
                  <span className="w-8 h-8 shrink-0 rounded-full bg-muted grid place-items-center text-[11px] font-semibold">
                    {iniciais(c.nome_lead)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button type="button" className="text-sm font-medium truncate hover:underline" onClick={() => onAbrir(c)}>
                      {c.nome_lead || c.titulo || fallbackAppt}
                    </button>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {[c.empresa_nome, servicos.find((s) => s.id === c.servico_id)?.nome || c.titulo,
                        profissionais.find((p) => p.user_id === c.profissional_id)?.nome].filter(Boolean).join(" · ") || tr("Sin detalles", "Sem detalhes", "No details")}
                    </p>
                  </div>
                  <StatusBadge item={c} className="hidden sm:inline-flex" />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Acciones", "Ações", "Actions")}>
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onAbrir(c)}>{tr("Ver detalles", "Ver detalhes", "View details")}</DropdownMenuItem>
                      {podeEditar && <DropdownMenuItem onClick={() => onEditar(c)}>{tr("Editar / reprogramar", "Editar / reagendar", "Edit / reschedule")}</DropdownMenuItem>}
                      {podeEditar && <DropdownMenuItem onClick={() => onStatus(c, "confirmado")}>{tr("Confirmar", "Confirmar", "Confirm")}</DropdownMenuItem>}
                      {podeEditar && <DropdownMenuItem onClick={() => onStatus(c, "concluido")}>{tr("Completar", "Concluir", "Complete")}</DropdownMenuItem>}
                      {podeEditar && <DropdownMenuItem onClick={() => onStatus(c, "cancelado")}>{tr("Cancelar", "Cancelar", "Cancel")}</DropdownMenuItem>}
                      {c.numero && (
                        <DropdownMenuItem asChild>
                          <a href={`/app/conversas?numero=${c.numero}`}>{tr("Abrir conversación", "Abrir conversa", "Open chat")}</a>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-3">
          <section className="rounded-lg border bg-card">
            <header className="border-b px-3 py-2">
              <h2 className="text-sm font-semibold">{tr("Centro de atención", "Central de atenção", "Attention center")}</h2>
            </header>
            {atencao.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground">{tr("Todo en orden por aquí.", "Tudo em ordem por aqui.", "Everything looks good here.")}</p>
            ) : (
              <ul className="divide-y max-h-[220px] overflow-auto">
                {atencao.map((a) => (
                  <li key={a.id} className="px-3 py-2">
                    <button type="button" className="text-left w-full" onClick={a.acao} disabled={!a.acao}>
                      <Badge variant="outline" className="mb-0.5 text-[10px]">{a.tipo}</Badge>
                      <p className="text-xs text-muted-foreground">{a.texto}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border bg-card">
            <header className="flex items-center justify-between border-b px-3 py-2">
              <h2 className="text-sm font-semibold">{tr("Mensajes programados", "Mensagens programadas", "Scheduled messages")}</h2>
              <Button variant="link" size="sm" className="h-6 text-xs" onClick={() => onIrPara("mensagens")}>{tr("Ver todos", "Ver todas", "View all")}</Button>
            </header>
            {programadas.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground">{tr("No hay mensajes pendientes de envío.", "Nenhuma mensagem aguardando envio.", "No messages awaiting delivery.")}</p>
            ) : (
              <ul className="divide-y max-h-[200px] overflow-auto">
                {programadas.slice(0, 6).map((m) => (
                  <li key={m.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium truncate">{m.titulo || tr("Mensaje", "Mensagem", "Message")}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {m.nome_lead || m.numero} · {fmtDataHora(m.agendado_para)}
                      </p>
                    </div>
                    <StatusBadge item={m} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!integracoes.whatsapp && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
              <div className="flex items-center gap-2 font-medium text-amber-700">
                <PlugZap className="w-4 h-4" aria-hidden="true" /> {tr("WhatsApp no conectado", "WhatsApp não conectado", "WhatsApp not connected")}
              </div>
              <p className="mt-1 text-muted-foreground">
                {tr("Conecta WhatsApp para enviar recordatorios y mensajes programados.", "Conecte o WhatsApp para enviar lembretes e mensagens programadas.", "Connect WhatsApp to send reminders and scheduled messages.")}
              </p>
              <Button variant="outline" size="sm" className="mt-2 h-7" asChild>
                <a href="/app/conexao"><ExternalLink className="w-3.5 h-3.5 mr-1" /> {tr("Conectar", "Conectar", "Connect")}</a>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({
  icon: Icon, titulo, valor, sub, cor, onClick,
}: { icon: any; titulo: string; valor: string; sub: string; cor: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border bg-card p-3 text-left transition-shadow hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center gap-2">
        <span className={`w-8 h-8 rounded-lg bg-muted grid place-items-center ${cor}`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{titulo}</span>
      </div>
      <p className="mt-2 text-2xl font-bold leading-none truncate">{valor}</p>
      <p className="mt-1 text-[11px] text-muted-foreground truncate">{sub}</p>
    </button>
  );
}
