import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached as resolveCompanyId } from "./company-cache";

type Canal = "instagram" | "messenger";

/** Lista os canais Meta (Instagram Direct / Messenger) da empresa. */
export const listMetaChannels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { data } = await (supabase as any)
      .from("whatsapp_instances")
      .select("instance_name,display_name,status,provider,phone_number_id,updated_at")
      .eq("company_id", companyId)
      .like("provider", "meta%")
      .order("updated_at", { ascending: false });

    return {
      channels: (data ?? []).map((r: any) => ({
        instanceName: r.instance_name as string,
        displayName: (r.display_name as string) || null,
        canal: (r.provider === "meta_instagram" ? "instagram" : "messenger") as Canal,
        pageId: (r.phone_number_id as string) || null,
        status: (r.status as string) || "pending_token",
      })),
    };
  });

/** Conecta (ou atualiza) um canal Meta usando o Page Access Token. */
export const connectMetaChannel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { canal?: string; pageToken?: string; displayName?: string | null; pageId?: string | null }) => {
    const pageToken = String(d?.pageToken ?? "")
      .normalize("NFKC")
      .trim()
      .replace(/^Bearer\s+/i, "")
      .replace(/^["']|["']$/g, "")
      .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "");
    const canal = (d?.canal === "instagram" ? "instagram" : "messenger") as Canal;
    return {
      canal,
      pageToken,
      pageId: d?.pageId?.toString().trim() || null,
      displayName: d?.displayName?.toString().trim() || null,
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);

    if (data.pageToken.length < 20) {
      return { ok: false as const, error: "Token de acesso inválido ou incompleto." };
    }
    if (data.canal === "messenger" && /^(IGAA|IGQV|IGQW)/.test(data.pageToken)) {
      return { ok: false as const, error: "Este é um token do Instagram. Selecione Instagram Direct para conectá-lo." };
    }

    const { metaFetchPage } = await import("./meta.server");
    let page: Awaited<ReturnType<typeof metaFetchPage>>;
    try {
      page = await metaFetchPage(data.pageToken, data.pageId);
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : "Não foi possível validar o token na Meta.",
      };
    }
    if (!page.id) throw new Error("Não foi possível validar o token na Meta.");

    const provider = data.canal === "instagram" ? "meta_instagram" : "meta_messenger";
    const channelId = data.canal === "instagram" ? (page.instagramId || (/^(IGAA|IGQV|IGQW)/.test(data.pageToken) ? page.id : null)) : page.id;
    if (!channelId) return { ok: false as const, error: "Este token não expõe uma conta Instagram profissional vinculada. Conecte pelo login oficial da Meta ou informe uma Página com Instagram vinculado." };
    const instanceName = `${provider}_${channelId}`;
    const displayName = data.displayName || (data.canal === "instagram" ? page.instagramName || "Instagram Direct" : page.name || "Messenger");

    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const { data: globalExisting } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id, company_id, webhook_token")
      .eq("instance_name", instanceName)
      .maybeSingle();
    if (globalExisting && globalExisting.company_id !== companyId) {
      return { ok: false as const, error: "Este canal Meta já está conectado a outra empresa." };
    }
    const existing = globalExisting?.company_id === companyId ? globalExisting : null;

    const payload: any = {
      company_id: companyId,
      user_id: userId,
      instance_name: instanceName,
      display_name: displayName,
      provider,
      provider_type: "oficial_meta",
      phone_number_id: channelId,
      instance_token: page.token || data.pageToken,
      status: "connected",
      webhook_token: existing?.webhook_token || crypto.randomUUID(),
      last_state_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (existing?.id) {
      const { error } = await (sbAdminTok as any)
        .from("whatsapp_instances")
        .update(payload)
        .eq("id", existing.id)
        .eq("company_id", companyId);
      if (error) {
        console.error("[connectMetaChannel] update error:", error.message);
        throw new Error("Não foi possível atualizar o canal Meta.");
      }
    } else {
      const { error } = await (sbAdminTok as any).from("whatsapp_instances").insert(payload);
      if (error) {
        console.error("[connectMetaChannel] insert error:", error.message);
        throw new Error("Não foi possível salvar o canal Meta.");
      }
    }

    const { metaSubscribePage } = await import("./meta.server");
    // Com token de Página, o Instagram vinculado recebe DMs pela assinatura da própria Página
    // (campo "messages"); só tokens do Instagram Login usam /me/subscribed_apps.
    const subscribeToken = page.token || data.pageToken;
    const subscribeId = String((page as any).id || channelId);
    const sub = await metaSubscribePage(subscribeToken, subscribeId);

    return {
      ok: true as const,
      instanceName,
      pageId: channelId,
      displayName,
      canal: data.canal,
      subscribed: sub.ok,
      subscribeError: sub.error,
    };
  });

/** Lista as Páginas do Facebook disponíveis em um token. */
export const listMetaPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { pageToken?: string }) => ({
    pageToken: String(d?.pageToken ?? "")
      .normalize("NFKC")
      .trim()
      .replace(/^Bearer\s+/i, "")
      .replace(/^["']|["']$/g, "")
      .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, ""),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    if (data.pageToken.length < 20) return { pages: [] as { id: string; name: string | null }[] };
    const { metaListPages } = await import("./meta.server");
    return { pages: await metaListPages(data.pageToken) };
  });

/** Remove um canal Meta. */
export const disconnectMetaChannel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceName?: string }) => {
    const instanceName = String(d?.instanceName ?? "").trim();
    if (!instanceName) throw new Error("Canal inválido.");
    return { instanceName };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin: sbAdminDisc } = await import("@/integrations/supabase/client.server");
    const { data: existingInst } = await (sbAdminDisc as any)
      .from("whatsapp_instances")
      .select("id, phone_number_id, instance_token, provider")
      .eq("company_id", companyId)
      .eq("instance_name", data.instanceName)
      .like("provider", "meta%")
      .maybeSingle();

    // 1. Buscar cuentas sociales vinculadas ANTES de borrar whatsapp_instances (FK ON DELETE SET NULL)
    let linkedAccounts: Array<{ id: string; page_id: string | null }> = [];
    if (existingInst?.id) {
      const { data: accRows } = await (sbAdminDisc as any)
        .from("meta_social_accounts")
        .select("id, page_id")
        .eq("company_id", companyId)
        .eq("instance_id", existingInst.id);
      linkedAccounts = Array.isArray(accRows) ? accRows : [];
    }

    // 2. Desuscribir webhook en Graph API (best-effort) respetando tipo de token y canales hermanos
    if (existingInst?.instance_token) {
      try {
        const tok = String(existingInst.instance_token).trim();
        const isIgDirectToken = /^(IGAA|IGQV|IGQW)/.test(tok);
        if (isIgDirectToken) {
          await fetch("https://graph.instagram.com/v25.0/me/subscribed_apps", {
            method: "DELETE",
            headers: { Authorization: `Bearer ${tok}` },
            signal: AbortSignal.timeout(8_000),
          });
        } else {
          const targetPageId =
            existingInst.provider === "meta_messenger"
              ? String(existingInst.phone_number_id || "")
              : String(linkedAccounts[0]?.page_id || "");
          if (targetPageId) {
            // Solo desuscribir la Página si no queda otro canal (Messenger/Instagram) activo en esa misma Página
            const { data: siblingAccounts } = await (sbAdminDisc as any)
              .from("meta_social_accounts")
              .select("id")
              .eq("company_id", companyId)
              .eq("page_id", targetPageId)
              .eq("status", "active")
              .neq("instance_id", existingInst.id)
              .limit(1);
            if (!siblingAccounts || siblingAccounts.length === 0) {
              await fetch(
                `https://graph.facebook.com/v25.0/${encodeURIComponent(targetPageId)}/subscribed_apps`,
                {
                  method: "DELETE",
                  headers: { Authorization: `Bearer ${tok}` },
                  signal: AbortSignal.timeout(8_000),
                },
              );
            }
          }
        }
      } catch (e) {
        console.warn("[disconnectMetaChannel] unsubscribe webhook warning:", e);
      }
    }

    // 3. Revocar y limpiar meta_social_accounts + social_account_credentials ANTES del DELETE (evita ON DELETE SET NULL)
    if (linkedAccounts.length > 0) {
      const accountIds = linkedAccounts.map((a) => a.id);
      try {
        await (sbAdminDisc as any)
          .from("social_account_credentials")
          .delete()
          .eq("company_id", companyId)
          .in("account_id", accountIds);
        await (sbAdminDisc as any)
          .from("meta_social_accounts")
          .update({ status: "disconnected", credentials: {}, updated_at: new Date().toISOString() })
          .eq("company_id", companyId)
          .in("id", accountIds);
      } catch (cleanErr) {
        console.warn("[disconnectMetaChannel] social accounts cleanup warning:", cleanErr);
      }
    }

    // 4. Eliminar la instancia de whatsapp_instances
    const { error } = await (sbAdminDisc as any)
      .from("whatsapp_instances")
      .delete()
      .eq("company_id", companyId)
      .eq("instance_name", data.instanceName)
      .like("provider", "meta%");
    if (error) {
      console.error("[disconnectMetaChannel] delete error:", error.message);
      throw new Error("No se pudo desconectar el canal de Meta.");
    }
    return { ok: true };
  });

/** Reprocessa nome/foto dos contatos Meta já existentes (backfill). */
export const backfillMetaProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { metaFetchProfile } = await import("./meta.server");

    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const { data: insts } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("instance_token,provider")
      .eq("company_id", companyId)
      .like("provider", "meta%");
    const channels = (insts ?? [])
      .filter((i: any) => Boolean(i.instance_token))
      .map((i: any) => ({
        token: i.instance_token as string,
        channel: (i.provider === "meta_instagram" ? "instagram" : "messenger") as "instagram" | "messenger",
      }));
    if (!channels.length) return { updated: 0, total: 0 };

    const { data: cards } = await (supabase as any)
      .from("crm_cards")
      .select("numero,nome,foto_url,canal_chat,canal_entrada")
      .eq("company_id", companyId)
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .limit(500);

    const isGeneric = (n: string) =>
      !n || n.startsWith("Instagram ") || n.startsWith("Messenger ") || n.startsWith("Contato ") || /^[0-9]+$/.test(n) || n.toLowerCase().includes("instagram") || n.toLowerCase().includes("messenger");

    let updated = 0;
    const alvos = (cards ?? []).filter((c: any) => isGeneric(c.nome ?? "") || !c.foto_url);
    for (const c of alvos) {
      const preferredChannel = c.canal_chat === "instagram" || c.canal_entrada === "instagram" ? "instagram" : (c.canal_chat === "messenger" || c.canal_entrada === "messenger" ? "messenger" : undefined);
      const sortedChannels = [...channels].sort((a, b) => {
        if (preferredChannel && a.channel === preferredChannel) return -1;
        if (preferredChannel && b.channel === preferredChannel) return 1;
        return 0;
      });

      for (const ch of sortedChannels) {
        const p = await metaFetchProfile(ch.token, c.numero, ch.channel).catch(() => null);
        if (!p?.name && !p?.picture) continue;
        const patch: any = {};
        if (p.name && isGeneric(c.nome ?? "")) patch.nome = p.name;
        if (p.picture && !c.foto_url) patch.foto_url = p.picture;
        if (Object.keys(patch).length) {
          await (supabase as any)
            .from("crm_cards")
            .update(patch)
            .eq("company_id", companyId)
            .eq("numero", c.numero);
          if (patch.nome) {
            await (supabase as any)
              .from("mensagens")
              .update({ contato_nome: patch.nome })
              .eq("company_id", companyId)
              .eq("numero", c.numero);
          }
          updated++;
        }
        break;
      }
    }
    return { updated, total: alvos.length };
  });
