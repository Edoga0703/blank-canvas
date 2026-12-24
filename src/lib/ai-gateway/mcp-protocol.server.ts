import {
  authenticateGatewayRequest,
  buildRateLimitHeaders,
  consumeRateLimit,
  GatewayHttpError,
  type GatewayAuthContext,
} from "./auth.server";
import { executeGatewayTool, listToolsForScopes } from "./registry.server";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "capiconversa-mcp",
  version: "1.1.0",
};
const MAX_TOOL_TEXT_CHARS = 36_000;

function buildToolAnnotations(name: string, risk: "read" | "write" | "live_action") {
  const isRead = risk === "read";
  const isDestructive = risk === "live_action" || /^(delete|remove|revoke|cancel)_/.test(name);
  const isIdempotent = isRead || /^(upsert|toggle|update|tag|manage)_/.test(name);
  return {
    readOnlyHint: isRead,
    destructiveHint: isDestructive,
    idempotentHint: isIdempotent,
    openWorldHint: risk === "live_action",
  };
}

function serializeToolPayload(result: any): { text: string; truncated: boolean } {
  const raw = JSON.stringify(result);
  if (raw.length <= MAX_TOOL_TEXT_CHARS) {
    return { text: raw, truncated: false };
  }
  const preview = raw.slice(0, MAX_TOOL_TEXT_CHARS - 400);
  const wrapped = JSON.stringify({
    ok: true,
    truncated: true,
    original_chars: raw.length,
    max_chars: MAX_TOOL_TEXT_CHARS,
    note: "Respuesta truncada por seguridad de contexto MCP. Usa filtros o limit más pequeño para obtener resultados puntuales.",
    preview,
  });
  return { text: wrapped, truncated: true };
}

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
    const negotiatedVersion = ["2025-06-18", "2025-03-26", "2024-11-05"].includes(params?.protocolVersion)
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
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            "Capiconversa CRM MCP Gateway v1.1. Use update_agent_draft + test_agent_reply before publish_agent_draft. Respect campaign_optout before messaging.",
        },
      },
    };
  }

  if (method === "resources/templates/list") {
    return { response: { jsonrpc: "2.0", id, result: { resourceTemplates: [] } } };
  }

  if (method === "resources/list") {
    const resources: Array<{ uri: string; name: string; description: string; mimeType: string }> = [];
    if (auth.scopes.includes("crm:read")) {
      resources.push({
        uri: "capiconversa://crm/pipelines",
        name: "CRM Pipelines y Etapas",
        description: "Lista de embudos activos y sus etapas ordenadas para la empresa actual.",
        mimeType: "application/json",
      });
    }
    if (auth.scopes.includes("catalog:read")) {
      resources.push({
        uri: "capiconversa://catalog/active",
        name: "Catálogo de Productos Activos",
        description: "Hasta 50 productos o servicios activos (ativo=true) del catálogo de la empresa.",
        mimeType: "application/json",
      });
    }
    if (auth.scopes.includes("agents:read")) {
      resources.push({
        uri: "capiconversa://agents/active",
        name: "Agentes IA Configurados",
        description: "Resumen de agentes IA activos de la empresa (modelo, versión y estado).",
        mimeType: "application/json",
      });
    }
    return { response: { jsonrpc: "2.0", id, result: { resources } } };
  }

  if (method === "resources/read") {
    const uri = String(params?.uri || "").trim();
    if (!uri) {
      return { response: rpcError(id, -32602, "Missing required parameter: params.uri") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (uri === "capiconversa://crm/pipelines") {
      if (!auth.scopes.includes("crm:read")) {
        return { response: rpcError(id, -32003, "Token lacks required scope 'crm:read'.") };
      }
      const [{ data: pipelines, error: pipeErr }, { data: stages, error: stageErr }] = await Promise.all([
        (supabaseAdmin as any)
          .from("crm_pipeline")
          .select("id, nome, tipo, ativo, ordem, agent_id")
          .eq("company_id", auth.companyId)
          .order("ordem", { ascending: true }),
        (supabaseAdmin as any)
          .from("crm_stage")
          .select("id, pipeline_id, nome, ordem, tipo, modo_atendimento, bloqueada_para_ia, sla_horas")
          .eq("company_id", auth.companyId)
          .order("ordem", { ascending: true }),
      ]);

      if (pipeErr || stageErr) {
        return { response: rpcError(id, -32603, "Failed to read CRM pipelines resource.") };
      }
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: "application/json",
                text: JSON.stringify({ pipelines: pipelines ?? [], stages: stages ?? [] }),
              },
            ],
          },
        },
      };
    }

    if (uri === "capiconversa://catalog/active") {
      if (!auth.scopes.includes("catalog:read")) {
        return { response: rpcError(id, -32003, "Token lacks required scope 'catalog:read'.") };
      }
      const { data: products, error: prodErr } = await (supabaseAdmin as any)
        .from("produto")
        .select("id, nome, preco, descricao, ativo, sku, categoria, tipo")
        .eq("company_id", auth.companyId)
        .eq("ativo", true)
        .order("ordem", { ascending: true })
        .limit(50);
      if (prodErr) {
        return { response: rpcError(id, -32603, "Failed to read active catalog resource.") };
      }
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: "application/json",
                text: JSON.stringify({ count: (products ?? []).length, products: products ?? [] }),
              },
            ],
          },
        },
      };
    }

    if (uri === "capiconversa://agents/active") {
      if (!auth.scopes.includes("agents:read")) {
        return { response: rpcError(id, -32003, "Token lacks required scope 'agents:read'.") };
      }
      const { data: agents, error: agentErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("id, nome, nome_agente, tipo, is_default, ai_provider, ai_model, active_version, updated_at")
        .eq("company_id", auth.companyId)
        .order("is_default", { ascending: false })
        .limit(20);
      if (agentErr) {
        return { response: rpcError(id, -32603, "Failed to read active agents resource.") };
      }
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: "application/json",
                text: JSON.stringify({ count: (agents ?? []).length, agents: agents ?? [] }),
              },
            ],
          },
        },
      };
    }

    return { response: rpcError(id, -32602, `Unknown resource URI: ${uri}`) };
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
      annotations: buildToolAnnotations(t.name, t.risk),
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
      const serialized = serializeToolPayload(result);
      const isPlainObject = result !== null && typeof result === "object" && !Array.isArray(result);
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: serialized.text }],
            ...(!serialized.truncated && isPlainObject ? { structuredContent: result } : {}),
            isError: false,
          },
        },
      };
    } catch (err: any) {
      if (err instanceof GatewayHttpError && (err.code === "tool_not_found" || err.code === "invalid_params")) {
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
      capabilities: ["tools", "resources", "prompts"],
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
  const MAX_MCP_BODY_BYTES = 512 * 1024;
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_MCP_BODY_BYTES) {
    return jsonResponse(
      rpcError(null, -32013, `Payload too large (max ${MAX_MCP_BODY_BYTES} bytes).`, { code: "payload_too_large" }),
      413,
      rlHeaders,
    );
  }
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_MCP_BODY_BYTES) {
    return jsonResponse(
      rpcError(null, -32013, `Payload too large (max ${MAX_MCP_BODY_BYTES} bytes).`, { code: "payload_too_large" }),
      413,
      rlHeaders,
    );
  }
  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse(rpcError(null, -32700, "Parse error: invalid JSON"), 400, rlHeaders);
  }

  if (Array.isArray(body)) {
    if (body.length === 0) {
      return jsonResponse(rpcError(null, -32600, "Empty batch request"), 400, rlHeaders);
    }
    if (body.length > 25) {
      return jsonResponse(rpcError(null, -32600, "Batch request exceeds maximum of 25 items"), 400, rlHeaders);
    }
    const batchItems = body;
    const responses: any[] = [];
    let latestRlHeaders = rlHeaders;

    for (let i = 0; i < batchItems.length; i++) {
      const item = batchItems[i];
      if (i > 0) {
        const extraRl = await consumeRateLimit(auth.tokenId, "general", auth.rpmLimit);
        latestRlHeaders = buildRateLimitHeaders(extraRl);
        if (!extraRl.allowed) {
          responses.push(
            rpcError(
              item?.id ?? null,
              -32029,
              `Rate limit exceeded (${extraRl.limitValue} req/min). Retry in ${extraRl.retryAfterSeconds}s.`,
              { code: "rate_limit_exceeded", retryAfterSeconds: extraRl.retryAfterSeconds },
            ),
          );
          continue;
        }
      }
      const res = await handleSingleRpc(auth, item);
      if (!res.isNotification && res.response) responses.push(res.response);
    }
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...latestRlHeaders } });
    }
    return jsonResponse(responses, 200, latestRlHeaders);
  }

  const res = await handleSingleRpc(auth, body);
  if (res.isNotification) {
    return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...rlHeaders } });
  }
  return jsonResponse(res.response, 200, rlHeaders);
}
