import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached as resolveCompanyId } from "./company-cache";
import type {
  SocialPlatform,
  SocialAccount,
  ContentPost,
  ContentPostTarget,
  ContentComment,
  SocialProfileMetrics,
  ContentPerformanceInsight,
} from "./social-content.types";

/**
 * 1. Lista apenas as contas sociais ativas e conectadas da empresa
 * (Instagram, Facebook e Telegram com transporte ativo).
 */
export const listSocialAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ accounts: SocialAccount[] }> => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: accounts, error } = await (supabaseAdmin as any)
      .from("meta_social_accounts")
      .select("id,company_id,network,provider,external_id,page_id,ig_user_id,username,display_name,picture_url,status,capabilities,sync_cursor,last_synced_at,last_error,instance_id,created_at")
      .eq("company_id", companyId)
      .order("network");

    if (error || !accounts) return { accounts: [] };

    // Mapeia instâncias Meta conectadas com token válido
    const ids = accounts.map((a: any) => a.instance_id).filter(Boolean);
    const { data: instances } = ids.length
      ? await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,status,instance_token")
          .eq("company_id", companyId)
          .in("id", ids)
      : { data: [] };
    const instanceMap = new Map<string, { instance_name: string | null; status: string | null; hasToken: boolean }>(
      (instances ?? []).map((i: any) => [
        i.id,
        {
          instance_name: i.instance_name ?? null,
          status: i.status ?? null,
          hasToken: Boolean(i.instance_token),
        },
      ]),
    );

    // Verifica conexões MTProto e rotas de publicação ativas do Telegram
    const hasTelegramAccounts = accounts.some((a: any) => a.network === "telegram");
    const activeTelegramChannelIds = new Set<string>();
    const activeTelegramSocialIds = new Set<string>();

    if (hasTelegramAccounts) {
      const [{ data: activeConns }, { data: telChannels }, { data: telRoutes }] = await Promise.all([
        (supabaseAdmin as any)
          .from("telegram_connections")
          .select("id")
          .eq("company_id", companyId)
          .eq("transport", "mtproto_account")
          .eq("status", "active"),
        (supabaseAdmin as any)
          .from("telegram_channels")
          .select("id,telegram_channel_id,social_account_id")
          .eq("company_id", companyId),
        (supabaseAdmin as any)
          .from("telegram_channel_routes")
          .select("channel_id,connection_id,can_post")
          .eq("company_id", companyId)
          .eq("can_post", true),
      ]);

      const activeConnIds = new Set<string>((activeConns ?? []).map((c: any) => String(c.id)));
      const postableChannelDbIds = new Set<string>(
        (telRoutes ?? [])
          .filter((r: any) => activeConnIds.has(String(r.connection_id)))
          .map((r: any) => String(r.channel_id)),
      );

      for (const ch of telChannels ?? []) {
        if (!postableChannelDbIds.has(String(ch.id))) continue;
        if (ch.telegram_channel_id) activeTelegramChannelIds.add(String(ch.telegram_channel_id));
        if (ch.social_account_id) activeTelegramSocialIds.add(String(ch.social_account_id));
      }
    }

    const CONNECTED_STATUSES = new Set(["connected", "open", "active"]);

    const activeAccounts = accounts.filter((a: any) => {
      if (a.status && a.status !== "active") return false;

      if (a.network === "instagram" || a.network === "facebook") {
        if (!a.instance_id) return false;
        const inst = instanceMap.get(a.instance_id);
        if (!inst || !inst.hasToken) return false;
        return CONNECTED_STATUSES.has(String(inst.status || "").toLowerCase());
      }

      if (a.network === "telegram") {
        const extId = String(a.page_id || a.external_id || "");
        return activeTelegramSocialIds.has(String(a.id)) || (extId !== "" && activeTelegramChannelIds.has(extId));
      }

      return false;
    });

    return {
      accounts: activeAccounts.map((a: any) => ({
        ...a,
        instance_name: a.instance_id ? instanceMap.get(a.instance_id)?.instance_name ?? null : null,
      })),
    };
  });

/**
 * 2. Cria uma publicação multicanal e a dispara de imediato ou a programa
 */
export const createOmnichannelPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      assetId?: string | null;
      mediaUrl?: string | null;
      mediaType: "video" | "image" | "carousel" | "text";
      baseCaption?: string | null;
      scheduledAt?: string | null;
      source?: "human" | "external_ai" | "automation";
      approvalState?: "draft" | "awaiting_approval" | "approved";
      timezone?: string | null;
      idempotencyKey?: string | null;
      targets: Array<{
        platform: SocialPlatform;
        socialAccountId?: string | null;
        assetId?: string | null;
        customTitle?: string | null;
        customCaption?: string | null;
        platformSettings?: Record<string, any>;
      }>;
    }) => {
      const sCap = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) || null : null);
      const httpsUrl = (v: unknown) => {
        const u = sCap(v, 2048);
        return u && /^https:\/\//i.test(u) ? u : null;
      };
      const mediaType =
        d?.mediaType === "video" || d?.mediaType === "image" || d?.mediaType === "carousel" || d?.mediaType === "text"
          ? d.mediaType
          : ("video" as const);
      const source =
        d?.source === "human" || d?.source === "external_ai" || d?.source === "automation"
          ? d.source
          : ("human" as const);
      const approvalState =
        d?.approvalState === "draft" || d?.approvalState === "awaiting_approval" || d?.approvalState === "approved"
          ? d.approvalState
          : ("approved" as const);
      const safeSettings = (v: unknown): Record<string, any> => {
        if (!v || typeof v !== "object" || Array.isArray(v)) return {};
        try {
          const raw = JSON.stringify(v);
          return raw.length <= 32768 ? (v as Record<string, any>) : {};
        } catch {
          return {};
        }
      };
      return {
        assetId: sCap(d?.assetId, 64),
        mediaUrl: httpsUrl(d?.mediaUrl),
        mediaType,
        baseCaption: sCap(d?.baseCaption, 10000),
        scheduledAt: sCap(d?.scheduledAt, 64),
        source,
        approvalState,
        timezone: sCap(d?.timezone, 64),
        idempotencyKey: sCap(d?.idempotencyKey, 128),
        targets: Array.isArray(d?.targets)
          ? d.targets.slice(0, 20).map((t) => ({
              platform: (typeof t?.platform === "string" ? t.platform.trim().slice(0, 32) : "") as SocialPlatform,
              socialAccountId: sCap(t?.socialAccountId, 64),
              assetId: sCap(t?.assetId, 64),
              customTitle: sCap(t?.customTitle, 200),
              customCaption: sCap(t?.customCaption, 10000),
              platformSettings: safeSettings(t?.platformSettings),
            }))
          : [],
      };
    },
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (!data.targets.length) {
      throw new Error("Selecione ao menos uma rede social para publicar.");
    }

    // Regra F0: Rejeitar destinos não homologados diretamente no servidor
    const implementedPublishers = new Set(["instagram", "facebook", "telegram"]);
    const unsupported = data.targets.filter((t) => !implementedPublishers.has(t.platform));
    if (unsupported.length > 0) {
      const unsupportedNames = unsupported.map((t) => t.platform).join(", ");
      throw new Error(`Publicação direta para ${unsupportedNames} está em fase de homologação OAuth.`);
    }

    // Validações por plataforma e ownership de tenant
    for (const target of data.targets) {
      if ((target.platform === "instagram" || target.platform === "facebook") && !target.socialAccountId) {
        throw new Error(`Selecione uma conta conectada para publicar em ${target.platform}.`);
      }

      if (target.socialAccountId) {
        const { data: verifiedAcc } = await (supabaseAdmin as any)
          .from("meta_social_accounts")
          .select("id, network, company_id")
          .eq("id", target.socialAccountId)
          .eq("company_id", companyId)
          .maybeSingle();

        if (!verifiedAcc) {
          throw new Error(`A conta ${target.socialAccountId} não pertence à sua empresa ou não existe.`);
        }
        if (verifiedAcc.network !== target.platform) {
          throw new Error(`A conta selecionada pertence à rede ${verifiedAcc.network}, incompatível com o destino ${target.platform}.`);
        }
      }

      if (target.platform === "youtube") {
        if (!(typeof target.customTitle === "string" ? target.customTitle : "").trim()) {
          throw new Error("YouTube exige um título obrigatório para o vídeo.");
        }
      }
      if (target.platform === "instagram") {
        if (!data.mediaUrl && !data.assetId && !target.assetId) {
          throw new Error("Instagram exige uma foto ou vídeo para publicação.");
        }
        const captionLen = ((typeof target.customCaption === "string" ? target.customCaption : "").trim() || (typeof data.baseCaption === "string" ? data.baseCaption : "").trim() || "").length;
        if (captionLen > 2200) {
          throw new Error("A legenda do Instagram não pode ultrapassar 2.200 caracteres.");
        }
      }
      if (target.platform === "telegram") {
        if (!(typeof data.baseCaption === "string" ? data.baseCaption : "").trim() && !data.mediaUrl && !data.assetId && !(typeof target.customCaption === "string" ? target.customCaption : "").trim()) {
          throw new Error("Telegram exige texto ou mídia para publicação.");
        }
      }
    }

    let isScheduled = false;
    if (data.scheduledAt) {
      const scheduledDate = new Date(data.scheduledAt);
      if (Number.isNaN(scheduledDate.getTime())) {
        throw new Error("Data de agendamento inválida.");
      }
      if (scheduledDate.getTime() <= Date.now()) {
        throw new Error("A data de agendamento deve estar no futuro. Para publicar agora, desmarque o agendamento.");
      }
      isScheduled = true;
    }
    const initialStatus = isScheduled ? "scheduled" : "publishing";

    // 1. Grava o post mestre
    const { data: post, error: postErr } = await (supabaseAdmin as any)
      .from("content_posts")
      .insert({
        company_id: companyId,
        user_id: context.userId,
        media_url: data.mediaUrl,
        media_type: data.mediaType,
        base_caption: data.baseCaption,
        scheduled_at: isScheduled ? data.scheduledAt : null,
        status: initialStatus,
        source: data.source,
        approval_state: data.approvalState,
        timezone: data.timezone,
        idempotency_key: data.idempotencyKey,
      })
      .select("id")
      .single();

    if (postErr || !post) {
      console.error("[createOmnichannelPost] Erro insert content_posts:", postErr?.message);
      throw new Error("Falha ao registrar publicação no banco de dados.");
    }

    const postId = post.id;

    // Insere os alvos na tabela content_post_targets
    if (data.targets.length) {
      const targetRows = data.targets.map((t) => ({
        post_id: postId,
        company_id: companyId,
        platform: t.platform,
        social_account_id: t.socialAccountId || null,
        asset_id: t.assetId || data.assetId || null,
        custom_title: t.customTitle || null,
        custom_caption: t.customCaption || null,
        platform_settings: t.platformSettings || {},
        status: "pending",
      }));

      const { error: targetErr } = await (supabaseAdmin as any)
        .from("content_post_targets")
        .insert(targetRows);

      if (targetErr) {
        console.error("[createOmnichannelPost] Erro insert content_post_targets:", targetErr.message);
        await (supabaseAdmin as any)
          .from("content_posts")
          .update({ status: "failed" })
          .eq("id", postId)
          .eq("company_id", companyId);
        throw new Error("Falha ao registrar alvos da publicação.");
      }
    }

    let targetResults: Array<{ platform: string; status: string; error?: string; url?: string }> = [];

    // 2. Se for imediato, orquestra publicação via fila atômica duradoura isolada por tenant e post (P0.4)
    if (!isScheduled) {
      const { processContentTargetsBatch } = await import("./content/queue.server");
      const workerId = `direct-${crypto.randomUUID().slice(0, 8)}`;
      const batch = await processContentTargetsBatch(workerId, data.targets.length, companyId, postId);
      targetResults = batch.results.map((r) => ({
        platform: r.platform,
        status: r.status,
        error: r.error,
        url: r.externalPostId,
      }));
    }

    return {
      ok: true,
      postId,
      isScheduled,
      results: targetResults,
    };
  });

/**
 * 3. Lista histórico unificado de publicações com alvos por plataforma
 */
export const listOmnichannelPosts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ posts: any[] }> => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: posts, error: postsErr } = await (supabaseAdmin as any)
      .from("content_posts")
      .select(`
        id, company_id, user_id, source, approval_state, media_url, media_type,
        media_metadata, base_caption, scheduled_at, timezone, idempotency_key,
        status, created_at, updated_at,
        targets:content_post_targets(
          id, platform, social_account_id, asset_id, custom_title, custom_caption,
          platform_settings, status, attempts, next_attempt_at, lease_until,
          external_post_id, external_url, error_message, published_at
        )
      `)
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (postsErr) {
      console.error("[omnichannel-content] Erro ao listar content_posts:", postsErr.message);
    }
    return { posts: posts ?? [] };
  });

/**
 * 3.1 Aprova uma publicação mestre (humano ou operador com permissão)
 */
export const approveOmnichannelPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { postId: string }) => ({
    postId: typeof d?.postId === "string" ? d.postId.trim().slice(0, 64) : "",
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    if (!data.postId) throw new Error("ID da postagem inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: post, error } = await (supabaseAdmin as any)
      .from("content_posts")
      .update({
        approval_state: "approved",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.postId)
      .eq("company_id", companyId)
      .select("id, status, scheduled_at")
      .single();

    if (error || !post) {
      if (error) console.error("[approveOmnichannelPost] Erro:", error.message);
      throw new Error("Falha ao aprovar postagem.");
    }

    // Se a postagem for de envio imediato (scheduled_at nulo ou passado), dispara worker para processar isolado por tenant e post
    if (!post.scheduled_at || new Date(post.scheduled_at).getTime() <= Date.now()) {
      const { processContentTargetsBatch } = await import("./content/queue.server");
      const workerId = `approve-${crypto.randomUUID().slice(0, 8)}`;
      await processContentTargetsBatch(workerId, 5, companyId, post.id).catch(() => {});
    }

    return { ok: true, postId: post.id };
  });

/**
 * 3.2 Reprova uma publicação mestre
 */
export const rejectOmnichannelPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { postId: string; reason?: string }) => ({
    postId: typeof d?.postId === "string" ? d.postId.trim().slice(0, 64) : "",
    reason: typeof d?.reason === "string" ? d.reason.trim().slice(0, 500) || undefined : undefined,
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    if (!data.postId) throw new Error("ID da postagem inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await (supabaseAdmin as any)
      .from("content_posts")
      .update({
        approval_state: "rejected",
        status: "failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.postId)
      .eq("company_id", companyId);

    if (error) {
      console.error("[rejectOmnichannelPost] Erro:", error.message);
      throw new Error("Falha ao rejeitar postagem.");
    }

    await (supabaseAdmin as any)
      .from("content_post_targets")
      .update({
        status: "cancelled",
        error_message: data.reason || "Rejeitado pelo operador",
        updated_at: new Date().toISOString(),
      })
      .eq("post_id", data.postId)
      .eq("company_id", companyId);

    return { ok: true };
  });

/**
 * 3.3 Cancela uma postagem agendada ou pendente
 */
export const cancelOmnichannelPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { postId: string }) => ({
    postId: typeof d?.postId === "string" ? d.postId.trim().slice(0, 64) : "",
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    if (!data.postId) throw new Error("ID da postagem inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await (supabaseAdmin as any)
      .from("content_posts")
      .update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.postId)
      .eq("company_id", companyId)
      .in("status", ["scheduled", "draft", "publishing"]);

    if (error) {
      console.error("[cancelOmnichannelPost] Erro:", error.message);
      throw new Error("Falha ao cancelar postagem.");
    }

    await (supabaseAdmin as any)
      .from("content_post_targets")
      .update({
        status: "cancelled",
        error_message: "Publicação cancelada pelo usuário",
        updated_at: new Date().toISOString(),
      })
      .eq("post_id", data.postId)
      .eq("company_id", companyId)
      .in("status", ["pending", "retry_wait", "leased"]);

    return { ok: true };
  });

/**
 * 3.4 Reenfileira um target que falhou (reintento manual)
 */
export const retryOmnichannelTarget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { targetId: string }) => ({
    targetId: typeof d?.targetId === "string" ? d.targetId.trim().slice(0, 64) : "",
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    if (!data.targetId) throw new Error("ID do destino inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // P1.5: Restringe reenvio estritamente a destinos que falharam (impede reenvio acidental de já publicados)
    const { data: target, error } = await (supabaseAdmin as any)
      .from("content_post_targets")
      .update({
        status: "pending",
        attempts: 0,
        provider_job_id: null, // P1.G: Limpa job para iniciar nova postagem em vez de consultar job morto
        external_post_id: null,
        next_attempt_at: null,
        error_message: null,
        lease_owner: null,
        lease_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.targetId)
      .eq("company_id", companyId)
      .in("status", ["failed", "failed_terminal"])
      .select("id, post_id")
      .single();

    if (error || !target) {
      throw new Error(`Falha ao redefinir target para reenvio: apenas destinos com falha podem ser reenviados.`);
    }

    // Atualiza post master para publishing
    await (supabaseAdmin as any)
      .from("content_posts")
      .update({ status: "publishing", updated_at: new Date().toISOString() })
      .eq("id", target.post_id)
      .eq("company_id", companyId);

    // Dispara worker imediato isolado por tenant e post
    const { processContentTargetsBatch } = await import("./content/queue.server");
    const workerId = `retry-${crypto.randomUUID().slice(0, 8)}`;
    await processContentTargetsBatch(workerId, 1, companyId, target.post_id).catch(() => {});

    return { ok: true };
  });

/**
 * 4. Métricas e Inteligência Verificável de Conteúdo
 * Não utiliza constantes inventadas nem multiplicações fictícias.
 */
export const getOmnichannelIntelligence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { socialAccountId?: string | null }) => ({
    socialAccountId: d?.socialAccountId || null,
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    // 1. Consulta contas sociais conectadas da empresa
    let accountsQuery = admin
      .from("meta_social_accounts")
      .select("id,network,username,display_name,picture_url,status")
      .eq("company_id", companyId);

    if (data.socialAccountId) {
      accountsQuery = accountsQuery.eq("id", data.socialAccountId);
    }

    const { data: accounts } = await accountsQuery;

    // 2. Consulta histórico de métricas reais (snapshots)
    let snapshotsQuery = admin
      .from("meta_profile_metric_snapshots")
      .select("social_account_id,snapshot_date,followers,follows,media_count,reach,impressions,profile_views")
      .eq("company_id", companyId)
      .order("snapshot_date", { ascending: false })
      .limit(60);

    if (data.socialAccountId) {
      snapshotsQuery = snapshotsQuery.eq("social_account_id", data.socialAccountId);
    }

    const { data: snapshots } = await snapshotsQuery;

    // 3. Consulta publicações com métricas reais (respeitando filtro por conta)
    let postsQuery = admin
      .from("meta_content_posts")
      .select("id,social_account_id,published_at,format,metrics_latest,caption,permalink,thumbnail_url,media_url,network")
      .eq("company_id", companyId)
      .not("published_at", "is", null)
      .order("published_at", { ascending: false })
      .limit(200);

    if (data.socialAccountId) {
      postsQuery = postsQuery.eq("social_account_id", data.socialAccountId);
    }

    const { data: posts } = await postsQuery;
    const companyTz = "America/Sao_Paulo";

    const hasRealSnapshots = Array.isArray(snapshots) && snapshots.length > 0;
    const hasAccounts = Array.isArray(accounts) && accounts.length > 0;

    // Caso não existam dados reais conectados, retorna explicitamente no_data sem números fictícios
    if (!hasAccounts || (!hasRealSnapshots && (!posts || posts.length === 0))) {
      return {
        availability: "no_data" as const,
        reason: "Métricas agregadas indisponíveis para este período. Conecte contas sociais com permissão de Insights e execute a sincronização para carregar dados reais.",
        kpis: null,
        heatmapBestHours: [],
        accounts: accounts ?? [],
        posts: [],
      };
    }

    // Mapeamento enriquecido de contas com seus snapshots mais recentes (1 por conta)
    const accountsWithSnapshots = (accounts ?? []).map((acc: any) => {
      const snap = (snapshots ?? []).find((s: any) => s.social_account_id === acc.id);
      return {
        ...acc,
        followers: snap ? Number(snap.followers) || 0 : 0,
        reach: snap ? Number(snap.reach) || 0 : 0,
        impressions: snap ? Number(snap.impressions) || 0 : 0,
        media_count: snap ? Number(snap.media_count) || 0 : 0,
      };
    });

    // Agregação estritamente baseada nos dados existentes (sem duplicar seguidores entre dias)
    const totalFollowers = accountsWithSnapshots.reduce((acc: number, a: any) => acc + (Number(a.followers) || 0), 0);
    const totalImpressions = (snapshots ?? []).reduce((acc: number, s: any) => acc + (Number(s.impressions) || 0), 0);
    const totalReach = (snapshots ?? []).reduce((acc: number, s: any) => acc + (Number(s.reach) || 0), 0);

    // Cálculo de interações observadas por publicação
    let totalInteractions = 0;
    let postsWithInteractions = 0;
    const hourBuckets: Record<number, { count: number; interactions: number }> = {};

    const resolveLocalHour = (d: Date) => {
      try {
        const h = new Intl.DateTimeFormat("en-US", {
          timeZone: companyTz,
          hour: "2-digit",
          hourCycle: "h23",
        }).format(d);
        const parsed = Number(h);
        return Number.isFinite(parsed) ? parsed % 24 : d.getUTCHours();
      } catch {
        return d.getUTCHours();
      }
    };

    for (const post of posts ?? []) {
      const metrics = post.metrics_latest && typeof post.metrics_latest === "object" ? post.metrics_latest : {};
      const likes = Number(metrics.likes) || 0;
      const comments = Number(metrics.comments) || 0;
      const shares = Number(metrics.shares) || 0;
      const saves = Number(metrics.saves) || 0;
      const interactions = likes + comments + shares + saves;

      if (interactions > 0) {
        totalInteractions += interactions;
        postsWithInteractions++;
      }

      if (post.published_at) {
        const d = new Date(post.published_at);
        if (!Number.isNaN(d.getTime())) {
          const hour = resolveLocalHour(d);
          if (!hourBuckets[hour]) hourBuckets[hour] = { count: 0, interactions: 0 };
          hourBuckets[hour].count++;
          hourBuckets[hour].interactions += interactions;
        }
      }
    }

    // Heatmap calculado apenas se houver amostra estatística mínima (>= 2 publicações no horário)
    const heatmapBestHours = Object.entries(hourBuckets)
      .filter(([_, slot]) => slot.count >= 2)
      .map(([hourStr, slot]) => ({
        day: "Geral",
        hour: `${String(hourStr).padStart(2, "0")}:00`,
        sampleSize: slot.count,
        avgInteractions: Math.round((slot.interactions / slot.count) * 10) / 10,
        score: Math.min(100, Math.round((slot.interactions / Math.max(1, slot.count)) * 10)),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const performanceScore = totalReach > 0 && totalInteractions > 0
      ? Math.min(100, Math.round((totalInteractions / totalReach) * 1000))
      : null;

    return {
      availability: "available" as const,
      reason: null,
      kpis: {
        totalFollowers,
        totalImpressions,
        totalReach,
        totalInteractions,
        performanceScore,
        samplePostsCount: posts?.length || 0,
        postsWithInteractions,
      },
      heatmapBestHours,
      accounts: accountsWithSnapshots,
      posts: posts ?? [],
    };
  });

/**
 * 4.1 Consulta comentários reais do banco com paginação e filtros.
 */
export const listOmnichannelComments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      platform?: string;
      status?: "all" | "pending" | "replied" | "read" | "reported";
      search?: string;
      postId?: string;
      includeOwn?: boolean;
      limit?: number;
      offset?: number;
    }) => ({
      platform: d?.platform || "all",
      status: (d?.status || "all") as "all" | "pending" | "replied" | "read" | "reported",
      search: typeof d?.search === "string" ? d.search.trim() : "",
      postId: typeof d?.postId === "string" ? d.postId.trim() : "",
      includeOwn: Boolean(d?.includeOwn),
      limit: Math.min(Math.max(d?.limit ?? 60, 1), 120),
      offset: Math.max(d?.offset ?? 0, 0),
    }),
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    const COMMENT_SELECT =
      "id,company_id,post_id,social_account_id,network,external_comment_id,external_post_id,parent_external_id,author_id,author_name,author_username,text,like_count,reply_count,is_hidden,is_own,status,raw,commented_at,created_at,updated_at,meta_content_posts(caption,permalink,media_url,thumbnail_url,archived_media_key,archived_thumbnail_key,format,published_at,metrics_latest)";

    let q = admin
      .from("meta_content_comments")
      .select(COMMENT_SELECT, { count: "exact" })
      .eq("company_id", companyId)
      .order("commented_at", { ascending: false, nullsFirst: false })
      .range(data.offset, data.offset + data.limit - 1);

    if (!data.includeOwn) {
      q = q.or("is_own.is.null,is_own.eq.false");
    }
    if (data.platform && data.platform !== "all") {
      q = q.eq("network", data.platform);
    }
    if (data.postId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.postId);
      q = isUuid
        ? q.or(`post_id.eq.${data.postId},external_post_id.eq.${data.postId}`)
        : q.eq("external_post_id", data.postId);
    }
    if (data.status === "pending") {
      q = q.or("status.is.null,status.eq.pending,status.eq.visible");
    } else if (data.status === "replied") {
      q = q.eq("status", "replied");
    } else if (data.status === "read") {
      q = q.eq("status", "read");
    } else if (data.status === "reported") {
      q = q.eq("status", "reported");
    }
    if (data.search) {
      const safeQ = data.search.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safeQ) {
        q = q.or(`text.ilike.%${safeQ}%,author_name.ilike.%${safeQ}%,author_username.ilike.%${safeQ}%`);
      }
    }

    const [
      { data: rows, count, error },
      { data: socialAccounts },
      { data: metaInstances },
      pendingRes,
      repliedRes,
      readRes,
      reportedRes,
      { data: recentPosts },
    ] = await Promise.all([
      q,
      admin
        .from("meta_social_accounts")
        .select("id,network,instance_id,username,display_name,status")
        .eq("company_id", companyId),
      admin
        .from("whatsapp_instances")
        .select("id,instance_name,provider,status")
        .eq("company_id", companyId)
        .in("provider", ["meta_instagram", "meta_messenger"]),
      admin
        .from("meta_content_comments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .or("is_own.is.null,is_own.eq.false")
        .or("status.is.null,status.eq.pending,status.eq.visible"),
      admin
        .from("meta_content_comments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .or("is_own.is.null,is_own.eq.false")
        .eq("status", "replied"),
      admin
        .from("meta_content_comments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .or("is_own.is.null,is_own.eq.false")
        .eq("status", "read"),
      admin
        .from("meta_content_comments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("status", "reported"),
      admin
        .from("meta_content_posts")
        .select("id,network,format,caption,permalink,media_url,thumbnail_url,archived_media_key,archived_thumbnail_key,published_at,metrics_latest")
        .eq("company_id", companyId)
        .order("published_at", { ascending: false, nullsFirst: false })
        .limit(40),
    ]);

    const hasConnectedAccounts = Boolean((socialAccounts?.length ?? 0) > 0 || (metaInstances?.length ?? 0) > 0);

    if (error) {
      console.error("[listOmnichannelComments] Erro ao consultar comentários:", error.message);
      return {
        comments: [],
        relatedComments: [],
        posts: [],
        total: 0,
        hasMore: false,
        hasConnectedAccounts,
        counts: {
          pending: pendingRes?.count ?? 0,
          replied: repliedRes?.count ?? 0,
          read: readRes?.count ?? 0,
          reported: reportedRes?.count ?? 0,
          all:
            (pendingRes?.count ?? 0) +
            (repliedRes?.count ?? 0) +
            (readRes?.count ?? 0) +
            (reportedRes?.count ?? 0),
        },
        error: "Falha ao carregar comentários.",
      };
    }

    // Reconstrucción de hilos completos: traer padres y respuestas (incluyendo is_own=true)
    const collectedMap = new Map<string, any>();
    for (const r of rows ?? []) {
      if (r?.external_comment_id) collectedMap.set(r.external_comment_id, r);
    }
    const postIdsInRows = Array.from(new Set((rows ?? []).map((r: any) => r.post_id).filter(Boolean)));
    if (postIdsInRows.length > 0) {
      const { data: postSiblings } = await admin
        .from("meta_content_comments")
        .select(COMMENT_SELECT)
        .eq("company_id", companyId)
        .in("post_id", postIdsInRows.slice(0, 30))
        .order("commented_at", { ascending: true, nullsFirst: false })
        .limit(400);
      for (const s of postSiblings ?? []) {
        if (s?.external_comment_id && !collectedMap.has(s.external_comment_id)) {
          collectedMap.set(s.external_comment_id, s);
        }
      }
    }

    const { isR2Configured, createR2DownloadUrl } = await import("@/lib/storage/r2.server");
    const r2Enabled = isR2Configured();

    const instById = new Map<string, any>((metaInstances ?? []).map((i: any) => [i.id, i]));
    const instByNetwork = new Map<string, any>();
    for (const i of metaInstances ?? []) {
      const net = i.provider === "meta_instagram" ? "instagram" : "facebook";
      if (!instByNetwork.has(net) || i.status === "connected") {
        instByNetwork.set(net, i);
      }
    }
    const accountById = new Map<string, any>((socialAccounts ?? []).map((a: any) => [a.id, a]));

    // Consultar estado de automatizaciones recientes para los comentarios visibles
    const externalCommentIds = (rows ?? []).map((r: any) => r.external_comment_id).filter(Boolean);
    const autoByCommentId = new Map<string, { status: string; reason?: string | null; workflowId?: string | null }>();

    if (externalCommentIds.length > 0) {
      const { data: evts } = await admin
        .from("automation_events")
        .select("id,entity_id,payload,created_at")
        .eq("company_id", companyId)
        .eq("event_name", "meta.comment_received.v1")
        .in("entity_id", externalCommentIds)
        .order("created_at", { ascending: false })
        .limit(500);

      const evtIds = (evts ?? []).map((e: any) => e.id).filter(Boolean);
      const execByEventId = new Map<string, any>();
      if (evtIds.length > 0) {
        const { data: execs, error: execErr } = await admin
          .from("automation_executions")
          .select("id,event_id,workflow_id,status,error_summary")
          .eq("company_id", companyId)
          .in("event_id", evtIds);
        if (execErr) {
          console.warn("[omnichannel-content] Erro ao consultar automation_executions:", execErr.message);
        }
        for (const ex of execs ?? []) {
          if (ex.event_id && !execByEventId.has(ex.event_id)) {
            execByEventId.set(ex.event_id, ex);
          }
        }
      }

      for (const ev of evts ?? []) {
        if (!ev.entity_id || autoByCommentId.has(ev.entity_id)) continue;
        const exec = execByEventId.get(ev.id);
        if (exec) {
          autoByCommentId.set(ev.entity_id, {
            status: exec.status || "triggered",
            reason: exec.error_summary || null,
            workflowId: exec.workflow_id || null,
          });
        } else if (ev.payload?.skippedReason) {
          autoByCommentId.set(ev.entity_id, {
            status: "skipped",
            reason: ev.payload.skippedReason,
            workflowId: null,
          });
        }
      }
    }

    const isVideoFormat = (fmt?: string | null, url?: string | null) => {
      const f = String(fmt || "").toLowerCase();
      return f === "video" || f === "reel" || /\.(mp4|mov|webm)(\?|$)/i.test(String(url || ""));
    };

    const resolvePostMedia = (postObj: any): string | null => {
      if (!postObj) return null;
      if (r2Enabled && postObj.archived_media_key) {
        return createR2DownloadUrl(postObj.archived_media_key, 7200);
      }
      return postObj.media_url ?? null;
    };

    const resolveThumb = (postObj: any): string | null => {
      if (!postObj) return null;
      if (r2Enabled && postObj.archived_thumbnail_key) {
        return createR2DownloadUrl(postObj.archived_thumbnail_key, 7200);
      }
      if (r2Enabled && postObj.archived_media_key && !isVideoFormat(postObj.format, postObj.archived_media_key)) {
        return createR2DownloadUrl(postObj.archived_media_key, 7200);
      }
      if (postObj.thumbnail_url) return postObj.thumbnail_url;
      if (postObj.media_url && !isVideoFormat(postObj.format, postObj.media_url)) {
        return postObj.media_url;
      }
      return null;
    };

    const mapRow = (r: any) => {
      const acc = r.social_account_id ? accountById.get(r.social_account_id) : null;
      const inst = (acc?.instance_id ? instById.get(acc.instance_id) : null) || instByNetwork.get(r.network);
      const autoInfo = r.external_comment_id ? autoByCommentId.get(r.external_comment_id) : undefined;
      const mappedStatus =
        r.status === "replied"
          ? "replied"
          : r.status === "read"
            ? "read"
            : r.status === "reported"
              ? "reported"
              : r.status === "hidden"
                ? "hidden"
                : "pending";
      return {
        id: r.id,
        post_id: r.post_id ?? null,
        social_account_id: r.social_account_id ?? acc?.id ?? null,
        instance_name: inst?.instance_name ?? null,
        platform: r.network as SocialPlatform,
        external_comment_id: r.external_comment_id,
        external_post_id: r.external_post_id,
        parent_external_id: r.parent_external_id ?? null,
        author_id: r.author_id ?? null,
        author_name: r.author_name || (r.author_username ? `@${r.author_username}` : "Usuario"),
        author_username: r.author_username || "",
        text: r.text || "",
        like_count: Number(r.like_count) || 0,
        reply_count: Number(r.reply_count) || 0,
        is_own: Boolean(r.is_own),
        is_hidden: Boolean(r.is_hidden),
        replyMode: (r.raw?.reply_mode as "public" | "dm" | undefined) ?? "public",
        reportMeta: r.raw?.report ?? null,
        intent: (r.text || "").toLowerCase().match(/precio|preço|valor|plan|plano|comprar|cuanto|quanto|pix|binance|pago|info|informaci[oó]n|disponible|contrat/i)
          ? "commercial"
          : "general",
        status: mappedStatus as ContentComment["status"],
        commented_at: r.commented_at || r.created_at || new Date().toISOString(),
        replied_at: r.status === "replied" ? (r.updated_at || null) : null,
        postCaption: r.meta_content_posts?.caption ?? null,
        permalink: r.meta_content_posts?.permalink ?? null,
        postMediaUrl: resolvePostMedia(r.meta_content_posts),
        postThumbnailUrl: resolveThumb(r.meta_content_posts),
        postFormat: r.meta_content_posts?.format ?? null,
        postPublishedAt: r.meta_content_posts?.published_at ?? null,
        postMetrics:
          r.meta_content_posts?.metrics_latest && typeof r.meta_content_posts.metrics_latest === "object"
            ? r.meta_content_posts.metrics_latest
            : null,
        automationStatus: autoInfo?.status ?? null,
        automationReason: autoInfo?.reason ?? null,
        automationWorkflowId: autoInfo?.workflowId ?? null,
      };
    };

    const comments = (rows ?? []).map(mapRow);
    const primaryExtIds = new Set(comments.map((c: any) => c.external_comment_id));
    const relatedComments = Array.from(collectedMap.values())
      .filter((r: any) => !primaryExtIds.has(r.external_comment_id))
      .map(mapRow);

    const posts = (recentPosts ?? []).map((p: any) => ({
      id: p.id as string,
      network: p.network as SocialPlatform,
      format: (p.format as string) || "post",
      caption: (p.caption as string) || "",
      permalink: (p.permalink as string) || null,
      thumbnailUrl: resolveThumb(p),
      mediaUrl: resolvePostMedia(p),
      publishedAt: (p.published_at as string) || null,
      metrics: p.metrics_latest && typeof p.metrics_latest === "object" ? p.metrics_latest : null,
    }));

    const pendingCount = pendingRes?.count ?? 0;
    const repliedCount = repliedRes?.count ?? 0;
    const readCount = readRes?.count ?? 0;
    const reportedCount = reportedRes?.count ?? 0;

    return {
      comments,
      relatedComments,
      posts,
      total: count ?? comments.length,
      hasMore: data.offset + comments.length < (count ?? comments.length),
      hasConnectedAccounts,
      counts: {
        pending: pendingCount,
        replied: repliedCount,
        read: readCount,
        reported: reportedCount,
        all: pendingCount + repliedCount + readCount + reportedCount,
      },
      error: null,
    };
  });

export type CommentQuickTemplate = {
  id: string;
  label: string;
  shortcut?: string;
  favorito?: boolean;
  mode: "fixed" | "random";
  variants: string[];
};

const DEFAULT_COMMENT_TEMPLATES: CommentQuickTemplate[] = [
  {
    id: "default-dm",
    label: "Pasar a DM / WhatsApp",
    shortcut: "dm",
    favorito: true,
    mode: "random",
    variants: [
      "¡Hola! Escríbenos directo por DM y te ayudamos en minutos.",
      "¡Con gusto te atendemos! Mándanos un mensaje privado para pasarte toda la info.",
      "¡Hola! Te escribimos por privado para resolver tus dudas ahora mismo.",
    ],
  },
  {
    id: "default-prices",
    label: "Planes y precios",
    shortcut: "precios",
    favorito: true,
    mode: "random",
    variants: [
      "¡Hola! Con gusto te enviamos nuestros planes disponibles por mensaje privado.",
      "¡Gracias por preguntar! Te pasamos los detalles y valores por DM.",
    ],
  },
  {
    id: "default-support",
    label: "Soporte prioritario",
    shortcut: "soporte",
    favorito: true,
    mode: "fixed",
    variants: [
      "Lamentamos el inconveniente. Escríbenos por mensaje privado con tu cuenta o correo para revisarlo con prioridad.",
    ],
  },
];

export const listCommentTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ templates: CommentQuickTemplate[] }> => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .from("quick_reply")
      .select("id, titulo, texto, ordem, atalho, favorito")
      .eq("company_id", companyId)
      .eq("categoria", "__comment_templates__")
      .order("ordem", { ascending: true });

    if (error || !data || data.length === 0) {
      return { templates: DEFAULT_COMMENT_TEMPLATES };
    }

    const parsed: CommentQuickTemplate[] = [];
    for (const row of data) {
      const cleanAtalho = String(row.atalho || "")
        .replace(/^cmt_\d+_[a-z0-9]+$/i, "")
        .trim();
      try {
        const obj = JSON.parse(String(row.texto || "{}"));
        const variants = Array.isArray(obj?.variants)
          ? obj.variants.map((v: any) => String(v || "").trim()).filter(Boolean)
          : [];
        if (!variants.length && typeof row.texto === "string" && row.texto.trim()) {
          variants.push(row.texto.trim());
        }
        parsed.push({
          id: String(row.id),
          label: String(row.titulo || "Plantilla").trim(),
          shortcut: String(obj?.shortcut || cleanAtalho || "").trim() || undefined,
          favorito: typeof obj?.favorito === "boolean" ? obj.favorito : Boolean(row.favorito),
          mode: obj?.mode === "fixed" ? "fixed" : "random",
          variants,
        });
      } catch {
        if (row.texto) {
          parsed.push({
            id: String(row.id),
            label: String(row.titulo || "Plantilla").trim(),
            shortcut: cleanAtalho || undefined,
            favorito: Boolean(row.favorito),
            mode: "fixed",
            variants: [String(row.texto).trim()],
          });
        }
      }
    }
    if (parsed.length && !parsed.some((p) => p.favorito)) {
      for (let i = 0; i < Math.min(3, parsed.length); i++) parsed[i]!.favorito = true;
    }
    return { templates: parsed.length ? parsed : DEFAULT_COMMENT_TEMPLATES };
  });

export const saveCommentTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { templates: CommentQuickTemplate[] }) => ({
    templates: Array.isArray(d?.templates)
      ? d.templates
          .map((t, i) => ({
            id: String(t?.id || `tpl_${i}`).trim().slice(0, 64),
            label: String(t?.label || "").trim().slice(0, 60),
            shortcut: String(t?.shortcut || "")
              .toLowerCase()
              .replace(/[^a-z0-9_-]/g, "")
              .slice(0, 24),
            favorito: Boolean(t?.favorito),
            mode: t?.mode === "fixed" ? ("fixed" as const) : ("random" as const),
            variants: Array.isArray(t?.variants)
              ? t.variants.map((v) => String(v || "").trim().slice(0, 2000)).filter(Boolean).slice(0, 15)
              : [],
          }))
          .filter((t) => t.label && t.variants.length > 0)
          .slice(0, 20)
      : [],
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    await admin
      .from("quick_reply")
      .delete()
      .eq("company_id", companyId)
      .eq("categoria", "__comment_templates__");

    if (data.templates.length > 0) {
      const ts = Date.now().toString(36).slice(-4);
      const rowsToInsert = data.templates.map((t, idx) => ({
        company_id: companyId,
        user_id: context.userId,
        atalho: `cmt_${idx + 1}_${ts}`,
        titulo: t.label,
        categoria: "__comment_templates__",
        tipo: "texto",
        texto: JSON.stringify({
          mode: t.mode,
          variants: t.variants,
          shortcut: t.shortcut || undefined,
          favorito: Boolean(t.favorito),
        }),
        ordem: idx,
        favorito: Boolean(t.favorito),
      }));
      const { error } = await admin.from("quick_reply").insert(rowsToInsert);
      if (error) {
        console.error("[saveCommentTemplates] Erro ao salvar modelos:", error.message);
        throw new Error("Falha ao salvar modelos de resposta.");
      }
    }

    return { ok: true };
  });

/**
 * 4.1b Genera una sugerencia real de respuesta con IA para un comentario (pública o DM privado).
 */
export const suggestCommentReplyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    commentText: string;
    authorName?: string;
    platform?: string;
    postCaption?: string | null;
    mode?: "public" | "dm";
  }) => {
    const commentText = String(d?.commentText ?? "").trim().slice(0, 2000);
    if (!commentText) throw new Error("El comentario no tiene texto para analizar.");
    return {
      commentText,
      authorName: String(d?.authorName ?? "").trim().slice(0, 120),
      platform: String(d?.platform ?? "instagram").trim().slice(0, 32),
      postCaption: d?.postCaption ? String(d.postCaption).trim().slice(0, 500) : "",
      mode: d?.mode === "dm" ? ("dm" as const) : ("public" as const),
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanUseAi(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    const { data: comp } = await admin
      .from("company")
      .select("nome")
      .eq("id", companyId)
      .maybeSingle();
    const companyName = comp?.nome || "nuestro equipo";

    const modeHint = data.mode === "dm"
      ? "Redacta un mensaje privado directo (DM) amable, claro y orientado a ayudar o cerrar la venta."
      : "Redacta una respuesta pública breve para el comentario en la publicación (máximo 2-3 frases) invitando si corresponde a continuar por DM o WhatsApp.";

    try {
      const { lovableAiChat } = await import("@/lib/lovable-ai.server");
      const suggestion = await lovableAiChat(
        [
          {
            role: "system",
            content:
              `Eres el asistente comercial de "${companyName}". Responde en el mismo idioma del comentario (español por defecto si es ambiguo). ` +
              `${modeHint} No inventes precios ni enlaces si no aparecen en el contexto. Devuelve únicamente el texto listo para enviar, sin comillas.`,
          },
          {
            role: "user",
            content:
              `Red: ${data.platform}\n` +
              `Usuario: ${data.authorName || "Cliente"}\n` +
              (data.postCaption ? `Publicación: ${data.postCaption}\n` : "") +
              `Comentario: ${data.commentText}`,
          },
        ],
        { temperature: 0.5, maxTokens: 220, telemetry: { companyId, feature: "omnichannel_content_ai", priority: 2 } },
      );

      if (suggestion && suggestion.trim()) {
        return { ok: true, suggestion: suggestion.trim(), source: "ai" as const };
      }
    } catch (err: any) {
      console.warn("[suggestCommentReplyFn] Fallback por error de IA:", err?.message);
    }

    const namePart = data.authorName ? ` ${data.authorName.replace(/^@/, "")}` : "";
    const fallback = data.mode === "dm"
      ? `¡Hola${namePart}! Gracias por escribirnos desde ${data.platform}. Con gusto te comparto toda la información por aquí, ¿qué necesitas consultar específicamente?`
      : `¡Hola${namePart}! Con mucho gusto te ayudamos, te escribimos por mensaje directo o puedes escribirnos a nuestro WhatsApp de atención.`;
    return { ok: true, suggestion: fallback, source: "fallback" as const };
  });

/**
 * 4.2 Atribuição Comercial: Registra evento com evidência explícita (UTM, lead form, referral)
 */
export const recordContentAttributionEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      contentPostId?: string;
      campaignId?: string;
      eventType: "lead_created" | "deal_won" | "meeting_booked" | "messaging_referral" | "comment_intent";
      crmCardId?: string;
      sourceUrl?: string;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      utmContent?: string;
      providerEventId?: string;
      evidenceType: "utm" | "lead_form" | "messaging_referral" | "manual_verified";
      confidence?: number;
      dedupKey?: string;
      occurredAt?: string;
    }) => {
      const sCap = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) || undefined : undefined);
      const httpsUrl = (v: unknown) => {
        const u = sCap(v, 2048);
        return u && /^https:\/\//i.test(u) ? u : undefined;
      };
      const allowedEvents = new Set(["lead_created", "deal_won", "meeting_booked", "messaging_referral", "comment_intent"]);
      const allowedEvidence = new Set(["utm", "lead_form", "messaging_referral", "manual_verified"]);
      return {
        contentPostId: sCap(d?.contentPostId, 64),
        campaignId: sCap(d?.campaignId, 64),
        eventType: (allowedEvents.has(String(d?.eventType)) ? d.eventType : "lead_created") as
          | "lead_created"
          | "deal_won"
          | "meeting_booked"
          | "messaging_referral"
          | "comment_intent",
        crmCardId: sCap(d?.crmCardId, 64),
        sourceUrl: httpsUrl(d?.sourceUrl),
        utmSource: sCap(d?.utmSource, 200),
        utmMedium: sCap(d?.utmMedium, 200),
        utmCampaign: sCap(d?.utmCampaign, 200),
        utmContent: sCap(d?.utmContent, 200),
        providerEventId: sCap(d?.providerEventId, 200),
        evidenceType: (allowedEvidence.has(String(d?.evidenceType)) ? d.evidenceType : "manual_verified") as
          | "utm"
          | "lead_form"
          | "messaging_referral"
          | "manual_verified",
        confidence: typeof d?.confidence === "number" && Number.isFinite(d.confidence) ? Math.max(0, Math.min(1, d.confidence)) : undefined,
        dedupKey: sCap(d?.dedupKey, 200),
        occurredAt: sCap(d?.occurredAt, 64),
      };
    },
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    if (data.crmCardId) {
      const { data: cardOwn } = await admin
        .from("crm_cards")
        .select("id")
        .eq("id", data.crmCardId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!cardOwn) throw new Error("Card CRM não pertence a esta empresa.");
    }
    if (data.contentPostId) {
      const { data: postOwn } = await admin
        .from("content_posts")
        .select("id")
        .eq("id", data.contentPostId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!postOwn) throw new Error("Publicação não pertence a esta empresa.");
    }
    if (data.campaignId) {
      const { data: campOwn } = await admin
        .from("campaign")
        .select("id")
        .eq("id", data.campaignId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!campOwn) throw new Error("Campanha não pertence a esta empresa.");
    }

    const dedupKey = data.dedupKey || `${data.eventType}-${data.contentPostId || "none"}-${data.crmCardId || "none"}-${data.occurredAt || Date.now()}`;

    const { error } = await admin.from("content_attribution_events").insert({
      company_id: companyId,
      content_post_id: data.contentPostId || null,
      campaign_id: data.campaignId || null,
      event_type: data.eventType,
      crm_card_id: data.crmCardId || null,
      source_url: data.sourceUrl || null,
      utm_source: data.utmSource || null,
      utm_medium: data.utmMedium || null,
      utm_campaign: data.utmCampaign || null,
      utm_content: data.utmContent || null,
      provider_event_id: data.providerEventId || null,
      evidence_type: data.evidenceType,
      confidence: typeof data.confidence === "number" ? Math.max(0, Math.min(1, data.confidence)) : 1.0,
      dedup_key: dedupKey,
      occurred_at: new Date().toISOString(),
    });

    if (error && !error.message?.includes("duplicate key")) {
      console.error("[recordContentAttributionEvent] Erro:", error.message);
      throw new Error("Erro ao registrar atribuição.");
    }

    return { ok: true, dedupKey };
  });

/**
 * 4.3 Resumo Comercial: Agregação de leads e vendas atribuídas a publicações
 */
export const getContentAttributionSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { contentPostId?: string }) => ({
    contentPostId: d?.contentPostId || undefined,
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    let q = admin
      .from("content_attribution_events")
      .select("id,event_type,evidence_type,confidence,occurred_at,crm_card_id,crm_cards(company_id,nome,valor,stage_id)")
      .eq("company_id", companyId)
      .order("occurred_at", { ascending: false })
      .limit(100);

    if (data.contentPostId) {
      q = q.eq("content_post_id", data.contentPostId);
    }

    const { data: rawEvents, error } = await q;
    if (error) {
      return { events: [], summary: { totalLeads: 0, totalWonDeals: 0, totalAttributedValue: 0 } };
    }
    const events = (rawEvents ?? []).map((evt: any) => ({
      ...evt,
      crm_cards: evt.crm_cards && evt.crm_cards.company_id === companyId ? evt.crm_cards : null,
    }));

    let totalLeads = 0;
    let totalWonDeals = 0;
    let totalAttributedValue = 0;

    for (const evt of events ?? []) {
      if (evt.event_type === "lead_created" || evt.event_type === "messaging_referral") {
        totalLeads++;
      } else if (evt.event_type === "deal_won") {
        totalWonDeals++;
        const val = Number(evt.crm_cards?.valor) || 0;
        totalAttributedValue += val;
      }
    }

    return {
      events: events ?? [],
      summary: {
        totalLeads,
        totalWonDeals,
        totalAttributedValue,
        hasEvidence: (events ?? []).length > 0,
      },
    };
  });

/**
 * 5. Prepara o upload direto de um ativo de mídia em R2 com registro no banco (estado 'prepared')
 */
export const prepareContentAssetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      width?: number;
      height?: number;
      durationSeconds?: number;
      storageAccountId?: string | null;
    }) => d,
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { prepareContentAsset } = await import("./content/assets.server");
    return prepareContentAsset({
      companyId,
      originalName: data.originalName,
      mimeType: data.mimeType,
      sizeBytes: data.sizeBytes,
      width: data.width,
      height: data.height,
      durationSeconds: data.durationSeconds,
      storageAccountId: data.storageAccountId,
    });
  });

/**
 * 6. Confirma a conclusão do upload direto no R2 e valida o objeto via HEAD (estado 'ready')
 */
export const completeContentAssetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { assetId: string; sha256?: string | null }) => ({
    assetId: typeof d?.assetId === "string" ? d.assetId.trim().slice(0, 64) : "",
    sha256: typeof d?.sha256 === "string" ? d.sha256.trim().slice(0, 128) || null : null,
  }))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyId(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);
    if (!data.assetId) throw new Error("ID do ativo inválido.");
    const { completeContentAsset } = await import("./content/assets.server");
    return completeContentAsset({
      companyId,
      assetId: data.assetId,
      sha256: data.sha256,
    });
  });
