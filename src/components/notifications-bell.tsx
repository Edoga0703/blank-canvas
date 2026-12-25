import { useLanguage } from "@/lib/i18n/context";
import { useEffect, useRef, useState } from "react";
import {
  Bell, UserPlus, PlugZap, Megaphone, LifeBuoy, CalendarClock, CheckCheck,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import { subscribeCompanyTable } from "@/lib/company-realtime-hub";
import { withJitter } from "@/lib/conversas-helpers";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";

type Tipo =
  | "lead_novo" | "conexao_caiu" | "campanha_finalizada"
  | "chamado_respondido" | "agendamento_proximo";

type Notif = {
  id: string;
  tipo: Tipo;
  titulo: string;
  descricao: string | null;
  link: string | null;
  lida_em: string | null;
  created_at: string;
};

const META: Record<Tipo, { icon: typeof Bell; label: string; tone: string }> = {
  lead_novo: { icon: UserPlus, label: "Lead novo", tone: "text-[color:var(--brand)] bg-[color:var(--brand)]/10" },
  conexao_caiu: { icon: PlugZap, label: "Conexão", tone: "text-destructive bg-destructive/10" },
  campanha_finalizada: { icon: Megaphone, label: "Campanha", tone: "text-emerald-600 bg-emerald-600/10" },
  chamado_respondido: { icon: LifeBuoy, label: "Suporte", tone: "text-amber-600 bg-amber-600/10" },
  agendamento_proximo: { icon: CalendarClock, label: "Agendamento", tone: "text-violet-600 bg-violet-600/10" },
};

function timeAgo(iso: string) {
  const s = Math.max(0, Math.floor((Date.now() - +new Date(iso)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}min`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function NotificationsBell({
  companyId,
  variant = "icon",
  onNavigate,
}: {
  companyId?: string | null;
  variant?: "icon" | "menu";
  onNavigate?: () => void;
}) {
  const { t, tr } = useLanguage();
  const metaLabel = (tipo: Tipo) => {
    switch (tipo) {
      case "lead_novo": return tr("Nuevo lead", "Lead novo", "New lead");
      case "conexao_caiu": return tr("Conexión", "Conexão", "Connection");
      case "campanha_finalizada": return tr("Campaña", "Campanha", "Campaign");
      case "chamado_respondido": return tr("Soporte", "Suporte", "Support");
      case "agendamento_proximo": return tr("Agendamiento", "Agendamento", "Appointment");
    }
  };
  const localizeNotifText = (raw: string | null | undefined): string => {
    if (!raw) return "";
    const trimmed = raw.trim();
    const low = trimmed.toLowerCase();
    if (low === "novo lead") return tr("Nuevo lead", "Novo lead", "New lead");
    if (low.startsWith("novo lead:")) {
      return `${tr("Nuevo lead", "Novo lead", "New lead")}:${trimmed.slice(trimmed.indexOf(":") + 1)}`;
    }
    if (low.startsWith("novo lead ")) {
      return `${tr("Nuevo lead", "Novo lead", "New lead")} ${trimmed.slice(10)}`;
    }
    if (low === "entrada no funil") return tr("Entrada al embudo", "Entrada no funil", "Entered pipeline");
    if (low.startsWith("entrada no funil")) {
      return `${tr("Entrada al embudo", "Entrada no funil", "Entered pipeline")}${trimmed.slice(16)}`;
    }
    if (low === "conexão desconectada" || low === "conexao desconectada") {
      return tr("Conexión desconectada", "Conexão desconectada", "Connection disconnected");
    }
    if (low === "campanha finalizada") {
      return tr("Campaña finalizada", "Campanha finalizada", "Campaign completed");
    }
    if (low === "agendamento próximo" || low === "agendamento proximo") {
      return tr("Cita próxima", "Agendamento próximo", "Upcoming appointment");
    }
    if (low === "chamado respondido") {
      return tr("Ticket respondido", "Chamado respondido", "Ticket replied");
    }
    return raw;
  };
  const [items, setItems] = useState<Notif[]>(() => getCachedNotifs(companyId));
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!companyId) {
      setItems([]);
      return;
    }
    setItems(getCachedNotifs(companyId));
    return subscribeSharedNotif(companyId, (nextItems) => {
      setItems(nextItems);
    });
  }, [companyId]);

  const unread = items.filter((n) => !n.lida_em).length;

  async function markRead(id: string) {
    if (!companyId) return;
    const now = new Date().toISOString();
    updateSharedNotifs(companyId, (prev) => prev.map((n) => (n.id === id ? { ...n, lida_em: now } : n)));
    await supabase.from("notificacao").update({ lida_em: now }).eq("id", id);
  }

  async function markAll() {
    if (!companyId) return;
    const ids = items.filter((n) => !n.lida_em).map((n) => n.id);
    if (!ids.length) return;
    const now = new Date().toISOString();
    updateSharedNotifs(companyId, (prev) => prev.map((n) => (n.lida_em ? n : { ...n, lida_em: now })));
    const uid = await resolveCachedUserId();
    let q = supabase.from("notificacao").update({ lida_em: now }).in("id", ids);
    if (uid) {
      q = q.or(`user_id.is.null,user_id.eq.${uid}`);
    }
    await q;
  }

  function openNotif(n: Notif) {
    void markRead(n.id);
    setOpen(false);
    if (!n.link) return;
    onNavigate?.();
    const [path, qs] = n.link.split("?");
    const search = qs
      ? Object.fromEntries(new URLSearchParams(qs).entries())
      : undefined;
    void navigate({ to: path, search: search as never });
  }

  const trigger =
    variant === "menu" ? (
          <button className="w-full flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent focus:bg-accent">
            <span className="flex items-center"><Bell className="size-4 mr-2" />{t("common.notifications", undefined, "Notificações")}</span>
            {unread > 0 && (
              <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-destructive text-white text-[10px] font-bold grid place-items-center">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
        ) : (
          <button
            title={t("common.notifications", undefined, "Notificações")}
            className="relative size-9 grid place-items-center rounded-full bg-[#f1f2f4] border-0 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 text-foreground hover:bg-[#292cff] hover:text-white transition-colors"
          >
            <Bell className="size-[16px]" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 grid place-items-center rounded-full bg-destructive text-white text-[10px] font-bold leading-none">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
    );

  const list =
    items.length === 0 ? (
      <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">
        {tr("Sin notificaciones por aquí", "Nenhuma notificação por aqui", "No notifications yet")}
      </div>
    ) : (
      <div className={isMobile ? "overflow-y-auto overscroll-contain" : "max-h-[min(60vh,320px)] overflow-y-auto overscroll-contain"}>
        {items.map((n) => {
          const meta = META[n.tipo] ?? META.lead_novo;
          const Icon = meta.icon;
          return (
            <button
              key={n.id}
              onClick={() => openNotif(n)}
              className={`w-full text-left flex items-center gap-2 px-3 py-2.5 hover:bg-accent/50 border-b border-[color:var(--hairline)] last:border-0 ${n.lida_em ? "opacity-60" : ""}`}
            >
              <span className={`size-6 rounded-full grid place-items-center shrink-0 ${meta.tone}`}>
                <Icon className="size-3" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5">
                  <span className="text-[12.5px] font-semibold truncate">{localizeNotifText(n.titulo)}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground shrink-0">{timeAgo(n.created_at)}</span>
                </span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  {localizeNotifText(n.descricao) || metaLabel(n.tipo)}
                </span>
              </span>
              {!n.lida_em && <span className="size-1.5 rounded-full bg-[color:var(--brand)] shrink-0" />}
            </button>
          );
        })}
      </div>
    );

  const header = (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <span className="text-[13px] font-semibold">{t("common.notifications", undefined, "Notificações")}</span>
      {unread > 0 && (
        <button
          onClick={(e) => { e.preventDefault(); void markAll(); }}
          className="text-[11px] font-medium text-[color:var(--brand)] hover:underline inline-flex items-center gap-1 shrink-0"
        >
          <CheckCheck className="size-3" /> {tr("Marcar todas", "Marcar todas", "Mark all")}
        </button>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          className="p-0 rounded-t-2xl max-h-[75vh] flex flex-col pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{t("common.notifications", undefined, "Notificações")}</SheetTitle>
          </SheetHeader>
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-muted-foreground/30" />
          {header}
          <div className="border-t border-[color:var(--hairline)] flex-1 min-h-0 overflow-y-auto">{list}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        avoidCollisions
        className="w-[min(20rem,calc(100vw-2rem))] p-0 overflow-hidden"
      >
        <DropdownMenuLabel className="p-0">{header}</DropdownMenuLabel>
        <DropdownMenuSeparator className="my-0" />
        {list}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

let cachedUserId: string | null | undefined;
let userIdPromise: Promise<string | null> | null = null;

async function resolveCachedUserId(): Promise<string | null> {
  if (cachedUserId !== undefined) return cachedUserId;
  if (!userIdPromise) {
    userIdPromise = supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (data.session?.user?.id) return data.session.user.id;
        const { data: auth } = await supabase.auth.getUser();
        return auth?.user?.id ?? null;
      })
      .catch(() => null)
      .then((uid) => {
        cachedUserId = uid;
        userIdPromise = null;
        return uid;
      });
  }
  return userIdPromise;
}

const sharedNotifHub = new Map<
  string,
  {
    items: Notif[];
    loaded: boolean;
    inflight: Promise<void> | null;
    listeners: Set<(items: Notif[]) => void>;
    timerId: number | null;
    unsubHub: (() => void) | null;
    alive: boolean;
  }
>();

registerTenantCacheReset(() => {
  cachedUserId = undefined;
  userIdPromise = null;
  for (const entry of sharedNotifHub.values()) {
    entry.alive = false;
    if (entry.timerId !== null) window.clearTimeout(entry.timerId);
    entry.unsubHub?.();
  }
  sharedNotifHub.clear();
});

function getCachedNotifs(companyId?: string | null): Notif[] {
  if (!companyId) return [];
  return sharedNotifHub.get(companyId)?.items ?? [];
}

function updateSharedNotifs(companyId: string, updater: (prev: Notif[]) => Notif[]) {
  const entry = sharedNotifHub.get(companyId);
  if (!entry) return;
  entry.items = updater(entry.items);
  for (const fn of entry.listeners) fn(entry.items);
}

function fetchSharedNotifs(companyId: string): Promise<void> {
  const entry = sharedNotifHub.get(companyId);
  if (!entry) return Promise.resolve();
  if (entry.inflight) return entry.inflight;

  entry.inflight = (async () => {
    try {
      const uid = await resolveCachedUserId();
      let q = supabase
        .from("notificacao")
        .select("id,tipo,titulo,descricao,link,lida_em,created_at")
        .eq("company_id", companyId);
      if (uid) {
        q = q.or(`user_id.is.null,user_id.eq.${uid}`);
      }
      const { data } = await q.order("created_at", { ascending: false }).limit(20);
      const cur = sharedNotifHub.get(companyId);
      if (!cur) return;
      cur.items = (data ?? []) as Notif[];
      cur.loaded = true;
      for (const fn of cur.listeners) fn(cur.items);
    } finally {
      const cur = sharedNotifHub.get(companyId);
      if (cur) cur.inflight = null;
    }
  })();

  return entry.inflight;
}

function subscribeSharedNotif(companyId: string, onItems: (items: Notif[]) => void): () => void {
  let entry = sharedNotifHub.get(companyId);
  if (!entry) {
    const listeners = new Set<(items: Notif[]) => void>();
    const created: {
      items: Notif[];
      loaded: boolean;
      inflight: Promise<void> | null;
      listeners: Set<(items: Notif[]) => void>;
      timerId: number | null;
      unsubHub: (() => void) | null;
      alive: boolean;
    } = {
      items: [],
      loaded: false,
      inflight: null,
      listeners,
      timerId: null,
      unsubHub: null,
      alive: true,
    };

    const scheduleTick = () => {
      if (!created.alive) return;
      created.timerId = window.setTimeout(() => {
        if (!created.alive) return;
        if (!document.hidden) void fetchSharedNotifs(companyId);
        scheduleTick();
      }, withJitter(60_000));
    };
    scheduleTick();

    created.unsubHub = subscribeCompanyTable(
      companyId,
      "notificacao",
      (ev) => {
        const targetUid = ev.new?.user_id;
        if (targetUid && cachedUserId && targetUid !== cachedUserId) return;
        void fetchSharedNotifs(companyId);
      },
      ["INSERT"],
    );

    entry = created;
    sharedNotifHub.set(companyId, entry);
  }
  entry.listeners.add(onItems);
  if (entry.loaded) {
    onItems(entry.items);
  } else {
    void fetchSharedNotifs(companyId);
  }

  return () => {
    const cur = sharedNotifHub.get(companyId);
    if (!cur) return;
    cur.listeners.delete(onItems);
    if (cur.listeners.size === 0) {
      cur.alive = false;
      if (cur.timerId !== null) window.clearTimeout(cur.timerId);
      cur.unsubHub?.();
      sharedNotifHub.delete(companyId);
    }
  };
}
