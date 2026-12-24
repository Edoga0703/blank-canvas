import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

const PresetSchema = z.enum(["today", "7d", "30d", "month"]).optional();

async function resolveAuthorizedCompany(
  supabase: any,
  userId: string,
  requestedCompanyId?: string | null,
): Promise<string> {
  const companyId = requestedCompanyId || (await resolveCompanyIdCached(supabase, userId));
  if (!companyId) {
    throw new Error("Empresa no encontrada.");
  }

  const { data: membership, error } = await supabase
    .from("company_user")
    .select("role, ativo")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error("No se pudo verificar el permiso de la empresa.");
  }

  if (
    membership &&
    membership.ativo !== false &&
    (membership.role === "owner" || membership.role === "admin")
  ) {
    return companyId;
  }

  let isSuperAdmin = false;
  try {
    const { data } = await supabase.rpc("is_super_admin");
    isSuperAdmin = Boolean(data);
  } catch {
    isSuperAdmin = false;
  }

  if (!isSuperAdmin) {
    throw new Error("No tienes permisos para consultar el desempeño del equipo.");
  }

  return companyId;
}

export const getTeamPerformance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      companyId: z.string().uuid().optional(),
      preset: PresetSchema,
      fromIso: z.string().trim().max(64).optional(),
      toIso: z.string().trim().max(64).optional(),
      departmentId: z.string().uuid().nullable().optional(),
      channel: z.string().trim().max(40).nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const companyId = await resolveAuthorizedCompany(
      context.supabase,
      context.userId,
      data.companyId,
    );
    const { fetchTeamPerformanceCore } = await import("./team-performance.server");
    return await fetchTeamPerformanceCore({
      companyId,
      preset: data.preset,
      fromIso: data.fromIso,
      toIso: data.toIso,
      departmentId: data.departmentId ?? null,
      channel: data.channel ?? null,
    });
  });

export const getAgentScorecard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      companyId: z.string().uuid().optional(),
      targetUserId: z.string().uuid(),
      preset: PresetSchema,
      fromIso: z.string().trim().max(64).optional(),
      toIso: z.string().trim().max(64).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const companyId = await resolveAuthorizedCompany(
      context.supabase,
      context.userId,
      data.companyId,
    );
    const { fetchAgentScorecardCore } = await import("./team-performance.server");
    return await fetchAgentScorecardCore({
      companyId,
      targetUserId: data.targetUserId,
      preset: data.preset,
      fromIso: data.fromIso,
      toIso: data.toIso,
    });
  });

export const toggleAgentDistribution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      companyId: z.string().uuid().optional(),
      targetUserId: z.string().uuid(),
      isInDistribution: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const companyId = await resolveAuthorizedCompany(
      context.supabase,
      context.userId,
      data.companyId,
    );
    const { setAgentDistributionCore } = await import("./team-performance.server");
    return await setAgentDistributionCore({
      companyId,
      targetUserId: data.targetUserId,
      isInDistribution: data.isInDistribution,
    });
  });
