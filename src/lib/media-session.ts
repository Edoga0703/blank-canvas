import { supabase } from "@/integrations/supabase/client";

const REFRESH_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4h (cookie dura 12h)

let lastSyncedKey: string | null = null;
let lastSyncedAt = 0;
let inflight: Promise<void> | null = null;

/**
 * Sincroniza la cookie HttpOnly (Path=/api/public/) para que <img>/<audio>/<video>/<a>
 * carguen multimedia privada de la empresa activa en el primer intento sin 401.
 */
export async function syncMediaSession(companyId?: string | null, force = false): Promise<void> {
  if (typeof window === "undefined") return;
  const key = companyId || "__default__";
  const now = Date.now();
  if (!force && lastSyncedKey === key && now - lastSyncedAt < REFRESH_INTERVAL_MS) {
    return;
  }
  if (inflight && !force) return inflight;

  inflight = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return;

      const res = await fetch("/api/auth/media-session", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(companyId ? { companyId } : {}),
      });
      if (res.ok) {
        lastSyncedKey = key;
        lastSyncedAt = Date.now();
      }
    } catch {
      // best-effort: URLs firmadas siguen funcionando como respaldo
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Elimina la cookie HttpOnly multimedia al cerrar sesión o salir de impersonación. */
export async function clearMediaSession(): Promise<void> {
  lastSyncedKey = null;
  lastSyncedAt = 0;
  if (typeof window === "undefined") return;
  try {
    await fetch("/api/auth/media-session", {
      method: "DELETE",
      credentials: "same-origin",
    });
  } catch {
    // best-effort
  }
}
