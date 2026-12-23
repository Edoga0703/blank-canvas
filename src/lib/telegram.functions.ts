import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

function publicOrigin() {
  return (
    process.env["PUBLIC_APP_URL"] ||
    process.env["APP_URL"] ||
    "https://capiconversa.com"
  ).replace(/\/+$/, "");
}

export const connectTelegram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { botToken: string; displayName?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");

    const { requireCapacidade } = await import("./plugin-gate.server");
    await requireCapacidade(supabase, companyId, "telegram");

    const botToken = String(data.botToken ?? "").trim();
    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(botToken)) {
      throw new Error("Token do bot inválido. Copie o token gerado pelo @BotFather.");
    }

    const { tgGetMe, tgSetWebhook } = await import("./telegram.server");
    const me = await tgGetMe(botToken);
    const instanceName = `tg_${me.id}`;
    const webhookToken = crypto.randomUUID().replace(/-/g, "");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingTg } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("id, company_id")
      .eq("instance_name", instanceName)
      .maybeSingle();
    if (existingTg && existingTg.company_id !== companyId) {
      throw new Error("Este bot do Telegram já está conectado em outra empresa.");
    }
    const { error } = await (supabaseAdmin as any).from("whatsapp_instances").upsert(
      {
        company_id: companyId,
        user_id: userId,
        instance_name: instanceName,
        display_name: data.displayName || (me.username ? `@${me.username}` : me.first_name) || "Telegram",
        provider: "telegram",
        instance_token: botToken,
        webhook_token: webhookToken,
        status: "pending",
        numero: String(me.id),
        last_state_at: new Date().toISOString(),
      },
      { onConflict: "instance_name" },
    );
    if (error) throw new Error(error.message);

    // Persistência paralela na tabela telegram_connections (Fase 0)
    try {
      await (supabase as any).from("telegram_connections").upsert(
        {
          company_id: companyId,
          transport: "business_bot",
          telegram_actor_id: String(me.id),
          display_name: data.displayName || (me.username ? `@${me.username}` : me.first_name) || "Telegram",
          username: me.username ?? null,
          status: "pending",
          webhook_endpoint_key: webhookToken,
          secret_ref: botToken,
          rights: {
            can_business_reply: false,
            awaiting_business_connection: true,
            migrated_at: new Date().toISOString(),
          },
        },
        { onConflict: "company_id,transport,telegram_actor_id" },
      );
    } catch (tcErr) {
      console.warn("[connectTelegram] Aviso de persistência telegram_connections:", tcErr);
    }

    // meta cache cleared

    await tgSetWebhook(
      botToken,
      `${publicOrigin()}/api/public/telegram-webhook?t=${webhookToken}`,
      webhookToken,
    );

    return { ok: true, instanceName, username: me.username ?? null };
  });

export const disconnectTelegram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceName: string }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");

    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const { data: row } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("instance_token")
      .eq("company_id", companyId)
      .eq("instance_name", data.instanceName)
      .maybeSingle();

    if (row?.instance_token) {
      try {
        const { tgDeleteWebhook } = await import("./telegram.server");
        await tgDeleteWebhook(row.instance_token);
      } catch {
        /* best-effort */
      }

      // P1-2: Desativar formalmente a conexão técnica e seus vínculos comerciais
      try {
        const { data: conn } = await (sbAdminTok as any)
          .from("telegram_connections")
          .update({
            status: "disconnected",
            updated_at: new Date().toISOString(),
          })
          .eq("company_id", companyId)
          .eq("secret_ref", row.instance_token)
          .select("id")
          .maybeSingle();

        if (conn?.id) {
          await (sbAdminTok as any)
            .from("telegram_business_bindings")
            .update({
              is_active: false,
              updated_at: new Date().toISOString(),
            })
            .eq("connection_id", conn.id)
            .eq("company_id", companyId);
        }
      } catch (dbErr) {
        console.warn("[disconnectTelegram] Aviso atualizando status da conexão:", dbErr);
      }
    }

    const { supabaseAdmin: sbAdminDiscTg } = await import("@/integrations/supabase/client.server");
    const { error } = await (sbAdminDiscTg as any)
      .from("whatsapp_instances")
      .delete()
      .eq("company_id", companyId)
      .eq("instance_name", data.instanceName);
    if (error) throw new Error(error.message);

    // meta cache cleared
    return { ok: true };
  });

export const telegramStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { data } = await (supabase as any)
      .from("whatsapp_instances")
      .select("instance_name, display_name, numero, status")
      .eq("company_id", companyId)
      .eq("provider", "telegram");
    return { bots: data ?? [] };
  });
