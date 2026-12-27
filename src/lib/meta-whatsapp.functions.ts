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
    if (phoneNumberId && !NUMERIC_META_ID_RE.test(phoneNumberId)) {
      throw new Error("phoneNumberId inválido (esperado apenas dígitos)");
    }
    return { code, wabaId, phoneNumberId, displayName };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [
      { supabaseAdmin },
      { assertPermission },
      { assertCompanyCanWrite },
      { assertWithinLimit },
      {
        metaWaExchangeCode,
        metaWaGetAppUserId,
        metaWaGetPhoneStatus,
        metaWaListWabaPhoneNumbers,
        metaWaRegisterPhoneNumber,
        metaWaSubscribeWaba,
        metaWaTriggerCoexistenceSync,
      },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/permissions.server"),
      import("@/lib/billing/access.server"),
      import("@/lib/plan-limits.server"),
      import("@/lib/meta-whatsapp.server"),
    ]);

    await assertPermission(context.supabase, companyId, context.userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);

    const { accessToken } = await metaWaExchangeCode(data.code);
    await metaWaSubscribeWaba(data.wabaId, accessToken);

    // Autodescubrimiento server-side si Meta omitió phone_number_id en el postMessage de Coexistencia
    let resolvedPhoneNumberId = data.phoneNumberId;
    let discoveredPhone: {
      id: string;
      display_phone_number?: string;
      verified_name?: string;
      is_on_biz_app?: boolean;
      platform_type?: string;
    } | null = null;

    if (!resolvedPhoneNumberId) {
      const phones = await metaWaListWabaPhoneNumbers(data.wabaId, accessToken).catch(() => []);
      discoveredPhone = phones.find((p) => p.is_on_biz_app) ?? phones[0] ?? null;
      resolvedPhoneNumberId = String(discoveredPhone?.id ?? "").trim();
      if (!NUMERIC_META_ID_RE.test(resolvedPhoneNumberId)) {
        throw new Error(
          "Meta não retornou o Phone Number ID para esta conta WABA. Verifique se o número foi vinculado no popup e tente novamente.",
        );
      }
    }

    const instanceName = `meta_wa_${resolvedPhoneNumberId}`;

    // Consultas parametrizadas separadas para evitar interpolación en .or() y colisión cross-tenant UNIQUE(instance_name)
    const [{ data: byPhoneId }, { data: byInstName }] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, company_id, provider")
        .eq("phone_number_id", resolvedPhoneNumberId)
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

    const [phoneStatusRaw, metaAppUserId] = await Promise.all([
      metaWaGetPhoneStatus(resolvedPhoneNumberId, accessToken).catch(() => null),
      metaWaGetAppUserId(accessToken).catch(() => null),
    ]);
    const phoneStatus = phoneStatusRaw ?? discoveredPhone;
    const cleanNum = String(phoneStatus?.display_phone_number || "").replace(/\D/g, "") || null;
    const isCoex = Boolean(phoneStatus?.is_on_biz_app);
    const nowIso = new Date().toISOString();

    // Solo llamar /register cuando confirmamos explícitamente que NO es Coexistencia
    // (evita llamar /register con PIN si metaWaGetPhoneStatus falló por timeout transitorio).
    let registerResult: { ok: boolean; error?: string } | null = null;
    if (phoneStatus !== null && phoneStatus.is_on_biz_app === false) {
      registerResult = await metaWaRegisterPhoneNumber(resolvedPhoneNumberId, accessToken);
      if (!registerResult.ok) {
        console.warn("[completeMetaWhatsAppCoexistenceFn] /register warning:", registerResult.error);
      }
    }

    const rowPayload: Record<string, any> = {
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
      phone_number_id: resolvedPhoneNumberId,
      external_connection_id: resolvedPhoneNumberId,
      coexistence_enabled: isCoex,
      last_phone_activity_at: nowIso,
      webhook_configured_at: nowIso,
      last_state_at: nowIso,
      updated_at: nowIso,
      ...(metaAppUserId ? { meta_app_user_id: metaAppUserId } : {}),
    };

    let instanceId: string;
    if (globalExisting?.id) {
      const { error } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .update(rowPayload)
        .eq("id", globalExisting.id)
        .eq("company_id", companyId);
      if (error) {
        console.error("[completeMetaWhatsAppCoexistenceFn] Error updating whatsapp_instances:", error.message);
        throw new Error("No se pudo actualizar la conexión de WhatsApp Oficial.");
      }
      instanceId = globalExisting.id;
    } else {
      const { data: ins, error } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .insert(rowPayload)
        .select("id")
        .single();
      if (error) {
        console.error("[completeMetaWhatsAppCoexistenceFn] Error inserting whatsapp_instances:", error.message);
        throw new Error("No se pudo guardar la conexión de WhatsApp Oficial.");
      }
      instanceId = ins.id;
    }

    const syncResult = isCoex
      ? await metaWaTriggerCoexistenceSync(resolvedPhoneNumberId, accessToken)
      : { smb_app_state_sync: { ok: false, error: "not_coexistence" }, history: { ok: false, error: "not_coexistence" } };

    return {
      ok: true,
      instanceId,
      phoneNumberId: resolvedPhoneNumberId,
      wabaId: data.wabaId,
      isCoexistence: isCoex,
      platformType: phoneStatus?.platform_type ?? null,
      registerResult,
      syncResult,
    };
  });
