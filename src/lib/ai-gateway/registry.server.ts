import {
  auditGatewayTool,
  buildRateLimitHeaders,
  consumeRateLimit,
  GatewayHttpError,
  hasScope,
  type GatewayAuthContext,
} from "./auth.server";
import type { McpScope } from "./scopes";
import { agentTools } from "./tools/agents.server";
import { knowledgeTools } from "./tools/knowledge.server";
import { catalogTools } from "./tools/catalog.server";
import { chatTools } from "./tools/chats.server";
import { crmTools } from "./tools/crm.server";
import { socialTools } from "./tools/social.server";
import { automationTools } from "./tools/automations.server";
import { analyticsTools } from "./tools/analytics.server";
import { agendaTools } from "./tools/agenda.server";
import { financeTools } from "./tools/finance.server";

export type ToolRisk = "read" | "write" | "live_action";

export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, any>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  category:
    | "agents"
    | "knowledge"
    | "catalog"
    | "chats"
    | "crm"
    | "social"
    | "automations"
    | "analytics"
    | "agenda"
    | "finance";
  scope: McpScope;
  risk: ToolRisk;
  rateBucket?: "ai_test";
  inputSchema: JsonSchemaObject;
  handler: (ctx: GatewayAuthContext, args: Record<string, any>) => Promise<any>;
}

const ALL_TOOLS: ToolDefinition[] = [
  ...agentTools,
  ...knowledgeTools,
  ...catalogTools,
  ...chatTools,
  ...crmTools,
  ...socialTools,
  ...automationTools,
  ...analyticsTools,
  ...agendaTools,
  ...financeTools,
];

const TOOL_MAP = new Map<string, ToolDefinition>(ALL_TOOLS.map((t) => [t.name, t]));

export function getAllTools(): readonly ToolDefinition[] {
  return ALL_TOOLS;
}

export function getToolByName(name: string): ToolDefinition | undefined {
  return TOOL_MAP.get(String(name || "").trim());
}

export function listToolsForScopes(scopes: string[]): ToolDefinition[] {
  return ALL_TOOLS.filter((tool) => scopes.includes(tool.scope));
}

function matchesSchemaType(value: unknown, expectedType: string): boolean {
  if (expectedType === "null") return value === null;
  if (expectedType === "string") return typeof value === "string";
  if (expectedType === "integer") return typeof value === "number" && Number.isInteger(value);
  if (expectedType === "number") return typeof value === "number" && Number.isFinite(value);
  if (expectedType === "boolean") return typeof value === "boolean";
  if (expectedType === "array") return Array.isArray(value);
  if (expectedType === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  return true;
}

export function validateToolArgs(schema: JsonSchemaObject, args: Record<string, any>, toolName: string): void {
  const props = schema.properties ?? {};
  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const key of required) {
    if (args[key] === undefined || args[key] === null) {
      throw new GatewayHttpError(400, "invalid_params", `Missing required parameter '${key}' for tool '${toolName}'.`);
    }
  }

  if (schema.additionalProperties === false) {
    const unknownKeys = Object.keys(args).filter((k) => !Object.prototype.hasOwnProperty.call(props, k));
    if (unknownKeys.length > 0) {
      throw new GatewayHttpError(
        400,
        "invalid_params",
        `Unknown parameter(s) for tool '${toolName}': ${unknownKeys.join(", ")}.`,
      );
    }
  }

  for (const [key, val] of Object.entries(args)) {
    if (val === undefined) continue;
    const def = props[key];
    if (!def || typeof def !== "object") continue;

    if (def.type !== undefined) {
      const allowedTypes = Array.isArray(def.type) ? def.type : [def.type];
      if (!allowedTypes.some((t: string) => matchesSchemaType(val, t))) {
        throw new GatewayHttpError(
          400,
          "invalid_params",
          `Invalid type for parameter '${key}' in tool '${toolName}': expected ${allowedTypes.join(" | ")}.`,
        );
      }
    }

    if (Array.isArray(def.enum) && val !== null && !def.enum.includes(val)) {
      throw new GatewayHttpError(
        400,
        "invalid_params",
        `Invalid value for parameter '${key}' in tool '${toolName}': allowed values are ${def.enum.join(", ")}.`,
      );
    }
  }
}

export async function executeGatewayTool(
  auth: GatewayAuthContext,
  toolName: string,
  rawArgs: Record<string, any> | null | undefined,
): Promise<any> {
  const tool = getToolByName(toolName);
  if (!tool) {
    throw new GatewayHttpError(404, "tool_not_found", `Unknown tool: ${toolName}`);
  }

  if (!hasScope(auth, tool.scope)) {
    throw new GatewayHttpError(
      403,
      "insufficient_scope",
      `Token lacks required scope '${tool.scope}' to execute '${tool.name}'.`,
    );
  }

  if (tool.risk !== "read") {
    const { companyCanWrite } = await import("@/lib/billing/access.server");
    if (!(await companyCanWrite(auth.companyId))) {
      throw new GatewayHttpError(
        402,
        "billing_read_only",
        "La cuenta está en modo solo lectura por suscripción vencida o bloqueada.",
      );
    }
  }

  if (tool.rateBucket === "ai_test") {
    const aiRl = await consumeRateLimit(auth.tokenId, "ai_test", 10);
    if (!aiRl.allowed) {
      throw new GatewayHttpError(
        429,
        "ai_test_rate_limit_exceeded",
        `AI test rate limit exceeded (10 req/min). Retry in ${aiRl.retryAfterSeconds}s.`,
        buildRateLimitHeaders(aiRl),
      );
    }
  }

  const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};
  validateToolArgs(tool.inputSchema, args, tool.name);

  try {
    const result = await tool.handler(auth, args);
    if (tool.risk !== "read") {
      void auditGatewayTool(auth, tool.name, args, true);
    }
    return result;
  } catch (err: any) {
    if (tool.risk !== "read") {
      void auditGatewayTool(auth, tool.name, args, false, err?.message || String(err));
    }
    // No filtrar el detalle crudo de DB al agente externo: los handlers
    // envuelven errores de Supabase como "Error al <accion>: <detalle>".
    // Se conserva la accion, el detalle queda en log/auditoria interna.
    const rawMessage = String(err?.message || "");
    const dbWrapper = rawMessage.match(/^(Error al [^:]{1,80}):\s/);
    if (!(err instanceof GatewayHttpError) && dbWrapper) {
      console.error(`[ai-gateway] tool ${tool.name} failed:`, rawMessage);
      throw new Error(`${dbWrapper[1]}.`);
    }
    throw err;
  }
}
