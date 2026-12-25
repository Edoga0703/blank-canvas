import { memo, startTransition, useEffect, useRef, useState } from "react";
import type React from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { WhatsAppGlyph, MessengerGlyph, InstagramGlyph, TelegramGlyph } from "@/components/ui/channel-icons";
import { useLanguage, getSavedLanguage, getLocaleCode } from "@/lib/i18n/context";
import type { Stage } from "@/components/crm/lead-drawer";

// Saneo de filas ya guardadas con "[object Object]" (ingesta Meta sin guarda
// de tipo, corregida en meta-sync/meta-webhook): se muestra "…" en vez del
// literal. La limpieza de la BD es SQL/datos y queda fuera de esta tanda.
export function cleanDisplayText(text?: string | null): string {
  const value = (text ?? "").trim();
  return value === "[object Object]" ? "…" : (text ?? "");
}

export function highlightMatchedTextInSnippet(text: string, query: string) {
  if (!text) return "";
  if (!query || query.trim().length < 2) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={i}
            className="bg-amber-300/90 dark:bg-amber-400/35 text-foreground dark:text-amber-100 rounded-[2px] px-0.5 font-semibold"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export const isExternalEchoName = (name?: string | null) =>
  name === "WhatsApp externo" || name === "WhatsApp (celular)" || name === "Telegram (app)";

export const CANAL_CHAT = {
  whatsapp: { label: "WhatsApp", color: "#25D366", Icon: WhatsAppGlyph },
  messenger: { label: "Messenger", color: "#0084FF", Icon: MessengerGlyph },
  instagram: {
    label: "Instagram Direct",
    color: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%,#d6249f 60%,#285AEB 90%)",
    Icon: InstagramGlyph,
  },
  telegram: { label: "Telegram", color: "#229ED9", Icon: TelegramGlyph },
} as const;
export type CanalChat = keyof typeof CANAL_CHAT;
export const INBOX_CHANNELS = [null, "whatsapp", "instagram", "messenger", "telegram"] as const;

export function ChannelBadge({ canal, size = 20 }: { canal?: string | null; size?: number; parentSize?: number }) {
  const key = (canal && canal in CANAL_CHAT ? canal : "whatsapp") as CanalChat;
  const { label, color, Icon } = CANAL_CHAT[key];
  
  return (
    <span
      title={label}
      aria-label={label}
      className="absolute z-10 grid place-items-center overflow-hidden rounded-full"
      style={{ 
        background: color, 
        width: size, 
        height: size,
        bottom: size * -0.08,
        right: size * -0.08,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: "0 0 0 2px var(--panel)",
      }}
    >
      <Icon className="text-white" style={{ width: size * 0.68, height: size * 0.68 }} />
    </span>
  );
}

export interface Msg {
  id: string; numero: string; contato_nome: string | null;
  direcao: "entrada" | "saida"; autor: "ia" | "humano" | "contato" | "automacao";
  texto: string; created_at: string; user_id: string | null;
  remetente_nome?: string | null;
  midia_url?: string | null; midia_tipo?: string | null; midia_mime?: string | null; midia_nome?: string | null;
  reacao?: string | null; editado_em?: string | null; deletado_em?: string | null;
  whatsapp_message_id?: string | null; reply_to_id?: string | null;
  status_envio?: string | null;
  provider?: string | null;
  instance_id?: string | null;
  raw_payload?: any;
}

export interface ParsedTemplateData {
  isTemplate: boolean;
  title?: string | null;
  footer?: string | null;
  templateId?: string | null;
  buttons: Array<{
    id?: string;
    text: string;
    type?: string;
    url?: string;
    phone?: string;
  }>;
}

export function parseTemplateData(m: Msg): ParsedTemplateData {
  const raw = (m as any).raw_payload;
  if (!raw) return { isTemplate: false, buttons: [] };

  const dataLevel = raw?.data?.data || raw?.data || raw;
  const isTpl =
    raw?.data?.type === "template" ||
    raw?.type === "template" ||
    raw?.data?.type === "interactive" ||
    raw?.type === "interactive" ||
    Boolean(dataLevel?.template_id) ||
    Boolean(dataLevel?.buttons?.length);

  if (!isTpl) return { isTemplate: false, buttons: [] };

  const title = dataLevel?.title || dataLevel?.header?.text || dataLevel?.header || null;
  const footer = dataLevel?.footer?.text || dataLevel?.footer || null;
  const templateId = dataLevel?.template_id || raw?.template_id || null;

  let rawButtons: any[] = [];
  if (Array.isArray(dataLevel?.buttons)) {
    rawButtons = dataLevel.buttons;
  } else if (Array.isArray(raw?.data?.buttons)) {
    rawButtons = raw.data.buttons;
  } else if (Array.isArray(raw?.buttons)) {
    rawButtons = raw.buttons;
  }

  const buttons = rawButtons.map((b: any) => ({
    id: b.id || b.index || "",
    text: b.text || b.title || b.display_text || b.id || "Botón",
    type: b.type || "quick_reply",
    url: b.url || b.phone_number,
    phone: b.phone_number || b.phone,
  }));

  return {
    isTemplate: true,
    title,
    footer,
    templateId,
    buttons,
  };
}

export type InstanceItem = {
  id: string;
  instance_name: string;
  display_name: string | null;
  provider: string;
  status: string;
  paused?: boolean | null;
  phone_number_id: string | null;
  numero?: string | null;
};

export function channelFromProvider(provider?: string | null): CanalChat | null {
  if (provider === "meta_instagram") return "instagram";
  if (provider === "meta_messenger") return "messenger";
  if (provider === "telegram") return "telegram";
  if (provider === "dapi" || provider === "dapi_official" || provider === "oficial_meta" || provider === "official") return "whatsapp";
  return null;
}

export function instanceMatchesChannel(
  inst: { provider?: string | null; provider_type?: string | null } | null | undefined,
  channel: CanalChat
): boolean {
  if (!inst) return false;
  const prov = String(inst.provider || "").toLowerCase();
  if (channel === "instagram") return prov === "meta_instagram";
  if (channel === "messenger") return prov === "meta_messenger";
  if (channel === "telegram") return prov === "telegram";
  return !prov || prov === "dapi" || prov === "dapi_official" || prov === "oficial_meta" || prov === "official" || String(inst.provider_type || "").toLowerCase() === "dapi";
}

export function getChannel(card?: any, lastMsg?: Msg | null, fallbackMsgs?: Msg[]): CanalChat {
  const c = String((card as any)?.canal_chat || (card as any)?.canal_entrada || "").toLowerCase();
  if (c === "instagram" || c === "messenger" || c === "telegram") return c as CanalChat;

  if (lastMsg && lastMsg.status_envio !== "falha") {
    const fromLast = channelFromProvider(lastMsg.provider);
    if (fromLast) return fromLast;
  }

  if (fallbackMsgs && fallbackMsgs.length > 0) {
    let bestIn: Msg | null = null;
    let bestAny: Msg | null = null;
    for (const m of fallbackMsgs) {
      if (!m || m.status_envio === "falha") continue;
      if (!channelFromProvider(m.provider)) continue;
      if (!bestAny || +new Date(m.created_at) >= +new Date(bestAny.created_at)) bestAny = m;
      if (m.direcao === "entrada" && (!bestIn || +new Date(m.created_at) >= +new Date(bestIn.created_at))) {
        bestIn = m;
      }
    }
    const chosen = bestIn ?? bestAny;
    if (chosen) {
      const fromChosen = channelFromProvider(chosen.provider);
      if (fromChosen) return fromChosen;
    }
  }

  return "whatsapp";
}
export const INSTANCE_COLORS = [
  { border: "#10b981", bg: "#10b981", lightBg: "#ecfdf5", text: "#065f46", ring: "rgba(16,185,129,0.3)" }, // Emerald
  { border: "#0284c7", bg: "#0284c7", lightBg: "#f0f9ff", text: "#075985", ring: "rgba(2,132,199,0.3)" },  // Sky
  { border: "#8b5cf6", bg: "#8b5cf6", lightBg: "#f5f3ff", text: "#5b21b6", ring: "rgba(139,92,246,0.3)" }, // Violet
  { border: "#f59e0b", bg: "#f59e0b", lightBg: "#fffbeb", text: "#92400e", ring: "rgba(245,158,11,0.3)" }, // Amber
  { border: "#ec4899", bg: "#ec4899", lightBg: "#fdf2f8", text: "#9d174d", ring: "rgba(236,72,153,0.3)" }, // Pink
  { border: "#14b8a6", bg: "#14b8a6", lightBg: "#f0fdfa", text: "#115e59", ring: "rgba(20,184,166,0.3)" }, // Teal
];

export function getInstanceVisualMeta(
  instanceId?: string | null,
  provider?: string | null,
  instancesList: Array<{ id: string; instance_name: string; display_name: string | null; provider: string; status: string; phone_number_id: string | null; numero?: string | null }> = []
) {
  if (provider === "meta_instagram") {
    return { name: "Instagram", color: "#E1306C", lightBg: "#fdf2f8", text: "#9d174d", ring: "rgba(225,48,108,0.3)" };
  }
  if (provider === "meta_messenger") {
    return { name: "Messenger", color: "#0084FF", lightBg: "#eff6ff", text: "#1d4ed8", ring: "rgba(0,132,255,0.3)" };
  }
  if (provider === "telegram") {
    return { name: "Telegram", color: "#229ED9", lightBg: "#f0f9ff", text: "#0369a1", ring: "rgba(34,158,217,0.3)" };
  }
  if (!instanceId) return null;
  const waOnly = instancesList.filter((i) => !i.provider || i.provider === "dapi" || i.provider === "dapi_official" || i.provider === "oficial_meta" || i.provider === "official" || (i as any).provider_type === "dapi");
  const idxInWa = waOnly.findIndex((i) => i.id === instanceId);
  const idx = idxInWa >= 0 ? idxInWa : instancesList.findIndex((i) => i.id === instanceId);
  const inst = idxInWa >= 0 ? waOnly[idxInWa] : (idx >= 0 ? instancesList[idx] : null);
  const colorDef = INSTANCE_COLORS[(idx >= 0 ? idx : 0) % INSTANCE_COLORS.length] || INSTANCE_COLORS[0];
  const name = inst?.display_name || (inst?.numero ? `+${inst.numero}` : inst?.instance_name) || `Línea ${(idx >= 0 ? idx : 0) + 1}`;
  return {
    name,
    color: colorDef.border,
    lightBg: colorDef.lightBg,
    text: colorDef.text,
    ring: colorDef.ring,
    numero: inst?.numero,
  };
}




export type Filter = "todas" | "nao_lidas" | "minhas" | "equipe" | "grupos" | "sem_responsavel" | "ia_ativa" | "resolvidas" | "arquivadas";

export const FILTER_LABELS: Record<Filter, string> = {
  todas: "Todas as Mensagens",
  nao_lidas: "Aguardando Resposta",
  minhas: "Meus Atendimentos",
  equipe: "Em Atendimento (Equipe)",
  grupos: "Grupos",
  sem_responsavel: "Sem Responsável",
  ia_ativa: "Atendimento IA",
  resolvidas: "Encerradas",
  arquivadas: "Arquivadas",
};

// Filtros rápidos exibidos como chips acima da lista (uso diário)
export const QUICK_FILTERS: { key: Filter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "nao_lidas", label: "Não lidas" },
  { key: "minhas", label: "Minhas" },
  { key: "equipe", label: "Equipe" },
  { key: "grupos", label: "Grupos" },
];

// Atendente começa pelas conversas dele: Minhas, Não lidas, Grupos.
export const QUICK_FILTERS_ATENDENTE: { key: Filter; label: string }[] = [
  { key: "minhas", label: "Minhas" },
  { key: "nao_lidas", label: "Não lidas" },
  { key: "grupos", label: "Grupos" },
];

export type StageWithTipo = Stage & { tipo?: string; modo_atendimento?: string; pipeline_id?: string | null };
export interface PipelineOption { id: string; nome: string; tipo: string | null; ordem?: number };

/** Conversa de grupo do WhatsApp (o número é o JID do grupo). */
export const isGrupo = (numero: string) => numero.includes("@g.us");

export const numeroComparable = (numero: string) => {
  const digits = numero.replace(/\D/g, "");
  return digits.slice(-8);
};


// Keep typing, selection and IME composition local. Only a settled query updates the inbox.
export const InboxSearchInput = memo(function InboxSearchInput({
  onSearch,
}: {
  onSearch: (query: string) => void;
}) {
  const { t, language } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const label = t("chat.search_conversation", undefined, "Buscar conversas e mensagens...");
  const clearLabel = { pt: "Limpar busca", es: "Borrar búsqueda", en: "Clear search" }[language];

  useEffect(() => {
    if (composing) return;
    const query = draft.trim();
    if (!query) {
      startTransition(() => onSearch(""));
      return;
    }
    const timer = window.setTimeout(() => startTransition(() => onSearch(query)), 300);
    return () => window.clearTimeout(timer);
  }, [draft, composing, onSearch]);

  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
      <Input
        ref={input}
        placeholder={label}
        aria-label={label}
        value={draft}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={(event) => {
          setDraft(event.currentTarget.value);
          setComposing(false);
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        className="pl-9 pr-8 h-10 rounded-full bg-muted shadow-none border-transparent focus-visible:border-primary/50 text-base lg:text-[13px]"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setComposing(false);
            setDraft("");
            input.current?.focus({ preventScroll: true });
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 grid size-7 place-items-center text-muted-foreground hover:text-foreground"
          aria-label={clearLabel}
          title={clearLabel}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
});

export function DataRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[color:var(--panel)]">
      <span className="text-[11.5px] text-muted-foreground">{label}</span>
      <span className={`text-[12.5px] font-medium text-right ${mono ? "font-mono" : ""}`}>{value}</span>
    </div>
  );
}

export function MiniChip({ children, tone }: { children: React.ReactNode; tone: "brand" | "ai" | "human" | "done" | "warn" }) {
  const style: Record<string, string> = {
    brand: "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]",
    ai: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    human: "bg-muted text-muted-foreground",
    done: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold max-w-full truncate px-1.5 py-0.5 rounded-md ${style[tone]}`}
    >
      {children}
    </span>
  );
}

export function StageChip({ nome, cor }: { nome: string; cor: string | null }) {
  const c = cor || "#8AA89A";
  return (
    <span
      className="inline-flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-md text-foreground"
      style={{ backgroundColor: `${c}1a` }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: c }} />
      {nome}
    </span>
  );
}

// ============ Helpers de data ============
export function isSameDay(a: string, b: string) {
  const d1 = new Date(a); const d2 = new Date(b);
  return d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();
}
export function formatDaySeparator(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(); yest.setDate(today.getDate() - 1);
  const lang = getSavedLanguage();
  const locale = getLocaleCode(lang);
  if (isSameDay(iso, today.toISOString())) return lang === "es" ? "Hoy" : lang === "en" ? "Today" : "Hoje";
  if (isSameDay(iso, yest.toISOString())) return lang === "es" ? "Ayer" : lang === "en" ? "Yesterday" : "Ontem";
  return d.toLocaleDateString(locale, { day: "2-digit", month: "long", year: "numeric" });
}

// Formato estilo WhatsApp para a lista de conversas
export function formatListTimestamp(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  const lang = getSavedLanguage();
  const locale = getLocaleCode(lang);
  if (diffDays <= 0) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (diffDays === 1) return lang === "es" ? "Ayer" : lang === "en" ? "Yesterday" : "Ontem";
  if (diffDays < 7) {
    const w = d.toLocaleDateString(locale, { weekday: "long" });
    return w.charAt(0).toUpperCase() + w.slice(1).replace("-feira", "");
  }
  return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}
