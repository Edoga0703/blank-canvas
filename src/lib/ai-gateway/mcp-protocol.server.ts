import {
  authenticateGatewayRequest,
  buildRateLimitHeaders,
  GatewayHttpError,
  type GatewayAuthContext,
} from "./auth.server";
import { executeGatewayTool, listToolsForScopes } from "./registry.server";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "capiconversa-mcp",
  version: "1.0.0",
};

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After",
};

function jsonResponse(body: any, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rpcError(id: any, code: number, message: string, data?: any) {
  return {
    jsonrpc: "2.0" as const,
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function sanitizeToolErrorMessage(err: any): string {
  const msg = String(err?.message || "Tool execution failed.");
  // Never leak stack traces
  return msg.split("\n")[0].slice(0, 400);
}

async function handleSingleRpc(
  auth: GatewayAuthContext,
  payload: any,
): Promise<{ response: any | null; isNotification?: boolean }> {
  if (!payload || typeof payload !== "object" || payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return { response: rpcError(payload?.id ?? null, -32600, "Invalid JSON-RPC 2.0 request") };
  }

  const { id, method, params } = payload;

  if (payload.id === undefined || method === "notifications/initialized" || method.startsWith("notifications/")) {
    return { response: null, isNotification: true };
  }

  if (method === "initialize") {
    const negotiatedVersion = ["2025-03-26", "2024-11-05"].includes(params?.protocolVersion)
      ? params.protocolVersion
      : PROTOCOL_VERSION;
    return {
      response: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiatedVersion,
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            "Capiconversa CRM MCP Gateway. Use update_agent_draft + test_agent_reply before publish_agent_draft.",
        },
      },
    };
  }

  if (method === "resources/list") {
    return { response: { jsonrpc: "2.0", id, result: { resources: [] } } };
  }

  if (method === "prompts/list") {
    const { listMcpPrompts } = await import("./prompts.server");
    return { response: { jsonrpc: "2.0", id, result: { prompts: listMcpPrompts() } } };
  }

  if (method === "prompts/get") {
    const { getMcpPrompt } = await import("./prompts.server");
    const promptName = String(params?.name || "").trim();
    const promptArgs = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    const prompt = getMcpPrompt(promptName, promptArgs);
    if (!prompt) {
      return { response: rpcError(id, -32602, `Unknown prompt: ${promptName}`) };
    }
    return { response: { jsonrpc: "2.0", id, result: prompt } };
  }

  if (method === "ping") {
    return {
      response: {
        jsonrpc: "2.0",
        id,
        result: {},
      },
    };
  }

  if (method === "tools/list") {
    const tools = listToolsForScopes(auth.scopes).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    return {
      response: {
        jsonrpc: "2.0",
        id,
        result: { tools },
      },
    };
  }

  if (method === "tools/call") {
    const name = String(params?.name || "").trim();
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};

    if (!name) {
      return { response: rpcError(id, -32602, "Missing required parameter: params.name") };
    }

    try {
      const result = await executeGatewayTool(auth, name, args);
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
            isError: false,
          },
        },
      };
    } catch (err: any) {
      if (err instanceof GatewayHttpError && (err.status === 404)) {
        return { response: rpcError(id, -32602, err.message) };
      }
      const message = sanitizeToolErrorMessage(err);
      const errCode = err instanceof GatewayHttpError ? err.code : "tool_error";
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ ok: false, code: errCode, error: message }) }],
            isError: true,
          },
        },
      };
    }
  }

  return { response: rpcError(id, -32601, `Method not found: ${method}`) };
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (method === "DELETE") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (method === "GET") {
    const accept = (request.headers.get("accept") || "").toLowerCase();
    if (accept.includes("text/event-stream") && !accept.includes("application/json")) {
      return new Response(null, {
        status: 405,
        headers: { Allow: "POST, OPTIONS, DELETE", ...CORS_HEADERS },
      });
    }
    return jsonResponse({
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
      protocolVersion: PROTOCOL_VERSION,
      transport: "streamable-http",
      auth: "Bearer azp_...",
      openapi: "/api/public/v1/openapi.json",
    });
  }

  if (method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  let auth: GatewayAuthContext;
  try {
    auth = await authenticateGatewayRequest(request);
  } catch (err: any) {
    if (err instanceof GatewayHttpError) {
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32000, message: err.message, data: { code: err.code } } },
        err.status,
        err.headers,
      );
    }
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Authentication error" } }, 500);
  }

  const rlHeaders = buildRateLimitHeaders(auth.rateLimit);
  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "Parse error: invalid JSON"), 400, rlHeaders);
  }

  if (Array.isArray(body)) {
    if (body.length === 0) {
      return jsonResponse(rpcError(null, -32600, "Empty batch request"), 400, rlHeaders);
    }
    const responses: any[] = [];
    for (const item of body.slice(0, 25)) {
      const res = await handleSingleRpc(auth, item);
      if (!res.isNotification && res.response) responses.push(res.response);
    }
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...rlHeaders } });
    }
    return jsonResponse(responses, 200, rlHeaders);
  }

  const res = await handleSingleRpc(auth, body);
  if (res.isNotification) {
    return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...rlHeaders } });
  }
  return jsonResponse(res.response, 200, rlHeaders);
}
