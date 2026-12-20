import type {
  AgentScorecardResponse,
  PerformanceRangePreset,
  TeamPerformanceResponse,
} from "./team-performance.types";

const MAX_WINDOW_DAYS = 90;

export function resolvePerformanceWindow(input: {
  preset?: PerformanceRangePreset;
  fromIso?: string;
  toIso?: string;
}): { fromIso: string; toIso: string } {
  const now = new Date();
  let to = input.toIso ? new Date(input.toIso) : now;
  if (Number.isNaN(to.getTime())) to = now;

  let from: Date;
  if (input.fromIso) {
    from = new Date(input.fromIso);
    if (Number.isNaN(from.getTime())) {
      from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
    }
  } else {
    switch (input.preset) {
      case "today": {
        from = new Date(to);
        from.setUTCHours(0, 0, 0, 0);
        break;
      }
      case "30d": {
        from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      }
      case "month": {
        from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1, 0, 0, 0));
        break;
      }
      case "7d":
      default: {
        from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      }
    }
  }

  if (from.getTime() >= to.getTime()) {
    from = new Date(to.getTime() - 24 * 60 * 60 * 1000);
  }

  const maxMs = MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  if (to.getTime() - from.getTime() > maxMs) {
    from = new Date(to.getTime() - maxMs);
  }

  return {
    fromIso: from.toISOString(),
    toIso: to.toISOString(),
  };
}

export async function fetchTeamPerformanceCore(args: {
  companyId: string;
  preset?: PerformanceRangePreset;
  fromIso?: string;
  toIso?: string;
  departmentId?: string | null;
  channel?: string | null;
}): Promise<TeamPerformanceResponse> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin;
  const { fromIso, toIso } = resolvePerformanceWindow({
    preset: args.preset,
    fromIso: args.fromIso,
    toIso: args.toIso,
  });

  const { data, error } = await (admin as any).rpc("team_performance_summary", {
    _company_id: args.companyId,
    _from: fromIso,
    _to: toIso,
    _department_id: args.departmentId ?? null,
    _channel: args.channel ?? null,
  });

  if (error) {
    throw new Error(`team_performance_summary failed: ${error.message}`);
  }

  return data as TeamPerformanceResponse;
}

export async function fetchAgentScorecardCore(args: {
  companyId: string;
  targetUserId: string;
  preset?: PerformanceRangePreset;
  fromIso?: string;
  toIso?: string;
}): Promise<AgentScorecardResponse> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin;
  const { fromIso, toIso } = resolvePerformanceWindow({
    preset: args.preset,
    fromIso: args.fromIso,
    toIso: args.toIso,
  });

  const { data, error } = await (admin as any).rpc("agent_performance_scorecard", {
    _company_id: args.companyId,
    _user_id: args.targetUserId,
    _from: fromIso,
    _to: toIso,
  });

  if (error) {
    throw new Error(`agent_performance_scorecard failed: ${error.message}`);
  }

  return data as AgentScorecardResponse;
}

export async function setAgentDistributionCore(args: {
  companyId: string;
  targetUserId: string;
  isInDistribution: boolean;
}): Promise<{ ok: true; user_id: string; is_in_distribution: boolean }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin;

  const { data: updated, error } = await (admin as any)
    .from("company_user")
    .update({ is_in_distribution: args.isInDistribution })
    .eq("company_id", args.companyId)
    .eq("user_id", args.targetUserId)
    .select("user_id")
    .maybeSingle();

  if (error) {
    throw new Error(`setAgentDistribution failed: ${error.message}`);
  }
  if (!updated) {
    throw new Error("Agente no encontrado en esta empresa.");
  }

  return {
    ok: true,
    user_id: args.targetUserId,
    is_in_distribution: args.isInDistribution,
  };
}
