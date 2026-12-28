import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { z } from "zod";

export const registerSale = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    contato_nome: z.string().trim().min(1, "Nome do contato é obrigatório").max(200),
    contato_numero: z.string().trim().min(8, "Número do contato inválido").max(32),
    descricao: z.string().max(2000).optional(),
    valor_cents: z.number().finite().int().positive("O valor deve ser positivo").max(100_000_000_000),
    vendido_em: z.string().trim().min(1).max(64),
    owner_id: z.string().uuid("ID do vendedor inválido").optional(),
    canal: z.string().trim().max(64).optional(),
    metodo_pagamento: z.string().trim().max(64).optional(),
    custo_lead_cents: z.number().finite().int().nonnegative().max(100_000_000_000).optional(),
    item_tipo: z.enum(["produto", "servico"]).optional(),
    item_id: z.string().uuid().optional(),
    item_nome: z.string().trim().max(200).optional(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "crm.view", "Sem permissão para registrar vendas.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let ownerId = context.userId;
    if (data.owner_id && data.owner_id !== context.userId) {
      const { getUserEffectivePermissions } = await import("./permissions.server");
      const perms = await getUserEffectivePermissions(context.supabase, companyId, context.userId);
      const isPrivileged = perms.isSuperAdmin || perms.role === "owner" || perms.role === "admin";
      if (!isPrivileged) {
        throw new Error("Apenas administradores podem atribuir vendas a outro usuário.");
      }
      const { data: targetMember } = await (supabaseAdmin as any)
        .from("company_user")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("user_id", data.owner_id)
        .eq("ativo", true)
        .maybeSingle();
      if (!targetMember) {
        throw new Error("Vendedor informado não pertence a esta empresa.");
      }
      ownerId = data.owner_id;
    }

    // 1. Ensure contact exists as a CRM card
    const cleanNum = data.contato_numero.replace(/\D/g, "");
    
    const { data: existing } = await context.supabase
      .from("crm_cards")
      .select("id, stage_id, pipeline_id")
      .eq("company_id", companyId)
      .eq("numero", cleanNum)
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();

    let cardId = existing?.id;
    let stageId = existing?.stage_id;
    let pipelineId = existing?.pipeline_id;

    if (!existing) {
      // Create contact if doesn't exist
      const { data: firstStage } = await supabaseAdmin
        .from("crm_stage")
        .select("id, nome, pipeline_id")
        .eq("company_id", companyId)
        .order("ordem", { ascending: true })
        .limit(1)
        .maybeSingle();

      const { data: newCard, error: cardError } = await supabaseAdmin
        .from("crm_cards")
        .insert({
          company_id: companyId,
          user_id: ownerId,
          numero: cleanNum,
          nome: data.contato_nome,
          status: firstStage?.nome ?? "Contatos",
          stage_id: firstStage?.id ?? null,
          pipeline_id: firstStage?.pipeline_id ?? null,
          ultima_em: new Date().toISOString(),
          canal_chat: data.canal || "manual"
        })
        .select("id, stage_id, pipeline_id")
        .single();

      if (cardError) throw new Error("Erro ao criar contato: " + cardError.message);
      cardId = newCard.id;
      stageId = newCard.stage_id;
      pipelineId = newCard.pipeline_id;
    }

    // 2. Register sale
    const { data: novaVenda, error: saleError } = await context.supabase
      .from("crm_venda")
      .insert({
        company_id: companyId,
        card_id: cardId,
        owner_id: ownerId,
        contato_numero: cleanNum,
        contato_nome: data.contato_nome,
        descricao: data.descricao || null,
        valor_cents: data.valor_cents,
        vendido_em: data.vendido_em,
        stage_id: stageId,
        pipeline_id: pipelineId,
        canal: data.canal || "manual",
        metodo_pagamento: data.metodo_pagamento || "Pix",
        custo_lead_cents: data.custo_lead_cents || 0,
        created_by: context.userId,
        item_tipo: data.item_tipo,
        item_id: data.item_id,
        item_nome: data.item_nome,
      })
      .select("id")
      .single();

    if (saleError) throw new Error("Erro ao registrar venda: " + saleError.message);

    // 2d. Dispara evento Purchase en Meta Conversions API (CAPI) si está activo
    if (cardId) {
      try {
        const { getMetaCapiConfig, sendMetaConversionForLead } = await import("@/lib/meta-capi.server");
        const capiCfg = await getMetaCapiConfig(companyId);
        if (capiCfg.ativo && capiCfg.auto_send_on_sale) {
          void sendMetaConversionForLead({
            companyId,
            cardId,
            eventName: "Purchase",
            value: Number((data.valor_cents / 100).toFixed(2)),
            dedupKey: novaVenda?.id ? `sale_${novaVenda.id}` : `sale_${cardId}_${data.vendido_em}`,
          }).catch((e) => console.warn("[meta-capi.sale] Error:", e?.message));
        }
      } catch (e) {
        console.warn("[meta-capi.sale] Best-effort error:", e);
      }
    }

    // Marca o contato como cliente após a venda
    if (cardId) {
      await context.supabase
        .from("crm_cards")
        .update({ tipo_contato: "cliente" })
        .eq("id", cardId)
        .eq("company_id", companyId);
    }

    return { ok: true };
  });

export const getGoals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    yearMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { data: goals, error } = await context.supabase
      .from("crm_goals" as any)
      .select("*")
      .eq("company_id", companyId)
      .eq("year_month", data.yearMonth);

    if (error) throw error;
    return (goals || []) as any[];
  });

export const saveGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    userId: z.string().uuid().nullable(), // null = general goal
    yearMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    valueCents: z.number().finite().int().nonnegative().max(100_000_000_000),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    
    // Check if user is admin/owner
    const { data: membership } = await context.supabase
      .from("company_user")
      .select("role")
      .eq("company_id", companyId)
      .eq("user_id", context.userId)
      .single();
    
    const isAdmin = membership?.role === "admin" || membership?.role === "owner";
    
    // If setting someone else's goal or general goal, must be admin
    if (!isAdmin && (data.userId === null || data.userId !== context.userId)) {
      throw new Error("Apenas administradores podem definir metas gerais ou para outros usuários.");
    }

    const { error } = await context.supabase
      .from("crm_goals" as any)
      .upsert({
        company_id: companyId,
        user_id: data.userId,
        year_month: data.yearMonth,
        value_cents: data.valueCents,
      }, { onConflict: "company_id, user_id, year_month" });

    if (error) throw error;
    return { ok: true };
  });

export const getCompanyMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    if (!companyId) return [] as Array<{ user_id: string; role: string | null; nome: string | null; email: string | null; avatar_url: string | null }>;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: cu } = await supabaseAdmin
      .from("company_user")
      .select("user_id, role, ativo")
      .eq("company_id", companyId)
      .eq("ativo", true);

    const ids = (cu ?? []).map((r: any) => r.user_id);
    if (!ids.length) return [];

    const { data: profs } = await supabaseAdmin
      .from("profiles")
      .select("user_id, nome, email, avatar_url")
      .in("user_id", ids);

    const pmap = new Map((profs ?? []).map((p: any) => [p.user_id, p]));
    return (cu ?? []).map((r: any) => {
      const p: any = pmap.get(r.user_id) ?? {};
      return {
        user_id: r.user_id,
        role: r.role ?? null,
        nome: p.nome ?? (p.email ? String(p.email).split("@")[0] : null),
        email: p.email ?? null,
        avatar_url: p.avatar_url ?? null,
      };
    });
  });

export const updateSale = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    contato_nome: z.string().trim().min(1).max(200).optional(),
    descricao: z.string().max(2000).nullable().optional(),
    valor_cents: z.number().finite().int().positive().max(100_000_000_000).optional(),
    vendido_em: z.string().trim().min(1).max(64).optional(),
    owner_id: z.string().uuid().nullable().optional(),
    metodo_pagamento: z.string().trim().max(64).nullable().optional(),
    canal: z.string().trim().max(64).nullable().optional(),
    item_tipo: z.enum(["produto", "servico"]).nullable().optional(),
    item_id: z.string().uuid().nullable().optional(),
    item_nome: z.string().trim().max(200).nullable().optional(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { getUserEffectivePermissions } = await import("./permissions.server");
    const perms = await getUserEffectivePermissions(context.supabase, companyId, context.userId);
    const isPrivileged = perms.isSuperAdmin || perms.role === "owner" || perms.role === "admin";

    const { data: existingSale } = await context.supabase
      .from("crm_venda")
      .select("id, owner_id, created_by")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!existingSale) throw new Error("Venda não encontrada.");

    const isMine = existingSale.owner_id === context.userId || existingSale.created_by === context.userId;
    if (!isPrivileged && !isMine) {
      throw new Error("Sem permissão para editar vendas de outro usuário.");
    }

    const { id, ...patch } = data;
    if (patch.owner_id !== undefined && patch.owner_id !== existingSale.owner_id) {
      if (!isPrivileged) {
        throw new Error("Apenas administradores podem reatribuir o vendedor da venda.");
      }
      if (patch.owner_id !== null) {
        const { data: targetMember } = await (context.supabase as any)
          .from("company_user")
          .select("user_id")
          .eq("company_id", companyId)
          .eq("user_id", patch.owner_id)
          .eq("ativo", true)
          .maybeSingle();
        if (!targetMember) {
          throw new Error("Vendedor informado não pertence a esta empresa.");
        }
      }
    }

    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as any;
    const { error } = await context.supabase
      .from("crm_venda")
      .update(clean)
      .eq("id", id)
      .eq("company_id", companyId);
    if (error) throw new Error("Erro ao atualizar venda: " + error.message);
    return { ok: true };
  });

export const deleteSale = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { getUserEffectivePermissions } = await import("./permissions.server");
    const perms = await getUserEffectivePermissions(context.supabase, companyId, context.userId);
    const isPrivileged = perms.isSuperAdmin || perms.role === "owner" || perms.role === "admin";

    if (!isPrivileged) {
      const { data: existingSale } = await context.supabase
        .from("crm_venda")
        .select("id, owner_id, created_by")
        .eq("id", data.id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!existingSale) throw new Error("Venda não encontrada.");
      const isMine = existingSale.owner_id === context.userId || existingSale.created_by === context.userId;
      if (!isMine) {
        throw new Error("Sem permissão para excluir vendas de outro usuário.");
      }
    }

    const { error } = await context.supabase
      .from("crm_venda")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) throw new Error("Erro ao excluir venda: " + error.message);
    return { ok: true };
  });
