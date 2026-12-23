import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdFor } from "./company-cache";
import { monthRange, previousOf } from "./comercial-range";
import { z } from "zod";

const rangeInput = z.object({
  periodo: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  companyId: z.string().optional(),
  ownerId: z.string().optional(),
});

export const getComercialStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);

    const range = data.from && data.to ? { from: data.from, to: data.to } : monthRange();
    const prev = previousOf(range);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const ref = new Date(range.from);
    const yearMonth = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}`;

    const [currentSales, prevSales, { data: goals }] = await Promise.all([
      fetchPagedRows<{ valor_cents: number }>(
        () => {
          let q = supabase
            .from("crm_venda")
            .select("valor_cents")
            .eq("company_id", companyId)
            .gte("vendido_em", range.from)
            .lt("vendido_em", range.to);
          if (data.ownerId && data.ownerId !== "all") q = q.eq("owner_id", data.ownerId);
          return q.order("id", { ascending: true });
        },
        { maxRows: 50_000, pageSize: 1000 },
      ),
      fetchPagedRows<{ valor_cents: number }>(
        () => {
          let q = supabase
            .from("crm_venda")
            .select("valor_cents")
            .eq("company_id", companyId)
            .gte("vendido_em", prev.from)
            .lt("vendido_em", prev.to);
          if (data.ownerId && data.ownerId !== "all") q = q.eq("owner_id", data.ownerId);
          return q.order("id", { ascending: true });
        },
        { maxRows: 50_000, pageSize: 1000 },
      ),
      supabase
        .from("crm_goals")
        .select("user_id, value_cents")
        .eq("company_id", companyId)
        .eq("year_month", yearMonth),
    ]);

    const totalCurrent = (currentSales ?? []).reduce((s, v) => s + v.valor_cents, 0);
    const countCurrent = (currentSales ?? []).length;
    const totalPrev = (prevSales ?? []).reduce((s, v) => s + v.valor_cents, 0);
    const variation = totalPrev > 0 ? ((totalCurrent - totalPrev) / totalPrev) * 100 : 0;


    const goalsList = (goals || []) as Array<{ user_id: string | null; value_cents: number }>;
    const generalGoal = goalsList.find((g) => !g.user_id)?.value_cents || 0;

    return {
      receitaMes: totalCurrent,
      vendasRealizadas: countCurrent,
      variacaoReceita: variation,
      ticketMedio: countCurrent > 0 ? Math.round(totalCurrent / countCurrent) : 0,
      metaGeral: generalGoal,
      metaAlcancada: generalGoal > 0 ? Math.min(100, Math.round((totalCurrent / generalGoal) * 100)) : 0,
    };
  });

export const getTeamPerformance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);

    const range = data.from && data.to ? { from: data.from, to: data.to } : monthRange();
    const ref = new Date(range.from);
    const yearMonth = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}`;

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [{ data: memberRows }, sales, { data: goals }] = await Promise.all([
      supabase.from("company_user").select("user_id, role").eq("company_id", companyId).eq("ativo", true),
      fetchPagedRows<{ owner_id: string | null; valor_cents: number }>(
        () =>
          supabase
            .from("crm_venda")
            .select("owner_id, valor_cents")
            .eq("company_id", companyId)
            .gte("vendido_em", range.from)
            .lt("vendido_em", range.to)
            .order("id", { ascending: true }),
        { maxRows: 50_000, pageSize: 1000 },
      ),
      supabase
        .from("crm_goals")
        .select("user_id, value_cents")
        .eq("company_id", companyId)
        .eq("year_month", yearMonth),
    ]);

    const memberIds = (memberRows ?? []).map((m: any) => m.user_id);
    const [{ data: teamProfileRows }, { data: profileRows }] = memberIds.length
      ? await Promise.all([
          supabase.from("team_profiles").select("user_id, nome, avatar_url").in("user_id", memberIds),
          supabase.from("profiles").select("user_id, nome, email, avatar_url").in("user_id", memberIds),
        ])
      : [{ data: [] as any[] }, { data: [] as any[] }];
    const profileMap = new Map<string, any>();
    for (const tp of teamProfileRows ?? []) {
      if (!tp.user_id) continue;
      profileMap.set(tp.user_id, { user_id: tp.user_id, nome: tp.nome ?? null, email: null, avatar_url: tp.avatar_url ?? null });
    }
    for (const p of profileRows ?? []) {
      const prev = profileMap.get(p.user_id);
      profileMap.set(p.user_id, {
        user_id: p.user_id,
        nome: p.nome ?? prev?.nome ?? null,
        email: p.email ?? null,
        avatar_url: p.avatar_url ?? prev?.avatar_url ?? null,
      });
    }
    const members = (memberRows ?? []).map((m: any) => ({
      user_id: m.user_id,
      role: m.role,
      profiles: profileMap.get(m.user_id) ?? null,
    }));


    const goalsList = (goals || []) as Array<{ user_id: string | null; value_cents: number }>;

    const performance = (members ?? []).map((m) => {
      const userSales = (sales ?? []).filter((s) => s.owner_id === m.user_id);
      const receita = userSales.reduce((s, v) => s + v.valor_cents, 0);
      const qtdVendas = userSales.length;
      const meta = goalsList.find((g) => g.user_id === m.user_id)?.value_cents || 0;

      return {
        user_id: m.user_id,
        nome: (m.profiles as any)?.nome || (m.profiles as any)?.email?.split("@")[0] || "Usuário",
        avatar_url: (m.profiles as any)?.avatar_url,
        role: m.role,
        receita,
        vendas: qtdVendas,
        ticketMedio: qtdVendas > 0 ? Math.round(receita / qtdVendas) : 0,
        meta,
        progressoMeta: meta > 0 ? Math.min(100, Math.round((receita / meta) * 100)) : 0,
      };
    });

    return performance.sort((a, b) => b.receita - a.receita);
  });

export const getProductStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [products, sales] = await Promise.all([
      fetchPagedRows<any>(
        () =>
          supabase
            .from("produto")
            .select("id, preco, nome, categoria, ativo")
            .eq("company_id", companyId)
            .order("id", { ascending: true }),
        { maxRows: 50_000, pageSize: 1000 },
      ),
      fetchPagedRows<any>(
        () => {
          let sq = supabase.from("crm_venda").select("item_id, item_nome, valor_cents").eq("company_id", companyId);
          if (data.from && data.to) sq = sq.gte("vendido_em", data.from).lt("vendido_em", data.to);
          return sq.order("id", { ascending: true });
        },
        { maxRows: 50_000, pageSize: 1000 },
      ),
    ]);


    const productsCount = (products || []).filter((p) => p.ativo).length;
    // H-COM-3: "Ingresos en artículos" solo suma ventas con ítem vinculado
    // (item_id o item_nome); las ventas sin ítem no son receita de catálogo.
    const totalReceita = (sales || [])
      .filter((v: any) => v.item_id || (v.item_nome || "").trim())
      .reduce((s, v) => s + v.valor_cents, 0);

    const salesByName = (sales || []).reduce((acc: Record<string, number>, sale: any) => {
      const key = (sale.item_nome || products?.find((p: any) => p.id === sale.item_id)?.nome || "").trim();
      if (!key) return acc;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    let mostSoldName = "";
    let maxSales = 0;
    Object.entries(salesByName).forEach(([nome, count]) => {
      if ((count as number) > maxSales) {
        maxSales = count as number;
        mostSoldName = nome;
      }
    });

    return { produtosAtivos: productsCount, maisVendido: mostSoldName || "—", receitaProdutos: totalReceita };
  });

export const getProductsPerformance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [products, sales] = await Promise.all([
      fetchPagedRows<any>(
        () =>
          supabase
            .from("produto")
            .select("*")
            .eq("company_id", companyId)
            .order("id", { ascending: true }),
        { maxRows: 50_000, pageSize: 1000 },
      ),
      fetchPagedRows<any>(
        () => {
          let sq = supabase.from("crm_venda").select("item_id, item_nome, valor_cents").eq("company_id", companyId);
          if (data.from && data.to) sq = sq.gte("vendido_em", data.from).lt("vendido_em", data.to);
          return sq.order("id", { ascending: true });
        },
        { maxRows: 50_000, pageSize: 1000 },
      ),
    ]);


    // H-COM-2: cada venta se asigna a UN solo producto. item_id manda; el
    // fallback por nombre solo aplica sin item_id válido y si el nombre es
    // único en el catálogo (nombres duplicados no duplican la venta).
    const productIds = new Set((products || []).map((p: any) => p.id));
    const nameCounts = new Map<string, number>();
    for (const p of products || []) {
      const key = (p.nome || "").trim().toLowerCase();
      if (key) nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    }
    const salesByProduct = new Map<string, any[]>();
    for (const s of sales || []) {
      let ownerId: string | null = null;
      if (s.item_id && productIds.has(s.item_id)) {
        ownerId = s.item_id;
      } else {
        const key = (s.item_nome || "").trim().toLowerCase();
        if (key && nameCounts.get(key) === 1) {
          ownerId = (products || []).find((p: any) => (p.nome || "").trim().toLowerCase() === key)?.id ?? null;
        }
      }
      if (ownerId) {
        const list = salesByProduct.get(ownerId) || [];
        list.push(s);
        salesByProduct.set(ownerId, list);
      }
    }

    return (products || [])
      .map((p) => {
        const pSales = salesByProduct.get(p.id) || [];
        const receita = pSales.reduce((s, v) => s + v.valor_cents, 0);
        const qtd = pSales.length;
        return {
          id: p.id,
          nome: p.nome,
          categoria: p.categoria,
          preco: p.preco,
          ativo: p.ativo,
          tipo: (p as any).tipo ?? "produto",
          vendas: qtd,
          receita,
          ticketMedio: qtd > 0 ? Math.round(receita / qtd) : Math.round(Number(p.preco || 0) * 100),
        };
      })
      .sort((a, b) => b.receita - a.receita);
  });

export const getReportsData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);

    const range = data.from && data.to ? { from: data.from, to: data.to } : monthRange();

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const sales = await fetchPagedRows<{ valor_cents: number; vendido_em: string }>(
      () =>
        supabase
          .from("crm_venda")
          .select("valor_cents, vendido_em")
          .eq("company_id", companyId)
          .gte("vendido_em", range.from)
          .lt("vendido_em", range.to)
          .order("vendido_em", { ascending: true })
          .order("id", { ascending: true }),
      { maxRows: 50_000, pageSize: 1000 },
    );

    const start = new Date(range.from);
    const end = new Date(range.to);
    // H-COM-5: agrupar por fecha ISO (con año), no por etiqueta "dd de mmm":
    // rangos que cruzan años ya no fusionan el mismo día/mes de años distintos.
    // La etiqueta suma el año solo cuando el rango cruza de año.
    const multiYear = start.getFullYear() !== new Date(end.getTime() - 1).getFullYear();
    const dayKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const dayLabel = (d: Date) =>
      d.toLocaleDateString("pt-BR", multiYear ? { day: "2-digit", month: "short", year: "2-digit" } : { day: "2-digit", month: "short" });
    const dayMap = new Map<string, { name: string; value: number }>();
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      dayMap.set(dayKey(d), { name: dayLabel(d), value: 0 });
    }

    (sales || []).forEach((v) => {
      const entry = dayMap.get(dayKey(new Date(v.vendido_em)));
      if (entry) entry.value += v.valor_cents;
    });

    return { chart: Array.from(dayMap.values()) };
  });
