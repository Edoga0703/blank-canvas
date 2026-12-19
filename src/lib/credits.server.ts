// SERVER ONLY. Débito de créditos de IA por mensagem gerada/enviada pela IA.
// Atualiza company.creditos_saldo e registra no credit_ledger.

export async function debitAiCredits(
  admin: any,
  companyId: string,
  qtd = 1,
  motivo = "ia_mensagem",
  ref?: string,
): Promise<number | null> {
  try {
    const qty = Math.max(1, Math.floor(Number(qtd) || 1));
    if (!companyId || qty <= 0) return null;

    const { data: rpcData, error: rpcError } = await admin.rpc("debit_ai_credits_atomic", {
      _company_id: companyId,
      _qtd: qty,
      _motivo: motivo,
      _ref: ref ?? null,
    });

    if (rpcError || rpcData === null || rpcData === undefined) {
      console.error("[credits.debit] RPC debit_ai_credits_atomic failed:", rpcError?.message || "empty result");
      return null;
    }

    const novoSaldo = Number(rpcData);
    return Number.isNaN(novoSaldo) ? null : novoSaldo;
  } catch (e: any) {
    console.warn("[credits.debit]", e?.message);
    return null;
  }
}
