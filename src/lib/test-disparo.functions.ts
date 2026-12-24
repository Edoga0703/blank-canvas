import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertSuperAdmin(supabase: any, userId: string) {
  const { data: roleRows } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  const isSuperAdmin = (roleRows ?? []).some((r: any) => r.role === "super_admin");
  if (!isSuperAdmin) {
    throw new Error("Acesso restrito a super_admin.");
  }
}

export const sendTestMessageToClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input?: { cardId?: string; instanceName?: string } | undefined) => ({
    cardId: (typeof input?.cardId === "string" ? input.cardId : "").trim().slice(0, 64) || undefined,
    instanceName: (typeof input?.instanceName === "string" ? input.instanceName : "").trim().slice(0, 128) || undefined,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { dapiSendText } = await import("./dapi.server");

    // 0. Restringir endpoint técnico de teste apenas a super_admin
    await assertSuperAdmin(supabase, userId);

    // 1. Pegar a empresa ativa do usuário logado (sem fallback para vínculos inativos)
    const { data: userCompData } = await (supabaseAdmin as any)
      .from("company_user")
      .select("company_id")
      .eq("user_id", userId)
      .eq("ativo", true)
      .limit(1)
      .maybeSingle();

    const companyId = userCompData?.company_id;
    if (!companyId) {
      throw new Error("Usuário não está vinculado a nenhuma empresa ativa.");
    }

    // 2. Buscar cliente estritamente dentro da empresa do usuário
    let clientQuery = (supabaseAdmin as any)
      .from("crm_cards")
      .select("id, numero, nome, company_id")
      .eq("company_id", companyId)
      .not("numero", "is", null);

    if (data.cardId) {
      clientQuery = clientQuery.eq("id", data.cardId);
    }

    const { data: client } = await clientQuery.limit(1).maybeSingle();

    if (!client || !client.numero) {
      throw new Error("Nenhum cliente com número de telefone encontrado no CRM da sua empresa.");
    }

    // 3. Buscar instância conectada na mesma empresa
    let instQuery = (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("instance_name")
      .eq("company_id", companyId)
      .in("provider", ["dapi", "dapi_official", "oficial_meta"])
      .eq("status", "connected");

    if (data.instanceName) {
      instQuery = instQuery.eq("instance_name", data.instanceName);
    }

    const { data: instance } = await instQuery.limit(1).maybeSingle();

    if (!instance) {
      throw new Error(`Nenhuma instância conectada para a empresa (${client.nome}).`);
    }

    const testMessage = `🚀 Teste de Disparo Capiconversa CRM para ${client.nome}\n\nEste é um teste técnico para confirmar que o sistema está enviando e recebendo mensagens corretamente.`;

    try {
      await dapiSendText(instance.instance_name, client.numero, testMessage);

      // Registrar mensagem de saída no banco
      await (supabaseAdmin as any).from("mensagens").insert({
        company_id: companyId,
        user_id: userId,
        numero: client.numero,
        direcao: "saida",
        autor: "humano",
        texto: testMessage,
        created_at: new Date().toISOString(),
      });

      return {
        success: true,
        message: `Mensagem enviada com sucesso para ${client.nome} (${client.numero}) via instância ${instance.instance_name}.`,
      };
    } catch (e: any) {
      console.error("[sendTestMessage] Error:", e);
      throw new Error(`Falha ao enviar mensagem: ${e.message}`);
    }
  });
