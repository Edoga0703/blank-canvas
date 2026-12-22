import { createFileRoute } from "@tanstack/react-router";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
};

function parseQueryArgs(url: URL): Record<string, any> {
  const args: Record<string, any> = {};
  for (const [k, v] of url.searchParams.entries()) {
    if (v === "true") args[k] = true;
    else if (v === "false") args[k] = false;
    else if (/^-?\d+(\.\d+)?$/.test(v) && !["numero", "phone", "query", "q", "id", "agent_id", "lead_id", "stage_id", "pipeline_id", "job_id", "workflow_id", "version_id", "post_id", "external_post_id", "appointment_id", "account_id", "card_id"].includes(k)) {
      args[k] = Number(v);
    } else {
      args[k] = v;
    }
  }
  return args;
}

async function handleToolHttp(request: Request, toolName: string) {
  const {
    authenticateGatewayRequest,
    buildRateLimitHeaders,
    GatewayHttpError,
  } = await import("@/lib/ai-gateway/auth.server");
  const { executeGatewayTool, getToolByName } = await import("@/lib/ai-gateway/registry.server");

  const method = request.method.toUpperCase();
  const toolDef = getToolByName(toolName);
  if (!toolDef) {
    return new Response(JSON.stringify({ ok: false, code: "tool_not_found", error: `Unknown tool: ${toolName}` }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
    });
  }

  if (method === "GET" && toolDef.risk !== "read") {
    return new Response(
      JSON.stringify({
        ok: false,
        code: "method_not_allowed",
        error: `Tool '${toolName}' modifies state (${toolDef.risk}). Use POST.`,
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Allow: "POST, OPTIONS",
          ...CORS_HEADERS,
        },
      },
    );
  }

  let auth;
  try {
    auth = await authenticateGatewayRequest(request);
  } catch (err: any) {
    if (err instanceof GatewayHttpError) {
      return new Response(JSON.stringify({ ok: false, code: err.code, error: err.message }), {
        status: err.status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...err.headers },
      });
    }
    return new Response(JSON.stringify({ ok: false, error: "Authentication error" }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
    });
  }

  const rlHeaders = buildRateLimitHeaders(auth.rateLimit);
  const rawArgs =
    method === "GET"
      ? parseQueryArgs(new URL(request.url))
      : await request.json().catch(() => ({}));

  try {
    const result = await executeGatewayTool(auth, toolName, rawArgs as Record<string, any>);
    return new Response(JSON.stringify({ ok: true, tool: toolName, result }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
    });
  } catch (err: any) {
    if (err instanceof GatewayHttpError) {
      return new Response(JSON.stringify({ ok: false, code: err.code, error: err.message }), {
        status: err.status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders, ...err.headers },
      });
    }
    const message = String(err?.message || "Tool execution failed.").split("\n")[0].slice(0, 400);
    return new Response(JSON.stringify({ ok: false, code: "tool_error", error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
    });
  }
}

export const Route = createFileRoute("/api/public/v1/tools/$name")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: ({ request, params }) => handleToolHttp(request, params.name),
      POST: ({ request, params }) => handleToolHttp(request, params.name),
    },
  },
});
