import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { playNewLeadSound, playNewMessageSound } from "@/lib/alert-sounds";
import { isGroupPrefNote, setCachedGroupPreferences, shouldMuteGroupNotification } from "@/lib/group-prefs";
import { getGroupPreferences } from "@/lib/grupos.functions";
import { subscribeCompanyTable } from "@/lib/company-realtime-hub";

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
 * Usa o hub Realtime unificado por empresa (0 canais duplicados).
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

    const unsubCards = subscribeCompanyTable(
      cid,
      "crm_cards",
      () => play("lead"),
      ["INSERT"],
    );

    const unsubMsgs = subscribeCompanyTable(
      cid,
      "mensagens",
      (ev) => {
        const row = ev.new as { direcao?: string; numero?: string | null } | null;
        if (row?.direcao !== "entrada") return;
        if (shouldMuteGroupNotification(cid, row?.numero)) return;
        play("message");
      },
      ["INSERT"],
    );

    const unsubNotes = subscribeCompanyTable(
      cid,
      "chat_internal_notes",
      (ev) => {
        const numero = (ev.new as any)?.numero ?? (ev.old as any)?.numero;
        if (isGroupPrefNote(numero)) {
          refreshGroupPrefs();
        }
      },
    );

    return () => {
      cancelled = true;
      unsubCards();
      unsubMsgs();
      unsubNotes();
    };
  }, [companyId, fetchGroupPrefs]);
}
