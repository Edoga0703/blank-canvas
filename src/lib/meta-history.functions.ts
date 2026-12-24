import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached as resolveCompanyId } from "./company-cache";

const MISSING = /does not exist|schema cache|Could not find the table/i;
function tableError(message: string) {
  if (MISSING.test(message)) {
    return "As tabelas do histórico Meta ainda não existem no banco. Aplique o SQL da fase 1 (docs/sql).";
  }
  console.error("[meta-history] Erro DB:", message);
  return "Erro ao consultar histórico Meta.";
}

/** Contas sociais Meta da empresa (sem tokens). */
export const listMetaSocialAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("meta_social_accounts")
      .select("id,network,provider,external_id,page_id,ig_user_id,username,display_name,picture_url,status,last_synced_at,last_error,capabilities,instance_id")
      .eq("company_id", companyId).order("network").limit(200);
    if (error) return { accounts: [], error: tableError(error.message) };
    const ids = (data ?? []).map((a: any) => a.instance_id).filter(Boolean);
    const { data: inst } = ids.length
      ? await (supabaseAdmin as any).from("whatsapp_instances").select("id,instance_name").eq("company_id", companyId).in("id", ids).limit(200)
      : { data: [] };
    const names = new Map((inst ?? []).map((i: any) => [i.id, i.instance_name]));
    return { accounts: (data ?? []).map((a: any) => ({ ...a, instance_name: names.get(a.instance_id) ?? null })), error: null as string | null };
  });

/** Concilia canais Meta → ativos formais e conexões lógicas, sem sincronizar conteúdo. */
export const reconcileMetaAssets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { reconcileSocialAccounts } = await import("./meta-content-sync.server");
    try {
      const { accounts, warnings } = await reconcileSocialAccounts(supabaseAdmin, companyId);
      return { ok: true as const, count: accounts.length, warnings, error: null as string | null };
    } catch (e) {
      return { ok: false as const, count: 0, warnings: [] as string[], error: tableError(e instanceof Error ? e.message : String(e)) };
    }
  });

/** Sincroniza histórico (posts, comentários, métricas, perfil, Stories) para uma ou todas as contas. */
export const syncMetaContentHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { accountId?: string; full?: boolean }) => ({
    accountId: d?.accountId ? String(d.accountId).trim().slice(0, 64) || undefined : undefined,
    full: Boolean(d?.full),
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { reconcileSocialAccounts, syncAccountContent } = await import("./meta-content-sync.server");
    try {
      const { accounts, warnings } = await reconcileSocialAccounts(supabaseAdmin, companyId);

      // Inclui também contas sociais persistidas diretamente (ex: canais de Telegram)
      const { data: dbAccs } = await (supabaseAdmin as any)
        .from("meta_social_accounts")
        .select("id, company_id, network, provider, external_id, page_id, username, display_name")
        .eq("company_id", companyId);

      const allAccountsMap = new Map<string, any>();
      for (const a of accounts) allAccountsMap.set(a.id, a);
      for (const a of dbAccs ?? []) {
        if (!allAccountsMap.has(a.id)) allAccountsMap.set(a.id, a);
      }

      const allAccounts = Array.from(allAccountsMap.values());
      const targets = data.accountId ? allAccounts.filter((a) => a.id === data.accountId) : allAccounts;
      if (!targets.length) return { ok: false as const, error: "Nenhuma conta social conectada.", warnings, results: [] };
      const results = [];
      for (const account of targets) {
        if (account.network === "telegram") {
          try {
            const { syncTelegramChannelContent } = await import("./telegram-content-sync.server");
            const telRes = await syncTelegramChannelContent(companyId, account.id, { full: data.full });
            results.push({ accountId: account.id, network: "telegram", ok: telRes.ok, imported: telRes.importedCount, message: telRes.message });
          } catch (tErr: any) {
            results.push({ accountId: account.id, network: "telegram", ok: false, error: tErr?.message || "Falha ao sincronizar Telegram" });
          }
        } else if (account.network === "facebook" || account.network === "instagram") {
          results.push(await syncAccountContent(supabaseAdmin, account, { full: data.full, trigger: "manual" }));
        } else {
          // P2: Isolamento estrito de redes para não disparar chamadas espúrias à Meta Graph API
          results.push({
            accountId: account.id,
            network: account.network,
            ok: false,
            skipped: true,
            status: "unsupported",
            message: `Sincronização de histórico para ${account.network} não disponível nesta versão. Conector dedicado requerido.`,
          });
        }
      }
      return { ok: true as const, error: null, warnings, results };
    } catch (e) {
      return { ok: false as const, error: tableError(e instanceof Error ? e.message : String(e)), warnings: [], results: [] };
    }
  });

/** Publicações armazenadas com filtros e paginação completa. */
export const listStoredMetaPosts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    network?: string;
    accountId?: string;
    format?: string;
    since?: string;
    until?: string;
    limit?: number;
    offset?: number;
  }) => ({
    network: ["facebook", "instagram", "tiktok", "youtube", "telegram"].includes(String(d?.network)) ? String(d!.network) : undefined,
    accountId: typeof d?.accountId === "string" ? d.accountId.trim().slice(0, 64) || undefined : undefined,
    format: ["photo", "video", "reel", "story", "carousel", "text", "link", "other"].includes(String(d?.format)) ? String(d!.format) : undefined,
    since: typeof d?.since === "string" ? d.since.trim().slice(0, 64) || undefined : undefined,
    until: typeof d?.until === "string" ? d.until.trim().slice(0, 64) || undefined : undefined,
    limit: Math.min(Math.max(Number(d?.limit) || 100, 1), 300),
    offset: Math.max(Number(d?.offset) || 0, 0),
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = (supabaseAdmin as any).from("meta_content_posts")
      .select("id,social_account_id,network,external_post_id,format,caption,permalink,media_url,thumbnail_url,archived_media_key,archived_thumbnail_key,published_at,expires_at,metrics_latest,last_synced_at", { count: "exact" })
      .eq("company_id", companyId)
      .order("published_at", { ascending: false, nullsFirst: false })
      .range(data.offset, data.offset + data.limit - 1);

    if (data.network) q = q.eq("network", data.network);
    if (data.accountId) q = q.eq("social_account_id", data.accountId);
    if (data.format) q = q.eq("format", data.format);
if (data.since) q = q.gte("published_at", data.since);
    if (data.until) {
      const untilIso = /^\d{4}-\d{2}-\d{2}$/.test(data.until) ? `${data.until}T23:59:59Z` : data.until;
      q = q.lte("published_at", untilIso);
    }

    const { data: rows, count, error } = await q;
    if (error) return { posts: [], totalCount: 0, hasMore: false, nextOffset: data.offset, error: tableError(error.message) };
    const { isR2Configured, createR2DownloadUrl } = await import("./storage/r2.server");
    const r2 = isR2Configured();

    const totalCount = count ?? (rows?.length || 0);
    const hasMore = (data.offset + (rows?.length || 0)) < totalCount;
    const nextOffset = data.offset + (rows?.length || 0);

    return {
      error: null as string | null,
      totalCount,
      hasMore,
      nextOffset,
      posts: (rows ?? []).map((p: any) => ({
        ...p,
        metrics_latest: p.metrics_latest && typeof p.metrics_latest === "object" ? p.metrics_latest : {},
        archived_media_url: r2 && p.archived_media_key ? createR2DownloadUrl(p.archived_media_key, 7200) : null,
        archived_thumbnail_url: r2 && p.archived_thumbnail_key ? createR2DownloadUrl(p.archived_thumbnail_key, 7200) : null,
      })),
    };
  });

/** Detalhe: série de métricas, mídias e comentários armazenados com paginação independente. */
export const getStoredMetaPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { postId?: string; commentsLimit?: number; commentsOffset?: number }) => {
    const postId = String(d?.postId ?? "").trim();
    if (!postId || postId.length > 128) throw new Error("Publicação obrigatória.");
    return {
      postId,
      commentsLimit: Math.min(Math.max(Number(d?.commentsLimit) || 100, 1), 500),
      commentsOffset: Math.max(Number(d?.commentsOffset) || 0, 0),
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const [snap, media, comments] = await Promise.all([
      admin.from("meta_content_metric_snapshots").select("collected_date,likes,comments,shares,saves,reach,impressions,views,total_interactions,replies,avg_watch_time_ms,total_watch_time_ms,unavailable").eq("company_id", companyId).eq("post_id", data.postId).order("collected_date").limit(365),
      admin.from("meta_content_media").select("position,media_type,media_url,thumbnail_url,storage_key").eq("company_id", companyId).eq("post_id", data.postId).order("position").limit(50),
      admin.from("meta_content_comments").select("id,external_comment_id,parent_external_id,author_name,author_username,text,like_count,is_own,status,commented_at", { count: "exact" })
        .eq("company_id", companyId)
        .eq("post_id", data.postId)
        .order("commented_at", { ascending: true })
        .range(data.commentsOffset, data.commentsOffset + data.commentsLimit - 1),
    ]);
    const { isR2Configured, createR2DownloadUrl } = await import("./storage/r2.server");
    const r2 = isR2Configured();

    const totalComments = comments.count ?? (comments.data?.length || 0);
    const hasMoreComments = (data.commentsOffset + (comments.data?.length || 0)) < totalComments;

    return {
      snapshots: snap.data ?? [],
      media: (media.data ?? []).map((item: any) => ({
        ...item,
        archived_url: r2 && item.storage_key ? createR2DownloadUrl(item.storage_key, 7200) : null,
      })),
      comments: comments.data ?? [],
      totalComments,
      hasMoreComments,
      nextCommentsOffset: data.commentsOffset + (comments.data?.length || 0),
    };
  });

/** Gera URLs assinadas frescas sob demanda para reprodução durável (> 1 hora). */
export const refreshPostMediaUrls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { postId?: string }) => {
    const postId = String(d?.postId ?? "").trim();
    if (!postId || postId.length > 128) throw new Error("Publicação obrigatória.");
    return { postId };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    const { data: post, error } = await admin
      .from("meta_content_posts")
      .select("id,archived_media_key,archived_thumbnail_key,media_url,thumbnail_url")
      .eq("company_id", companyId)
      .eq("id", data.postId)
      .maybeSingle();

    if (error || !post) throw new Error("Publicação não encontrada.");

    const { isR2Configured, createR2DownloadUrl } = await import("./storage/r2.server");
    const r2 = isR2Configured();

    const { data: mediaItems } = await admin
      .from("meta_content_media")
      .select("position,storage_key,media_url,thumbnail_url")
      .eq("company_id", companyId)
      .eq("post_id", data.postId)
      .order("position")
      .limit(50);

    return {
      archived_media_url: r2 && post.archived_media_key ? createR2DownloadUrl(post.archived_media_key, 7200) : post.media_url,
      archived_thumbnail_url: r2 && post.archived_thumbnail_key ? createR2DownloadUrl(post.archived_thumbnail_key, 7200) : post.thumbnail_url,
      media: (mediaItems ?? []).map((m: any) => ({
        position: m.position,
        archived_url: r2 && m.storage_key ? createR2DownloadUrl(m.storage_key, 7200) : m.media_url,
      })),
    };
  });

/** Crescimento do perfil e últimas execuções. */
export const getMetaProfileGrowth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { accountId?: string }) => ({
    accountId: typeof d?.accountId === "string" ? d.accountId.trim().slice(0, 64) || undefined : undefined,
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    let q = admin.from("meta_profile_metric_snapshots").select("social_account_id,snapshot_date,followers,follows,media_count,reach,impressions,profile_views,accounts_engaged").eq("company_id", companyId).order("snapshot_date").limit(400);
    if (data.accountId) q = q.eq("social_account_id", data.accountId);
    let r = admin.from("meta_sync_runs").select("id,social_account_id,kind,trigger,status,counts,stages,started_at,finished_at").eq("company_id", companyId).order("started_at", { ascending: false }).limit(10);
    if (data.accountId) r = r.eq("social_account_id", data.accountId);
    const [profile, runs] = await Promise.all([q, r]);
    return { profile: profile.data ?? [], runs: runs.data ?? [], error: profile.error ? tableError(profile.error.message) : null };
  });

/** Diagnóstico read-only de um canal Meta. Nunca devolve tokens. */
export const runMetaChannelDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceName?: string }) => {
    const instanceName = String(d?.instanceName ?? "").trim().slice(0, 128);
    if (!instanceName) throw new Error("Canal obrigatório.");
    return { instanceName };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inst } = await (supabaseAdmin as any).from("whatsapp_instances")
      .select("instance_token,phone_number_id,provider")
      .eq("company_id", companyId).eq("instance_name", data.instanceName)
      .in("provider", ["meta_instagram", "meta_messenger"]).maybeSingle();
    if (!inst?.phone_number_id) throw new Error("Canal Meta não encontrado.");
    if (!inst.instance_token) return { checks: [{ key: "token", label: "Token do canal", status: "fail", detail: "Canal sem token salvo. Reconecte." }] };
    const { runMetaDiagnostics } = await import("./meta-content-sync.server");
    return { checks: await runMetaDiagnostics(inst.instance_token, inst.provider === "meta_instagram" ? "instagram" : "facebook", String(inst.phone_number_id)) };
  });

/** Saúde operacional da ingesta Meta. Não expõe payloads nem credenciais. */
export const getMetaOperationalHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const providers = ["meta_instagram", "meta_messenger"];
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    const countInbox = async (status: string) => {
      const result = await admin.from("messaging_inbox_events")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .in("provider", providers)
        .eq("status", status)
        .gte("received_at", since24h);
      return { count: result.count ?? 0, error: result.error?.message ?? null };
    };

    const [
      connections,
      processed,
      failed,
      received,
      ignored,
      stale,
      recentFailures,
      pendingAttachments,
      orphanStatuses,
      latestInstagram,
      latestMessenger,
      latestSync,
    ] = await Promise.all([
admin.from("whatsapp_instances")
        .select("id,instance_name,provider,status,last_state_at,updated_at")
        .eq("company_id", companyId).in("provider", providers).order("updated_at", { ascending: false }).limit(200),
      countInbox("processed"),
      countInbox("failed"),
      countInbox("received"),
      countInbox("ignored"),
      admin.from("messaging_inbox_events")
        .select("id,provider,external_connection_id,received_at,error_message")
        .eq("company_id", companyId).in("provider", providers).eq("status", "received")
        .lt("received_at", staleBefore).order("received_at", { ascending: true }).limit(20),
      admin.from("messaging_inbox_events")
        .select("id,provider,external_connection_id,received_at,processed_at,error_message")
        .eq("company_id", companyId).in("provider", providers).eq("status", "failed")
        .order("received_at", { ascending: false }).limit(12),
      admin.from("message_attachments")
        .select("id,mensagem_id,provider_url,created_at,mensagens!inner(provider)", { count: "exact" })
        .eq("company_id", companyId).is("storage_key", null).not("provider_url", "is", null)
        .in("mensagens.provider", providers).order("created_at", { ascending: true }).limit(10),
      admin.from("message_status_events")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId).is("mensagem_id", null).gte("occurred_at", since24h),
      admin.from("mensagens")
        .select("created_at,provider_timestamp,direcao")
        .eq("company_id", companyId).eq("provider", "meta_instagram")
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("mensagens")
        .select("created_at,provider_timestamp,direcao")
        .eq("company_id", companyId).eq("provider", "meta_messenger")
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("meta_sync_runs")
        .select("kind,trigger,status,counts,started_at,finished_at")
        .eq("company_id", companyId).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);

const rawErrors = [
      connections.error?.message,
      processed.error,
      failed.error,
      received.error,
      ignored.error,
      stale.error?.message,
      recentFailures.error?.message,
      pendingAttachments.error?.message,
      orphanStatuses.error?.message,
    ].filter(Boolean) as string[];
    if (rawErrors.length) {
      console.error("[getMetaOperationalHealth] Erros DB:", rawErrors);
    }
    const errors = rawErrors.length ? ["Falha parcial ao consultar métricas operacionais Meta."] : [];

    const rows = connections.data ?? [];
    const connected = rows.filter((row: any) => ["connected", "open"].includes(String(row.status))).length;
    const staleCount = (stale.data ?? []).length;
    const pendingCount = pendingAttachments.count ?? 0;
    const failedCount = failed.count ?? 0;
    const status = connected === 0
      ? "critical"
      : errors.length || staleCount || failedCount || (orphanStatuses.count ?? 0)
        ? "degraded"
        : "operational";

    return {
      generatedAt: new Date().toISOString(),
      status,
      connections: rows,
      inbox24h: {
        processed: processed.count,
        failed: failed.count,
        received: received.count,
        ignored: ignored.count,
        stale: staleCount,
      },
      recentFailures: (recentFailures.data ?? []).map((row: any) => ({
        ...row,
        error_message: row.error_message ? String(row.error_message).slice(0, 500) : null,
      })),
      staleEvents: stale.data ?? [],
      attachments: {
        pending: pendingCount,
        oldestAt: pendingAttachments.data?.[0]?.created_at ?? null,
      },
      orphanStatuses24h: orphanStatuses.count ?? 0,
      latestMessages: {
        meta_instagram: latestInstagram.data ?? null,
        meta_messenger: latestMessenger.data ?? null,
      },
      latestSync: latestSync.error ? null : latestSync.data ?? null,
      warnings: errors,
    };
  });

/** Executa manualmente um lote seguro de arquivamento dos anexos Meta em R2. */
export const archivePendingMetaMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { archivePendingMetaMessageMedia } = await import("./meta-message-media.server");
    const [instagram, messenger] = await Promise.all([
      archivePendingMetaMessageMedia(supabaseAdmin as any, { companyId, provider: "meta_instagram", limit: 25 }),
      archivePendingMetaMessageMedia(supabaseAdmin as any, { companyId, provider: "meta_messenger", limit: 25 }),
    ]);
    return {
      archived: instagram.archived + messenger.archived,
      failed: instagram.failed + messenger.failed,
      skipped: instagram.skipped + messenger.skipped,
      errors: [...instagram.errors, ...messenger.errors].slice(0, 20),
    };
  });
