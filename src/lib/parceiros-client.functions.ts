import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/**
 * Busca estatísticas de indicação do parceiro logado.
 */
export const getPartnerReferralStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: partner, error: pErr } = await context.supabase
      .from("parceiro")
      .select("*")
      .eq("user_id", context.userId)
      .maybeSingle();
    
    if (pErr) throw pErr;
    if (!partner) return null;

    // Busca as indicações vinculadas
    const { data: referrals, count, error: rErr } = await context.supabase
      .from("parceiro_indicacao")
      .select("*, company:company(nome, status_cobranca, created_at, trial_ate)", { count: "exact" })
      .eq("parceiro_id", partner.id)
      .order("created_at", { ascending: false });

    if (rErr) throw rErr;

    const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data: cliques } = await context.supabase
      .from("parceiro_clique")
      .select("created_at")
      .eq("parceiro_id", partner.id);

    const list = referrals ?? [];
    const statusOf = (r: any) => (r.company as any)?.status_cobranca as string | undefined;
    const cliquesTotal = (cliques ?? []).length;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cfgRow } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "partner_config")
      .maybeSingle();
    const minWithdrawCents = Number((cfgRow?.value as any)?.min_withdraw_cents ?? 5000);

    return {
      partner,
      referrals: list,
      totalCount: count ?? 0,
      minWithdrawCents,
      metrics: {
        cliques: cliquesTotal,
        cliques30d: (cliques ?? []).filter((c: any) => c.created_at >= desde).length,
        indicacoes: list.length,
        ativos: list.filter((r) => statusOf(r) === "ativo").length,
        trial: list.filter((r) => statusOf(r) === "trial").length,
        inadimplentes: list.filter((r) =>
          ["inadimplente", "atrasado", "past_due", "bloqueado"].includes(statusOf(r) ?? ""),
        ).length,
        conversao: cliquesTotal > 0 ? Math.round((list.length / cliquesTotal) * 100) : 0,
      },
    };
  });

/**
 * Solicita o saque de comissões disponíveis.
 */
export const requestPartnerWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ amountCents: z.number().int().positive() }).parse(d))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cfgRow } = await (supabaseAdmin as any)
      .from("master_settings")
      .select("value")
      .eq("key", "partner_config")
      .maybeSingle();
    const minWithdrawCents = Number((cfgRow?.value as any)?.min_withdraw_cents ?? 5000);

    if (data.amountCents < minWithdrawCents) {
      throw new Error(
        `Valor mínimo para saque é ${(minWithdrawCents / 100).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })}.`,
      );
    }

    const { data: rows, error } = await (supabaseAdmin as any).rpc(
      "request_partner_withdrawal_atomic",
      {
        p_user_id: context.userId,
        p_amount_cents: data.amountCents,
        p_min_withdraw_cents: minWithdrawCents,
      },
    );

    if (error) {
      throw new Error(error.message || "Falha ao solicitar saque.");
    }

    const row = Array.isArray(rows) ? rows[0] : rows;
    return {
      ok: true,
      saqueId: row?.saque_id ?? null,
      novoSaldoCents: typeof row?.novo_saldo_cents === "number" ? row.novo_saldo_cents : null,
    };
  });
