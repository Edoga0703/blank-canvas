import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/openapi.json")({
  server: {
    handlers: {
      OPTIONS: () =>
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
          },
        }),
      GET: async ({ request }) => {
        const { buildOpenApiSpec } = await import("@/lib/ai-gateway/openapi.server");
        const origin = new URL(request.url).origin;
        const spec = buildOpenApiSpec(origin);
        return new Response(JSON.stringify(spec, null, 2), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=300",
          },
        });
      },
    },
  },
});
