import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { useLanguage } from "@/lib/i18n/context";

export interface TimelineItem {
  id: string;
  nome: string;
  autor: "ia" | "humano" | "contato" | "automacao";
  texto: string;
  quando: Date;
}

export function MessageTimeline({ items, empty }: { items: TimelineItem[]; empty?: string }) {
  const { tr, localeCode } = useLanguage();
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-6 text-center">
        {empty || tr("Sin actividad todavía.", "Nenhuma atividade ainda.", "No activity yet.")}
      </p>
    );
  }
  return (
    <ul>
      {items.map((m) => {
        const validDate = m.quando instanceof Date && !Number.isNaN(m.quando.getTime());
        const timeLabel = validDate
          ? m.quando.toLocaleTimeString(localeCode, { hour: "2-digit", minute: "2-digit" })
          : "—";
        return (
          <li key={m.id} className="flex gap-3 py-4 border-b border-border last:border-b-0">
            <InitialsAvatar name={m.nome} size={40} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 text-[15px]">
                <b className="truncate font-semibold">{m.nome}</b>
                <AuthorBadge autor={m.autor} />
                <time
                  dateTime={validDate ? m.quando.toISOString() : undefined}
                  className="ml-auto text-[12px] text-muted-foreground whitespace-nowrap"
                >
                  {timeLabel}
                </time>
              </div>
              <p className="text-foreground/70 text-[14px] mt-1 truncate">{m.texto}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AuthorBadge({ autor }: { autor: TimelineItem["autor"] }) {
  const { tr } = useLanguage();
  const cls =
    autor === "ia"
      ? "bg-[rgba(37,211,102,.15)] text-[#9af0bd] ring-1 ring-[rgba(37,211,102,.25)]"
      : "bg-muted text-foreground/70 ring-1 ring-border";
  const txt =
    autor === "ia"
      ? tr("IA", "IA", "AI")
      : autor === "automacao"
        ? tr("Automatización", "Automação", "Automation")
        : autor === "humano"
          ? tr("Agente", "Atendente", "Agent")
          : tr("Contacto", "Contato", "Contact");
  return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${cls}`}>{txt}</span>;
}
