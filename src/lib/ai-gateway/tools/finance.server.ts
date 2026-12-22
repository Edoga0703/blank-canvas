import type { ToolDefinition } from "../registry.server";

export const financeTools: ToolDefinition[] = [
  {
    name: "get_finance_summary",
    title: "Resumen financiero (solo lectura)",
    description:
      "Devuelve ingresos, egresos, saldo, vencidos y desglose por categoría (fin_lancamento + fin_categoria) para una ventana de días. Requiere scope finance:read.",
    category: "finance",
    scope: "finance:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días hacia atrás (default 30, máx 180)." },
        status: {
          type: "string",
          enum: ["pendente", "pago", "atrasado", "cancelado"],
          description: "Filtro opcional de status en fin_lancamento (pendente | pago | atrasado | cancelado).",
        },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const days = Math.max(1, Math.min(180, Math.floor(Number(args.days ?? 30) || 30)));
      const sinceDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      const todayDate = new Date().toISOString().slice(0, 10);
      const allowedStatuses = new Set(["pendente", "pago", "atrasado", "cancelado"]);
      const rawStatus = typeof args.status === "string" && args.status.trim() ? args.status.trim().toLowerCase() : null;
      const statusFilter = rawStatus === "vencido" ? "atrasado" : rawStatus;
      if (statusFilter && !allowedStatuses.has(statusFilter)) {
        throw new Error("status inválido. Valores permitidos: pendente, pago, atrasado, cancelado.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: comp }, { data: categories }] = await Promise.all([
        (supabaseAdmin as any)
          .from("company")
          .select("financeiro_ativo, moeda")
          .eq("id", ctx.companyId)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("fin_categoria")
          .select("id, nome, tipo")
          .eq("company_id", ctx.companyId)
          .limit(100),
      ]);

      let q = (supabaseAdmin as any)
        .from("fin_lancamento")
        .select("id, tipo, descricao, valor_cents, categoria_id, forma_pagamento, status, vencimento, pago_em, competencia")
        .eq("company_id", ctx.companyId)
        .gte("vencimento", sinceDate)
        .order("vencimento", { ascending: false })
        .limit(400);

      if (statusFilter) q = q.eq("status", statusFilter);

      const { data: rows, error } = await q;
      if (error) throw new Error(`Error al leer finanzas: ${error.message}`);

      const catMap = new Map<string, string>(((categories ?? []) as any[]).map((c) => [c.id, c.nome]));
      let incomeCents = 0;
      let expenseCents = 0;
      let pendingCents = 0;
      let overdueCount = 0;
      let cancelledCount = 0;
      const byCategory: Record<string, { tipo: string; total_cents: number; count: number }> = {};

      for (const r of (rows ?? []) as any[]) {
        const val = Number(r.valor_cents ?? 0);
        const tipo = String(r.tipo || "").toLowerCase();
        const st = String(r.status || "").toLowerCase();

        if (st === "cancelado") {
          cancelledCount += 1;
          if (statusFilter !== "cancelado") continue;
        }

        const isIncome = tipo === "receita" || tipo === "entrada" || tipo === "income";
        if (isIncome) incomeCents += val;
        else expenseCents += val;

        if (st !== "pago" && st !== "cancelado") {
          pendingCents += val;
          if (r.vencimento && String(r.vencimento).slice(0, 10) < todayDate) overdueCount += 1;
        }

        const catName = (r.categoria_id && catMap.get(r.categoria_id)) || "Sin categoría";
        byCategory[catName] = byCategory[catName] || { tipo, total_cents: 0, count: 0 };
        byCategory[catName].total_cents += val;
        byCategory[catName].count += 1;
      }

      return {
        ok: true,
        financeiro_ativo: Boolean(comp?.financeiro_ativo),
        moeda: comp?.moeda ?? "BRL",
        period_days: days,
        totals: {
          entries_count: (rows ?? []).length,
          cancelled_count: cancelledCount,
          income_cents: incomeCents,
          expense_cents: expenseCents,
          net_cents: incomeCents - expenseCents,
          pending_cents: pendingCents,
          overdue_count: overdueCount,
        },
        by_category: byCategory,
        recent_entries: (rows ?? []).slice(0, 20),
      };
    },
  },
];
