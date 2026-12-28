import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}

import { normalizePhone, phoneVariants } from "./br-phone";
function onlyDigits(v: string) { return String(v || "").replace(/\D/g, ""); }
function normalizeBr(v: string) {
  return normalizePhone(v);
}

export const listCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { data, error } = await supabase
      .from("campaign")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

function isValidCampaignNumber(raw: string): string {
  const s = String(raw || "").trim();
  if (!s || s.includes("@g.us") || s.includes("@broadcast") || s.includes("@newsletter")) return "";
  const norm = normalizeBr(s);
  if (!/^[1-9]\d{7,14}$/.test(norm)) return "";
  return norm;
}

function addPhoneVariantsToSet(target: Set<string>, raw: string | null | undefined) {
  const value = String(raw || "").trim();
  if (!value) return;
  target.add(value);
  const norm = normalizeBr(value);
  if (norm) target.add(norm);
  for (const v of phoneVariants(value)) {
    if (v) target.add(v);
  }
}

export const getCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { data: c } = await supabase.from("campaign").select("*").eq("id", data.id).eq("company_id", companyId).maybeSingle();
    if (!c) throw new Error("Campaña no encontrada.");
    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const targets = await fetchAllPagedRows<any>((from, to, withCount) =>
      supabase
        .from("campaign_target")
        .select("*", withCount ? { count: "exact" } : undefined)
        .eq("campaign_id", data.id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    return { campaign: c, targets };
  });

export const listAvailableTags = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const data = await fetchAllPagedRows<{ tags: string[] | null }>((from, to, withCount) =>
      supabase
        .from("crm_cards")
        .select("tags", withCount ? { count: "exact" } : undefined)
        .eq("company_id", companyId)
        // E2 (Edith): contactos internos/de agenda no entran a campañas;
        // mismo criterio que kanban/contatos/analizadores.
        .or("tipo_contato.is.null,tipo_contato.neq.interno")
        .order("id", { ascending: true })
        .range(from, to),
    );
    const set = new Set<string>();
    for (const row of data) {
      for (const t of row.tags ?? []) if (t) set.add(t);
    }
    return Array.from(set).sort();
  });

function maskPhone(num: string): string {
  const digits = String(num || "").replace(/\D/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export const previewAudience = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { tags: string[]; pularAtivosDias?: number }) => ({
    tags: Array.isArray(d?.tags) ? Array.from(new Set(d.tags.map((t) => String(t).trim().slice(0, 80)).filter(Boolean))).slice(0, 50) : [],
    pularAtivosDias: Number.isFinite(Number(d?.pularAtivosDias)) ? Math.min(365, Math.max(0, Math.floor(Number(d.pularAtivosDias)))) : undefined,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { fetchAllPagedRows } = await import("./ai-admin.server");

    const [rows, opt, blk, pau, ownInsts] = await Promise.all([
      fetchAllPagedRows<{ numero: string; nome: string | null; tags: string[] | null; canal_chat: string | null; ultima_em: string | null }>((from, to, withCount) => {
        let q = supabase
          .from("crm_cards")
          .select("numero, nome, tags, canal_chat, ultima_em", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .is("archived_at", null)
          .not("numero", "like", "%@g.us%")
          .or("tipo_contato.is.null,tipo_contato.neq.interno");
        if (data.tags && data.tags.length) q = q.overlaps("tags", data.tags);
        return q.order("id", { ascending: true }).range(from, to);
      }),
      fetchAllPagedRows<{ numero: string }>((from, to, withCount) =>
        supabase
          .from("campaign_optout")
          .select("numero", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPagedRows<{ numero: string }>((from, to, withCount) =>
        supabase
          .from("campaign_blocklist")
          .select("numero", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPagedRows<{ numero: string }>((from, to, withCount) =>
        supabase
          .from("contact_pause")
          .select("numero", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .eq("pausado", true)
          .order("numero", { ascending: true })
          .range(from, to),
      ),
      supabase
        .from("whatsapp_instances")
        .select("numero")
        .eq("company_id", companyId)
        .not("numero", "is", null),
    ]);

    const bloq = new Set<string>();
    for (const x of opt) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of blk) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of pau) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of (ownInsts?.data ?? []) as any[]) addPhoneVariantsToSet(bloq, x.numero);

    const pularAtivosDias = data.pularAtivosDias ?? 0;
    const cutoffMs = pularAtivosDias > 0 ? Date.now() - pularAtivosDias * 86_400_000 : 0;

    const map = new Map<string, { numero: string; masked: string; nome: string | null }>();
    let totalPorTag = 0;
    let excluidosBloqueados = 0;
    let excluidosAtivosRecentes = 0;
    const seenRaw = new Set<string>();

    for (const r of rows as any[]) {
      // Excluir contactos omnicanal que NO son WhatsApp (Telegram, Instagram, Messenger)
      if (r.canal_chat && String(r.canal_chat).toLowerCase() !== "whatsapp") continue;
      const num = isValidCampaignNumber(r.numero);
      if (!num || seenRaw.has(num)) continue;
      seenRaw.add(num);
      const variants = Array.from(new Set([String(r.numero || ""), num, ...phoneVariants(r.numero)].filter(Boolean)));
      totalPorTag++;
      if (variants.some((v) => bloq.has(v))) {
        excluidosBloqueados++;
        continue;
      }
      if (cutoffMs > 0 && r.ultima_em) {
        const lastMs = new Date(r.ultima_em).getTime();
        if (!Number.isNaN(lastMs) && lastMs >= cutoffMs) {
          excluidosAtivosRecentes++;
          continue;
        }
      }
      map.set(num, { numero: num, masked: maskPhone(num), nome: r.nome ?? r.contato_nome ?? null });
    }
    return {
      total: map.size,
      totalPorTag,
      pulados: excluidosBloqueados + excluidosAtivosRecentes,
      excluidosBloqueados,
      excluidosAtivosRecentes,
      ativos: excluidosAtivosRecentes,
      sample: Array.from(map.values()).slice(0, 10),
    };
  });

export const searchCampaignContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q?: string; limit?: number }) => ({
    q: String(d?.q || "").trim().slice(0, 80),
    limit: Math.min(Math.max(Number(d?.limit) || 20, 1), 50),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const fetchLimit = Math.min(data.limit * 3, 100);
    let q = supabase
      .from("crm_cards")
      .select("id, numero, nome, tags, canal_chat, tipo_contato")
      .eq("company_id", companyId)
      .is("archived_at", null)
      .not("numero", "like", "%@g.us%")
      .or("tipo_contato.is.null,tipo_contato.neq.interno")
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .limit(fetchLimit);
    if (data.q) {
      const safe = data.q.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safe) q = q.or(`nome.ilike.%${safe}%,numero.ilike.%${safe}%`);
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    const seen = new Set<string>();
    const out: Array<{ id: string; numero: string; masked: string; nome: string | null; tags: string[] }> = [];
    for (const r of (rows ?? []) as any[]) {
      if (r.canal_chat && String(r.canal_chat).toLowerCase() !== "whatsapp") continue;
      if (String(r.tipo_contato || "").toLowerCase() === "interno") continue;
      const num = isValidCampaignNumber(r.numero);
      if (!num || seen.has(num)) continue;
      seen.add(num);
      out.push({
        id: r.id,
        numero: num,
        masked: maskPhone(num),
        nome: r.nome ?? null,
        tags: Array.isArray(r.tags) ? r.tags : [],
      });
      if (out.length >= data.limit) break;
    }
    return out;
  });

export const listCampaignConnections = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { data } = await supabase
      .from("whatsapp_instances")
      .select("id,instance_name,display_name,numero,provider,provider_type,status,paused")
      .eq("company_id", companyId)
      .in("provider", ["dapi", "dapi_official", "oficial_meta"])
      .order("updated_at", { ascending: false });
    return data ?? [];
  });

export const listCampaignTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { data } = await supabase
      .from("message_template")
      .select("id,atalho,texto")
      .eq("company_id", companyId)
      .order("atalho", { ascending: true }).limit(500);
    return data ?? [];
  });

type CampaignInput = {
  id?: string;
  nome: string;
  descricao?: string | null;
  mensagem: string;
  agendado_para?: string | null;
  filtro_tags?: string[];
  intervalo_min_seg?: number;
  intervalo_max_seg?: number;
  pausa_apos_envios?: number;
  pausa_duracao_min?: number;
  janela_dias?: number[];
  janela_hora_ini?: string;
  janela_hora_fim?: string;
  timezone?: string;
  limite_diario?: number;
  aquecimento_ativo?: boolean;
  aquecimento_dia_inicio?: string | null;
  simular_digitacao?: boolean;
  pular_ativos_dias?: number;
  midia_url_v2?: string | null;
  midia_tipo?: string | null;
  midia_nome?: string | null;
  origem_destinatarios?: "crm" | "csv";
  custom_targets?: { numero: string; nome?: string | null }[];
  whatsapp_instance_id?: string | null;
  hsm_template_id?: string | null;
  hsm_variables?: Record<string, string> | null;
  velocidade_msg_seg?: number;
};

export const saveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: CampaignInput) => {
    const n = (v?: number) => (v === undefined || !Number.isFinite(v) ? undefined : Math.floor(v));
    const s = (v: unknown, max: number) => (v === undefined || v === null ? v : String(v).slice(0, max)) as any;
    const hora = (v?: string) => (v === undefined ? undefined : (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : undefined));
    const midia = s(d.midia_url_v2, 2048);
    let cleanHsmVars: Record<string, string> | undefined = undefined;
    if (d.hsm_variables !== undefined) {
      cleanHsmVars = {};
      if (d.hsm_variables && typeof d.hsm_variables === "object") {
        for (const [k, v] of Object.entries(d.hsm_variables).slice(0, 50)) {
          const cleanK = String(k).trim().slice(0, 32);
          if (cleanK) cleanHsmVars[cleanK] = String(v ?? "").trim().slice(0, 500);
        }
      }
    }
    return {
      ...d,
      id: d.id ? String(d.id).slice(0, 64) : d.id,
      nome: String(d.nome || "").trim().slice(0, 200),
      descricao: s(d.descricao, 1000),
      mensagem: String(d.mensagem || "").slice(0, 4096),
      agendado_para: s(d.agendado_para, 64),
      filtro_tags: d.filtro_tags === undefined ? undefined : (Array.isArray(d.filtro_tags) ? Array.from(new Set(d.filtro_tags.map((t) => String(t).trim().slice(0, 80)).filter(Boolean))).slice(0, 50) : []),
      janela_dias: d.janela_dias === undefined ? undefined : (Array.isArray(d.janela_dias) ? Array.from(new Set(d.janela_dias.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))).slice(0, 7) : []),
      janela_hora_ini: hora(d.janela_hora_ini),
      janela_hora_fim: hora(d.janela_hora_fim),
      timezone: s(d.timezone, 64),
      aquecimento_ativo: d.aquecimento_ativo === undefined ? undefined : d.aquecimento_ativo === true,
      aquecimento_dia_inicio: s(d.aquecimento_dia_inicio, 64),
      simular_digitacao: d.simular_digitacao === undefined ? undefined : d.simular_digitacao === true,
      midia_url_v2: midia && !String(midia).startsWith("https://") ? null : midia,
      midia_tipo: s(d.midia_tipo, 64),
      midia_nome: s(d.midia_nome, 255),
      origem_destinatarios: d.origem_destinatarios === undefined ? undefined : (d.origem_destinatarios === "csv" ? "csv" : "crm"),
      custom_targets: d.custom_targets === undefined ? undefined : (Array.isArray(d.custom_targets) ? d.custom_targets.slice(0, 20000).map((r) => ({ numero: String(r?.numero || "").slice(0, 32), nome: r?.nome ? String(r.nome).trim().slice(0, 200) : null })) : []),
      whatsapp_instance_id: d.whatsapp_instance_id ? String(d.whatsapp_instance_id).slice(0, 64) : (d.whatsapp_instance_id ?? undefined),
      hsm_template_id: d.hsm_template_id ? String(d.hsm_template_id).slice(0, 64) : (d.hsm_template_id === null ? null : undefined),
      hsm_variables: cleanHsmVars,
      intervalo_min_seg: n(d.intervalo_min_seg), intervalo_max_seg: n(d.intervalo_max_seg), pausa_apos_envios: n(d.pausa_apos_envios), pausa_duracao_min: n(d.pausa_duracao_min), limite_diario: n(d.limite_diario), pular_ativos_dias: n(d.pular_ativos_dias), velocidade_msg_seg: n(d.velocidade_msg_seg),
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);

    // Validar propiedad de la instancia seleccionada
    if (data.whatsapp_instance_id) {
      const { data: instOwned } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id")
        .eq("id", data.whatsapp_instance_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!instOwned?.id) {
        throw new Error("La conexión de WhatsApp seleccionada no pertenece a esta empresa.");
      }
    }

    // Validar propiedad de la plantilla HSM seleccionada
    if (data.hsm_template_id) {
      const { data: tplOwned } = await (supabaseAdmin as any)
        .from("message_hsm_template")
        .select("id")
        .eq("id", data.hsm_template_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!tplOwned?.id) {
        throw new Error("La plantilla HSM seleccionada no pertenece a esta empresa.");
      }
    }

    const hasCustomTargets = data.custom_targets !== undefined;
    const cleanCustom = (data.custom_targets ?? [])
      .map((r) => ({ numero: isValidCampaignNumber(String(r.numero || "")), nome: r.nome ?? null }))
      .filter((r) => r.numero);

    if (data.id) {
      const updatePayload: any = {
        nome: data.nome,
        mensagem: data.mensagem,
      };
      if (data.descricao !== undefined) updatePayload.descricao = data.descricao ?? null;
      if (data.agendado_para !== undefined) updatePayload.agendado_para = data.agendado_para || null;
      if (data.filtro_tags !== undefined) updatePayload.filtro_tags = data.filtro_tags ?? [];
      if (data.intervalo_min_seg !== undefined) {
        updatePayload.intervalo_min_seg = Math.max(2, data.intervalo_min_seg);
      }
      if (data.intervalo_max_seg !== undefined) {
        const minRef = updatePayload.intervalo_min_seg ?? data.intervalo_min_seg ?? 5;
        updatePayload.intervalo_max_seg = Math.max(minRef, data.intervalo_max_seg);
      }
      if (data.pausa_apos_envios !== undefined) updatePayload.pausa_apos_envios = Math.max(0, data.pausa_apos_envios);
      if (data.pausa_duracao_min !== undefined) updatePayload.pausa_duracao_min = Math.max(1, data.pausa_duracao_min);
      if (data.janela_dias !== undefined) updatePayload.janela_dias = data.janela_dias;
      if (data.janela_hora_ini !== undefined) updatePayload.janela_hora_ini = data.janela_hora_ini;
      if (data.janela_hora_fim !== undefined) updatePayload.janela_hora_fim = data.janela_hora_fim;
      if (data.timezone !== undefined) updatePayload.timezone = data.timezone;
      if (data.limite_diario !== undefined) updatePayload.limite_diario = Math.max(10, data.limite_diario);
      if (data.aquecimento_ativo !== undefined) updatePayload.aquecimento_ativo = !!data.aquecimento_ativo;
      if (data.aquecimento_dia_inicio !== undefined) updatePayload.aquecimento_dia_inicio = data.aquecimento_dia_inicio ?? null;
      if (data.simular_digitacao !== undefined) updatePayload.simular_digitacao = data.simular_digitacao;
      if (data.pular_ativos_dias !== undefined) updatePayload.pular_ativos_dias = Math.max(0, data.pular_ativos_dias);
      if (data.midia_url_v2 !== undefined) updatePayload.midia_url_v2 = data.midia_url_v2 ?? null;
      if (data.midia_tipo !== undefined) updatePayload.midia_tipo = data.midia_tipo ?? null;
      if (data.midia_nome !== undefined) updatePayload.midia_nome = data.midia_nome ?? null;
      if (data.origem_destinatarios !== undefined) updatePayload.origem_destinatarios = data.origem_destinatarios;
      if (hasCustomTargets) updatePayload.custom_targets = cleanCustom;
      if (data.whatsapp_instance_id !== undefined) updatePayload.whatsapp_instance_id = data.whatsapp_instance_id ?? null;
      if (data.hsm_template_id !== undefined) updatePayload.hsm_template_id = data.hsm_template_id ?? null;
      if (data.hsm_variables !== undefined) updatePayload.hsm_variables = data.hsm_variables;
      if (data.velocidade_msg_seg !== undefined) {
        updatePayload.velocidade_msg_seg = Math.max(1, Math.min(60, data.velocidade_msg_seg));
      }

      const { data: row, error } = await (supabaseAdmin as any)
        .from("campaign")
        .update(updatePayload)
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select("*")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return row;
    }

    const insertPayload: any = {
      company_id: companyId,
      created_by: userId,
      nome: data.nome,
      mensagem: data.mensagem,
      agendado_para: data.agendado_para || null,
      filtro_tags: data.filtro_tags ?? [],
      intervalo_min_seg: Math.max(2, data.intervalo_min_seg ?? 5),
      intervalo_max_seg: Math.max(data.intervalo_min_seg ?? 5, data.intervalo_max_seg ?? 20),
      pausa_apos_envios: Math.max(0, data.pausa_apos_envios ?? 50),
      pausa_duracao_min: Math.max(1, data.pausa_duracao_min ?? 10),
      janela_dias: data.janela_dias ?? [0, 1, 2, 3, 4, 5, 6],
      janela_hora_ini: data.janela_hora_ini ?? "00:00",
      janela_hora_fim: data.janela_hora_fim ?? "23:59",
      timezone: data.timezone ?? "UTC",
      limite_diario: Math.max(10, data.limite_diario ?? 200),
      aquecimento_ativo: !!data.aquecimento_ativo,
      aquecimento_dia_inicio: data.aquecimento_dia_inicio ?? null,
      simular_digitacao: data.simular_digitacao ?? true,
      pular_ativos_dias: Math.max(0, data.pular_ativos_dias ?? 0),
      midia_url_v2: data.midia_url_v2 ?? null,
      midia_tipo: data.midia_tipo ?? null,
      midia_nome: data.midia_nome ?? null,
      origem_destinatarios: data.origem_destinatarios ?? "crm",
      custom_targets: cleanCustom,
      descricao: data.descricao ?? null,
      whatsapp_instance_id: data.whatsapp_instance_id ?? null,
      hsm_template_id: data.hsm_template_id ?? null,
      hsm_variables: data.hsm_variables ?? {},
      velocidade_msg_seg: Math.max(1, Math.min(60, data.velocidade_msg_seg ?? 20)),
    };

    const { data: row, error } = await (supabaseAdmin as any)
      .from("campaign")
      .insert(insertPayload)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row;
  });

const ALLOWED_CAMPAIGN_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "application/pdf",
]);

// Upload de mídia para o bucket `campaign-media`, retorna URL assinada válida por 1 ano.
export const uploadCampaignMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { fileName: string; mime: string; base64: string }) => {
    if (String(d?.base64 || "").length > 36000000) throw new Error("Arquivo excede o limite máximo de 25 MB.");
    return { fileName: String(d?.fileName || "media").slice(0, 255), mime: String(d?.mime || "").slice(0, 128), base64: String(d?.base64 || "") };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);

    const normalizedMime = String(data.mime || "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_CAMPAIGN_MEDIA_MIMES.has(normalizedMime)) {
      throw new Error(`Tipo de arquivo não permitido (${normalizedMime || "desconhecido"}). Use imagem, vídeo, áudio ou PDF.`);
    }

    const cleanBase64 = String(data.base64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanBase64) throw new Error("Arquivo inválido.");
    const bytes = Buffer.from(cleanBase64, "base64");
    const MAX_BYTES = 25 * 1024 * 1024;
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
      throw new Error("Arquivo excede o limite máximo de 25 MB.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const safe = String(data.fileName || "media").replace(/[^\w.\-]+/g, "_").slice(0, 180);
    const path = `${companyId}/${Date.now()}_${safe}`;
    const { error: upErr } = await supabaseAdmin.storage
      .from("campaign-media")
      .upload(path, bytes, { contentType: normalizedMime, upsert: false });
    if (upErr) throw new Error(upErr.message);
    const { data: signed, error: sErr } = await supabaseAdmin.storage
      .from("campaign-media").createSignedUrl(path, 60 * 60 * 24 * 365);
    if (sErr) throw new Error(sErr.message);
    return { url: signed.signedUrl, path, mime: normalizedMime, fileName: safe };
  });

export const deleteCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);
    const { error } = await (supabaseAdmin as any).from("campaign").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const startCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);
    const { data: c } = await (supabaseAdmin as any).from("campaign").select("*").eq("id", data.id).eq("company_id", companyId).maybeSingle();
    if (!c) throw new Error("Campaña no encontrada.");
    if (c.status === "enviando" || c.status === "agendada") throw new Error("La campaña ya está en ejecución o programada.");

    // Si la instancia seleccionada es API Oficial de Meta, exigir plantilla HSM aprobada (Meta rechaza texto libre fuera de 24h)
    if (c.whatsapp_instance_id) {
      const { data: selectedInst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, provider, status")
        .eq("id", c.whatsapp_instance_id)
        .eq("company_id", companyId)
        .maybeSingle();
      const instProv = String(selectedInst?.provider || "");
      if (instProv === "oficial_meta" || instProv === "dapi_official") {
        let hasApprovedTpl = false;
        if (c.hsm_template_id) {
          const { data: tplRow } = await (supabaseAdmin as any)
            .from("message_hsm_template")
            .select("id, status")
            .eq("id", c.hsm_template_id)
            .eq("company_id", companyId)
            .eq("status", "aprovado")
            .maybeSingle();
          hasApprovedTpl = Boolean(tplRow?.id);
        }
        if (!hasApprovedTpl) {
          const { data: approvedTpls } = await (supabaseAdmin as any)
            .from("message_hsm_template")
            .select("id, nome, idioma, corpo, instance_id, header_tipo, header_format, header_conteudo, variaveis, botoes")
            .eq("company_id", companyId)
            .eq("status", "aprovado");
          const { matchApprovedHsmTemplate } = await import("./campaign-hsm");
          const matched = matchApprovedHsmTemplate(String(c.mensagem || ""), (approvedTpls ?? []) as any[], selectedInst?.id ?? null);
          hasApprovedTpl = Boolean(matched?.template?.nome);
        }
        if (!hasApprovedTpl) {
          throw new Error(
            "En WhatsApp API Oficial (Meta) debes seleccionar una plantilla HSM aprobada antes de iniciar la campaña.",
          );
        }
      }
    }

    const map = new Map<string, { nome: string | null; ultima_em: string | null }>();
    const origem = (c as any).origem_destinatarios || "crm";
    if (origem === "csv") {
      const custom = ((c as any).custom_targets ?? []) as { numero: string; nome?: string | null }[];
      for (const r of custom) {
        const num = isValidCampaignNumber(r.numero);
        if (!num) continue;
        if (!map.has(num)) map.set(num, { nome: r.nome ?? null, ultima_em: null });
      }
    } else {
      let fromIdx = 0;
      const pageSize = 1000;
      let hasMore = true;
      while (hasMore) {
        let q = (supabaseAdmin as any)
          .from("crm_cards")
          .select("numero, nome, tags, canal_chat, ultima_em")
          .eq("company_id", companyId)
          .is("archived_at", null)
          .not("numero", "like", "%@g.us%")
          .or("tipo_contato.is.null,tipo_contato.neq.interno")
          .order("id", { ascending: true })
          .range(fromIdx, fromIdx + pageSize - 1);
        if ((c.filtro_tags ?? []).length) q = q.overlaps("tags", c.filtro_tags as string[]);
        const { data: pageRows, error: pageErr } = await q;
        if (pageErr) throw pageErr;
        const list = (pageRows ?? []) as any[];
        for (const r of list) {
          if (r.canal_chat && String(r.canal_chat).toLowerCase() !== "whatsapp") continue;
          const num = isValidCampaignNumber(r.numero);
          if (!num) continue;
          if (!map.has(num)) map.set(num, { nome: r.nome ?? null, ultima_em: r.ultima_em ?? null });
        }
        if (list.length < pageSize) {
          hasMore = false;
        } else {
          fromIdx += pageSize;
        }
      }
    }
    if (map.size === 0) throw new Error("No se encontraron contactos válidos de WhatsApp para el envío.");

    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const pularAtivosDias = Number((c as any).pular_ativos_dias ?? 0);
    const [opt, blk, pau, ownInsts] = await Promise.all([
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          (supabaseAdmin as any)
            .from("campaign_optout")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          (supabaseAdmin as any)
            .from("campaign_blocklist")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          (supabaseAdmin as any)
            .from("contact_pause")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .eq("pausado", true)
            .order("numero", { ascending: true })
            .order("user_id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("numero")
        .eq("company_id", companyId)
        .not("numero", "is", null),
    ]);
    const bloq = new Set<string>();
    for (const x of opt) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of blk) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of pau) addPhoneVariantsToSet(bloq, x.numero);
    for (const x of (ownInsts?.data ?? []) as any[]) addPhoneVariantsToSet(bloq, x.numero);

    const ativosNumeros = new Set<string>();
    const cutoffMs = pularAtivosDias > 0 ? Date.now() - pularAtivosDias * 86_400_000 : 0;
    if (pularAtivosDias > 0 && origem === "csv") {
      const desde = new Date(cutoffMs).toISOString();
      const recentes = await fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          (supabaseAdmin as any)
            .from("crm_cards")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .gte("ultima_em", desde)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      );
      for (const r of recentes) addPhoneVariantsToSet(ativosNumeros, r.numero);
    }

    let excluidosBloqueados = 0;
    let excluidosAtivosRecentes = 0;
    for (const [num, meta] of Array.from(map.entries())) {
      const variants = Array.from(new Set([num, ...phoneVariants(num)].filter(Boolean)));
      if (variants.some((v) => bloq.has(v))) {
        map.delete(num);
        excluidosBloqueados++;
        continue;
      }
      if (cutoffMs > 0) {
        const isActiveCrm =
          Boolean(meta.ultima_em) &&
          !Number.isNaN(new Date(meta.ultima_em as string).getTime()) &&
          new Date(meta.ultima_em as string).getTime() >= cutoffMs;
        if (isActiveCrm || variants.some((v) => ativosNumeros.has(v))) {
          map.delete(num);
          excluidosAtivosRecentes++;
        }
      }
    }
    if (map.size === 0) {
      throw new Error(
        `Todos los destinatarios fueron excluidos (opt-out/bloqueo/pausa: ${excluidosBloqueados}; activos recientes: ${excluidosAtivosRecentes}).`,
      );
    }

    // CAS atómico en campaign.status para evitar condición de carrera TOCTOU por doble clic
    const { localDateYmd } = await import("./wa-dispatch.server");
    const hojeLocal = localDateYmd(c.timezone || "UTC");
    const isFutureSchedule = Boolean(c.agendado_para && new Date(c.agendado_para).getTime() > Date.now());
    const proximo = isFutureSchedule ? c.agendado_para : new Date().toISOString();
    const targetStatus = isFutureSchedule ? "agendada" : "enviando";

    const { data: claimedStart, error: claimErr } = await (supabaseAdmin as any)
      .from("campaign")
      .update({
        status: targetStatus,
        total_destinatarios: map.size,
        total_enviados: 0,
        total_entregues: 0,
        total_lidas: 0,
        total_falhas: 0,
        enviados_hoje: 0,
        enviados_hoje_data: hojeLocal,
        iniciado_em: new Date().toISOString(),
        // Retrasamos proximo_envio_em 60s mientras insertamos los targets para que el cron no lea 0 targets y cierre la campaña
        proximo_envio_em: new Date(Date.now() + 60_000).toISOString(),
        concluido_em: null,
      })
      .eq("id", c.id)
      .eq("company_id", companyId)
      .not("status", "in", "(enviando,agendada)")
      .select("id")
      .maybeSingle();

    if (claimErr) throw new Error(claimErr.message);
    if (!claimedStart?.id) {
      throw new Error("La campaña ya está en ejecución o programada.");
    }

    try {
      await (supabaseAdmin as any).from("campaign_target").delete().eq("campaign_id", c.id).eq("company_id", companyId);
      const inserts = Array.from(map.entries()).map(([numero, meta]) => ({
        campaign_id: c.id,
        company_id: companyId,
        contato_numero: numero,
        contato_nome: meta.nome,
        status: "pendente" as const,
      }));
      for (let i = 0; i < inserts.length; i += 500) {
        const { error: insErr } = await (supabaseAdmin as any)
          .from("campaign_target")
          .upsert(inserts.slice(i, i + 500), { onConflict: "campaign_id,contato_numero", ignoreDuplicates: true });
        if (insErr) throw new Error(insErr.message);
      }

      // Liberar proximo_envio_em real ahora que los targets están insertados
      await (supabaseAdmin as any)
        .from("campaign")
        .update({ proximo_envio_em: proximo })
        .eq("id", c.id)
        .eq("company_id", companyId);
    } catch (insertFlowErr: any) {
      // Si falla la inserción de targets, revertir campaña a rascunho
      await (supabaseAdmin as any)
        .from("campaign")
        .update({ status: "rascunho", proximo_envio_em: null })
        .eq("id", c.id)
        .eq("company_id", companyId);
      throw insertFlowErr;
    }

    return {
      ok: true,
      total: map.size,
      excluidosBloqueados,
      excluidosAtivosRecentes,
      pulados: excluidosBloqueados + excluidosAtivosRecentes,
    };
  });

export const pauseCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; pause: boolean }) => ({ id: String(d?.id || "").slice(0, 64), pause: d?.pause === true }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    if (!data.pause) {
      await assertCompanyCanWrite(companyId);
    }
    const status = data.pause ? "pausada" : "enviando";
    const update: any = { status };
    if (!data.pause) update.proximo_envio_em = new Date().toISOString();
    const { error } = await (supabaseAdmin as any).from("campaign").update(update).eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const cancelCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { error } = await (supabaseAdmin as any)
      .from("campaign")
      .update({ status: "cancelada", concluido_em: new Date().toISOString() })
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================
// Listas de bloqueio (opt-out e blocklist) — administração
// ============================================================

export const listBlocklist = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    // E4 (Edith): paginado completo com fetchAllPagedRows (o mesmo helper
    // do previewAudience), sem o teto silencioso de 10 mil linhas por lista
    // que deixava KPI/badges/filtro de Contatos incompletos e divergentes
    // do preview. maxRows sem teto porque o default do helper corta em
    // 100 mil. Contrato aditivo: quem já consome só lê optouts/blocklist;
    // total*/truncated* ficam explícitos para consumidores futuros.
    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const [opt, blk] = await Promise.all([
      fetchAllPagedRows<any>(
        (from, to, withCount) =>
          supabase
            .from("campaign_optout")
            .select("*", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      fetchAllPagedRows<any>(
        (from, to, withCount) =>
          supabase
            .from("campaign_blocklist")
            .select("*", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
    ]);
    return {
      optouts: opt,
      blocklist: blk,
      totalOptouts: opt.length,
      totalBlocklist: blk.length,
      truncatedOptouts: false,
      truncatedBlocklist: false,
      truncated: false,
    };
  });

export const addBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; motivo?: string }) => ({ numero: String(d?.numero || "").slice(0, 32), motivo: d?.motivo ? String(d.motivo).trim().slice(0, 500) : undefined }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);
    const numero = isValidCampaignNumber(data.numero);
    if (!numero) throw new Error("Número inválido.");
    const { error } = await (supabaseAdmin as any).from("campaign_blocklist").insert({
      company_id: companyId, numero, motivo: data.motivo ?? null, created_by: userId,
    });
    if (error && !String(error.message).includes("duplicate")) throw new Error(error.message);
    return { ok: true };
  });

export const removeBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; tipo: "optout" | "blocklist" }) => ({ id: String(d?.id || "").slice(0, 64), tipo: (d?.tipo === "optout" ? "optout" : "blocklist") as "optout" | "blocklist" }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);
    const table = data.tipo === "optout" ? "campaign_optout" : "campaign_blocklist";
    const { error } = await (supabaseAdmin as any).from(table).delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
