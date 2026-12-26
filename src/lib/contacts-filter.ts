import { normalizePhone, phoneVariants } from "@/lib/br-phone";

export function contactBlockKey(numero: string | null | undefined): string {
  const raw = String(numero ?? "").trim();
  if (!raw || raw.startsWith("manual:") || raw.includes("@")) return "";
  return normalizePhone(raw);
}

/**
 * Genera todas las variantes de formato de los números bloqueados/opt-out
 * para filtrar en SQL (.in / .not in) antes de paginar con .range().
 */
export function buildBlockedNumeroCandidates(
  entries: Array<{ numero?: string | null }>,
): string[] {
  const set = new Set<string>();
  for (const item of entries) {
    const raw = String(item?.numero ?? "").trim();
    if (!raw || raw.startsWith("manual:") || raw.includes("@")) continue;
    set.add(raw);
    const key = contactBlockKey(raw);
    if (key) set.add(key);
    for (const v of phoneVariants(raw)) {
      if (v) set.add(v);
    }
  }
  return Array.from(set);
}

/**
 * Serializa un arreglo de valores para PostgREST `.not("col", "in", "(...)")`.
 */
export function formatPostgrestInList(values: string[]): string {
  const escaped = values
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .map((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
  return `(${escaped.join(",")})`;
}

/**
 * Combina una o más cláusulas OR de PostgREST en un único argumento para `.or(...)`,
 * evitando llamar `.or()` dos veces (lo que en PostgREST puede descartar el primer OR).
 */
export function combinePostgrestOrClauses(clauses: string[]): string | null {
  const clean = clauses.map((c) => c.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  if (clean.length === 1) return clean[0];
  return `and(${clean.map((c) => `or(${c})`).join(",")})`;
}
