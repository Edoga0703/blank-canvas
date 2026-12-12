import { useEffect, useState } from "react";

export const GRP_PREF_PREFIX = "__GRP_PREF__:";
export const GRP_PREF_GLOBAL_KEY = "__GRP_PREF__:__GLOBAL__";
const STORAGE_PREFIX = "capiversa:group-prefs:";
const EVT = "capiversa-group-prefs-changed";

export type GroupMuteEntry = {
  muted?: boolean;
  whatsappMutedUntil?: string | null;
  hidden?: boolean;
  readOnly?: boolean;
};

export type CompanyGroupPreferences = {
  silenceGroupNotifications: boolean;
  disabledInstanceIds: string[];
  groups: Record<string, GroupMuteEntry>;
};

export const EMPTY_GROUP_PREFERENCES: CompanyGroupPreferences = {
  silenceGroupNotifications: false,
  disabledInstanceIds: [],
  groups: {},
};

export function isGroupPrefNote(numero?: string | null): boolean {
  return typeof numero === "string" && numero.startsWith(GRP_PREF_PREFIX);
}

export function normalizeGroupPrefEntry(raw: any): GroupMuteEntry {
  const out: GroupMuteEntry = {};
  if (typeof raw?.muted === "boolean") out.muted = raw.muted;
  if (typeof raw?.whatsappMutedUntil === "string" || raw?.whatsappMutedUntil === null) {
    out.whatsappMutedUntil = raw.whatsappMutedUntil;
  }
  if (typeof raw?.hidden === "boolean") out.hidden = raw.hidden;
  if (typeof raw?.readOnly === "boolean") out.readOnly = raw.readOnly;
  return out;
}

const memCache = new Map<string, CompanyGroupPreferences>();

export function getCachedGroupPreferences(companyId?: string | null): CompanyGroupPreferences {
  if (!companyId) return EMPTY_GROUP_PREFERENCES;
  const hit = memCache.get(companyId);
  if (hit) return hit;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${companyId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const normalized: CompanyGroupPreferences = {
            silenceGroupNotifications: Boolean(parsed.silenceGroupNotifications),
            disabledInstanceIds: Array.isArray(parsed.disabledInstanceIds) ? parsed.disabledInstanceIds.map(String) : [],
            groups: parsed.groups && typeof parsed.groups === "object" ? parsed.groups : {},
          };
          memCache.set(companyId, normalized);
          return normalized;
        }
      }
    } catch {}
  }
  return EMPTY_GROUP_PREFERENCES;
}

export function setCachedGroupPreferences(
  companyId: string | null | undefined,
  prefs: CompanyGroupPreferences,
): void {
  if (!companyId) return;
  memCache.set(companyId, prefs);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${companyId}`, JSON.stringify(prefs));
      window.dispatchEvent(new CustomEvent(EVT, { detail: { companyId, prefs } }));
    } catch {}
  }
}

export function shouldMuteGroupNotification(companyId?: string | null, jid?: string | null): boolean {
  if (!jid || !String(jid).includes("@g.us")) return false;
  const prefs = getCachedGroupPreferences(companyId);
  if (prefs.silenceGroupNotifications) return true;
  const entry = prefs.groups[jid];
  if (!entry) return false;
  if (entry.muted || entry.hidden) return true;
  if (entry.whatsappMutedUntil === "forever") return true;
  if (entry.whatsappMutedUntil) {
    const untilMs = Date.parse(entry.whatsappMutedUntil);
    if (Number.isFinite(untilMs) && untilMs > Date.now()) return true;
  }
  return false;
}

/** React hook keeping company group preferences reactive across views/tabs. */
export function useGroupPreferences(companyId?: string | null): CompanyGroupPreferences {
  const [prefs, setPrefs] = useState<CompanyGroupPreferences>(() =>
    getCachedGroupPreferences(companyId),
  );

  useEffect(() => {
    setPrefs(getCachedGroupPreferences(companyId));
    if (typeof window === "undefined" || !companyId) return;
    const onChange = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail?.companyId || detail.companyId === companyId) {
        setPrefs(getCachedGroupPreferences(companyId));
      }
    };
    window.addEventListener(EVT, onChange);
    return () => window.removeEventListener(EVT, onChange);
  }, [companyId]);

  return prefs;
}
