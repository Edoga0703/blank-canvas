import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";

const NUMERIC_META_ID_RE = /^\d{5,30}$/;

export const getMetaWhatsAppPublicConfigFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { getPublicMetaWhatsAppConfig } = await import("@/lib/meta-whatsapp-config.server");
    return getPublicMetaWhatsAppConfig();
  });

export const completeMetaWhatsAppCoexistenceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: any) => {
    const code = String(d?.code ?? "").trim();
    const wabaId = String(d?.wabaId ?? "").trim();
    const phoneNumberId = String(d?.phoneNumberId ?? "").trim();
    const displayName = String(d?.displayName ?? "").trim().slice(0, 80) || "WhatsApp Oficial (Meta)";
    if (!code) {
      throw new Error("code é obrigatório");
    }
    if (!NUMERIC_META_ID_RE.test(wabaId)) {
      throw new Error("wabaId inválido (esperado apenas dígitos)");
    }
    if (!NUMERIC_META_ID_RE.test(phoneNumberId)) {
      throw new Error("phoneNumberId inválido (esperado apenas dígitos)");
    }
    return { code, wabaId, phoneNumberId, displayName };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [
      { supabaseAdmin },
      { assertPermission },
      { assertWithinLimit },
      {
        metaWaExchangeCode,
        metaWaGetPhoneStatus,
        metaWaSubscribeWaba,
        metaWaTriggerCoexistenceSync,
      },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/permissions.server"),
      import("@/lib/plan-limits.server"),
      import("@/lib/meta-whatsapp.server"),
    ]);

    await assertPermission(context.supabase, companyId, context.userId, "conexao.manage");

    const instanceName = `meta_wa_${data.phoneNumberId}`;

    // Consultas parametrizadas separadas para evitar interpolación en .or() y colisión cross-tenant UNIQUE(instance_name)
    const [{ data: byPhoneId }, { data: byInstName }] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, company_id, provider")
        .eq("phone_number_id", data.phoneNumberId)
        .limit(1)
        .maybeSingle(),
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, company_id, provider")
        .eq("instance_name", instanceName)
        .limit(1)
        .maybeSingle(),
    ]);

    if (
      (byPhoneId && byPhoneId.company_id !== companyId) ||
      (byInstName && byInstName.company_id !== companyId)
    ) {
      throw new Error("Este número do WhatsApp Oficial já está vinculado a outra empresa no Capiconversa.");
    }

    if (byPhoneId && byInstName && byPhoneId.id !== byInstName.id) {
      throw new Error("Conflito de instâncias para este número. Remova a instância duplicada antes de reconectar.");
    }

    const globalExisting = byPhoneId ?? byInstName ?? null;
    if (globalExisting && globalExisting.provider && globalExisting.provider !== "oficial_meta") {
      throw new Error(
        `Este número já está configurado com o provedor "${globalExisting.provider}". Desconecte a instância atual antes de migrar para WhatsApp Oficial (Meta).`,
      );
    }

    if (!globalExisting) {
      await assertWithinLimit(companyId, "instancias_oficiais", 1, context.userId);
    }

    const { accessToken } = await metaWaExchangeCode(data.code);
    await metaWaSubscribeWaba(data.wabaId, accessToken);

    const phoneStatus = await metaWaGetPhoneStatus(data.phoneNumberId, accessToken).catch(() => null);
    const cleanNum = String(phoneStatus?.display_phone_number || "").replace(/\D/g, "") || null;
    const isCoex = Boolean(phoneStatus?.is_on_biz_app);
    const nowIso = new Date().toISOString();

    const rowPayload = {
      company_id: companyId,
      user_id: context.userId,
      instance_name: instanceName,
      display_name: data.displayName || phoneStatus?.verified_name || "WhatsApp Oficial (Meta)",
      numero: cleanNum,
      status: "connected",
      provider: "oficial_meta",
      provider_type: "oficial_meta",
      instance_token: accessToken,
      waba_id: data.wabaId,
      messaging_account_id: data.wabaId,
      phone_number_id: data.phoneNumberId,
      external_connection_id: data.phoneNumberId,
      coexistence_enabled: isCoex,
      last_phone_activity_at: nowIso,
      webhook_configured_at: nowIso,
      last_state_at: nowIso,
      updated_at: nowIso,
    };

    let instanceId: string;
    if (globalExisting?.id) {
      const { error } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .update(rowPayload)
        .eq("id", globalExisting.id);
      if (error) throw new Error(error.message);
      instanceId = globalExisting.id;
    } else {
      const { data: ins, error } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .insert(rowPayload)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      instanceId = ins.id;
    }

    const syncResult = await metaWaTriggerCoexistenceSync(data.phoneNumberId, accessToken);

    return {
      ok: true,
      instanceId,
      phoneNumberId: data.phoneNumberId,
      wabaId: data.wabaId,
      isCoexistence: isCoex,
      platformType: phoneStatus?.platform_type ?? null,
      syncResult,
    };
  });
