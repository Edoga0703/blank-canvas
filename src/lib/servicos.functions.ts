import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

// Serviços agora vivem no catálogo unificado (public.produto com tipo = 'servico').
// Estas funções mantêm o formato antigo para os módulos que já consomem serviços.

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}

function toServico(row: any) {
  return {
    id: row.id,
    company_id: row.company_id,
    nome: row.nome,
    duracao_min: row.duracao_min ?? 30,
    valor_cents: Math.round((Number(row.preco) || 0) * 100),
    cor: row.cor ?? null,
    ativo: row.ativo,
    created_at: row.created_at,
  };
}

export const listServicos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const rows = await fetchPagedRows<any>(
      () =>
        supabase
          .from("produto")
          .select("*")
          .eq("company_id", companyId)
          .eq("tipo", "servico")
          .order("ativo", { ascending: false })
          .order("nome", { ascending: true })
          .order("id", { ascending: true }),
      { maxRows: 10_000, pageSize: 1000 },
    );
    return rows.map(toServico);
  });

export const saveServico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    nome: string;
    duracao_min: number;
    valor_cents?: number;
    cor?: string | null;
    ativo?: boolean;
  }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : null,
    nome: typeof d?.nome === "string" ? d.nome.trim().slice(0, 200) : "",
    duracao_min: Number.isFinite(d?.duracao_min) ? Math.min(1440, Math.max(5, Math.round(d.duracao_min))) : 30,
    valor_cents: Number.isFinite(d?.valor_cents) ? Math.min(100_000_000_000, Math.max(0, Math.round(d.valor_cents as number))) : 0,
    cor: typeof d?.cor === "string" && /^#[0-9a-fA-F]{6}$/.test(d.cor.trim()) ? d.cor.trim() : null,
    ativo: d?.ativo === false ? false : true,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const nomeClean = (typeof data?.nome === "string" ? data.nome : "").trim();
    if (!nomeClean) throw new Error("Nome do serviço é obrigatório.");
    const duracaoNum = Number(data?.duracao_min);
    const valorCentsNum = Number(data?.valor_cents);
    const payload: any = {
      company_id: companyId,
      nome: nomeClean,
      tipo: "servico",
      agendavel: true,
      duracao_min: Number.isFinite(duracaoNum) ? Math.min(1440, Math.max(5, Math.round(duracaoNum))) : 30,
      preco: (Number.isFinite(valorCentsNum) ? Math.max(0, Math.round(valorCentsNum)) : 0) / 100,
      cor: typeof data?.cor === "string" && data.cor.trim() ? data.cor.trim() : null,
      ativo: data?.ativo ?? true,
    };
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (id) {
      const { data: row, error } = await supabase
        .from("produto").update(payload).eq("id", id).eq("company_id", companyId).eq("tipo", "servico")
        .select().maybeSingle();
      if (error) throw error;
      return row ? toServico(row) : null;
    }
    const { data: row, error } = await supabase.from("produto").insert(payload).select().maybeSingle();
    if (error) throw error;
    return row ? toServico(row) : null;
  });

export const deleteServico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("ID do serviço inválido.");
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const { error } = await supabase
      .from("produto").delete().eq("id", id).eq("company_id", companyId).eq("tipo", "servico");
    if (error) throw error;
    return { ok: true };
  });
