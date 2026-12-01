import { supabase } from "@/integrations/supabase/client";

/**
 * Busca todos os contatos com IA pausada da empresa paginando em lotes de 1000
 * para evitar truncamento silencioso por PGRST_DB_MAX_ROWS=1000.
 */
export async function fetchPausedContactMap(
  companyId: string,
  normalize?: (numero: string) => string,
): Promise<Record<string, boolean>> {
  const PAGE = 1000;
  const map: Record<string, boolean> = {};
  for (let from = 0; from < 50_000; from += PAGE) {
    const { data, error } = await supabase
      .from("contact_pause")
      .select("numero, pausado")
      .eq("company_id", companyId)
      .eq("pausado", true)
      .order("numero", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    for (const r of data as any[]) {
      map[r.numero] = !!r.pausado;
      if (normalize) {
        const comp = normalize(r.numero);
        if (comp) map[comp] = !!r.pausado;
      }
    }
    if (data.length < PAGE) break;
  }
  return map;
}
