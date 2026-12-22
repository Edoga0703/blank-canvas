import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const resetCompanyData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ companyId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const { companyId } = data;
    const userId = context.userId;

    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(
      context.supabase,
      companyId,
      userId,
      "configuracoes.danger_zone",
      "Apenas administradores podem resetar os dados da empresa.",
    );

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Preserva SEMPRE histórico de mensagens (public.mensagens) e trilha de auditoria (public.audit_log).
    // Lista alinhada às tabelas reais existentes no esquema (ordem respeita FKs).
    const tablesToClear = [
      "automation_step_runs",
      "automation_jobs",
      "automation_executions",
      "automation_events",
      "automation_conversation_control",
      "automation_workflow_versions",
      "automation_workflows",
      "crm_cards",
    ];

    const startedAt = new Date().toISOString();
    await supabaseAdmin.from("audit_log").insert({
      company_id: companyId,
      user_id: userId,
      acao: "company_data_reset_started",
      recurso: "company",
      detalhes: { timestamp: startedAt, requested_by: userId, tables: tablesToClear },
    });

    const cleared: string[] = [];
    const failed: Array<{ table: string; error: string }> = [];

    for (const table of tablesToClear) {
      try {
        const { error } = await supabaseAdmin
          .from(table as any)
          .delete()
          .eq("company_id", companyId);

        if (error) {
          console.error(`Erro ao limpar tabela ${table}:`, error);
          failed.push({ table, error: error.message });
        } else {
          cleared.push(table);
        }
      } catch (err: any) {
        console.error(`Falha crítica ao limpar tabela ${table}:`, err);
        failed.push({ table, error: String(err?.message || err) });
      }
    }

    await supabaseAdmin.from("audit_log").insert({
      company_id: companyId,
      user_id: userId,
      acao: failed.length === 0 ? "company_data_reset_completed" : "company_data_reset_partial",
      recurso: "company",
      detalhes: {
        timestamp: new Date().toISOString(),
        requested_by: userId,
        cleared,
        failed,
      },
    });

    return {
      success: failed.length === 0,
      cleared,
      failed,
      message:
        failed.length === 0
          ? "Dados operacionais resetados com sucesso (mensagens e auditoria preservadas)."
          : `Reset concluído com falhas em ${failed.length} tabela(s).`,
    };  });
