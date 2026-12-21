import { getActiveInstance, waSendText } from "./wa-dispatch.server";

const TIME_BUDGET_MS = 18_000;
const TRANSIENT_ERROR_RE =
  /desconectad|nenhuma conex[aã]o ativa|timeout|timed out|abort|econnreset|enotfound|fetch failed|network|502|503|504|429/i;

export async function executeAgendamentosDispatch() {
  const startedAt = Date.now();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // 1. Recuperar locks huérfanos (> 5 min en status = "enviando")
  const fiveMinAgoIso = new Date(Date.now() - 5 * 60_000).toISOString();
  await (supabaseAdmin as any)
    .from("mensagem_agendada")
    .update({ status: "pendente", updated_at: new Date().toISOString() })
    .eq("status", "enviando")
    .eq("tipo", "mensagem")
    .lt("updated_at", fiveMinAgoIso);

  const nowIso = new Date().toISOString();
  const { data: rows, error } = await (supabaseAdmin as any)
    .from("mensagem_agendada")
    .select("id, company_id, numero, mensagem, link_reuniao, agendado_para")
    .eq("status", "pendente")
    .eq("tipo", "mensagem")
    .lte("agendado_para", nowIso)
    .limit(50);
  if (error) throw error;

  const results: any[] = [];
  let timeBudgetReached = false;
  for (const row of rows ?? []) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      timeBudgetReached = true;
      break;
    }

    // 2. Reclamo atómico CAS antes de enviar
    const { data: claimed } = await (supabaseAdmin as any)
      .from("mensagem_agendada")
      .update({ status: "enviando", updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "pendente")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    try {
      const inst = await getActiveInstance(row.company_id);
      if (!inst) throw new Error("Nenhuma conexão ativa de mensageria encontrada");

      let texto = row.mensagem as string;
      if (row.link_reuniao && !texto.includes(row.link_reuniao)) {
        texto = `${texto}\n\n${row.link_reuniao}`;
      }

      // Envio agnóstico multicanal
      await waSendText(inst, row.numero, texto);

      const sentIso = new Date().toISOString();
      await (supabaseAdmin as any)
        .from("mensagem_agendada")
        .update({
          status: "enviado",
          enviado_em: sentIso,
          erro: null,
          motivo_falha: null,
          updated_at: sentIso,
        })
        .eq("id", row.id);

      // Resolver user_id para satisfazer chave NOT NULL na tabela mensagens
      const { data: member } = await (supabaseAdmin as any)
        .from("company_user")
        .select("user_id")
        .eq("company_id", row.company_id)
        .eq("ativo", true)
        .limit(1)
        .maybeSingle();

      // 3. Registrar instance_id, provider y autor = "agendamento"
      const msgPayload: any = {
        company_id: row.company_id,
        user_id: member?.user_id || null,
        numero: row.numero,
        texto,
        direcao: "saida",
        autor: "agendamento",
        instance_id: (inst as any).id || null,
        provider: (inst as any).provider || "dapi",
      };
      await (supabaseAdmin as any).from("mensagens").insert(msgPayload);

      results.push({ id: row.id, ok: true });
    } catch (e: any) {
      const errMsg = String(e?.message || e).slice(0, 500);
      const scheduledMs = row.agendado_para ? new Date(row.agendado_para).getTime() : 0;
      const ageMs = scheduledMs > 0 ? Date.now() - scheduledMs : Infinity;
      const shouldRetry = TRANSIENT_ERROR_RE.test(errMsg) && ageMs < 30 * 60_000;

      if (shouldRetry) {
        const retryAt = new Date(Date.now() + 2 * 60_000).toISOString();
        await (supabaseAdmin as any)
          .from("mensagem_agendada")
          .update({
            status: "pendente",
            agendado_para: retryAt,
            motivo_falha: errMsg,
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id);
        results.push({ id: row.id, retryAt, error: errMsg });
      } else {
        await (supabaseAdmin as any)
          .from("mensagem_agendada")
          .update({
            status: "erro",
            erro: errMsg,
            motivo_falha: errMsg,
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id);
        results.push({ id: row.id, error: errMsg });
      }
    }
  }

  return { ok: true, processed: results.length, timeBudgetReached, results };
}
