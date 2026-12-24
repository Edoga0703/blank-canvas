import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { subscribeCompanyHubStatus, subscribeCompanyTable } from "@/lib/company-realtime-hub";
import { withJitter } from "@/lib/conversas-helpers";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";

// Clave por usuario: en un navegador compartido, el estado leído/no leído de
// un agente no debe pisar el de otro. Sin userId se usa la clave legada.
const readKey = (cid: string, userId?: string | null) =>
  userId ? `conv-read:${cid}:${userId}` : `conv-read:${cid}`;

function readStoredMap(key: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; }
  catch { return {}; }
}

export function getConvReadMap(companyId: string, userId?: string | null): Record<string, string> {
  if (typeof window === "undefined") return {};
  if (!userId) return readStoredMap(readKey(companyId));
  // Migración suave: la clave legada (compartida) es la base y la del usuario
  // manda encima; así el conteo no salta al desplegar y luego diverge por
  // usuario a medida que cada uno marca leído/no leído.
  return { ...readStoredMap(readKey(companyId)), ...readStoredMap(readKey(companyId, userId)) };
}

export function markConvRead(companyId: string, numero: string, when: string = new Date().toISOString(), userId?: string | null) {
  if (typeof window === "undefined" || !companyId || !numero) return;
  const map = getConvReadMap(companyId, userId);
  map[numero] = when;
  try { localStorage.setItem(readKey(companyId, userId), JSON.stringify(map)); } catch {}
  try { window.dispatchEvent(new CustomEvent("conv-read-changed", { detail: { companyId, numero } })); } catch {}
}

/** Sentinela: conversa marcada manualmente como "não lida" (estilo WhatsApp). */
export const CONV_FORCE_UNREAD = "force-unread";

export function markConvUnread(companyId: string, numero: string, userId?: string | null) {
  if (typeof window === "undefined" || !companyId || !numero) return;
  const map = getConvReadMap(companyId, userId);
  map[numero] = CONV_FORCE_UNREAD;
  try { localStorage.setItem(readKey(companyId, userId), JSON.stringify(map)); } catch {}
  try { window.dispatchEvent(new CustomEvent("conv-read-changed", { detail: { companyId, numero } })); } catch {}
}

export interface LatestMsgInfo {
  direcao: string;
  created_at: string;
}

/**
 * Função pura: calcula o total de conversas não lidas em memória (0 ms, 0 queries).
 * Preserva integralmente CONV_FORCE_UNREAD (dentro e fora de latestByNumero),
 * ignora grupos (@g.us) e respeita o filtro `permitidos` (onlyOwnerId).
 */
export function computeUnreadCount(
  latestByNumero: Map<string, LatestMsgInfo>,
  permitidos: Set<string> | null,
  readMap: Record<string, string>,
): number {
  let c = 0;
  for (const [numero, info] of latestByNumero.entries()) {
    if (numero.includes("@g.us")) continue;
    if (permitidos && !permitidos.has(numero)) continue;
    const mark = readMap[numero];
    if (mark === CONV_FORCE_UNREAD) {
      c++;
      continue;
    }
    if (info.direcao !== "entrada") continue;
    if (!mark || Date.parse(mark) < Date.parse(info.created_at)) c++;
  }
  for (const [numero, mark] of Object.entries(readMap)) {
    if (mark !== CONV_FORCE_UNREAD) continue;
    if (latestByNumero.has(numero) || numero.includes("@g.us")) continue;
    if (permitidos && !permitidos.has(numero)) continue;
    c++;
  }
  return c;
}

export function isCardAllowedForOwner(
  card: { owner_id?: string | null; transfer_status?: string | null; transfer_para_user_id?: string | null } | null | undefined,
  onlyOwnerId: string,
): boolean {
  if (!card) return false;
  return (
    card.owner_id === onlyOwnerId ||
    (card.transfer_status === "pendente" && card.transfer_para_user_id === onlyOwnerId)
  );
}

/**
 * Aplica um INSERT de mensagem recebido via Realtime no mapa incremental em memória.
 * Retorna true se o estado mudou.
 */
export function applyUnreadMessageInsert(
  latestByNumero: Map<string, LatestMsgInfo>,
  row: { numero?: string | null; direcao?: string | null; created_at?: string | null } | null | undefined,
): boolean {
  const numero = row?.numero ? String(row.numero) : "";
  if (!numero || numero.includes("@g.us")) return false;
  const createdAt = row?.created_at ? String(row.created_at) : new Date().toISOString();
  const direcao = String(row?.direcao ?? "");
  const existing = latestByNumero.get(numero);
  if (existing && Date.parse(existing.created_at) > Date.parse(createdAt)) {
    return false;
  }
  latestByNumero.set(numero, { direcao, created_at: createdAt });
  return true;
}

/**
 * Aplica evento Realtime de `crm_cards` no conjunto `permitidos` (onlyOwnerId).
 * Retorna true se `permitidos` foi alterado.
 */
export function applyUnreadCardEvent(
  permitidos: Set<string>,
  eventType: "INSERT" | "UPDATE" | "DELETE",
  newRow: Record<string, any> | null,
  oldRow: Record<string, any> | null,
  onlyOwnerId: string,
): boolean {
  const numero = String(newRow?.numero ?? oldRow?.numero ?? "");
  if (!numero || numero.includes("@g.us")) return false;
  if (eventType === "DELETE") {
    return permitidos.delete(numero);
  }
  const allowed = isCardAllowedForOwner(newRow, onlyOwnerId);
  if (allowed) {
    if (permitidos.has(numero)) return false;
    permitidos.add(numero);
    return true;
  }
  return permitidos.delete(numero);
}

interface UnreadStoreEntry {
  cid: string;
  onlyOwnerId: string | null;
  userId: string | null;
  latestByNumero: Map<string, LatestMsgInfo>;
  permitidos: Set<string> | null;
  initialized: boolean;
  lastFullSyncAt: number;
  count: number;
  inflightSync: Promise<void> | null;
  checkingNumeros: Set<string>;
  listeners: Set<(n: number) => void>;
}

const unreadStore = new Map<string, UnreadStoreEntry>();
const INITIAL_MSG_LIMIT = 2000;
const MSG_PAGE = 1000;
const RESYNC_INTERVAL_MS = 9 * 60_000; // 9 min ±15% jitter

function storeKey(cid: string, onlyOwnerId: string | null, userId: string | null): string {
  return `${cid}:${onlyOwnerId ?? "*"}:${userId ?? "*"}`;
}

function getOrCreateEntry(cid: string, onlyOwnerId: string | null, userId: string | null): UnreadStoreEntry {
  const key = storeKey(cid, onlyOwnerId, userId);
  let entry = unreadStore.get(key);
  if (!entry) {
    entry = {
      cid,
      onlyOwnerId,
      userId,
      latestByNumero: new Map(),
      permitidos: onlyOwnerId ? new Set() : null,
      initialized: false,
      lastFullSyncAt: 0,
      count: 0,
      inflightSync: null,
      checkingNumeros: new Set(),
      listeners: new Set(),
    };
    unreadStore.set(key, entry);
  }
  return entry;
}

function recomputeAndEmit(entry: UnreadStoreEntry) {
  const readMap = getConvReadMap(entry.cid, entry.userId);
  const next = computeUnreadCount(entry.latestByNumero, entry.permitidos, readMap);
  entry.count = next;
  for (const fn of entry.listeners) {
    try { fn(next); } catch { /* noop */ }
  }
}

async function runFullSync(entry: UnreadStoreEntry, force = false): Promise<void> {
  if (!force && entry.initialized && Date.now() - entry.lastFullSyncAt < 30_000) {
    recomputeAndEmit(entry);
    return;
  }
  if (entry.inflightSync) return entry.inflightSync;

  entry.inflightSync = (async () => {
    try {
      const latest = new Map<string, LatestMsgInfo>();
      for (let from = 0; from < INITIAL_MSG_LIMIT; from += MSG_PAGE) {
        const { data, error } = await supabase
          .from("mensagens")
          .select("numero,direcao,created_at")
          .eq("company_id", entry.cid)
          .order("created_at", { ascending: false })
          .range(from, from + MSG_PAGE - 1);
        if (error || !data) return;
        for (const m of data as any[]) {
          if (!m?.numero || String(m.numero).includes("@g.us")) continue;
          if (!latest.has(m.numero)) {
            latest.set(m.numero, { direcao: m.direcao, created_at: m.created_at });
          }
        }
        if (data.length < MSG_PAGE) break;
      }

      let permitidos: Set<string> | null = null;
      if (entry.onlyOwnerId) {
        const PAGE = 1000;
        const ownedNumbers: string[] = [];
        for (let from = 0; from < 20000; from += PAGE) {
          const { data: cards, error } = await supabase
            .from("crm_cards")
            .select("numero")
            .eq("company_id", entry.cid)
            .or(`owner_id.eq.${entry.onlyOwnerId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${entry.onlyOwnerId})`)
            .order("id", { ascending: true })
            .range(from, from + PAGE - 1);
          if (error || !cards) break;
          for (const c of cards as any[]) {
            if (c.numero) ownedNumbers.push(c.numero as string);
          }
          if (cards.length < PAGE) break;
        }
        permitidos = new Set(ownedNumbers);
      }

      // Mescla preservando eventos Realtime mais recentes chegados durante o sync
      for (const [num, cur] of entry.latestByNumero.entries()) {
        const fetched = latest.get(num);
        if (!fetched || Date.parse(cur.created_at) > Date.parse(fetched.created_at)) {
          latest.set(num, cur);
        }
      }

      entry.latestByNumero = latest;
      entry.permitidos = permitidos;
      entry.initialized = true;
      entry.lastFullSyncAt = Date.now();
      recomputeAndEmit(entry);
    } finally {
      entry.inflightSync = null;
    }
  })();

  return entry.inflightSync;
}

async function checkSingleCardPermission(entry: UnreadStoreEntry, numero: string): Promise<void> {
  if (!entry.onlyOwnerId || !entry.permitidos) return;
  if (entry.permitidos.has(numero) || entry.checkingNumeros.has(numero)) return;
  entry.checkingNumeros.add(numero);
  try {
    const { data, error } = await supabase
      .from("crm_cards")
      .select("numero,owner_id,transfer_status,transfer_para_user_id")
      .eq("company_id", entry.cid)
      .eq("numero", numero)
      .limit(1)
      .maybeSingle();
    if (error || !data) return;
    if (isCardAllowedForOwner(data as any, entry.onlyOwnerId)) {
      entry.permitidos.add(numero);
      recomputeAndEmit(entry);
    }
  } finally {
    entry.checkingNumeros.delete(numero);
  }
}

export function resetUnreadConversationsCache(companyId?: string) {
  if (companyId) {
    for (const [k, v] of unreadStore.entries()) {
      if (v.cid === companyId) unreadStore.delete(k);
    }
    return;
  }
  unreadStore.clear();
}

registerTenantCacheReset(resetUnreadConversationsCache);

/**
 * Conta conversas cuja última mensagem é de entrada E ainda não foi "lida"
 * (aberta) pelo usuário atual neste navegador.
 * Atualização incremental em memória (0 queries por mensagem/clique) via Hub Realtime.
 */
export function useUnreadConversations(
  companyId?: string | null,
  opts?: { onlyOwnerId?: string | null; userId?: string | null },
) {
  const onlyOwnerId = opts?.onlyOwnerId ?? null;
  const userId = opts?.userId ?? null;
  const [count, setCount] = useState(() => {
    if (!companyId) return 0;
    return unreadStore.get(storeKey(companyId, onlyOwnerId, userId))?.count ?? 0;
  });

  useEffect(() => {
    if (!companyId) {
      setCount(0);
      return;
    }
    const cid = companyId;
    const entry = getOrCreateEntry(cid, onlyOwnerId, userId);
    let alive = true;
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;

    const onCount = (n: number) => {
      if (alive) setCount(n);
    };
    entry.listeners.add(onCount);
    if (entry.initialized) {
      recomputeAndEmit(entry);
    } else {
      void runFullSync(entry, false);
    }

    // Mensagens novas via Hub unificado -> atualização O(1) em memória (0 queries)
    const unsubMsgs = subscribeCompanyTable(
      cid,
      "mensagens",
      (ev) => {
        const row = ev.new as { numero?: string | null; direcao?: string | null; created_at?: string | null } | null;
        if (!applyUnreadMessageInsert(entry.latestByNumero, row)) return;
        const numero = row?.numero ? String(row.numero) : "";
        if (entry.onlyOwnerId && entry.permitidos && numero && !entry.permitidos.has(numero)) {
          // Verificação pontual 1-row (nunca varre 20.000 cards)
          void checkSingleCardPermission(entry, numero);
        }
        recomputeAndEmit(entry);
      },
      ["INSERT"],
    );

    // Quando onlyOwnerId está ativo, mantém `permitidos` sincronizado via crm_cards do Hub
    const unsubCards = onlyOwnerId
      ? subscribeCompanyTable(cid, "crm_cards", (ev) => {
          if (!entry.permitidos) entry.permitidos = new Set();
          if (applyUnreadCardEvent(entry.permitidos, ev.eventType, ev.new, ev.old, onlyOwnerId)) {
            recomputeAndEmit(entry);
          }
        })
      : () => {};

    // Resync defensivo apenas ao reconectar após queda real do WebSocket
    const unsubStatus = subscribeCompanyHubStatus(cid, (next, prev) => {
      if (
        next === "SUBSCRIBED" &&
        (prev === "CHANNEL_ERROR" || prev === "TIMED_OUT" || prev === "CLOSED")
      ) {
        void runFullSync(entry, true);
      }
    });

    // Clique / marcação manual -> recálculo instantâneo em 0 ms (0 queries)
    const onRead = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.companyId === cid) recomputeAndEmit(entry);
    };
    window.addEventListener("conv-read-changed", onRead);

    // Sincronização multi-aba via localStorage (0 queries)
    const expectedPrefix = `conv-read:${cid}`;
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith(expectedPrefix)) {
        recomputeAndEmit(entry);
      }
    };
    window.addEventListener("storage", onStorage);

    // Resync periódico defensivo (9 min ±15% jitter) apenas em aba visível
    const scheduleResync = () => {
      if (!alive) return;
      resyncTimer = setTimeout(() => {
        if (!alive) return;
        if (typeof document === "undefined" || !document.hidden) {
          void runFullSync(entry, true);
        }
        scheduleResync();
      }, withJitter(RESYNC_INTERVAL_MS));
    };
    scheduleResync();

    return () => {
      alive = false;
      if (resyncTimer) clearTimeout(resyncTimer);
      entry.listeners.delete(onCount);
      unsubMsgs();
      unsubCards();
      unsubStatus();
      window.removeEventListener("conv-read-changed", onRead);
      window.removeEventListener("storage", onStorage);
    };
  }, [companyId, onlyOwnerId, userId]);

  return count;
}
