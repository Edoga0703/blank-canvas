import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdFor } from "./company-cache";
import { monthRange, previousOf } from "./comercial-range";
import { z } from "zod";

const rangeInput = z.object({
  periodo: z.string().trim().max(32).optional(),
  from: z.string().trim().max(64).optional(),
  to: z.string().trim().max(64).optional(),
  companyId: z.string().trim().max(64).optional(),
  ownerId: z.string().trim().max(64).optional(),
  tzOffsetMin: z.number().finite().int().min(-840).max(840).optional(),
  locale: z.string().trim().max(16).optional(),
});

/** Shifts a UTC timestamp into client-local wall-clock space (read via getUTC* methods). */
function toClientWallDate(isoOrDate: string | Date, tzOffsetMin = 0): Date {
  const base = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Date(base.getTime() - tzOffsetMin * 60_000);
}

function yearMonthInClientTz(iso: string, tzOffsetMin = 0): string {
  const d = toClientWallDate(iso, tzOffsetMin);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function safeRange(from?: string, to?: string): { from: string; to: string } {
  if (from && to) {
    const f = new Date(from);
    const t = new Date(to);
    if (!isNaN(f.getTime()) && !isNaN(t.getTime()) && t > f) {
      return { from: f.toISOString(), to: t.toISOString() };
    }
  }
  return monthRange();
}

async function resolveScopedOwnerId(supabase: any, companyId: string, userId: string): Promise<string | null> {
  const { getUserEffectivePermissions } = await import("./permissions.server");
  const { hasPermission } = await import("./permissions");
  const resolvedPerms = await getUserEffectivePermissions(supabase, companyId, userId);
  const canViewAll =
    resolvedPerms.isSuperAdmin ||
    hasPermission(resolvedPerms.permissions, "crm.view_all") ||
    hasPermission(resolvedPerms.permissions, "relatorios.view");
  return canViewAll ? null : userId;
}

export const getComercialStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rangeInput.parse(d))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdFor(supabase, userId, data.companyId);
    const scopedOwnerId = await resolveScopedOwnerId(supabase, companyId, userId);
    const effectiveOwnerId = scopedOwnerId ?? (data.ownerId && data.ownerId !== "all" ? data.ownerId : null);

    const range = safeRange(data.from, data.to);
    const prev = previousOf(range);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const yearMonth = yearMonthInClientTz(range.from, data.tzOffsetMin ?? 0);

    const [currentSales, prevSales, { data: goals }] = await Promise.all([
      fetchPagedRows<{ valor_cents: number }>(
        () => {
          let q = supabase
            .from("crm_venda")
            .select("valor_cents")
            .eq("company_id", companyId)
            .gte("vendido_em", range.from)
            .lt("vendido_em", range.to);
          if (effectiveOwnerId) q = q.eq("owner_id", effectiveOwnerId);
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
          if (effectiveOwnerId) q = q.eq("owner_id", effectiveOwnerId);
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
    const generalGoal = effectiveOwnerId
      ? (goalsList.find((g) => g.user_id === effectiveOwnerId)?.value_cents || 0)
      : (goalsList.find((g) => !g.user_id)?.value_cents || 0);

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
    const scopedOwnerId = await resolveScopedOwnerId(supabase, companyId, userId);

    const range = safeRange(data.from, data.to);
    const yearMonth = yearMonthInClientTz(range.from, data.tzOffsetMin ?? 0);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [{ data: memberRows }, sales, { data: goals }] = await Promise.all([
      (() => {
        let mq = supabase.from("company_user").select("user_id, role").eq("company_id", companyId).eq("ativo", true);
        if (scopedOwnerId) mq = mq.eq("user_id", scopedOwnerId);
        return mq;
      })(),
      fetchPagedRows<{ owner_id: string | null; valor_cents: number }>(
        () => {
          let sq = supabase
            .from("crm_venda")
            .select("owner_id, valor_cents")
            .eq("company_id", companyId)
            .gte("vendido_em", range.from)
            .lt("vendido_em", range.to);
          if (scopedOwnerId) sq = sq.eq("owner_id", scopedOwnerId);
          return sq.order("id", { ascending: true });
        },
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
    const scopedOwnerId = await resolveScopedOwnerId(supabase, companyId, userId);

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
          if (scopedOwnerId) sq = sq.eq("owner_id", scopedOwnerId);
          if (data.from && data.to) {
            const r = safeRange(data.from, data.to);
            sq = sq.gte("vendido_em", r.from).lt("vendido_em", r.to);
          }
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
    const scopedOwnerId = await resolveScopedOwnerId(supabase, companyId, userId);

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
          if (scopedOwnerId) sq = sq.eq("owner_id", scopedOwnerId);
          if (data.from && data.to) {
            const r = safeRange(data.from, data.to);
            sq = sq.gte("vendido_em", r.from).lt("vendido_em", r.to);
          }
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
          ticketMedio: qtd > 0 ? Math.round(receita / qtd) : 0,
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
    const scopedOwnerId = await resolveScopedOwnerId(supabase, companyId, userId);

    const range = safeRange(data.from, data.to);

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const sales = await fetchPagedRows<{ valor_cents: number; vendido_em: string }>(
      () => {
        let sq = supabase
          .from("crm_venda")
          .select("valor_cents, vendido_em")
          .eq("company_id", companyId)
          .gte("vendido_em", range.from)
          .lt("vendido_em", range.to);
        if (scopedOwnerId) sq = sq.eq("owner_id", scopedOwnerId);
        return sq.order("vendido_em", { ascending: true }).order("id", { ascending: true });
      },
      { maxRows: 50_000, pageSize: 1000 },
    );

    const tzOffsetMin = data.tzOffsetMin ?? 0;
    const chartLocale = data.locale || "es-ES";
    const startWall = toClientWallDate(range.from, tzOffsetMin);
    const endWall = toClientWallDate(range.to, tzOffsetMin);
    // H-COM-5 + TZ fix: agrupar por fecha local del cliente (usando UTC tras desplazar por tzOffsetMin)
    // para no perder ventas nocturnas de fin de mes ni correrlas al día siguiente.
    const multiYear = startWall.getUTCFullYear() !== new Date(endWall.getTime() - 1).getUTCFullYear();
    const dayKey = (wall: Date) =>
      `${wall.getUTCFullYear()}-${String(wall.getUTCMonth() + 1).padStart(2, "0")}-${String(wall.getUTCDate()).padStart(2, "0")}`;
    const dayLabel = (wall: Date) =>
      wall.toLocaleDateString(
        chartLocale,
        multiYear
          ? { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }
          : { day: "2-digit", month: "short", timeZone: "UTC" },
      );
    const dayMap = new Map<string, { name: string; value: number }>();
    let daysGuard = 0;
    const cursor = new Date(Date.UTC(startWall.getUTCFullYear(), startWall.getUTCMonth(), startWall.getUTCDate()));
    const endDayMs = new Date(endWall.getTime() - 1).getTime();
    while (cursor.getTime() <= endDayMs && daysGuard < 730) {
      dayMap.set(dayKey(cursor), { name: dayLabel(cursor), value: 0 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      daysGuard++;
    }

    (sales || []).forEach((v) => {
      if (!v.vendido_em) return;
      const vd = toClientWallDate(v.vendido_em, tzOffsetMin);
      if (isNaN(vd.getTime())) return;
      const entry = dayMap.get(dayKey(vd));
      if (entry) entry.value += v.valor_cents;
    });

    return { chart: Array.from(dayMap.values()) };
  });
