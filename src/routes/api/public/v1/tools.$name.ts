import { createFileRoute } from "@tanstack/react-router";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After",
};

function parseQueryArgs(url: URL, inputSchema?: { properties?: Record<string, any> }): Record<string, any> {
  const props = inputSchema?.properties ?? {};
  const args: Record<string, any> = {};
  for (const [k, v] of url.searchParams.entries()) {
    const def = props[k];
    const rawTypes = def?.type ? (Array.isArray(def.type) ? def.type : [def.type]) : [];
    const nonNullTypes = rawTypes.filter((t: string) => t !== "null");

    if (nonNullTypes.includes("boolean") && (v === "true" || v === "false")) {
      args[k] = v === "true";
    } else if (
      (nonNullTypes.includes("integer") || nonNullTypes.includes("number")) &&
      !nonNullTypes.includes("string") &&
      /^-?\d+(\.\d+)?$/.test(v)
    ) {
      args[k] = Number(v);
    } else if (nonNullTypes.includes("string")) {
      args[k] = v;
    } else if (v === "true") {
      args[k] = true;
    } else if (v === "false") {
      args[k] = false;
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
    readBoundedRequestText,
  } = await import("@/lib/ai-gateway/auth.server");
  const { executeGatewayTool, getToolByName } = await import("@/lib/ai-gateway/registry.server");

  const method = request.method.toUpperCase();

  // ARQ-036: autenticar ANTES de enumerar tools/risk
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
  const toolDef = getToolByName(toolName);
  if (!toolDef) {
    return new Response(JSON.stringify({ ok: false, code: "tool_not_found", error: `Unknown tool: ${toolName}` }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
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
          ...rlHeaders,
        },
      },
    );
  }

  let rawArgs: Record<string, any>;
  if (method === "GET") {
    rawArgs = parseQueryArgs(new URL(request.url), toolDef.inputSchema);
  } else {
    const MAX_TOOL_BODY_BYTES = 512 * 1024;
    let bodyText: string;
    try {
      bodyText = await readBoundedRequestText(request, MAX_TOOL_BODY_BYTES);
    } catch (err: any) {
      if (err instanceof GatewayHttpError) {
        return new Response(JSON.stringify({ ok: false, code: err.code, error: err.message }), {
          status: err.status,
          headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
        });
      }
      return new Response(JSON.stringify({ ok: false, code: "invalid_json", error: "Unreadable request body." }), {
        status: 400,
        headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
      });
    }
    if (!bodyText.trim()) {
      rawArgs = {};
    } else {
      try {
        const parsed = JSON.parse(bodyText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return new Response(JSON.stringify({ ok: false, code: "invalid_json", error: "JSON body must be an object." }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
          });
        }
        rawArgs = parsed as Record<string, any>;
      } catch {
        return new Response(JSON.stringify({ ok: false, code: "invalid_json", error: "Malformed JSON body." }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...rlHeaders },
        });
      }
    }
  }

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
