import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { DEFAULT_FIELDS, DEFAULT_THEME, slugifyForm, type LeadFormRow } from "./lead-forms-types";

const SAFE_PUBLIC =
  "id, slug, nome, ativo, theme, campos, pos_envio, redirect_url, mensagem_sucesso";

// Sufixo de slug com RNG criptografico (Math.random e previsivel e 4 chars
// colidem facil em slug publico). 8 chars [a-z0-9] sem sesgo de modulo.
function randomSlugSuffix(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < 8) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b >= limit) continue;
      out += alphabet[b % alphabet.length];
      if (out.length === 8) break;
    }
  }
  return out;
}

export const listLeadForms = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { data } = await (context.supabase as any)
      .from("lead_form")
      .select("*")
      .eq("company_id", cid)
      .order("created_at", { ascending: false })
      .limit(500);
    return (data ?? []) as LeadFormRow[];
  });

export const saveLeadForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: Partial<LeadFormRow> & { id?: string }) => d)
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "crm.edit_stages");
    const nome = (typeof data.nome === "string" ? data.nome : "").trim().slice(0, 200);
    if (!nome) throw new Error("Dê um nome ao formulário.");
    const rawRedirect = typeof data.redirect_url === "string" && data.redirect_url.trim() ? data.redirect_url.trim().slice(0, 2048) : null;
    if (rawRedirect && !/^https?:\/\/[^\s]+$/i.test(rawRedirect)) {
      throw new Error("A URL de redirecionamento deve começar com https:// ou http://.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let slug = slugifyForm(typeof data.slug === "string" && data.slug ? data.slug : nome);

    // garante slug único globalmente (RLS do usuário oculta slugs de outras empresas)
    for (let i = 0; i < 20; i++) {
      const { data: clash } = await (supabaseAdmin as any)
        .from("lead_form")
        .select("id, company_id")
        .eq("slug", slug)
        .maybeSingle();
      if (!clash || (clash.id === data.id && clash.company_id === cid)) break;
      slug = `${slugifyForm(typeof data.slug === "string" && data.slug ? data.slug : nome)}-${randomSlugSuffix()}`;
    }

    let safePipelineId: string | null = data.pipeline_id ?? null;
    if (safePipelineId) {
      const { data: pRow } = await (context.supabase as any)
        .from("crm_pipeline")
        .select("id")
        .eq("id", safePipelineId)
        .eq("company_id", cid)
        .maybeSingle();
      if (!pRow) safePipelineId = null;
    }

    let safeStageId: string | null = data.stage_id ?? null;
    if (safeStageId) {
      const { data: sRow } = await (context.supabase as any)
        .from("crm_stage")
        .select("id")
        .eq("id", safeStageId)
        .eq("company_id", cid)
        .maybeSingle();
      if (!sRow) safeStageId = null;
    }

    let safeOwnerId: string | null = data.owner_mode === "fixo" ? data.owner_id ?? null : null;
    if (safeOwnerId) {
      const { data: oRow } = await (context.supabase as any)
        .from("company_user")
        .select("user_id")
        .eq("company_id", cid)
        .eq("user_id", safeOwnerId)
        .eq("ativo", true)
        .maybeSingle();
      if (!oRow) safeOwnerId = null;
    }

    let safeQueueId: string | null = typeof data.distribution_queue_id === "string" && data.distribution_queue_id.trim() ? data.distribution_queue_id.trim().slice(0, 64) : null;
    if (safeQueueId) {
      const { data: qRow } = await (context.supabase as any)
        .from("crm_distribution_queues")
        .select("id")
        .eq("id", safeQueueId)
        .eq("company_id", cid)
        .maybeSingle();
      if (!qRow) safeQueueId = null;
    }
    const safeTheme = data.theme && typeof data.theme === "object" && !Array.isArray(data.theme) && JSON.stringify(data.theme).length <= 32768 ? data.theme : DEFAULT_THEME;
    const safeCampos = Array.isArray(data.campos) && data.campos.length <= 50 && JSON.stringify(data.campos).length <= 65536 ? data.campos : DEFAULT_FIELDS;
    const payload: any = {
      company_id: cid,
      slug,
      nome,
      ativo: data.ativo !== false,
      pipeline_id: safePipelineId,
      stage_id: safeStageId,
      owner_mode: data.owner_mode === "fixo" ? "fixo" : "fila",
      owner_id: safeOwnerId,
      distribution_queue_id: safeQueueId,
      tags: Array.isArray(data.tags) ? Array.from(new Set(data.tags.filter((t: any) => typeof t === "string" && t.trim()).map((t: string) => t.trim().slice(0, 80)))).slice(0, 50) : [],
      valor_padrao: Number.isFinite(Number(data.valor_padrao)) && data.valor_padrao != null ? Math.min(1e11, Math.max(0, Number(data.valor_padrao))) : null,
      pos_envio: data.pos_envio === "redirect" ? "redirect" : "mensagem",
      redirect_url: rawRedirect,
      mensagem_sucesso: typeof data.mensagem_sucesso === "string" && data.mensagem_sucesso.trim() ? data.mensagem_sucesso.trim().slice(0, 1000) : "Recebemos seus dados!",
      wa_auto_enviar: data.wa_auto_enviar === true,
      wa_mensagem: typeof data.wa_mensagem === "string" && data.wa_mensagem.trim() ? data.wa_mensagem.trim().slice(0, 2000) : null,
      theme: safeTheme,
      campos: safeCampos,
    };

    if (data.id) {
      const { error } = await (context.supabase as any)
        .from("lead_form")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", cid);
      if (error) throw new Error(error.message);
      return { ok: true, id: data.id, slug };
    }
    const { data: row, error } = await (context.supabase as any)
      .from("lead_form")
      .insert(payload)
      .select("id, slug")
      .maybeSingle();
    if (error || !row) throw new Error(error?.message ?? "Falha ao salvar.");
    return { ok: true, id: row.id as string, slug: row.slug as string };
  });

export const deleteLeadForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "crm.edit_stages");
    const { error } = await (context.supabase as any)
      .from("lead_form")
      .delete()
      .eq("id", data.id)
      .eq("company_id", cid);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const duplicateLeadForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "crm.edit_stages");
    const { data: src } = await (context.supabase as any)
      .from("lead_form")
      .select("*")
      .eq("id", data.id)
      .eq("company_id", cid)
      .maybeSingle();
    if (!src) throw new Error("Formulário não encontrado.");
    const copy = { ...src };
    delete copy.id;
    delete copy.created_at;
    delete copy.updated_at;
    copy.nome = `${src.nome} (cópia)`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let nextSlug = `${src.slug}-${randomSlugSuffix()}`;
    for (let i = 0; i < 10; i++) {
      const { data: clash } = await (supabaseAdmin as any)
        .from("lead_form")
        .select("id")
        .eq("slug", nextSlug)
        .maybeSingle();
      if (!clash) break;
      nextSlug = `${src.slug}-${randomSlugSuffix()}`;
    }
    copy.slug = nextSlug;
    copy.views = 0;
    copy.submits = 0;
    const { error } = await (context.supabase as any).from("lead_form").insert(copy);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listLeadFormSubmissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { formId: string }) => ({ formId: typeof d?.formId === "string" ? d.formId.trim().slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { data: rows } = await (context.supabase as any)
      .from("lead_form_submission")
      .select("id, dados, tracking, crm_card_id, created_at")
      .eq("company_id", cid)
      .eq("form_id", data.formId)
      .order("created_at", { ascending: false })
      .limit(50);
    return rows ?? [];
  });

/** Opções de destino (funis, etapas e equipe) para o construtor. */
export const leadFormOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const [pipes, stages, team] = await Promise.all([
      (context.supabase as any).from("crm_pipeline").select("id, nome, tipo, ordem").eq("company_id", cid).order("ordem").limit(500),
      (context.supabase as any).from("crm_stage").select("id, nome, pipeline_id, ordem").eq("company_id", cid).order("ordem").limit(500),
      (context.supabase as any).from("company_user").select("user_id, ativo, profiles(nome)").eq("company_id", cid).eq("ativo", true).limit(500),
    ]);
    return {
      pipelines: pipes.data ?? [],
      stages: stages.data ?? [],
      team: (team.data ?? []).map((u: any) => ({
        user_id: u.user_id,
        ativo: u.ativo,
        nome: u.profiles?.nome ?? u.user_id,
      })),
    };
  });

/** Leitura pública (sem login) do formulário por slug — só campos seguros. */
export const getPublicLeadForm = createServerFn({ method: "GET" })
  .inputValidator((d: { slug: string }) => ({ slug: typeof d?.slug === "string" ? d.slug.trim().slice(0, 128) : "" }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await (supabaseAdmin as any)
      .from("lead_form")
      .select(SAFE_PUBLIC)
      .eq("slug", data.slug)
      .eq("ativo", true)
      .maybeSingle();
    if (!row) return null;
    return row as {
      id: string;
      slug: string;
      nome: string;
      ativo: boolean;
      theme: any;
      campos: any[];
      pos_envio: string;
      redirect_url: string | null;
      mensagem_sucesso: string;
    };
  });
