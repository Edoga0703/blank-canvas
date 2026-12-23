import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  resolveTelemetryBatchLimit,
  runTelemetryCleanupBatch,
} from "@/lib/telemetry-retention.server";

async function handleCleanupTelemetry(request: Request): Promise<Response> {
  const denied = assertCronRequest(request);
  if (denied) return denied;

  const batchLimit = await resolveTelemetryBatchLimit(request);
  const { status, payload } = await runTelemetryCleanupBatch(supabaseAdmin as any, batchLimit);

  return Response.json(payload, { status });
}

export const Route = createFileRoute("/api/public/hooks/cleanup-telemetry")({
  server: {
    handlers: {
      POST: async ({ request }) => handleCleanupTelemetry(request),
      GET: async ({ request }) => handleCleanupTelemetry(request),
    },
  },
});
