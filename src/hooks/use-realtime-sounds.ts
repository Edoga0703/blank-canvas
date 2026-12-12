import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { playNewLeadSound, playNewMessageSound } from "@/lib/alert-sounds";
import { isGroupPrefNote, setCachedGroupPreferences, shouldMuteGroupNotification } from "@/lib/group-prefs";
import { getGroupPreferences } from "@/lib/grupos.functions";

const MUTE_KEY = "app_sounds_muted";
const EVT = "app-sounds-muted-changed";

export function isSoundsMuted() {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(MUTE_KEY) === "1";
}

export function useSoundsMuted() {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(isSoundsMuted());
    const on = () => setMuted(isSoundsMuted());
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);

  const toggle = useCallback(() => {
    const next = !isSoundsMuted();
    try { localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* noop */ }
    setMuted(next);
    try { window.dispatchEvent(new Event(EVT)); } catch { /* noop */ }
  }, []);

  return { muted, toggle };
}

/**
 * Toca sons distintos para: lead novo (crm_cards insert) e
 * mensagem nova de entrada em qualquer conversa (mensagens insert).
 */
export function useRealtimeSounds(companyId?: string | null) {
  const lastPlay = useRef(0);
  const fetchGroupPrefs = useServerFn(getGroupPreferences);

  useEffect(() => {
    if (!companyId) return;
    const cid = companyId;
    let cancelled = false;

    const refreshGroupPrefs = () => {
      void fetchGroupPrefs()
        .then((prefs) => {
          if (!cancelled && prefs) setCachedGroupPreferences(cid, prefs);
        })
        .catch(() => {});
    };

    refreshGroupPrefs();

    // ignora eventos antigos vindos no primeiro carregamento
    const startedAt = Date.now();

    function play(kind: "lead" | "message") {
      if (isSoundsMuted()) return;
      const now = Date.now();
      if (now - startedAt < 1500) return;
      if (now - lastPlay.current < 800) return; // anti-spam
      lastPlay.current = now;
      if (kind === "lead") playNewLeadSound();
      else playNewMessageSound();
    }

    const ch = supabase
      .channel(`sounds:${cid}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "crm_cards", filter: `company_id=eq.${cid}` },
        () => play("lead"),
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "mensagens", filter: `company_id=eq.${cid}` },
        (payload) => {
          const row = payload.new as { direcao?: string; numero?: string | null };
          if (row?.direcao !== "entrada") return;
          if (shouldMuteGroupNotification(cid, row?.numero)) return;
          play("message");
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_internal_notes", filter: `company_id=eq.${cid}` },
        (payload) => {
          const numero = (payload.new as any)?.numero ?? (payload.old as any)?.numero;
          if (isGroupPrefNote(numero)) {
            refreshGroupPrefs();
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
  }, [companyId, fetchGroupPrefs]);
}
