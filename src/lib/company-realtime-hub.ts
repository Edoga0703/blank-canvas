// NO-REINTRODUCIR: No abrir supabase.channel() sueltos en src/routes/app/*.
// Todas las pantallas de /app/* deben suscribirse a este hub único por empresa
// y NO añadir canales Presence de "escribiendo..." (ver docs/PROHIBICIONES_AGENTES.md).
import { supabase as defaultSupabase } from "@/integrations/supabase/client";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";

export type HubTable =
  | "mensagens"
  | "crm_cards"
  | "crm_stage"
  | "contact_pause"
  | "chat_internal_notes"
  | "whatsapp_instances"
  | "agent_config"
  | "notificacao";

export type HubEventType = "INSERT" | "UPDATE" | "DELETE";
export type HubStatus = "CONNECTING" | "SUBSCRIBED" | "TIMED_OUT" | "CHANNEL_ERROR" | "CLOSED";

export interface HubChangeEvent<T = Record<string, any>> {
  table: HubTable;
  eventType: HubEventType;
  new: T | null;
  old: Partial<T> | null;
}

type TableListener = {
  table: HubTable;
  events?: Set<HubEventType>;
  fn: (ev: HubChangeEvent) => void;
};

type StatusListener = (status: HubStatus, prev: HubStatus) => void;

type RealtimeClientLike = {
  channel: (name: string) => any;
  removeChannel: (ch: any) => any;
};

interface HubEntry {
  companyId: string;
  channel: any;
  status: HubStatus;
  tableListeners: Set<TableListener>;
  statusListeners: Set<StatusListener>;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_GRACE_MS = 2000;

export function createCompanyRealtimeHub(
  client: RealtimeClientLike = defaultSupabase as unknown as RealtimeClientLike,
  graceMs = DEFAULT_GRACE_MS,
) {
  const entries = new Map<string, HubEntry>();

  function normalizeStatus(raw: string): HubStatus {
    if (raw === "SUBSCRIBED") return "SUBSCRIBED";
    if (raw === "TIMED_OUT") return "TIMED_OUT";
    if (raw === "CHANNEL_ERROR") return "CHANNEL_ERROR";
    if (raw === "CLOSED") return "CLOSED";
    return "CONNECTING";
  }

  function dispatchEvent(entry: HubEntry, table: HubTable, payload: any) {
    const rawType = String(payload?.eventType || "").toUpperCase();
    const eventType: HubEventType =
      rawType === "INSERT" || rawType === "UPDATE" || rawType === "DELETE"
        ? rawType
        : "UPDATE";
    const ev: HubChangeEvent = {
      table,
      eventType,
      new: (payload?.new as Record<string, any> | undefined) ?? null,
      old: (payload?.old as Record<string, any> | undefined) ?? null,
    };

    for (const sub of Array.from(entry.tableListeners)) {
      if (sub.table !== table) continue;
      if (sub.events && !sub.events.has(eventType)) continue;
      try {
        sub.fn(ev);
      } catch (err) {
        console.error(`[company-realtime-hub] listener error on ${table}:`, err);
      }
    }
  }

  function ensureEntry(companyId: string): HubEntry {
    const existing = entries.get(companyId);
    if (existing) {
      if (existing.closeTimer) {
        clearTimeout(existing.closeTimer);
        existing.closeTimer = null;
      }
      return existing;
    }

    const entry: HubEntry = {
      companyId,
      channel: null,
      status: "CONNECTING",
      tableListeners: new Set(),
      statusListeners: new Set(),
      closeTimer: null,
    };

    const filter = `company_id=eq.${companyId}`;
    try {
      const ch = client
        .channel(`company-hub:${companyId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "mensagens", filter },
          (p: any) => dispatchEvent(entry, "mensagens", { ...p, eventType: p?.eventType || "INSERT" }),
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "mensagens", filter },
          (p: any) => dispatchEvent(entry, "mensagens", { ...p, eventType: p?.eventType || "UPDATE" }),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "crm_cards", filter },
          (p: any) => dispatchEvent(entry, "crm_cards", p),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "crm_stage", filter },
          (p: any) => dispatchEvent(entry, "crm_stage", p),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "contact_pause", filter },
          (p: any) => dispatchEvent(entry, "contact_pause", p),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "chat_internal_notes", filter },
          (p: any) => dispatchEvent(entry, "chat_internal_notes", p),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "whatsapp_instances", filter },
          (p: any) => dispatchEvent(entry, "whatsapp_instances", p),
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "agent_config", filter },
          (p: any) => dispatchEvent(entry, "agent_config", { ...p, eventType: p?.eventType || "UPDATE" }),
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notificacao", filter },
          (p: any) => dispatchEvent(entry, "notificacao", { ...p, eventType: p?.eventType || "INSERT" }),
        );

      ch.subscribe((rawStatus: string) => {
        const next = normalizeStatus(rawStatus);
        const prev = entry.status;
        if (next === prev) return;
        entry.status = next;
        for (const fn of Array.from(entry.statusListeners)) {
          try {
            fn(next, prev);
          } catch (err) {
            console.error("[company-realtime-hub] status listener error:", err);
          }
        }
      });

      entry.channel = ch;
    } catch (err) {
      console.warn("[company-realtime-hub] realtime unavailable:", err);
      entry.status = "CHANNEL_ERROR";
      entry.channel = null;
    }

    entries.set(companyId, entry);
    return entry;
  }

  function scheduleCleanupIfUnused(entry: HubEntry) {
    if (entry.tableListeners.size > 0 || entry.statusListeners.size > 0) return;
    if (entry.closeTimer) return;

    const finalize = () => {
      entry.closeTimer = null;
      if (entry.tableListeners.size > 0 || entry.statusListeners.size > 0) return;
      if (entries.get(entry.companyId) !== entry) return;
      entries.delete(entry.companyId);
      if (entry.channel) {
        try {
          void client.removeChannel(entry.channel);
        } catch {
          /* noop */
        }
      }
    };

    if (graceMs <= 0) {
      finalize();
    } else {
      entry.closeTimer = setTimeout(finalize, graceMs);
    }
  }

  function subscribeCompanyTable(
    companyId: string,
    table: HubTable,
    listener: (ev: HubChangeEvent) => void,
    events?: HubEventType[],
  ): () => void {
    if (!companyId) return () => {};
    const entry = ensureEntry(companyId);
    const sub: TableListener = {
      table,
      events: events && events.length > 0 ? new Set(events) : undefined,
      fn: listener,
    };
    entry.tableListeners.add(sub);

    return () => {
      entry.tableListeners.delete(sub);
      scheduleCleanupIfUnused(entry);
    };
  }

  function subscribeCompanyHubStatus(
    companyId: string,
    listener: StatusListener,
  ): () => void {
    if (!companyId) return () => {};
    const entry = ensureEntry(companyId);
    entry.statusListeners.add(listener);

    return () => {
      entry.statusListeners.delete(listener);
      scheduleCleanupIfUnused(entry);
    };
  }

  function getCompanyHubStatus(companyId: string): HubStatus {
    return entries.get(companyId)?.status ?? "CLOSED";
  }

  function resetCompanyHub(companyId?: string): void {
    const targets = companyId
      ? entries.has(companyId)
        ? [entries.get(companyId)!]
        : []
      : Array.from(entries.values());

    for (const entry of targets) {
      if (entry.closeTimer) {
        clearTimeout(entry.closeTimer);
        entry.closeTimer = null;
      }
      entries.delete(entry.companyId);
      entry.tableListeners.clear();
      entry.statusListeners.clear();
      entry.status = "CLOSED";
      if (entry.channel) {
        try {
          void client.removeChannel(entry.channel);
        } catch {
          /* noop */
        }
      }
    }
  }

  return {
    subscribeCompanyTable,
    subscribeCompanyHubStatus,
    getCompanyHubStatus,
    resetCompanyHub,
    _activeChannelCount: () => entries.size,
  };
}

const defaultHub = createCompanyRealtimeHub();

export const subscribeCompanyTable = defaultHub.subscribeCompanyTable;
export const subscribeCompanyHubStatus = defaultHub.subscribeCompanyHubStatus;
export const getCompanyHubStatus = defaultHub.getCompanyHubStatus;
export const resetCompanyHub = defaultHub.resetCompanyHub;

registerTenantCacheReset((companyId) => {
  resetCompanyHub(companyId);
});
