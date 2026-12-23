import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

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

let unreadCache: { cid: string; onlyOwnerId: string | null; userId: string | null; count: number; at: number } | null = null;

/**
 * Conta conversas cuja última mensagem é de entrada E ainda não foi "lida"
 * (aberta) pelo usuário atual neste navegador.
 */
export function useUnreadConversations(
  companyId?: string | null,
  opts?: { onlyOwnerId?: string | null; userId?: string | null },
) {
  const onlyOwnerId = opts?.onlyOwnerId ?? null;
  const userId = opts?.userId ?? null;
  const [count, setCount] = useState(() => {
    if (companyId && unreadCache && unreadCache.cid === companyId && unreadCache.onlyOwnerId === onlyOwnerId && unreadCache.userId === userId) {
      return unreadCache.count;
    }
    return 0;
  });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!companyId) { setCount(0); return; }
    const cid = companyId;
    let cancelled = false;

    async function load() {
      // Se foi consultado há menos de 10s e não foi por evento novo, usa cache
      if (unreadCache && unreadCache.cid === cid && unreadCache.onlyOwnerId === onlyOwnerId && unreadCache.userId === userId && Date.now() - unreadCache.at < 10000) {
        setCount(unreadCache.count);
        return;
      }

      const MSG_PAGE = 1000;
      const latest = new Map<string, { direcao: string; created_at: string }>();
      for (let from = 0; from < 5000; from += MSG_PAGE) {
        const { data, error } = await supabase
          .from("mensagens")
          .select("numero,direcao,created_at")
          .eq("company_id", cid)
          .order("created_at", { ascending: false })
          .range(from, from + MSG_PAGE - 1);
        if (cancelled || error || !data) return;
        for (const m of data as any[]) {
          // Grupos têm aba própria e não contam como atendimento aberto.
          if (String(m.numero).includes("@g.us")) continue;
          if (!latest.has(m.numero)) latest.set(m.numero, { direcao: m.direcao, created_at: m.created_at });
        }
        if (data.length < MSG_PAGE) break;
      }
      // Quando o usuário só enxerga o que é dele, filtra direto no PostgREST e evita truncamento em tenants grandes.
      let permitidos: Set<string> | null = null;
      if (onlyOwnerId) {
        const PAGE = 1000;
        const ownedNumbers: string[] = [];
        for (let from = 0; from < 20000; from += PAGE) {
          const { data: cards, error } = await supabase
            .from("crm_cards")
            .select("numero")
            .eq("company_id", cid)
            .or(`owner_id.eq.${onlyOwnerId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${onlyOwnerId})`)
            .order("id", { ascending: true })
            .range(from, from + PAGE - 1);
          if (cancelled || error || !cards) break;
          for (const c of cards as any[]) {
            if (c.numero) ownedNumbers.push(c.numero as string);
          }
          if (cards.length < PAGE) break;
        }
        if (cancelled) return;
        permitidos = new Set(ownedNumbers);
      }
      const readMap = getConvReadMap(cid, userId);
      let c = 0;
      for (const [numero, info] of latest.entries()) {
        if (permitidos && !permitidos.has(numero)) continue;
        if (readMap[numero] === CONV_FORCE_UNREAD) { c++; continue; }
        if (info.direcao !== "entrada") continue;
        const readAt = readMap[numero];
        if (!readAt || new Date(readAt).getTime() < new Date(info.created_at).getTime()) c++;
      }
      for (const [numero, mark] of Object.entries(readMap)) {
        if (mark !== CONV_FORCE_UNREAD) continue;
        if (latest.has(numero) || numero.includes("@g.us")) continue;
        if (permitidos && !permitidos.has(numero)) continue;
        c++;
      }
      unreadCache = { cid, onlyOwnerId, userId, count: c, at: Date.now() };
      setCount(c);
    }

    function scheduleReload() {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (unreadCache) unreadCache.at = 0;
        void load();
      }, 1500);
    }

    void load();
    const ch = supabase
      .channel(`unread:${cid}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "mensagens", filter: `company_id=eq.${cid}` },
        () => { scheduleReload(); },
      )
      .subscribe();

    const onRead = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.companyId === cid) scheduleReload();
    };
    window.addEventListener("conv-read-changed", onRead);

    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      supabase.removeChannel(ch);
      window.removeEventListener("conv-read-changed", onRead);
    };
  }, [companyId, onlyOwnerId, userId]);

  return count;
}
