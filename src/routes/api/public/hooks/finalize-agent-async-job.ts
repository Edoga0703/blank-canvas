import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/finalize-agent-async-job")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = assertCronRequest(request);
        if (denied) return denied;
        try {
          const body = (await request.json().catch(() => ({}))) as { jobId?: string };
          const jobId = String(body?.jobId || "").trim();
          if (!jobId) {
            return Response.json({ ok: false, error: "jobId requerido" }, { status: 400 });
          }
          const { finalizeAgentAsyncJob } = await import("@/lib/agent-async-jobs.server");
          const result = await finalizeAgentAsyncJob(jobId);
          return Response.json({ ok: result.ok, status: result.status, alreadyFinalized: result.alreadyFinalized ?? false });
        } catch (e: any) {
          console.error("[finalize-agent-async-job]", e?.message || e);
          return Response.json({ ok: false, error: "Error interno finalizando job." }, { status: 500 });
        }
      },
    },
  },
});
