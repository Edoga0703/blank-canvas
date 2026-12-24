// src/lib/telegram-mtproto.functions.ts
// Server Functions para el flujo QR MTProto y Gestión de Canales de Telegram en Capiversa CRM

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import QRCode from "qrcode";
import type {
  TelegramChannelInfo,
  TelegramConnectedAccount,
  TelegramQrSessionStatus,
} from "./telegram/contracts";

/**
 * 1. Inicia sesión QR MTProto y genera el Data URL para visualización en cliente
 */
export const startTelegramQrSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);

    const { requireCapacidade } = await import("./plugin-gate.server");
    await requireCapacidade(supabase, companyId, "telegram");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Crear un registro pendiente en telegram_connections
    let connectionId = crypto.randomUUID();
    const { data: existingPending } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id")
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPending?.id) {
      connectionId = existingPending.id;
    } else {
      const { data: created, error: createErr } = await (supabaseAdmin as any)
        .from("telegram_connections")
        .insert({
          id: connectionId,
          company_id: companyId,
          transport: "mtproto_account",
          status: "pending",
          rights: { stage: "qr_handshake" },
        })
        .select("id")
        .maybeSingle();

      if (created?.id) connectionId = created.id;
      else if (createErr) {
        console.warn("[startTelegramQrSession] Error insertando telegram_connections:", createErr);
      }
    }

    const { startQrAuth } = await import("./telegram/mtproto-client.server");
    const result = await startQrAuth(companyId, connectionId);

    // Generar imagen QR en base64
    let qrDataUrl = "";
    try {
      qrDataUrl = await QRCode.toDataURL(result.qrLink, {
        margin: 2,
        width: 280,
        color: {
          dark: "#0f172a",
          light: "#ffffff",
        },
      });
    } catch (qrErr) {
      console.warn("[startTelegramQrSession] Fallo generando QR DataURL:", qrErr);
    }

    return {
      sessionId: result.sessionId,
      connectionId,
      qrLink: result.qrLink,
      qrDataUrl,
      expiresAt: result.expiresAt,
      isSimulation: result.isSimulation,
    };
  });

/**
 * 2. Consulta estado de la sesión QR e indexa la cuenta al autorizar
 */
export const checkTelegramQrStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { sessionId: string; connectionId: string }) => ({
    sessionId: String(d?.sessionId ?? "").trim().slice(0, 128),
    connectionId: String(d?.connectionId ?? "").trim().slice(0, 64),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: ownedConn } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id")
      .eq("id", data.connectionId)
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .maybeSingle();
    if (!ownedConn) {
      throw new Error("Conexão Telegram MTProto não autorizada ou não pertence a esta empresa.");
    }

    const { checkQrAuthStatus } = await import("./telegram/mtproto-client.server");
    const result = await checkQrAuthStatus(companyId, data.sessionId);

    const isSimulatedId = result.actorId === "874521369" || result.actorId === "123456789";
    if (result.status === "authorized" && result.actorId && !isSimulatedId) {
      // Actualizar conexión en base de datos únicamente con datos reales del gateway
      try {
        await (supabaseAdmin as any)
          .from("telegram_connections")
          .update({
            telegram_actor_id: String(result.actorId),
            username: result.username ?? null,
            display_name: result.displayName ?? "Conta Telegram MTProto",
            status: "active",
            rights: {
              can_post: true,
              authorized_at: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
          })
          .eq("id", data.connectionId)
          .eq("company_id", companyId);
      } catch (dbErr) {
        console.warn("[checkTelegramQrStatus] Error actualizando telegram_connections:", dbErr);
      }
    }

    return result;
  });

/**
 * 3. Envío seguro de contraseña 2FA (Verificación en dos pasos)
 */
export const submitTelegram2faPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { sessionId: string; connectionId: string; password: string }) => ({
      sessionId: String(d?.sessionId ?? "").trim().slice(0, 128),
      connectionId: String(d?.connectionId ?? "").trim().slice(0, 64),
      password: String(d?.password ?? "").slice(0, 256),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: ownedConn } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id")
      .eq("id", data.connectionId)
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .maybeSingle();
    if (!ownedConn) {
      throw new Error("Conexão Telegram MTProto não autorizada ou não pertence a esta empresa.");
    }

    const { submit2FaPassword } = await import("./telegram/mtproto-client.server");
    const result = await submit2FaPassword(companyId, data.sessionId, data.password);

    if (result.status === "authorized") {
      await (supabaseAdmin as any)
        .from("telegram_connections")
        .update({
          status: "active",
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.connectionId)
        .eq("company_id", companyId);
    }

    return result;
  });

/**
 * 4. Lista los canales administrables por la cuenta MTProto conectada
 */
export const listTelegramAdminChannels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { connectionId: string }) => ({
    connectionId: String(d?.connectionId ?? "").trim().slice(0, 64),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // SEC-050: validar posse estrita da conexão na empresa antes de chamar gateway (anti-IDOR)
    const { data: ownedConn } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id, status")
      .eq("id", data.connectionId)
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .maybeSingle();
    if (!ownedConn || ownedConn.status !== "active") {
      throw new Error("Conexão Telegram MTProto não autorizada ou não pertence a esta empresa.");
    }

    // Obtener canales de Telegram a través del MTProto client
    const { fetchAdminChannels } = await import("./telegram/mtproto-client.server");
    const channels = await fetchAdminChannels(companyId, data.connectionId);

    // Cruzar con los canales ya guardados en la base de datos
    let savedMap = new Map<string, { id: string; social_account_id: string | null }>();
    try {
      const { data: dbChannels } = await (supabaseAdmin as any)
        .from("telegram_channels")
        .select("id, telegram_channel_id, social_account_id")
        .eq("company_id", companyId);

      if (dbChannels) {
        for (const row of dbChannels) {
          savedMap.set(row.telegram_channel_id, {
            id: row.id,
            social_account_id: row.social_account_id,
          });
        }
      }
    } catch {
      /* tabla aún no aplicada en staging */
    }

    const annotatedChannels: TelegramChannelInfo[] = channels.map((c) => {
      const saved = savedMap.get(c.telegramChannelId);
      return {
        ...c,
        isLinked: Boolean(saved),
        socialAccountId: saved?.social_account_id ?? null,
      };
    });

    return { channels: annotatedChannels };
  });

/**
 * 5. Vincula los canales seleccionados a telegram_channels y meta_social_accounts
 */
export const linkTelegramChannels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      connectionId: string;
      channels: Array<{
        telegramChannelId: string;
        title: string;
        username: string | null;
        visibility: "public" | "private";
        discussionChatId?: string | null;
        memberCount: number;
      }>;
    }) => ({
      connectionId: String(d?.connectionId ?? "").trim().slice(0, 64),
      channels: (Array.isArray(d?.channels) ? d.channels.slice(0, 100) : []).map((ch: any) => ({
        telegramChannelId: String(ch?.telegramChannelId ?? "").trim().slice(0, 64),
        title: String(ch?.title ?? "").trim().slice(0, 255),
        username: ch?.username ? String(ch.username).trim().slice(0, 64) : null,
        visibility: ch?.visibility === "private" ? ("private" as const) : ("public" as const),
        discussionChatId: ch?.discussionChatId ? String(ch.discussionChatId).trim().slice(0, 64) : null,
        memberCount: Number.isFinite(ch?.memberCount)
          ? Math.max(0, Math.min(1_000_000_000, Math.floor(ch.memberCount)))
          : 0,
      })),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 0. Validação estrita de posse da conexão na empresa (P1.7)
    const { data: connRecord } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id, status")
      .eq("id", data.connectionId)
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .maybeSingle();

    if (!connRecord || connRecord.status !== "active") {
      throw new Error("Conexão Telegram MTProto não autorizada ou não pertence a esta empresa.");
    }

    // Validação server-side dos direitos de administração dos canais via gateway
    const { fetchAdminChannels } = await import("./telegram/mtproto-client.server");
    const adminChannels = await fetchAdminChannels(companyId, data.connectionId);
    const validChannelIds = new Set(adminChannels.map((c) => String(c.telegramChannelId)));

    const authorizedChannels = data.channels.filter((ch) => validChannelIds.has(String(ch.telegramChannelId)));
    if (authorizedChannels.length === 0 && data.channels.length > 0) {
      throw new Error("A conta MTProto conectada não possui permissão de administrador nos canais selecionados.");
    }

    let linkedCount = 0;

    for (const ch of authorizedChannels) {
      try {
        const realCh = adminChannels.find((c) => String(c.telegramChannelId) === String(ch.telegramChannelId));
        if (!realCh) continue;

        // 1. Upsert en meta_social_accounts com direitos reais verificados no gateway (P1-5)
        const { data: socialAccount, error: socErr } = await (supabaseAdmin as any)
          .from("meta_social_accounts")
          .upsert(
            {
              company_id: companyId,
              network: "telegram",
              provider: "telegram",
              external_id: realCh.telegramChannelId,
              page_id: realCh.telegramChannelId,
              username: realCh.username,
              display_name: realCh.title,
              status: "active",
              capabilities: {
                can_post: Boolean(realCh.canPost),
                can_edit: Boolean(realCh.canEdit),
                can_delete: Boolean(realCh.canDelete),
                is_channel: true,
                visibility: realCh.visibility,
                member_count: realCh.memberCount,
              },
            },
            { onConflict: "company_id,network,external_id" },
          )
          .select("id")
          .maybeSingle();

        if (socErr) {
          console.warn(`[linkTelegramChannels] Falha ao upsert meta_social_accounts para ${realCh.telegramChannelId}:`, socErr);
          continue;
        }

        const socialAccountId = socialAccount?.id ?? null;

        // 2. Upsert en telegram_channels
        const { data: telChannel, error: chErr } = await (supabaseAdmin as any)
          .from("telegram_channels")
          .upsert(
            {
              company_id: companyId,
              telegram_channel_id: realCh.telegramChannelId,
              social_account_id: socialAccountId,
              username: realCh.username,
              title: realCh.title,
              visibility: realCh.visibility,
              discussion_chat_id: realCh.discussionChatId ?? null,
              member_count: realCh.memberCount,
              member_count_observed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "company_id,telegram_channel_id" },
          )
          .select("id")
          .maybeSingle();

        if (chErr) {
          console.warn(`[linkTelegramChannels] Falha ao upsert telegram_channels para ${realCh.telegramChannelId}:`, chErr);
          continue;
        }

        // 3. Upsert en telegram_channel_routes
        if (telChannel?.id) {
          const { error: routeErr } = await (supabaseAdmin as any).from("telegram_channel_routes").upsert(
            {
              company_id: companyId,
              channel_id: telChannel.id,
              connection_id: data.connectionId,
              can_post: Boolean(realCh.canPost),
              can_edit: Boolean(realCh.canEdit),
              can_delete: Boolean(realCh.canDelete),
              can_manage_discussion: Boolean(realCh.canManageDiscussion ?? realCh.discussionChatId),
              preferred: true,
              rights_checked_at: new Date().toISOString(),
            },
            { onConflict: "channel_id,connection_id" },
          );
          if (routeErr) {
            console.warn(`[linkTelegramChannels] Falha ao upsert rota para ${realCh.telegramChannelId}:`, routeErr);
            continue;
          }
        }

        linkedCount++;
      } catch (err) {
        console.warn(`[linkTelegramChannels] Error vinculando canal ${ch.telegramChannelId}:`, err);
      }
    }

    return { success: true, linkedCount };
  });

/**
 * 6. Lista las cuentas MTProto conectadas de la empresa
 */
export const listConnectedTelegramAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    try {
      const { data: rows } = await (supabaseAdmin as any)
        .from("telegram_connections")
        .select("id, company_id, transport, telegram_actor_id, display_name, username, status, created_at")
        .eq("company_id", companyId)
        .eq("transport", "mtproto_account")
        .order("created_at", { ascending: false });

      if (!rows) return { accounts: [] };

      // Contar canales vinculados
      const { data: routes } = await (supabaseAdmin as any)
        .from("telegram_channel_routes")
        .select("connection_id")
        .eq("company_id", companyId);

      const routeCounts = new Map<string, number>();
      if (routes) {
        for (const r of routes) {
          routeCounts.set(r.connection_id, (routeCounts.get(r.connection_id) || 0) + 1);
        }
      }

      const accounts: TelegramConnectedAccount[] = rows.map((r: any) => ({
        id: r.id,
        companyId: r.company_id,
        transport: r.transport,
        telegramActorId: r.telegram_actor_id,
        displayName: r.display_name,
        username: r.username,
        status: r.status,
        createdAt: r.created_at,
        channelCount: routeCounts.get(r.id) || 0,
      }));

      return { accounts };
    } catch {
      return { accounts: [] };
    }
  });

/**
 * 7. Desconecta una cuenta QR MTProto y limpia sus rutas
 */
export const disconnectTelegramQrAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { connectionId: string }) => ({
    connectionId: String(d?.connectionId ?? "").trim().slice(0, 64),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // SEC-050: validar posse antes de derrubar sessão no gateway MTProto (anti-IDOR)
    const { data: ownedConn } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .select("id")
      .eq("id", data.connectionId)
      .eq("company_id", companyId)
      .eq("transport", "mtproto_account")
      .maybeSingle();
    if (!ownedConn) {
      throw new Error("Conexão Telegram MTProto não encontrada ou não pertence a esta empresa.");
    }

    const { logoutGatewaySession } = await import("./telegram/mtproto-client.server");
    const gwOk = await logoutGatewaySession(companyId, data.connectionId);
    if (!gwOk) {
      console.warn(`[disconnectTelegramQrAccount] Aviso: Gateway retornou falso ao desconectar ${data.connectionId}`);
    }

    const { error: updErr } = await (supabaseAdmin as any)
      .from("telegram_connections")
      .update({
        status: "disconnected",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.connectionId)
      .eq("company_id", companyId);

    if (updErr) {
      throw new Error(`Erro ao atualizar status da conexão no banco: ${updErr.message}`);
    }

    // Eliminar rotas de canais associadas
    const { error: delErr } = await (supabaseAdmin as any)
      .from("telegram_channel_routes")
      .delete()
      .eq("connection_id", data.connectionId)
      .eq("company_id", companyId);

    if (delErr) {
      console.warn("[disconnectTelegramQrAccount] Aviso ao deletar rotas:", delErr.message);
    }

    // Marcar como desconectadas as contas sociais de Telegram que ficaram sem rotas ativas
    try {
      const { data: remainingRoutes } = await (supabaseAdmin as any)
        .from("telegram_channel_routes")
        .select("channel_id")
        .eq("company_id", companyId);
      const remainingChannelIds = new Set((remainingRoutes ?? []).map((r: any) => String(r.channel_id)));

      const { data: telChannels } = await (supabaseAdmin as any)
        .from("telegram_channels")
        .select("id, social_account_id")
        .eq("company_id", companyId);

      const orphanSocialIds = (telChannels ?? [])
        .filter((ch: any) => ch.social_account_id && !remainingChannelIds.has(String(ch.id)))
        .map((ch: any) => ch.social_account_id);

      if (orphanSocialIds.length > 0) {
        await (supabaseAdmin as any)
          .from("meta_social_accounts")
          .update({ status: "disconnected", updated_at: new Date().toISOString() })
          .eq("company_id", companyId)
          .eq("network", "telegram")
          .in("id", orphanSocialIds);
      }
    } catch (syncErr) {
      console.warn("[disconnectTelegramQrAccount] Aviso ao atualizar meta_social_accounts:", syncErr);
    }

    return { success: true };
  });

/**
 * 8. Sincroniza o histórico de publicações de um canal do Telegram (Backfill duradouro)
 */
export const syncTelegramChannelHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { socialAccountId: string; full?: boolean }) => ({
    socialAccountId: String(d?.socialAccountId ?? "").trim().slice(0, 64),
    full: d?.full === true,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conteudo.publish");
    await assertCompanyCanWrite(companyId);

    const { syncTelegramChannelContent } = await import("./telegram-content-sync.server");
    return await syncTelegramChannelContent(companyId, data.socialAccountId, { full: data.full });
  });

