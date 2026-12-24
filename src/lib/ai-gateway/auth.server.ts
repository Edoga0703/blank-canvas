import { createHash, randomBytes } from "node:crypto";
import { MCP_SCOPES } from "./scopes";

export interface GatewayAuthContext {
  tokenId: string;
  tokenLabel: string;
  tokenPrefix: string | null;
  companyId: string;
  userId: string | null;
  scopes: string[];
  rpmLimit: number;
  rateLimit: {
    allowed: boolean;
    currentCount: number;
    limitValue: number;
    retryAfterSeconds: number;
  };
  ip: string | null;
  userAgent: string | null;
}

export class GatewayHttpError extends Error {
  status: number;
  code: string;
  headers: Record<string, string>;

  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export function hashApiToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim(), "utf8").digest("hex");
}

export function generateApiToken(): {
  plainToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const plainToken = `azp_${randomBytes(24).toString("hex")}`;
  return {
    plainToken,
    tokenHash: hashApiToken(plainToken),
    tokenPrefix: plainToken.slice(0, 12),
  };
}

export function extractRawTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.match(/^Bearer\s+(azp_[a-zA-Z0-9_-]+)$/i);
  if (bearer) return bearer[1];

  const apiKeyHeader = (request.headers.get("x-api-key") || "").trim();
  if (/^azp_[a-zA-Z0-9_-]+$/i.test(apiKeyHeader)) return apiKeyHeader;

  return null;
}

export async function resolveApiTokenByRaw(rawToken: string): Promise<{
  id: string;
  company_id: string;
  label: string;
  criado_por: string | null;
  revogado: boolean;
  expires_at: string | null;
  ultimo_uso_em: string | null;
  token_prefix: string | null;
  scopes: string[];
  rpm_limit: number;
} | null> {
  const token = String(rawToken || "").trim();
  if (!token) return null;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const tokenHash = hashApiToken(token);
  const cols =
    "id, company_id, label, criado_por, revogado, expires_at, ultimo_uso_em, token_prefix, scopes, rpm_limit";

  const { data } = await (supabaseAdmin as any)
    .from("api_token")
    .select(cols)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!data) return null;

  return {
    id: data.id,
    company_id: data.company_id,
    label: data.label || "API Token",
    criado_por: data.criado_por ?? null,
    revogado: Boolean(data.revogado),
    expires_at: data.expires_at ?? null,
    ultimo_uso_em: data.ultimo_uso_em ?? null,
    token_prefix: data.token_prefix ?? (token.slice(0, 12) || null),
    // Seguridad fail-closed: un token sin scopes explícitos NO recibe permisos completos.
    scopes: Array.isArray(data.scopes) ? data.scopes.filter((s: unknown) => typeof s === "string" && s.length > 0) : [],
    rpm_limit: Number(data.rpm_limit) > 0 ? Number(data.rpm_limit) : 60,
  };
}

export async function readBoundedRequestText(request: Request, maxBytes: number): Promise<string> {
  const declaredLen = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    throw new GatewayHttpError(
      413,
      "payload_too_large",
      `Payload too large (max ${maxBytes} bytes).`,
    );
  }
  const reader = request.body?.getReader();
  if (!reader) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new GatewayHttpError(
        413,
        "payload_too_large",
        `Payload too large (max ${maxBytes} bytes).`,
      );
    }
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => null);
          throw new GatewayHttpError(
            413,
            "payload_too_large",
            `Payload too large (max ${maxBytes} bytes).`,
          );
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

export async function resolveEffectiveUserId(companyId: string, preferredUserId: string | null): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (preferredUserId) {
    const [{ data: member }, { data: superRole }] = await Promise.all([
      (supabaseAdmin as any)
        .from("company_user")
        .select("user_id, role")
        .eq("company_id", companyId)
        .eq("user_id", preferredUserId)
        .eq("ativo", true)
        .maybeSingle(),
      (supabaseAdmin as any)
        .from("user_roles")
        .select("role")
        .eq("user_id", preferredUserId)
        .eq("role", "super_admin")
        .limit(1)
        .maybeSingle(),
    ]);
    if (superRole?.role === "super_admin") return preferredUserId;
    if (member?.user_id && (member.role === "owner" || member.role === "admin")) {
      return member.user_id;
    }
    return null;
  }
  const { data } = await (supabaseAdmin as any)
    .from("company_user")
    .select("user_id, role")
    .eq("company_id", companyId)
    .eq("ativo", true)
    .in("role", ["owner", "admin"])
    .limit(1)
    .maybeSingle();
  return data?.user_id ?? null;
}
export function buildRateLimitHeaders(rl: {
  limitValue: number;
  currentCount: number;
  retryAfterSeconds: number;
}): Record<string, string> {
  const remaining = Math.max(0, rl.limitValue - rl.currentCount);
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(rl.limitValue),
    "X-RateLimit-Remaining": String(remaining),
  };
  if (rl.retryAfterSeconds > 0) {
    headers["Retry-After"] = String(rl.retryAfterSeconds);
  }
  return headers;
}

export async function consumeRateLimit(
  tokenId: string,
  kind: "general" | "ai_test",
  limit: number,
): Promise<{
  allowed: boolean;
  currentCount: number;
  limitValue: number;
  retryAfterSeconds: number;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any).rpc("consume_api_token_rate_limit", {
    p_token_id: tokenId,
    p_kind: kind,
    p_limit: limit,
  });

  if (error) {
    console.error("[ai-gateway] rate limit rpc error (fail-closed):", error.message);
    return { allowed: false, currentCount: limit, limitValue: limit, retryAfterSeconds: 15 };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return { allowed: false, currentCount: limit, limitValue: limit, retryAfterSeconds: 15 };
  }
  return {
    allowed: Boolean(row.allowed),
    currentCount: Number(row.current_count ?? limit),
    limitValue: Number(row.limit_value ?? limit),
    retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
  };
}

export async function authenticateGatewayRequest(
  request: Request,
  options?: { skipRateLimit?: boolean },
): Promise<GatewayAuthContext> {
  const rawToken = extractRawTokenFromRequest(request);
  if (!rawToken) {
    throw new GatewayHttpError(
      401,
      "missing_token",
      "Missing Bearer token (Authorization: Bearer azp_... or X-API-Key).",
    );
  }

  const row = await resolveApiTokenByRaw(rawToken);
  if (!row || row.revogado) {
    throw new GatewayHttpError(401, "invalid_token", "API token is invalid or revoked.");
  }

  if (row.expires_at) {
    const expMs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expMs) || expMs <= Date.now()) {
      throw new GatewayHttpError(401, "expired_token", "API token has expired.");
    }
  }
  const rl = options?.skipRateLimit
    ? { allowed: true, currentCount: 0, limitValue: row.rpm_limit, retryAfterSeconds: 0 }
    : await consumeRateLimit(row.id, "general", row.rpm_limit);

  if (!rl.allowed) {
    throw new GatewayHttpError(
      429,
      "rate_limit_exceeded",
      `Rate limit exceeded (${rl.limitValue} req/min). Retry in ${rl.retryAfterSeconds}s.`,
      buildRateLimitHeaders(rl),
    );
  }

  // Throttle ultimo_uso_em updates to >= 60s
  const lastUsedMs = row.ultimo_uso_em ? new Date(row.ultimo_uso_em).getTime() : 0;
  if (!lastUsedMs || Date.now() - lastUsedMs >= 60_000) {
    void (async () => {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await (supabaseAdmin as any)
          .from("api_token")
          .update({ ultimo_uso_em: new Date().toISOString() })
          .eq("id", row.id);
      } catch {
        // best-effort
      }
    })();
  }

  const userId = await resolveEffectiveUserId(row.company_id, row.criado_por);
  if (row.criado_por && !userId) {
    throw new GatewayHttpError(
      401,
      "creator_inactive",
      "The administrator who created this API token is no longer an active owner/admin in this company. Rotate the token.",
    );
  }
  return {
    tokenId: row.id,
    tokenLabel: row.label,
    tokenPrefix: row.token_prefix,
    companyId: row.company_id,
    userId,
    scopes: row.scopes,
    rpmLimit: row.rpm_limit,
    rateLimit: rl,
    ip: request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || null,
    userAgent: request.headers.get("user-agent") || null,
  };
}

export function hasScope(auth: Pick<GatewayAuthContext, "scopes">, scope: string): boolean {
  return Array.isArray(auth.scopes) && auth.scopes.includes(scope);
}

export async function auditGatewayTool(
  auth: GatewayAuthContext,
  toolName: string,
  args: Record<string, any> | null | undefined,
  ok: boolean,
  errorMessage?: string | null,
) {
  const { recordAuditLog } = await import("@/lib/audit.server");
  await recordAuditLog({
    companyId: auth.companyId,
    userId: auth.userId,
    acao: `mcp_tool:${toolName}`,
    recurso: "ai_gateway",
    detalhes: {
      tokenLabel: auth.tokenLabel,
      tokenPrefix: auth.tokenPrefix,
      argsKeys: args && typeof args === "object" ? Object.keys(args) : [],
      ok,
      ...(errorMessage ? { error: errorMessage.slice(0, 200) } : {}),
    },
    ip: auth.ip,
    userAgent: auth.userAgent,
  });
}
