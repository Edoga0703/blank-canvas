import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/hooks/maintenance-cleanup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = assertCronRequest(request);
        if (denied) return denied;

        const { data, error } = await (supabaseAdmin as any).rpc("maintenance_cleanup");
        if (error) {
          console.error("[maintenance-cleanup] RPC failed:", error?.message ?? error);
        }
        return Response.json(
          {
            ok: !error,
            executedAt: new Date().toISOString(),
            summary: error ? null : (data ?? null),
            error: error ? "Error interno ejecutando mantenimiento" : null,
          },
          { status: error ? 500 : 200 },
        );
      },
    },
  },
});
