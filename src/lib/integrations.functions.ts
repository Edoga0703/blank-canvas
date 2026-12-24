import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}
// ---------- Webhooks ----------
export const listWebhooks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    // Nunca retornar a coluna `secret` (credencial de assinatura) para o cliente.
    const { data } = await context.supabase
      .from("webhook_endpoint")
      .select("id, company_id, nome, url, eventos, ativo, created_at")
      .eq("company_id", cid)
      .order("created_at", { ascending: false })
      .limit(500);
    return data ?? [];
  });

export const saveWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; nome: string; url: string; eventos: string[]; ativo: boolean }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : undefined,
    nome: typeof d?.nome === "string" ? d.nome.slice(0, 500) : "",
    url: typeof d?.url === "string" ? d.url.slice(0, 4096) : "",
    eventos: Array.isArray(d?.eventos) ? d.eventos.filter((e) => typeof e === "string").slice(0, 20).map((e) => e.slice(0, 64)) : [],
    ativo: d?.ativo === true,
  }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { assertSafeWebhookUrl }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/lib/automations/http-security.server"),
    ]);
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    await assertCompanyCanWrite(cid);
    const nome = (typeof data?.nome === "string" ? data.nome : "").trim().slice(0, 120);
    if (!nome) throw new Error("Nome obrigatório.");
    const url = (typeof data?.url === "string" ? data.url : "").trim().slice(0, 2048);
    const safeUrl = assertSafeWebhookUrl(url).toString();
    const EVENTOS_OK = new Set(["message.received", "message.sent", "lead.created", "lead.won", "lead.lost", "csat.responded"]);
    const eventos = Array.isArray(data?.eventos)
      ? Array.from(new Set(data.eventos.filter((e): e is string => typeof e === "string" && EVENTOS_OK.has(e))))
      : [];
    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
    if (!(await capacidadeAtiva(context.supabase, cid, "webhooks-out"))) {
      throw new Error("Instale o plugin Webhooks na Loja de Plugins para configurar webhooks.");
    }
    const payload = { company_id: cid, nome, url: safeUrl, eventos, ativo: data?.ativo === true };
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (id) {
      const { error } = await context.supabase.from("webhook_endpoint").update(payload).eq("id", id).eq("company_id", cid);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await context.supabase.from("webhook_endpoint").insert(payload);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const deleteWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    await assertCompanyCanWrite(cid);
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Webhook inválido.");
    const { error } = await context.supabase.from("webhook_endpoint").delete().eq("id", id).eq("company_id", cid);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listWebhookLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    const { data } = await context.supabase.from("webhook_delivery_log").select("*").eq("company_id", cid).order("created_at", { ascending: false }).limit(50);
    return data ?? [];
  });

// ---------- API tokens (MCP Gateway + REST, 1 activo por empresa) ----------
const SAFE_TOKEN_SELECT =
  "id, label, token_prefix, scopes, rpm_limit, ultimo_uso_em, revogado, expires_at, created_at";

export const listApiTokens = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    const { data, error } = await (context.supabase as any)
      .from("api_token")
      .select(SAFE_TOKEN_SELECT)
      .eq("company_id", cid)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const createApiToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      label: string;
      scopes?: string[];
      expiresAt?: string | null;
      rotateExisting?: boolean;
    }) => ({
      label: String(d?.label || "").trim().slice(0, 80),
      scopes: Array.isArray(d?.scopes) ? d.scopes.filter((s) => typeof s === "string").slice(0, 50).map((s) => s.slice(0, 64)) : undefined,
      expiresAt: typeof d?.expiresAt === "string" && d.expiresAt.trim() ? d.expiresAt.trim().slice(0, 64) : null,
      rotateExisting: d?.rotateExisting === true,
    }),
  )
  .handler(async ({ context, data }) => {
    if (!data.label) throw new Error("Debes indicar un nombre para el token.");
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission, getUserEffectivePermissions }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    const eff = await getUserEffectivePermissions(context.supabase, cid, context.userId);
    if (!eff.isSuperAdmin && eff.role !== "owner" && eff.role !== "admin") {
      throw new Error("Apenas proprietários ou administradores podem criar tokens de API / MCP.");
    }
    await assertCompanyCanWrite(cid);
    const { generateApiToken } = await import("@/lib/ai-gateway/auth.server");
    const { sanitizeMcpScopes } = await import("@/lib/ai-gateway/scopes");

    const scopes = sanitizeMcpScopes(data.scopes);
    let expiresAtIso: string | null = null;
    if (data.expiresAt) {
      const parsed = new Date(data.expiresAt);
      if (!Number.isFinite(parsed.getTime())) throw new Error("Fecha de expiración inválida.");
      if (parsed.getTime() <= Date.now()) throw new Error("La fecha de expiración debe ser futura.");
      expiresAtIso = parsed.toISOString();
    }

    const { data: activeRows } = await (context.supabase as any)
      .from("api_token")
      .select("id, label, expires_at")
      .eq("company_id", cid)
      .eq("revogado", false);

    if (Array.isArray(activeRows) && activeRows.length > 0) {
      const nowMs = Date.now();
      const hasNonExpired = activeRows.some((r: any) => {
        if (!r?.expires_at) return true;
        const expMs = new Date(r.expires_at).getTime();
        return Number.isFinite(expMs) && expMs > nowMs;
      });
      if (hasNonExpired && !data.rotateExisting) {
        throw new Error(
          "Ya existe 1 token activo en esta empresa. Usa 'Rotar token' o revócalo antes de crear uno nuevo.",
        );
      }
      const { error: revErr } = await (context.supabase as any)
        .from("api_token")
        .update({ revogado: true, updated_at: new Date().toISOString() })
        .eq("company_id", cid)
        .eq("revogado", false);
      if (revErr) throw new Error(revErr.message);
    }

    const { plainToken, tokenHash, tokenPrefix } = generateApiToken();

    const { data: row, error } = await (context.supabase as any)
      .from("api_token")
      .insert({
        company_id: cid,
        label: data.label,
        criado_por: context.userId,
        token: null,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        scopes,
        rpm_limit: 60,
        expires_at: expiresAtIso,
      })
      .select(SAFE_TOKEN_SELECT)
      .maybeSingle();

    if (error || !row) {
      if (error?.code === "23505") {
        throw new Error("Ya existe 1 token activo en esta empresa. Usa 'Rotar token' para reemplazarlo.");
      }
      throw new Error(error?.message ?? "No se pudo crear el token.");
    }

    try {
      await (context.supabase as any).from("audit_log").insert({
        company_id: cid,
        user_id: context.userId,
        acao: "api_token_created",
        detalhes: { token_id: row.id, token_prefix: tokenPrefix, scopes_count: scopes.length, expires_at: expiresAtIso },
      });
    } catch {}

    return {
      ...row,
      plainToken,
    };
  });

export const rotateApiToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d?: {
      label?: string;
      scopes?: string[];
      expiresAt?: string | null;
    }) => ({
      label: d?.label ? String(d.label).trim().slice(0, 80) : undefined,
      scopes: Array.isArray(d?.scopes) ? d.scopes.filter((s) => typeof s === "string").slice(0, 50).map((s) => s.slice(0, 64)) : undefined,
      expiresAt: d?.expiresAt !== undefined ? (typeof d.expiresAt === "string" && d.expiresAt.trim() ? d.expiresAt.trim().slice(0, 64) : null) : undefined,
    }),
  )
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission, getUserEffectivePermissions }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    const eff = await getUserEffectivePermissions(context.supabase, cid, context.userId);
    if (!eff.isSuperAdmin && eff.role !== "owner" && eff.role !== "admin") {
      throw new Error("Apenas proprietários ou administradores podem rotacionar tokens de API / MCP.");
    }
    await assertCompanyCanWrite(cid);
    const { generateApiToken } = await import("@/lib/ai-gateway/auth.server");
    const { sanitizeMcpScopes, MCP_DEFAULT_SCOPES } = await import("@/lib/ai-gateway/scopes");

    const { data: current } = await (context.supabase as any)
      .from("api_token")
      .select("id, label, scopes, expires_at, rpm_limit")
      .eq("company_id", cid)
      .eq("revogado", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextLabel = data.label || current?.label || "MCP & IA Token";
    const inheritedScopes =
      Array.isArray(current?.scopes) && current.scopes.length > 0
        ? current.scopes
        : MCP_DEFAULT_SCOPES;
    const nextScopes = sanitizeMcpScopes(data.scopes !== undefined ? data.scopes : inheritedScopes);

    let nextExpires: string | null = null;
    if (data.expiresAt !== undefined) {
      if (data.expiresAt) {
        const parsed = new Date(data.expiresAt);
        if (!Number.isFinite(parsed.getTime())) throw new Error("Fecha de expiración inválida.");
        if (parsed.getTime() <= Date.now()) throw new Error("La fecha de expiración debe ser futura.");
        nextExpires = parsed.toISOString();
      } else {
        nextExpires = null;
      }
    } else if (current?.expires_at) {
      const curExpMs = new Date(current.expires_at).getTime();
      nextExpires = Number.isFinite(curExpMs) && curExpMs > Date.now() ? current.expires_at : null;
    }

    const nextRpm =
      typeof current?.rpm_limit === "number" && Number.isFinite(current.rpm_limit) && current.rpm_limit > 0
        ? current.rpm_limit
        : 60;

    if (current) {
      const { error: revErr } = await (context.supabase as any)
        .from("api_token")
        .update({ revogado: true, updated_at: new Date().toISOString() })
        .eq("company_id", cid)
        .eq("revogado", false);
      if (revErr) throw new Error(revErr.message);
    }

    const { plainToken, tokenHash, tokenPrefix } = generateApiToken();

    const { data: row, error } = await (context.supabase as any)
      .from("api_token")
      .insert({
        company_id: cid,
        label: nextLabel,
        criado_por: context.userId,
        token: null,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        scopes: nextScopes,
        rpm_limit: nextRpm,
        expires_at: nextExpires,
      })
      .select(SAFE_TOKEN_SELECT)
      .maybeSingle();

    if (error || !row) throw new Error(error?.message ?? "No se pudo rotar el token.");

    try {
      await (context.supabase as any).from("audit_log").insert({
        company_id: cid,
        user_id: context.userId,
        acao: "api_token_rotated",
        detalhes: { prev_id: current?.id ?? null, token_id: row.id, token_prefix: tokenPrefix, rpm_limit: nextRpm },
      });
    } catch {}

    return {
      ...row,
      plainToken,
    };
  });

export const revokeApiToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    const tokenId = typeof data?.id === "string" ? data.id.trim() : "";
    if (!tokenId) throw new Error("Token inválido.");
    const { data: revoked, error } = await (context.supabase as any)
      .from("api_token")
      .update({ revogado: true, updated_at: new Date().toISOString() })
      .eq("id", tokenId)
      .eq("company_id", cid)
      .eq("revogado", false)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!revoked) throw new Error("Token não encontrado ou já revogado.");
    try {
      await (context.supabase as any).from("audit_log").insert({
        company_id: cid,
        user_id: context.userId,
        acao: "api_token_revoked",
        detalhes: { token_id: tokenId },
      });
    } catch {}
    return { ok: true };
  });

// ---------- Teste de webhook ----------
export const testWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, cid, context.userId, "integracoes.manage");
    await assertCompanyCanWrite(cid);
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Webhook inválido.");
    const { emitWebhook } = await import("./webhooks.server");
    await emitWebhook(cid, "message.received", { teste: true, mensagem: "Disparo de teste do Capiconversa CRM" }, id);
    const { data: log } = await context.supabase
      .from("webhook_delivery_log")
      .select("status_code, erro")
      .eq("company_id", cid)
      .eq("endpoint_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return { ok: !!log && (log.status_code ?? 0) >= 200 && (log.status_code ?? 0) < 300, status: log?.status_code ?? null, erro: log?.erro ?? null };
  });
