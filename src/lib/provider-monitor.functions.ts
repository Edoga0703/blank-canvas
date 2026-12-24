import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ProvidersHealthResult } from "@/lib/provider-monitor.server";

export type { ProviderHealth, ProviderKey, ProvidersHealthResult } from "@/lib/provider-monitor.server";
export type { WhatsappFleet, FleetInstance } from "@/lib/whatsapp-fleet.server";

export const getProvidersHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ProvidersHealthResult> => {
    const { data: isSuper } = await context.supabase.rpc("is_super_admin");
    if (!isSuper) throw new Error("Acesso restrito ao super admin");
    const { collectProvidersHealth } = await import("@/lib/provider-monitor.server");
    return collectProvidersHealth();
  });

export const getWhatsappFleet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isSuper } = await context.supabase.rpc("is_super_admin");
    if (!isSuper) throw new Error("Acesso restrito ao super admin");
    const { collectWhatsappFleet } = await import("@/lib/whatsapp-fleet.server");
    const { getProviderCapacityConfig } = await import("@/lib/provider-monitor.server");
    const cap = await getProviderCapacityConfig();
    return collectWhatsappFleet(cap["dapi"]);
  });

export const setProviderCapacity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { capacity: Record<string, number> }) => {
    const capacity: Record<string, number> = {};
    const raw = input?.capacity;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw).slice(0, 20)) {
        const n = Number(v);
        capacity[String(k).slice(0, 32)] = Number.isFinite(n) ? Math.min(10000000, Math.max(0, Math.round(n))) : 0;
      }
    }
    return { capacity };
  })
  .handler(async ({ context, data }) => {
    const { data: isSuper } = await context.supabase.rpc("is_super_admin");
    if (!isSuper) throw new Error("Acesso restrito ao super admin");
    const { saveProviderCapacityConfig } = await import("@/lib/provider-monitor.server");
    return { capacity: await saveProviderCapacityConfig(data.capacity) };
  });
