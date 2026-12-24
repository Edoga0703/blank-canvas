/**
 * Registro centralizado para limpar todos os caches de módulo e conexões Realtime
 * ao encerrar sessão ou trocar de empresa (impersonação master), evitando qualquer
 * vazamento cross-tenant em memória no cliente.
 */

type ResetFn = (companyId?: string) => void;

const resetters = new Set<ResetFn>();

export function registerTenantCacheReset(fn: ResetFn): () => void {
  resetters.add(fn);
  return () => {
    resetters.delete(fn);
  };
}

export function resetTenantClientCaches(companyId?: string): void {
  for (const fn of resetters) {
    try {
      fn(companyId);
    } catch {
      /* isola falhas individuais de limpeza */
    }
  }
}
