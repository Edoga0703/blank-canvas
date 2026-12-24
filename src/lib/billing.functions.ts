import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertSuperAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("is_super_admin");
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Acesso negado");
  void userId;
}

export const getBillingWebhookInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    return {};
  });

/** Gateway padrão usado pelos clientes (manual) + portal de assinatura. */
export const getBillingGateway = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("app_config").select("gateway_padrao, gateway_portal_url").limit(1).maybeSingle();
    return {
      gateway: (data?.gateway_padrao as string) ?? "manual",
      portalUrl: (data?.gateway_portal_url as string) ?? "",
    };
  });

export const setBillingGateway = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { gateway?: string; portalUrl?: string | null }) => ({
    gateway: "manual",
    portalUrl: (() => { const u = (d.portalUrl ?? "").toString().trim().slice(0, 2048); return u.startsWith("https://") ? u : null; })(),
  }))
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("app_config")
      .upsert({ id: true, gateway_padrao: data.gateway, gateway_portal_url: data.portalUrl });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listRecentBillingEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("billing_event_log")
      .select("id, provider, event_type, buyer_email, processed, error, matched_company_id, created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
