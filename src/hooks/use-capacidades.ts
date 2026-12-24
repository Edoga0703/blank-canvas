import { useEffect, useState } from "react";
import { listCapacidadesAtivas } from "@/lib/plugin-store.functions";
import { registerTenantCacheReset } from "@/lib/tenant-cache-reset";

/**
 * Capacidades liberadas pelos plugins instalados da empresa.
 * Cache em módulo isolado por companyId — evita vazamento em impersonação master.
 */
const DEFAULT_SCOPE = "__default__";
const cacheByCompany = new Map<string, string[]>();
const inflightByCompany = new Map<string, Promise<string[]>>();
const listenersByCompany = new Map<string, Set<(c: string[]) => void>>();

function scopeKey(companyId?: string | null): string {
  return companyId || DEFAULT_SCOPE;
}

function getListeners(key: string): Set<(c: string[]) => void> {
  let set = listenersByCompany.get(key);
  if (!set) {
    set = new Set();
    listenersByCompany.set(key, set);
  }
  return set;
}

async function fetchCapacidades(companyId?: string | null): Promise<string[]> {
  const key = scopeKey(companyId);
  const hit = cacheByCompany.get(key);
  if (hit) return hit;
  const pending = inflightByCompany.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const rows = await listCapacidadesAtivas();
      const parsed = Array.isArray(rows) ? rows.map(String) : [];
      cacheByCompany.set(key, parsed);
      getListeners(key).forEach((l) => l(parsed));
      return parsed;
    } catch {
      cacheByCompany.delete(key);
      return [];
    } finally {
      inflightByCompany.delete(key);
    }
  })();

  inflightByCompany.set(key, p);
  return p;
}

export function invalidateCapacidades(companyId?: string | null) {
  if (companyId) {
    const key = scopeKey(companyId);
    cacheByCompany.delete(key);
    inflightByCompany.delete(key);
    void fetchCapacidades(companyId);
    return;
  }
  cacheByCompany.clear();
  inflightByCompany.clear();
  for (const key of listenersByCompany.keys()) {
    void fetchCapacidades(key === DEFAULT_SCOPE ? null : key);
  }
}

export function resetCapacidadesCache(companyId?: string) {
  if (companyId) {
    const key = scopeKey(companyId);
    cacheByCompany.delete(key);
    inflightByCompany.delete(key);
    return;
  }
  cacheByCompany.clear();
  inflightByCompany.clear();
}

registerTenantCacheReset(resetCapacidadesCache);

export function useCapacidades(companyId?: string | null) {
  const key = scopeKey(companyId);
  const [caps, setCaps] = useState<string[] | null>(() => cacheByCompany.get(key) ?? null);
  useEffect(() => {
    let mounted = true;
    setCaps(cacheByCompany.get(key) ?? null);
    void fetchCapacidades(companyId).then((c) => {
      if (mounted) setCaps(c);
    });
    const set = getListeners(key);
    const l = (c: string[]) => {
      if (mounted) setCaps(c);
    };
    set.add(l);
    return () => {
      mounted = false;
      set.delete(l);
    };
  }, [companyId, key]);
  return { capacidades: caps ?? [], carregando: caps === null };
}

/** true enquanto carrega (evita piscar o menu) e depois só se a capacidade existir. */
export function useCapacidadeAtiva(slug?: string, companyId?: string | null) {
  const { capacidades, carregando } = useCapacidades(companyId);
  if (!slug) return true;
  if (carregando) return true;
  return capacidades.includes(slug);
}
