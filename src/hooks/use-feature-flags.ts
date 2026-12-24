import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";

export type FeatureRollout = "interno" | "beta" | "publico";
export type FlagEntry = { key: string; rollout: FeatureRollout; enabled: boolean };

const DEFAULT_SCOPE = "__default__";
const cacheByCompany = new Map<string, FlagEntry[]>();
const inflightByCompany = new Map<string, Promise<FlagEntry[]>>();
const listenersByCompany = new Map<string, Set<(f: FlagEntry[]) => void>>();

function scopeKey(companyId?: string | null): string {
  return companyId || DEFAULT_SCOPE;
}

function getListeners(key: string): Set<(f: FlagEntry[]) => void> {
  let set = listenersByCompany.get(key);
  if (!set) {
    set = new Set();
    listenersByCompany.set(key, set);
  }
  return set;
}

async function fetchFlags(companyId?: string | null): Promise<FlagEntry[]> {
  const key = scopeKey(companyId);
  const hit = cacheByCompany.get(key);
  if (hit) return hit;
  const pending = inflightByCompany.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const { data } = await (supabase as any).rpc("list_feature_flags_for_me");
      const parsed = ((data ?? []) as any[]).map((r) => ({
        key: String(r.key),
        rollout: r.rollout as FeatureRollout,
        enabled: !!r.enabled,
      }));
      cacheByCompany.set(key, parsed);
      getListeners(key).forEach((l) => l(parsed));
      return parsed;
    } finally {
      inflightByCompany.delete(key);
    }
  })();

  inflightByCompany.set(key, p);
  return p;
}

export function invalidateFeatureFlags(companyId?: string | null) {
  if (companyId) {
    const key = scopeKey(companyId);
    cacheByCompany.delete(key);
    inflightByCompany.delete(key);
    void fetchFlags(companyId);
    return;
  }
  cacheByCompany.clear();
  inflightByCompany.clear();
  for (const key of listenersByCompany.keys()) {
    void fetchFlags(key === DEFAULT_SCOPE ? null : key);
  }
}

export function resetFeatureFlagsCache(companyId?: string) {
  if (companyId) {
    const key = scopeKey(companyId);
    cacheByCompany.delete(key);
    inflightByCompany.delete(key);
    return;
  }
  cacheByCompany.clear();
  inflightByCompany.clear();
}

registerTenantCacheReset(resetFeatureFlagsCache);

export function useFeatureFlags(companyId?: string | null) {
  const key = scopeKey(companyId);
  const [flags, setFlags] = useState<FlagEntry[]>(() => cacheByCompany.get(key) ?? []);
  useEffect(() => {
    let mounted = true;
    setFlags(cacheByCompany.get(key) ?? []);
    void fetchFlags(companyId).then((f) => {
      if (mounted) setFlags(f);
    });
    const set = getListeners(key);
    const l = (f: FlagEntry[]) => {
      if (mounted) setFlags(f);
    };
    set.add(l);
    return () => {
      mounted = false;
      set.delete(l);
    };
  }, [companyId, key]);
  return flags;
}

export function useFeatureEnabled(
  key: string | undefined,
  opts: { companyId?: string | null; isSuperAdmin?: boolean } = {}
): boolean {
  const flags = useFeatureFlags(opts.companyId);
  if (!key) return true;
  if (opts.isSuperAdmin) return true;
  const flag = flags.find((f) => f.key === key);
  if (!flag) return true; // flag inexistente = liberado
  return flag.enabled;
}
