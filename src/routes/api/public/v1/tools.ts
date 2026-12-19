import { createFileRoute } from "@tanstack/react-router";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
};

export const Route = createFileRoute("/api/public/v1/tools")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const {
          authenticateGatewayRequest,
          buildRateLimitHeaders,
          GatewayHttpError,
        } = await import("@/lib/ai-gateway/auth.server");
        const { listToolsForScopes } = await import("@/lib/ai-gateway/registry.server");

        try {
          const auth = await authenticateGatewayRequest(request);
          const tools = listToolsForScopes(auth.scopes).map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            category: t.category,
            scope: t.scope,
            risk: t.risk,
            ...(t.rateBucket ? { rateBucket: t.rateBucket } : {}),
            inputSchema: t.inputSchema,
          }));

          return new Response(
            JSON.stringify({
              ok: true,
              count: tools.length,
              tools,
            }),
            {
              status: 200,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                ...CORS_HEADERS,
                ...buildRateLimitHeaders(auth.rateLimit),
              },
            },
          );
        } catch (err: any) {
          if (err instanceof GatewayHttpError) {
            return new Response(JSON.stringify({ ok: false, code: err.code, error: err.message }), {
              status: err.status,
              headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...err.headers },
            });
          }
          return new Response(JSON.stringify({ ok: false, error: "Internal server error" }), {
            status: 500,
            headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
          });
        }
      },
    },
  },
});
