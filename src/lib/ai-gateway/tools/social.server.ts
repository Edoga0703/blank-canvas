import { randomUUID } from "node:crypto";
import type { ToolDefinition } from "../registry.server";

const SAFE_ACCOUNT_COLS =
  "id, network, provider, external_id, username, display_name, picture_url, capabilities, status, last_synced_at, last_error";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveMetaChannelForGateway(
  admin: any,
  companyId: string,
  selector: { instanceName?: string; socialAccountId?: string | null; network?: string | null },
) {
  const rawInst = String(selector.instanceName ?? "").trim();
  const socialAccountId = String(selector.socialAccountId ?? "").trim();
  const rawNet = String(selector.network ?? "").trim().toLowerCase();

  if (rawInst && !["instagram", "facebook", "messenger"].includes(rawInst.toLowerCase())) {
    const { data } = await admin
      .from("whatsapp_instances")
      .select("id, company_id, instance_name, instance_token, phone_number_id, provider")
      .eq("company_id", companyId)
      .eq("instance_name", rawInst)
      .in("provider", ["meta_instagram", "meta_messenger"])
      .maybeSingle();
    if (data?.instance_token && data?.phone_number_id) return data;
  }

  if (socialAccountId) {
    const { data: acc } = await admin
      .from("meta_social_accounts")
      .select("instance_id, network")
      .eq("company_id", companyId)
      .eq("id", socialAccountId)
      .maybeSingle();
    if (acc?.instance_id) {
      const { data: inst } = await admin
        .from("whatsapp_instances")
        .select("id, company_id, instance_name, instance_token, phone_number_id, provider")
        .eq("company_id", companyId)
        .eq("id", acc.instance_id)
        .maybeSingle();
      if (inst?.instance_token && inst?.phone_number_id) return inst;
    }
  }

  if (rawNet === "instagram" || rawNet === "facebook" || rawNet === "messenger") {
    const targetProvider = rawNet === "instagram" ? "meta_instagram" : "meta_messenger";
    const { data: rows } = await admin
      .from("whatsapp_instances")
      .select("id, company_id, instance_name, instance_token, phone_number_id, provider, status")
      .eq("company_id", companyId)
      .eq("provider", targetProvider)
      .not("instance_token", "is", null)
      .not("phone_number_id", "is", null);
    const list = Array.isArray(rows) ? rows : [];
    const best = list.find((r: any) => r.status === "connected") ?? list[0];
    if (best?.instance_token && best?.phone_number_id) return best;
  }

  throw new Error("Canal Meta no encontrado o sin token válido.");
}

export const socialTools: ToolDefinition[] = [
  {
    name: "list_social_accounts",
    title: "Listar cuentas sociales conectadas",
    description:
      "Lista meta_social_accounts de la empresa sin exponer credenciales ni tokens.",
    category: "social",
    scope: "social:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", description: "Filtro opcional: instagram | facebook | telegram." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let q = (supabaseAdmin as any)
        .from("meta_social_accounts")
        .select(SAFE_ACCOUNT_COLS)
        .eq("company_id", ctx.companyId)
        .order("created_at", { ascending: false });

      if (typeof args.network === "string" && args.network.trim()) {
        q = q.eq("network", args.network.trim().toLowerCase());
      }

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar cuentas sociales: ${error.message}`);
      const accounts = ((data ?? []) as Array<Record<string, any>>).map((acc) => ({
        ...acc,
        username: acc.username || acc.display_name || null,
      }));
      return { ok: true, count: accounts.length, accounts };
    },
  },
  {
    name: "list_content_posts",
    title: "Listar publicaciones y borradores",
    description:
      "Lista content_posts junto a sus content_post_targets filtrables por status, approval_state y platform.",
    category: "social",
    scope: "social:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "draft | scheduled | publishing | published | failed | cancelled." },
        approval_state: { type: "string", description: "awaiting_approval | approved | rejected." },
        platform: { type: "string", description: "Filtro opcional por plataforma en targets." },
        limit: { type: "number", description: "Máximo 50 (default 20)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit ?? 20) || 20)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const platformFilter = typeof args.platform === "string" && args.platform.trim()
        ? args.platform.trim().toLowerCase()
        : null;
      const fetchLimit = platformFilter ? Math.min(200, limit * 4) : limit;

      let q = admin
        .from("content_posts")
        .select(
          "id, media_url, media_type, base_caption, scheduled_at, timezone, status, source, approval_state, created_at, updated_at, content_post_targets(id, social_account_id, asset_id, platform, custom_title, custom_caption, status, external_post_id, external_url, error_message, published_at, attempts)",
        )
        .eq("company_id", ctx.companyId)
        .order("created_at", { ascending: false })
        .limit(fetchLimit);

      if (typeof args.status === "string" && args.status.trim()) q = q.eq("status", args.status.trim());
      if (typeof args.approval_state === "string" && args.approval_state.trim()) {
        q = q.eq("approval_state", args.approval_state.trim());
      }

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar publicaciones: ${error.message}`);

      let posts = data ?? [];
      if (platformFilter) {
        posts = posts
          .filter((p: any) =>
            Array.isArray(p.content_post_targets) &&
            p.content_post_targets.some((t: any) => String(t.platform || "").toLowerCase() === platformFilter),
          )
          .slice(0, limit);
      }

      return { ok: true, count: posts.length, posts };
    },
  },
  {
    name: "create_content_post_draft",
    title: "Crear borrador de publicación",
    description:
      "Crea un borrador en content_posts + content_post_targets. Por seguridad SIEMPRE nace con status='draft' y approval_state='awaiting_approval'.",
    category: "social",
    scope: "social:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        media_type: { type: "string", enum: ["video", "image", "text"] },
        media_url: { type: "string", description: "URL pública HTTPS opcional del medio." },
        asset_id: { type: "string", description: "UUID opcional de content_assets (R2) en estado ready." },
        base_caption: { type: "string", description: "Copy principal de la publicación." },
        scheduled_at: { type: "string", description: "Fecha/hora ISO futura opcional." },
        timezone: { type: "string", description: "Default America/Sao_Paulo." },
        idempotency_key: { type: "string", description: "Clave opcional para evitar duplicados." },
        targets: {
          type: "array",
          description: "Destinos opcionales (si se omite usa las cuentas conectadas de instagram y/o facebook).",
          items: {
            type: "object",
            properties: {
              platform: { type: "string" },
              social_account_id: { type: "string" },
              asset_id: { type: "string" },
              custom_title: { type: "string" },
              custom_caption: { type: "string" },
              platform_settings: { type: "object" },
            },
            required: ["platform"],
          },
        },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const mediaType = ["video", "image", "text"].includes(String(args.media_type || ""))
        ? String(args.media_type)
        : "text";
      const baseCaption = typeof args.base_caption === "string" ? args.base_caption.trim() : "";
      const rawMediaUrl = typeof args.media_url === "string" && args.media_url.trim() ? args.media_url.trim() : null;
      let mediaUrl: string | null = null;
      if (rawMediaUrl) {
        if (rawMediaUrl.length > 2048) {
          throw new Error("media_url excede el límite de 2048 caracteres.");
        }
        let parsedMediaUrl: URL;
        try {
          parsedMediaUrl = new URL(rawMediaUrl);
        } catch {
          throw new Error("media_url debe ser una URL válida.");
        }
        if (parsedMediaUrl.protocol !== "https:") {
          throw new Error("media_url debe usar protocolo https://.");
        }
        mediaUrl = parsedMediaUrl.toString();
      }
      const primaryAssetId = typeof args.asset_id === "string" && args.asset_id.trim() ? args.asset_id.trim() : null;
      const idempotencyKey = typeof args.idempotency_key === "string" && args.idempotency_key.trim()
        ? args.idempotency_key.trim()
        : null;

      if (idempotencyKey) {
        const { data: existing } = await admin
          .from("content_posts")
          .select("id, status, approval_state, created_at")
          .eq("company_id", ctx.companyId)
          .eq("idempotency_key", idempotencyKey)
          .maybeSingle();
        if (existing) {
          return { ok: true, idempotent: true, post: existing };
        }
      }

      const { data: companyAccounts } = await admin
        .from("meta_social_accounts")
        .select("id, network, username, display_name, status")
        .eq("company_id", ctx.companyId)
        .neq("status", "disconnected");
      const activeAccounts = (companyAccounts ?? []) as Array<any>;

      const rawTargets = Array.isArray(args.targets) && args.targets.length > 0
        ? args.targets
        : activeAccounts
            .filter((a) => a.network === "instagram" || a.network === "facebook")
            .slice(0, 2)
            .map((a) => ({ platform: a.network, social_account_id: a.id }));

      if (!rawTargets.length) {
        throw new Error("No hay cuentas sociales conectadas. Conecta Instagram o Facebook primero o indica targets explícitos.");
      }

      // Validar assets R2 referenciados
      const allAssetIds = Array.from(
        new Set(
          [primaryAssetId, ...rawTargets.map((t: any) => (t?.asset_id ? String(t.asset_id).trim() : null))].filter(Boolean) as string[],
        ),
      );
      if (allAssetIds.length > 0) {
        const { data: assetRows, error: assetErr } = await admin
          .from("content_assets")
          .select("id, state")
          .eq("company_id", ctx.companyId)
          .in("id", allAssetIds);
        if (assetErr || !assetRows || assetRows.length !== allAssetIds.length) {
          throw new Error("Uno o más asset_id no existen o no pertenecen a esta empresa.");
        }
        const notReady = assetRows.find((a: any) => a.state !== "ready");
        if (notReady) {
          throw new Error(`El activo de media ${notReady.id} aún no está listo (estado: ${notReady.state}).`);
        }
      }

      if (!baseCaption && !mediaUrl && allAssetIds.length === 0) {
        throw new Error("Debes proporcionar base_caption, media_url o asset_id.");
      }

      const accById = new Map(activeAccounts.map((a) => [String(a.id), a]));
      const resolvedTargets: Array<{
        platform: string;
        social_account_id: string | null;
        asset_id: string | null;
        custom_title: string | null;
        custom_caption: string | null;
        platform_settings: Record<string, any>;
      }> = [];

      for (const raw of rawTargets) {
        const platform = String(raw?.platform || "").trim().toLowerCase();
        if (!["instagram", "facebook", "telegram"].includes(platform)) {
          throw new Error(`Plataforma no soportada para publicación: '${platform}'. Usa instagram, facebook o telegram.`);
        }

        let socialAccountId = raw?.social_account_id ? String(raw.social_account_id).trim() : null;
        if (socialAccountId) {
          const acc = accById.get(socialAccountId);
          if (!acc) {
            throw new Error(`La cuenta social ${socialAccountId} no existe, está desconectada o no pertenece a esta empresa.`);
          }
          if (String(acc.network).toLowerCase() !== platform) {
            throw new Error(`La cuenta ${socialAccountId} pertenece a '${acc.network}', incompatible con destino '${platform}'.`);
          }
        } else if (platform === "instagram" || platform === "facebook") {
          const candidates = activeAccounts.filter((a) => String(a.network).toLowerCase() === platform);
          if (candidates.length === 1) {
            socialAccountId = String(candidates[0].id);
          } else if (candidates.length === 0) {
            throw new Error(`No hay ninguna cuenta activa de ${platform} conectada en esta empresa.`);
          } else {
            const labels = candidates.map((c) => `${c.id} (${c.username || c.display_name || platform})`).join(", ");
            throw new Error(`Hay múltiples cuentas de ${platform}; especifica social_account_id: ${labels}`);
          }
        }

        const targetAssetId = raw?.asset_id ? String(raw.asset_id).trim() : primaryAssetId;
        const caption = (raw?.custom_caption ? String(raw.custom_caption).trim() : "") || baseCaption;

        if (platform === "instagram") {
          if (mediaType !== "image" && mediaType !== "video") {
            throw new Error("Instagram solo soporta media_type='image' o 'video'.");
          }
          if (!mediaUrl && !targetAssetId) {
            throw new Error("Instagram requiere media_url o asset_id obligatorio.");
          }
          if (caption.length > 2200) {
            throw new Error("El caption para Instagram excede el límite de 2200 caracteres.");
          }
        }

        resolvedTargets.push({
          platform,
          social_account_id: socialAccountId,
          asset_id: targetAssetId,
          custom_title: raw?.custom_title ? String(raw.custom_title).trim() : null,
          custom_caption: raw?.custom_caption ? String(raw.custom_caption).trim() : null,
          platform_settings: raw?.platform_settings && typeof raw.platform_settings === "object" ? raw.platform_settings : {},
        });
      }

      let scheduledUtc: string | null = null;
      if (typeof args.scheduled_at === "string" && args.scheduled_at.trim()) {
        const d = new Date(args.scheduled_at.trim());
        if (Number.isNaN(d.getTime())) throw new Error("scheduled_at no es una fecha ISO válida.");
        if (d.getTime() <= Date.now()) {
          throw new Error("scheduled_at debe ser una fecha futura. Omítelo si deseas crear un borrador sin horario.");
        }
        scheduledUtc = d.toISOString();
      }

      const postPayload: any = {
        company_id: ctx.companyId,
        user_id: ctx.userId,
        media_type: mediaType,
        media_url: mediaUrl,
        base_caption: baseCaption || null,
        scheduled_at: scheduledUtc,
        timezone: typeof args.timezone === "string" && args.timezone.trim() ? args.timezone.trim() : "America/Sao_Paulo",
        source: "mcp_ai",
        status: "draft",
        approval_state: "awaiting_approval",
        idempotency_key: idempotencyKey,
      };

      const { data: post, error: postErr } = await admin
        .from("content_posts")
        .insert(postPayload)
        .select("id, status, approval_state, media_type, scheduled_at, source, created_at")
        .single();

      if (postErr || !post) throw new Error(`Error al crear borrador: ${postErr?.message || "fallo en BD"}`);

      const targetRows: any[] = resolvedTargets.map((t) => ({
        post_id: post.id,
        company_id: ctx.companyId,
        social_account_id: t.social_account_id,
        asset_id: t.asset_id,
        platform: t.platform,
        custom_title: t.custom_title,
        custom_caption: t.custom_caption,
        platform_settings: t.platform_settings,
        status: "pending",
      }));

      const { data: insertedTargets, error: tErr } = await admin
        .from("content_post_targets")
        .insert(targetRows)
        .select("id, platform, social_account_id, asset_id, status");

      if (tErr) {
        await admin.from("content_posts").delete().eq("id", post.id).eq("company_id", ctx.companyId);
        throw new Error(`Error al crear destinos del post: ${tErr.message}`);
      }

      return { ok: true, post, targets: insertedTargets ?? [] };
    },
  },
  {
    name: "approve_or_schedule_post",
    title: "Aprobar o programar publicación",
    description:
      "Aprueba un borrador (approval_state='approved'). Si scheduled_at es futuro queda 'scheduled'; para publicar de inmediato usa publish_now=true o sin scheduled_at.",
    category: "social",
    scope: "social:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string", description: "UUID del post en content_posts." },
        scheduled_at: { type: "string", description: "Fecha ISO futura opcional para programar." },
        publish_now: { type: "boolean", description: "Si true, ignora scheduled_at previo y publica inmediatamente." },
      },
      required: ["post_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const postId = String(args.post_id || "").trim();
      if (!postId) throw new Error("post_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const { data: existing, error: fErr } = await admin
        .from("content_posts")
        .select("id, status, scheduled_at, approval_state, content_post_targets(id, platform, social_account_id)")
        .eq("id", postId)
        .eq("company_id", ctx.companyId)
        .maybeSingle();

      if (fErr || !existing) throw new Error("Publicación no encontrada en esta empresa.");
      if (existing.status === "cancelled" || existing.status === "published") {
        throw new Error(`No se puede aprobar una publicación en estado '${existing.status}'.`);
      }

      const targets = Array.isArray(existing.content_post_targets) ? existing.content_post_targets : [];
      if (!targets.length) {
        throw new Error("El borrador no tiene destinos configurados en content_post_targets.");
      }
      const missingAccount = targets.find(
        (t: any) => (t.platform === "instagram" || t.platform === "facebook") && !t.social_account_id,
      );
      if (missingAccount) {
        throw new Error(`El destino '${missingAccount.platform}' (${missingAccount.id}) no tiene social_account_id asignado.`);
      }

      const publishNow = args.publish_now === true;
      let targetScheduledAt: string | null = publishNow ? null : (existing.scheduled_at ?? null);
      if (!publishNow && typeof args.scheduled_at === "string" && args.scheduled_at.trim()) {
        const d = new Date(args.scheduled_at.trim());
        if (Number.isNaN(d.getTime())) throw new Error("scheduled_at inválido.");
        if (d.getTime() <= Date.now()) {
          throw new Error("scheduled_at está en el pasado. Indica una fecha futura o usa publish_now=true.");
        }
        targetScheduledAt = d.toISOString();
      } else if (!publishNow && targetScheduledAt && new Date(targetScheduledAt).getTime() <= Date.now()) {
        throw new Error(
          `El borrador tenía un scheduled_at vencido (${targetScheduledAt}). Envía una nueva fecha futura en scheduled_at o publish_now=true.`,
        );
      }

      const isFuture = Boolean(targetScheduledAt && new Date(targetScheduledAt).getTime() > Date.now());
      const nextStatus = isFuture ? "scheduled" : "publishing";

      const updatePayload: any = {
        approval_state: "approved",
        status: nextStatus,
        scheduled_at: targetScheduledAt,
        updated_at: new Date().toISOString(),
      };

      const { data: updated, error: uErr } = await admin
        .from("content_posts")
        .update(updatePayload)
        .eq("id", postId)
        .eq("company_id", ctx.companyId)
        .select("id, status, approval_state, scheduled_at")
        .single();

      if (uErr || !updated) throw new Error(`Error al aprobar publicación: ${uErr?.message}`);

      let batch: { processedCount: number; results: any[]; timedOutBudget: boolean } | null = null;
      if (!isFuture) {
        const { processContentTargetsBatch } = await import("@/lib/content/queue.server");
        const workerId = `mcp-approve-${randomUUID().slice(0, 8)}`;
        batch = await processContentTargetsBatch(workerId, 5, ctx.companyId, postId);
      }

      const failedTargets = (batch?.results ?? []).filter(
        (r: any) => r.status === "failed" || r.status === "failed_terminal",
      );

      return {
        ok: failedTargets.length === 0,
        post: updated,
        mode: isFuture ? "scheduled" : "queued_immediate",
        outcomes: batch?.results ?? [],
      };
    },
  },
  {
    name: "cancel_content_post",
    title: "Cancelar publicación",
    description: "Cancela un post no publicado (draft, scheduled o publishing) y sus targets pendientes.",
    category: "social",
    scope: "social:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string", description: "UUID del post." },
        reason: { type: "string", description: "Motivo opcional." },
      },
      required: ["post_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const postId = String(args.post_id || "").trim();
      if (!postId) throw new Error("post_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const nowIso = new Date().toISOString();

      const { data: updated, error } = await admin
        .from("content_posts")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("id", postId)
        .eq("company_id", ctx.companyId)
        .in("status", ["scheduled", "draft", "publishing"])
        .select("id, status")
        .maybeSingle();

      if (error) throw new Error(`Error al cancelar post: ${error.message}`);
      if (!updated) throw new Error("No se encontró un post cancelable con ese ID en esta empresa.");

      await admin
        .from("content_post_targets")
        .update({
          status: "cancelled",
          error_message: typeof args.reason === "string" && args.reason.trim()
            ? args.reason.trim().slice(0, 240)
            : "Cancelado vía MCP",
          updated_at: nowIso,
        })
        .eq("post_id", postId)
        .eq("company_id", ctx.companyId)
        .in("status", ["pending", "retry_wait", "leased"]);

      return { ok: true, post: updated };
    },
  },
  {
    name: "retry_content_post_target",
    title: "Reintentar destino fallido",
    description:
      "Reencola y publica un content_post_targets en estado failed o failed_terminal verificando company_id y que el post padre esté aprobado y no cancelado.",
    category: "social",
    scope: "social:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        target_id: { type: "string", description: "UUID del target en content_post_targets." },
      },
      required: ["target_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const targetId = String(args.target_id || "").trim();
      if (!targetId) throw new Error("target_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;
      const nowIso = new Date().toISOString();

      const { data: existingTarget, error: lookupErr } = await admin
        .from("content_post_targets")
        .select("id, post_id, status")
        .eq("id", targetId)
        .eq("company_id", ctx.companyId)
        .maybeSingle();

      if (lookupErr || !existingTarget || !["failed", "failed_terminal"].includes(String(existingTarget.status || ""))) {
        throw new Error("Solo se pueden reintentar destinos fallidos pertenecientes a esta empresa.");
      }

      const { data: parentPost, error: parentErr } = await admin
        .from("content_posts")
        .select("id, status, approval_state")
        .eq("id", existingTarget.post_id)
        .eq("company_id", ctx.companyId)
        .maybeSingle();

      if (parentErr || !parentPost) {
        throw new Error("La publicación padre no existe o no pertenece a esta empresa.");
      }
      if (parentPost.status === "cancelled" || parentPost.approval_state !== "approved") {
        throw new Error(
          `No se puede reintentar un destino cuya publicación está en estado '${parentPost.status}' / '${parentPost.approval_state}'.`,
        );
      }

      const { data: target, error } = await admin
        .from("content_post_targets")
        .update({
          status: "pending",
          attempts: 0,
          provider_job_id: null,
          external_post_id: null,
          next_attempt_at: null,
          error_message: null,
          lease_owner: null,
          lease_until: null,
          updated_at: nowIso,
        })
        .eq("id", targetId)
        .eq("company_id", ctx.companyId)
        .in("status", ["failed", "failed_terminal"])
        .select("id, post_id, platform, status")
        .maybeSingle();

      if (error || !target) {
        throw new Error("Solo se pueden reintentar destinos fallidos pertenecientes a esta empresa.");
      }

      await admin
        .from("content_posts")
        .update({ status: "publishing", updated_at: nowIso })
        .eq("id", target.post_id)
        .eq("company_id", ctx.companyId);

      const { processContentTargetsBatch } = await import("@/lib/content/queue.server");
      const workerId = `mcp-retry-${randomUUID().slice(0, 8)}`;
      const batch = await processContentTargetsBatch(workerId, 1, ctx.companyId, target.post_id);
      const failed = batch.results.some((r: any) => r.status === "failed" || r.status === "failed_terminal");

      return { ok: !failed, target, outcomes: batch.results };
    },
  },
  {
    name: "list_social_comments",
    title: "Listar comentarios sociales",
    description: "Lista comentarios de meta_content_comments (IG, FB, Telegram) con filtros opcionales.",
    category: "social",
    scope: "social:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", description: "instagram | facebook | telegram." },
        post_id: { type: "string", description: "UUID opcional del post." },
        status: { type: "string", description: "Estado del comentario (ej: new, replied, hidden)." },
        unreplied_only: { type: "boolean", description: "Si true, excluye comentarios con status='replied'." },
        limit: { type: "number", description: "Máximo 100 (default 40)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 40) || 40)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      let q = admin
        .from("meta_content_comments")
        .select(
          "id, post_id, social_account_id, network, external_comment_id, external_post_id, parent_external_id, author_name, author_username, text, like_count, reply_count, is_hidden, status, commented_at, created_at",
        )
        .eq("company_id", ctx.companyId)
        .order("commented_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(limit);

      if (typeof args.network === "string" && args.network.trim()) {
        q = q.eq("network", args.network.trim().toLowerCase());
      }
      if (typeof args.post_id === "string" && args.post_id.trim()) {
        q = q.eq("post_id", args.post_id.trim());
      }
      if (typeof args.status === "string" && args.status.trim()) {
        q = q.eq("status", args.status.trim());
      }
      if (args.unreplied_only === true) {
        q = q.neq("status", "replied");
      }

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar comentarios: ${error.message}`);
      return { ok: true, count: (data ?? []).length, comments: data ?? [] };
    },
  },
  {
    name: "reply_social_comment",
    title: "Responder comentario público",
    description:
      "Responde públicamente un comentario en Instagram, Facebook o Telegram verificando pertenencia a la empresa.",
    category: "social",
    scope: "social:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        comment_id: { type: "string", description: "UUID interno o external_comment_id." },
        message: { type: "string", description: "Texto de respuesta pública (máx 2000 chars)." },
        network: { type: "string", description: "Red opcional: instagram | facebook | telegram." },
        social_account_id: { type: "string", description: "UUID opcional de meta_social_accounts." },
      },
      required: ["comment_id", "message"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const commentId = String(args.comment_id || "").trim();
      const message = String(args.message || "").trim();
      if (!commentId || !message) throw new Error("comment_id y message son obligatorios.");
      if (message.length > 2000) throw new Error("message excede 2000 caracteres.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      let commentQuery = admin
        .from("meta_content_comments")
        .select("id, company_id, post_id, external_post_id, social_account_id, external_comment_id, network")
        .eq("company_id", ctx.companyId);

      commentQuery = UUID_RE.test(commentId)
        ? commentQuery.or(`id.eq.${commentId},external_comment_id.eq.${commentId}`)
        : commentQuery.eq("external_comment_id", commentId);

      const { data: matched } = await commentQuery.limit(1);
      const commentRecord = matched?.[0] ?? null;
      if (!commentRecord) {
        throw new Error(`Comentario '${commentId}' no encontrado en meta_content_comments para esta empresa.`);
      }

      const network = String(commentRecord.network || args.network || "").trim().toLowerCase();
      const targetExternalId = commentRecord.external_comment_id;

      if (network === "telegram") {
        const { replyToTelegramPostComment } = await import("@/lib/telegram-comments.server");
        const res = await replyToTelegramPostComment(
          ctx.companyId,
          commentRecord.post_id || "",
          targetExternalId,
          message,
        );
        return { ok: true, network: "telegram", result: res };
      }

      const channel = await resolveMetaChannelForGateway(admin, ctx.companyId, {
        socialAccountId: commentRecord.social_account_id || (args.social_account_id ? String(args.social_account_id) : null),
        network: network || null,
      });

      const { metaReplyToComment } = await import("@/lib/meta.server");
      const apiResult = await metaReplyToComment(channel.instance_token, targetExternalId, message, {
        instagram: channel.provider === "meta_instagram",
      });

      const { markContentCommentReplied } = await import("@/lib/meta-content-sync.server");
      await markContentCommentReplied(admin, ctx.companyId, targetExternalId);

      const nowIso = new Date().toISOString();
      const replyExternalId = String(apiResult?.id || `reply_${targetExternalId}_${Date.now()}`);
      const net = commentRecord.network || (channel.provider === "meta_instagram" ? "instagram" : "facebook");

      try {
        const replyPayload: any = {
          company_id: ctx.companyId,
          post_id: commentRecord.post_id ?? null,
          social_account_id: commentRecord.social_account_id ?? null,
          network: net,
          external_comment_id: replyExternalId,
          external_post_id: commentRecord.external_post_id ?? null,
          parent_external_id: targetExternalId,
          author_name: channel.instance_name || "Page",
          author_username: null,
          text: message,
          is_own: true,
          status: "replied",
          commented_at: nowIso,
          raw: { reply_mode: "public", replied_by_mcp_token: ctx.tokenPrefix },
          updated_at: nowIso,
        };
        await admin.from("meta_content_comments").upsert(replyPayload, {
          onConflict: "company_id,network,external_comment_id",
        });
      } catch {
        // best-effort
      }

      return { ok: true, network: net, external_comment_id: replyExternalId };
    },
  },
  {
    name: "create_lead_from_comment",
    title: "Convertir comentario en lead",
    description: "Convierte un comentario en un lead de CRM (crm_cards) reutilizando convertCommentToLead.",
    category: "social",
    scope: "social:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        comment_id: { type: "string", description: "UUID o external_comment_id del comentario." },
        stage_id: { type: "string", description: "UUID opcional de la etapa destino." },
        notes: { type: "string", description: "Notas opcionales." },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["comment_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const commentId = String(args.comment_id || "").trim();
      if (!commentId) throw new Error("comment_id es obligatorio.");

      const { convertCommentToLead } = await import("@/lib/telegram-comments.server");
      const res = await convertCommentToLead(ctx.companyId, commentId, {
        stageId: args.stage_id ? String(args.stage_id).trim() : undefined,
        notes: args.notes ? String(args.notes).trim() : undefined,
        tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
      });
      return res;
    },
  },
  {
    name: "get_social_performance_summary",
    title: "Resumen de rendimiento social",
    description:
      "Devuelve métricas reales de rendimiento (content_performance_insights, meta_content_metric_snapshots) y atribución comercial (content_attribution_events).",
    category: "social",
    scope: "social:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Ventana de días (1 a 90, default 30)." },
        social_account_id: { type: "string", description: "UUID opcional de cuenta social." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const rawDays = Number(args.days ?? 30);
      const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.floor(rawDays))) : 30;
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
      const socialAccountId = args.social_account_id ? String(args.social_account_id).trim() : null;

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
      const admin = supabaseAdmin as any;

      const buildSnapQ = () => {
        let q = admin
          .from("meta_content_metric_snapshots")
          .select("post_id, social_account_id, collected_date, collected_at, likes, comments, shares, saves, reach, impressions, views, total_interactions")
          .eq("company_id", ctx.companyId)
          .gte("collected_at", sinceIso)
          .order("collected_at", { ascending: false })
          .order("id", { ascending: false });
        if (socialAccountId) q = q.eq("social_account_id", socialAccountId);
        return q;
      };

      let insightsQ = admin
        .from("content_performance_insights")
        .select("target_id, social_account_id, platform, performance_score, virality_ratio, commercial_intent_ratio, views_vs_average_ratio, computed_at")
        .eq("company_id", ctx.companyId)
        .gte("computed_at", sinceIso)
        .order("computed_at", { ascending: false })
        .limit(50);
      if (socialAccountId) insightsQ = insightsQ.eq("social_account_id", socialAccountId);

      const [snapshots, { data: insights }, { data: attribution }] = await Promise.all([
        fetchPagedRows<any>(buildSnapQ, { maxRows: 5000, pageSize: 1000 }),
        insightsQ,
        admin
          .from("content_attribution_events")
          .select("id, event_type, evidence_type, confidence, occurred_at, crm_card_id, meta_content_post_id, crm_cards(valor)")
          .eq("company_id", ctx.companyId)
          .gte("occurred_at", sinceIso)
          .order("occurred_at", { ascending: false })
          .limit(200),
      ]);

      // Deduplicar: conservar únicamente el snapshot más reciente por post_id
      const latestByPost = new Map<string, any>();
      for (const s of snapshots ?? []) {
        const key = String(s.post_id || "");
        if (key && !latestByPost.has(key)) {
          latestByPost.set(key, s);
        }
      }
      const uniqueSnaps = Array.from(latestByPost.values());

      const totals = uniqueSnaps.reduce(
        (acc: any, s: any) => {
          acc.likes += Number(s.likes) || 0;
          acc.comments += Number(s.comments) || 0;
          acc.shares += Number(s.shares) || 0;
          acc.saves += Number(s.saves) || 0;
          acc.reach += Number(s.reach) || 0;
          acc.impressions += Number(s.impressions) || 0;
          acc.views += Number(s.views) || 0;
          acc.total_interactions += Number(s.total_interactions) || 0;
          return acc;
        },
        { likes: 0, comments: 0, shares: 0, saves: 0, reach: 0, impressions: 0, views: 0, total_interactions: 0 },
      );

      let filteredAttribution = attribution ?? [];
      if (socialAccountId && filteredAttribution.length > 0) {
        const postIdSet = new Set(uniqueSnaps.map((s: any) => String(s.post_id)));
        filteredAttribution = filteredAttribution.filter(
          (evt: any) => evt.meta_content_post_id && postIdSet.has(String(evt.meta_content_post_id)),
        );
      }

      let totalLeads = 0;
      let totalWonDeals = 0;
      let totalAttributedValue = 0;
      for (const evt of filteredAttribution) {
        if (evt.event_type === "lead_created" || evt.event_type === "messaging_referral") totalLeads++;
        else if (evt.event_type === "deal_won") {
          totalWonDeals++;
          totalAttributedValue += Number(evt.crm_cards?.valor) || 0;
        }
      }

      return {
        ok: true,
        days,
        availability: uniqueSnaps.length > 0 || (insights ?? []).length > 0 ? "available" : "no_data",
        posts_measured: uniqueSnaps.length,
        snapshots_count: (snapshots ?? []).length,
        totals,
        insights: insights ?? [],
        attribution: {
          total_leads: totalLeads,
          total_won_deals: totalWonDeals,
          total_attributed_value: totalAttributedValue,
          events_count: filteredAttribution.length,
        },
      };
    },
  },
  {
    name: "list_published_social_posts",
    title: "Listar publicaciones sincronizadas (IG/FB)",
    description:
      "Lista publicaciones orgánicas e históricas sincronizadas en meta_content_posts con sus métricas más recientes y enlace permanente.",
    category: "social",
    scope: "social:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", description: "Filtro opcional: instagram | facebook." },
        social_account_id: { type: "string", description: "UUID opcional de meta_social_accounts." },
        format: { type: "string", description: "Filtro opcional: photo | video | reel | story | carousel." },
        limit: { type: "number", description: "Máximo 50 (default 20)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit ?? 20) || 20)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      let q = admin
        .from("meta_content_posts")
        .select("id, social_account_id, network, external_post_id, format, media_type, caption, permalink, thumbnail_url, published_at, metrics_latest, last_synced_at")
        .eq("company_id", ctx.companyId)
        .order("published_at", { ascending: false, nullsFirst: false })
        .limit(limit);

      if (typeof args.network === "string" && args.network.trim()) {
        q = q.eq("network", args.network.trim().toLowerCase());
      }
      if (typeof args.social_account_id === "string" && args.social_account_id.trim()) {
        q = q.eq("social_account_id", args.social_account_id.trim());
      }
      if (typeof args.format === "string" && args.format.trim()) {
        q = q.eq("format", args.format.trim().toLowerCase());
      }

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar publicaciones publicadas: ${error.message}`);
      return { ok: true, count: (data ?? []).length, posts: data ?? [] };
    },
  },
];
