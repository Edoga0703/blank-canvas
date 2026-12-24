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

export const getCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { data: c } = await supabase.from("campaign").select("*").eq("id", data.id).eq("company_id", companyId).maybeSingle();
    if (!c) throw new Error("Campanha não encontrada.");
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

    const [rows, opt, blk, pau] = await Promise.all([
      fetchAllPagedRows<{ numero: string; nome: string | null; tags: string[] | null }>((from, to, withCount) => {
        let q = supabase
          .from("crm_cards")
          .select("numero, nome, tags", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .not("numero", "like", "%@g.us%")
          // E2 (Edith): internos fuera de la audiencia CRM (paridad con
          // startCampaign). CSV/custom_targets explícito no se toca.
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
    ]);

    const addVariants = (target: Set<string>, raw: string | null | undefined) => {
      const value = String(raw || "").trim();
      if (!value) return;
      target.add(value);
      const norm = normalizeBr(value);
      if (norm) target.add(norm);
      for (const v of phoneVariants(value)) {
        if (v) target.add(v);
      }
    };

    const bloq = new Set<string>();
    for (const x of opt) addVariants(bloq, x.numero);
    for (const x of blk) addVariants(bloq, x.numero);
    for (const x of pau) addVariants(bloq, x.numero);

    let ativos = 0;
    let ativosNumeros = new Set<string>();
    if ((data.pularAtivosDias ?? 0) > 0) {
      const desde = new Date(Date.now() - (data.pularAtivosDias as number) * 86400000).toISOString();
      const recentes = await fetchAllPagedRows<{ numero: string }>((from, to, withCount) =>
        supabase
          .from("mensagens")
          .select("numero", withCount ? { count: "exact" } : undefined)
          .eq("company_id", companyId)
          .gte("created_at", desde)
          .order("id", { ascending: true })
          .range(from, to),
      );
      for (const r of recentes) addVariants(ativosNumeros, r.numero);
    }

    const map = new Map<string, { numero: string; masked: string; nome: string | null }>();
    let totalPorTag = 0;
    let excluidosBloqueados = 0;
    let excluidosAtivosRecentes = 0;
    const seenRaw = new Set<string>();

    for (const r of rows as any[]) {
      const num = normalizeBr(r.numero);
      if (!num || seenRaw.has(num)) continue;
      seenRaw.add(num);
      const variants = Array.from(new Set([String(r.numero || ""), num, ...phoneVariants(r.numero)].filter(Boolean)));
      totalPorTag++;
      if (variants.some((v) => bloq.has(v))) {
        excluidosBloqueados++;
        continue;
      }
      if (variants.some((v) => ativosNumeros.has(v))) {
        excluidosAtivosRecentes++;
        continue;
      }
      map.set(num, { numero: num, masked: maskPhone(num), nome: r.nome ?? r.contato_nome ?? null });
    }
    ativos = ativosNumeros.size;
    return {
      total: map.size,
      totalPorTag,
      pulados: excluidosBloqueados + excluidosAtivosRecentes,
      excluidosBloqueados,
      excluidosAtivosRecentes,
      ativos,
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
    let q = supabase
      .from("crm_cards")
      .select("id, numero, nome, tags")
      .eq("company_id", companyId)
      .not("numero", "like", "%@g.us%")
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .limit(data.limit);
    if (data.q) {
      const safe = data.q.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safe) q = q.or(`nome.ilike.%${safe}%,numero.ilike.%${safe}%`);
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r: any) => ({
      id: r.id,
      numero: normalizeBr(r.numero),
      masked: maskPhone(r.numero),
      nome: r.nome ?? null,
      tags: Array.isArray(r.tags) ? r.tags : [],
    }));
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
  velocidade_msg_seg?: number;

};

export const saveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: CampaignInput) => {
    const n = (v?: number) => (v === undefined || !Number.isFinite(v) ? undefined : Math.floor(v));
    const s = (v: unknown, max: number) => (v === undefined || v === null ? v : String(v).slice(0, max)) as any;
    const hora = (v?: string) => (v === undefined ? undefined : (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : undefined));
    const midia = s(d.midia_url_v2, 2048);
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
      intervalo_min_seg: n(d.intervalo_min_seg), intervalo_max_seg: n(d.intervalo_max_seg), pausa_apos_envios: n(d.pausa_apos_envios), pausa_duracao_min: n(d.pausa_duracao_min), limite_diario: n(d.limite_diario), pular_ativos_dias: n(d.pular_ativos_dias), velocidade_msg_seg: n(d.velocidade_msg_seg),
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const hasCustomTargets = data.custom_targets !== undefined;
    const cleanCustom = (data.custom_targets ?? [])
      .map((r) => ({ numero: normalizeBr(String(r.numero || "")), nome: r.nome ?? null }))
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
      if (data.velocidade_msg_seg !== undefined) {
        updatePayload.velocidade_msg_seg = Math.max(1, Math.min(60, data.velocidade_msg_seg));
      }

      const { data: row, error } = await supabase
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
      janela_dias: data.janela_dias ?? [1, 2, 3, 4, 5],
      janela_hora_ini: data.janela_hora_ini ?? "09:00",
      janela_hora_fim: data.janela_hora_fim ?? "18:00",
      timezone: data.timezone ?? "America/Sao_Paulo",
      limite_diario: Math.max(10, data.limite_diario ?? 200),
      aquecimento_ativo: !!data.aquecimento_ativo,
      aquecimento_dia_inicio: data.aquecimento_dia_inicio ?? null,
      simular_digitacao: data.simular_digitacao ?? true,
      pular_ativos_dias: Math.max(0, data.pular_ativos_dias ?? 15),
      midia_url_v2: data.midia_url_v2 ?? null,
      midia_tipo: data.midia_tipo ?? null,
      midia_nome: data.midia_nome ?? null,
      origem_destinatarios: data.origem_destinatarios ?? "crm",
      custom_targets: cleanCustom,
      descricao: data.descricao ?? null,
      whatsapp_instance_id: data.whatsapp_instance_id ?? null,
      velocidade_msg_seg: Math.max(1, Math.min(60, data.velocidade_msg_seg ?? 20)),
    };

    const { data: row, error } = await supabase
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
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { error } = await supabase.from("campaign").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const startCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { data: c } = await supabase.from("campaign").select("*").eq("id", data.id).eq("company_id", companyId).maybeSingle();
    if (!c) throw new Error("Campanha não encontrada.");
    if (c.status === "enviando" || c.status === "agendada") throw new Error("Campanha já está em execução.");

    const map = new Map<string, string | null>();
    const origem = (c as any).origem_destinatarios || "crm";
    if (origem === "csv") {
      const custom = ((c as any).custom_targets ?? []) as { numero: string; nome?: string | null }[];
      for (const r of custom) {
        const num = normalizeBr(r.numero);
        if (!num) continue;
        if (!map.has(num)) map.set(num, r.nome ?? null);
      }
    } else {
      let fromIdx = 0;
      const pageSize = 1000;
      let hasMore = true;
      while (hasMore) {
        let q = supabase
          .from("crm_cards")
          .select("numero, nome, tags")
          .eq("company_id", companyId)
          .not("numero", "like", "%@g.us%")
          // E2 (Edith): internos fuera al iniciar en origen CRM, igual
          // que previewAudience. Origen csv explícito no se toca.
          .or("tipo_contato.is.null,tipo_contato.neq.interno")
          .order("id", { ascending: true })
          .range(fromIdx, fromIdx + pageSize - 1);
        if ((c.filtro_tags ?? []).length) q = q.overlaps("tags", c.filtro_tags as string[]);
        const { data: pageRows, error: pageErr } = await q;
        if (pageErr) throw pageErr;
        const list = (pageRows ?? []) as any[];
        for (const r of list) {
          const num = normalizeBr(r.numero);
          if (!num) continue;
          if (!map.has(num)) map.set(num, r.nome ?? null);
        }
        if (list.length < pageSize) {
          hasMore = false;
        } else {
          fromIdx += pageSize;
        }
      }
    }
    if (map.size === 0) throw new Error("Nenhum contato encontrado para disparo.");

    // E1 (Edith): a mesma exclusão do previewAudience antes de criar os
    // targets, para os dois orígenes (csv e crm): opt-out + blocklist +
    // contact_pause pausado + ativos recentes (pular_ativos_dias). O
    // processador (process-campaigns) volta a filtrar no envio, mas sem
    // isto os targets pendentes e total_destinatarios ficavam inflados
    // em relação ao preview. Se alguma consulta falhar, nada foi apagado
    // nem inserido ainda: a campanha fica como estava (fail-closed).
    // Paginado completo com fetchAllPagedRows (o mesmo helper do preview);
    // maxRows sem teto porque o default do helper corta em 100 mil linhas.
    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const pularAtivosDias = Number((c as any).pular_ativos_dias ?? 15);
    const [opt, blk, pau] = await Promise.all([
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          supabase
            .from("campaign_optout")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          supabase
            .from("campaign_blocklist")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
      fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          supabase
            .from("contact_pause")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .eq("pausado", true)
            .order("numero", { ascending: true })
            .order("user_id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      ),
    ]);
    const bloq = new Set<string>([
      ...opt.map((x) => normalizeBr(x.numero)),
      ...blk.map((x) => normalizeBr(x.numero)),
      ...pau.map((x) => normalizeBr(x.numero)),
    ]);

    const ativosNumeros = new Set<string>();
    if (pularAtivosDias > 0) {
      const desde = new Date(Date.now() - pularAtivosDias * 86400000).toISOString();
      const recentes = await fetchAllPagedRows<{ numero: string }>(
        (from, to, withCount) =>
          supabase
            .from("mensagens")
            .select("numero", withCount ? { count: "exact" } : undefined)
            .eq("company_id", companyId)
            .gte("created_at", desde)
            .order("id", { ascending: true })
            .range(from, to),
        { maxRows: Number.MAX_SAFE_INTEGER },
      );
      for (const r of recentes) ativosNumeros.add(normalizeBr(r.numero));
    }

    // Mesma ordem de contagem do preview: bloqueado primeiro, ativo depois.
    let excluidosBloqueados = 0;
    let excluidosAtivosRecentes = 0;
    for (const num of Array.from(map.keys())) {
      if (bloq.has(num)) {
        map.delete(num);
        excluidosBloqueados++;
        continue;
      }
      if (ativosNumeros.has(num)) {
        map.delete(num);
        excluidosAtivosRecentes++;
      }
    }
    if (map.size === 0) {
      throw new Error(
        `Todos os destinatários foram excluídos (opt-out/bloqueio/pausa: ${excluidosBloqueados}; ativos recentes: ${excluidosAtivosRecentes}).`,
      );
    }

    await supabase.from("campaign_target").delete().eq("campaign_id", c.id).eq("company_id", companyId);
    const inserts = Array.from(map.entries()).map(([numero, nome]) => ({
      campaign_id: c.id,
      company_id: companyId,
      contato_numero: numero,
      contato_nome: nome,
      status: "pendente" as const,
    }));
    for (let i = 0; i < inserts.length; i += 500) {
      const { error } = await supabase.from("campaign_target").insert(inserts.slice(i, i + 500));
      if (error) throw new Error(error.message);
    }

    const { localDateYmd } = await import("./wa-dispatch.server");
    const hojeLocal = localDateYmd(c.timezone || "America/Sao_Paulo");
    const proximo = c.agendado_para && new Date(c.agendado_para) > new Date() ? c.agendado_para : new Date().toISOString();
    const status = c.agendado_para && new Date(c.agendado_para) > new Date() ? "agendada" : "enviando";
    const { error } = await supabase.from("campaign").update({
      status,
      total_destinatarios: inserts.length,
      total_enviados: 0,
      total_falhas: 0,
      enviados_hoje: 0,
      enviados_hoje_data: hojeLocal,
      iniciado_em: new Date().toISOString(),
      proximo_envio_em: proximo,
      concluido_em: null,
    }).eq("id", c.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return {
      ok: true,
      total: inserts.length,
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
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const status = data.pause ? "pausada" : "enviando";
    const update: any = { status };
    if (!data.pause) update.proximo_envio_em = new Date().toISOString();
    const { error } = await supabase.from("campaign").update(update).eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const cancelCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const { error } = await supabase.from("campaign").update({ status: "cancelada", concluido_em: new Date().toISOString() }).eq("id", data.id).eq("company_id", companyId);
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
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const numero = normalizeBr(data.numero);
    if (!numero) throw new Error("Número inválido.");
    const { error } = await supabase.from("campaign_blocklist").insert({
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
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "campanhas.manage");
    const table = data.tipo === "optout" ? "campaign_optout" : "campaign_blocklist";
    const { error } = await supabase.from(table).delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
