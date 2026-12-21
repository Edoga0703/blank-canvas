export async function fetchPagedRows<T = Record<string, any>>(
  buildQuery: () => any,
  opts?: { maxRows?: number; pageSize?: number },
): Promise<T[]> {
  const pageSize = Math.max(1, Math.min(1000, Math.floor(opts?.pageSize ?? 1000)));
  const maxRows = Math.max(1, Math.floor(opts?.maxRows ?? 5000));
  const out: T[] = [];

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1);
    const { data, error } = await buildQuery().range(offset, end);
    if (error) throw new Error(error.message || "Error al paginar consulta PostgREST.");
    const batch = (data ?? []) as T[];
    out.push(...batch);
    if (batch.length < end - offset + 1) break;
  }

  return out;
}
