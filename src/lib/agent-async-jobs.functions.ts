// src/lib/agent-async-jobs.functions.ts
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export const getAgentAsyncJobFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => {
    const jobId = String(d?.jobId || "").trim().slice(0, 64);
    if (!jobId) throw new Error("jobId requerido.");
    return { jobId };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: job } = await (supabaseAdmin as any)
      .from("agent_async_jobs")
      .select("id, status, result_json, error_message")
      .eq("id", data.jobId)
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!job) {
      return { status: "failed" as const, result: null, error: "Trabajo no encontrado." };
    }

    if (job.status === "completed") {
      if (job.result_json) {
        return { status: "completed" as const, result: job.result_json, error: null };
      }
      const { finalizeAgentAsyncJob } = await import("./agent-async-jobs.server");
      const fin = await finalizeAgentAsyncJob(job.id);
      return {
        status: fin.status as "pending" | "processing" | "completed" | "failed",
        result: fin.result ?? null,
        error: fin.error ?? null,
      };
    }

    if (job.status === "failed") {
      return {
        status: "failed" as const,
        result: null,
        error: job.error_message || "No se pudo obtener respuesta de la IA.",
      };
    }

    return { status: job.status as "pending" | "processing", result: null, error: null };
  });
