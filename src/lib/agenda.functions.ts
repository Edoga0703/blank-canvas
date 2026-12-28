import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function ctx(
  supabase: any,
  userId: string,
  opts?: { requireWrite?: boolean; requireCredits?: boolean },
) {
  const companyId = await resolveCompanyIdCached(supabase, userId);
  const { data: cu } = await supabase
    .from("company_user")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .eq("ativo", true)
    .maybeSingle();
  const role = (cu?.role as string) || "atendente";
  const isManager = role === "owner" || role === "admin";
  if (opts?.requireWrite || opts?.requireCredits) {
    const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
    await assertCompanyCanWrite(companyId);
  }
  if (opts?.requireCredits) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: compBilling } = await (supabaseAdmin as any)
      .from("company")
      .select("creditos_saldo")
      .eq("id", companyId)
      .maybeSingle();
    if (!compBilling || Number(compBilling.creditos_saldo ?? 0) <= 0) {
      throw new Error("Saldo de créditos de IA esgotado. Recarregue seus créditos para continuar.");
    }
  }
  const { data: co } = await supabase
    .from("company")
    .select("funcoes_individuais")
    .eq("id", companyId)
    .maybeSingle();
  const onlyMine = !!(co as any)?.funcoes_individuais && !isManager;
  return { companyId, role, isManager, userId, onlyMine };
}

/** company_user não tem FK para profiles: busca nomes/fotos em consulta separada. */
async function enrichMembros(supabaseAdmin: any, rows: any[]) {
  if (!rows.length) return [] as any[];
  const ids = rows.map((r) => r.user_id);
  const { data: profs } = await supabaseAdmin
    .from("profiles")
    .select("user_id, nome, avatar_url")
    .in("user_id", ids);
  const byId = new Map((profs ?? []).map((p: any) => [p.user_id, p]));
  return rows.map((r) => ({ ...r, profiles: byId.get(r.user_id) ?? null }));
}

/** Membro só altera o que é dele (responsável ou criador). */
async function assertCanEdit(supabase: any, c: any, id: string) {
  if (c.isManager) return;
  const { data: row } = await supabase
    .from("mensagem_agendada")
    .select("profissional_id, created_by")
    .eq("id", id)
    .eq("company_id", c.companyId)
    .maybeSingle();
  if (!row) throw new Error("Registro não encontrado.");
  if (row.profissional_id !== c.userId && row.created_by !== c.userId) {
    throw new Error("Você só pode alterar compromissos da sua própria agenda.");
  }
}

async function logHistorico(
  supabase: any,
  c: any,
  entity_type: string,
  entity_id: string,
  acao: string,
  anteriores?: any,
  novos?: any,
) {
  try {
    await supabase.from("agenda_historico").insert({
      company_id: c.companyId,
      entity_type,
      entity_id,
      acao,
      dados_anteriores: anteriores ?? null,
      dados_novos: novos ?? null,
      user_id: c.userId,
    });
  } catch {
    /* histórico não bloqueia a operação */
  }
}

/** Garante que todo contato agendado exista no CRM. Retorna o card_id. */
async function garantirContatoNoCrm(
  companyId: string,
  cardId: string | null | undefined,
  numero: string | null | undefined,
  nome?: string | null,
): Promise<string | null> {
  if (cardId) return cardId;
  const limpo = String(numero || "").replace(/\D/g, "");
  if (limpo.length < 10) return null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { intakeLead } = await import("./lead-intake.server");
    const r = await intakeLead(supabaseAdmin as any, {
      companyId,
      numeroRaw: limpo,
      nome: nome ?? null,
      canal: "agenda",
      origem: "agenda",
      mensagem: "Agenda",
    });
    return r.cardId;
  } catch (e: any) {
    console.error("[agenda] contato no CRM:", e?.message);
    return null;
  }
}

type ConflitoMotivo = { tipo: string; mensagem: string };

async function detectarConflitos(
  supabase: any,
  companyId: string,
  inicio: Date,
  fim: Date,
  profissionalId: string | null,
  ignoreId: string | null,
): Promise<ConflitoMotivo[]> {
  const out: ConflitoMotivo[] = [];
  const janelaIni = new Date(inicio.getTime() - 24 * 3600_000).toISOString();
  const janelaFim = new Date(fim.getTime() + 24 * 3600_000).toISOString();

  let q = supabase
    .from("mensagem_agendada")
    .select("id,agendado_para,duracao_min,titulo,nome_lead,profissional_id,status")
    .eq("company_id", companyId)
    .eq("tipo", "compromisso")
    .not("status", "in", "(cancelado,falta)")
    .gte("agendado_para", janelaIni)
    .lte("agendado_para", janelaFim);
  if (ignoreId) q = q.neq("id", ignoreId);
  if (profissionalId) q = q.eq("profissional_id", profissionalId);
  const { data: rows } = await q;
  for (const r of rows ?? []) {
    const ri = new Date(r.agendado_para);
    const rf = new Date(ri.getTime() + (r.duracao_min || 30) * 60_000);
    if (ri < fim && rf > inicio) {
      out.push({
        tipo: "sobreposicao",
        mensagem: `Sobreposição com "${r.titulo || r.nome_lead || "outro compromisso"}".`,
      });
      break;
    }
  }

  // Bloqueios de horário
  let qb = supabase
    .from("agenda_bloqueio")
    .select("id,inicio,fim,motivo,user_id")
    .eq("company_id", companyId)
    .lt("inicio", fim.toISOString())
    .gt("fim", inicio.toISOString());
  const { data: blocks } = await qb;
  for (const b of blocks ?? []) {
    if (!b.user_id || !profissionalId || b.user_id === profissionalId) {
      out.push({ tipo: "bloqueio", mensagem: `Horário bloqueado: ${b.motivo || "indisponível"}.` });
      break;
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Leitura principal                                                   */
/* ------------------------------------------------------------------ */

export const getAgendaData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { from?: string | null; to?: string | null } | undefined) => ({
    from: typeof d?.from === "string" ? d.from.trim().slice(0, 64) || null : null,
    to: typeof d?.to === "string" ? d.to.trim().slice(0, 64) || null : null,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const from = data.from ?? new Date(Date.now() - 60 * 864e5).toISOString();
    const to = data.to ?? new Date(Date.now() + 180 * 864e5).toISOString();

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");

    // Funções individuais: atendente vê apenas a própria agenda.
    const itensQuery = fetchPagedRows<any>(
      () => {
        let q = supabase
          .from("mensagem_agendada")
          .select("*")
          .eq("company_id", c.companyId)
          .is("parent_id", null)
          .gte("agendado_para", from)
          .lte("agendado_para", to);
        if ((c as any).onlyMine) {
          q = q.or(`profissional_id.eq.${c.userId},created_by.eq.${c.userId}`);
        }
        return q.order("agendado_para", { ascending: true }).order("id", { ascending: true });
      },
      { maxRows: 50_000, pageSize: 1000 },
    ).then((data) => ({ data, error: null as any }));

    const [itens, bloqueios, membros, cfg, tipos, servicos, conexao, google, locais] = await Promise.all([
      itensQuery,
      supabase
        .from("agenda_bloqueio")
        .select("*")
        .eq("company_id", c.companyId)
        .gte("fim", from)
        .lte("inicio", to)
        .order("inicio", { ascending: true }),
      supabaseAdmin
        .from("company_user")
        .select("user_id, role, horarios")
        .eq("company_id", c.companyId)
        .eq("ativo", true),
      supabaseAdmin
        .from("agent_config")
        .select("horarios_atendimento")
        .eq("company_id", c.companyId)
        .limit(1)
        .maybeSingle(),
      supabase.from("agenda_tipo").select("*").eq("company_id", c.companyId).order("nome"),
      supabase
        .from("produto")
        .select("id,nome,duracao_min,cor,ativo")
        .eq("company_id", c.companyId)
        .eq("tipo", "servico")
        .order("nome"),
      supabase
        .from("whatsapp_instances")
        .select("id,status")
        .eq("company_id", c.companyId)
        .eq("status", "connected")
        .limit(1),
      supabase
        .from("google_integration")
        .select("company_id, conectado")
        .eq("company_id", c.companyId)
        .eq("conectado", true)
        .limit(1),
      supabase
        .from("agenda_local")
        .select("id,nome,endereco,padrao")
        .eq("company_id", c.companyId)
        .order("padrao", { ascending: false })
        .order("nome"),
    ]);

    return {
      me: { userId: c.userId, role: c.role, isManager: c.isManager },
      itens: itens.data ?? [],
      bloqueios: bloqueios.data ?? [],
      tipos: tipos.data ?? [],
      locais: locais.data ?? [],
      servicos: (servicos.data ?? []).map((s: any) => ({
        id: s.id,
        nome: s.nome,
        duracao_min: s.duracao_min ?? 30,
        cor: s.cor,
        ativo: s.ativo,
      })),
      empresa_horarios: (cfg.data as any)?.horarios_atendimento ?? null,
      profissionais: (await enrichMembros(supabaseAdmin, (membros.data ?? []) as any[])).map((m: any) => ({
        user_id: m.user_id,
        nome: m.profiles?.nome || "Sem nome",
        avatar_url: m.profiles?.avatar_url ?? null,
        role: m.role,
        horarios: m.horarios ?? null,
      })),
      integracoes: {
        whatsapp: (conexao.data ?? []).length > 0,
        google: (google.data ?? []).length > 0,
        outlook: false,
        meet: false,
        zoom: false,
      },
    };
  });

/* ------------------------------------------------------------------ */
/* Compromissos                                                        */
/* ------------------------------------------------------------------ */

type CompromissoInput = {
  id?: string | null;
  titulo?: string | null;
  card_id?: string | null;
  numero?: string | null;
  nome_lead?: string | null;
  empresa_nome?: string | null;
  tipo_id?: string | null;
  servico_id?: string | null;
  profissional_id?: string | null;
  participantes?: string[];
  agendado_para: string;
  duracao_min?: number | null;
  modalidade?: string | null;
  local?: string | null;
  link_reuniao?: string | null;
  google_event_id?: string | null;
  google_calendar_id?: string | null;
  mensagem?: string | null;
  observacoes_internas?: string | null;
  tags?: string[] | null;
  status?: string | null;
  lembrete_min_antes?: number | null;
  lembrete_mensagem?: string | null;
  forcar?: boolean;
  recorrencia?: {
    frequencia: "diaria" | "semanal" | "mensal";
    intervalo: number;
    dias_semana?: number[];
    ocorrencias?: number | null;
    ate_data?: string | null;
  } | null;
};

function addDias(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function datasRecorrencia(inicio: Date, rec: NonNullable<CompromissoInput["recorrencia"]>): Date[] {
  const out: Date[] = [];
  const max = Math.min(rec.ocorrencias || 52, 100);
  const limite = rec.ate_data ? new Date(`${rec.ate_data}T23:59:59`) : null;
  if (rec.frequencia === "semanal" && rec.dias_semana?.length) {
    let cursor = new Date(inicio);
    let semanas = 0;
    while (out.length < max && semanas < 104) {
      for (const wd of rec.dias_semana.slice().sort()) {
        const base = addDias(cursor, (wd - cursor.getDay() + 7) % 7);
        base.setHours(inicio.getHours(), inicio.getMinutes(), 0, 0);
        if (base >= inicio && (!limite || base <= limite) && out.length < max) {
          if (!out.some((d) => d.getTime() === base.getTime())) out.push(new Date(base));
        }
      }
      cursor = addDias(cursor, 7 * Math.max(1, rec.intervalo));
      semanas += Math.max(1, rec.intervalo);
      if (limite && cursor > limite) break;
    }
    return out.sort((a, b) => a.getTime() - b.getTime());
  }
  let cur = new Date(inicio);
  while (out.length < max) {
    if (limite && cur > limite) break;
    out.push(new Date(cur));
    if (rec.frequencia === "diaria") cur = addDias(cur, Math.max(1, rec.intervalo));
    else if (rec.frequencia === "semanal") cur = addDias(cur, 7 * Math.max(1, rec.intervalo));
    else {
      const x = new Date(cur);
      x.setMonth(x.getMonth() + Math.max(1, rec.intervalo));
      cur = x;
    }
  }
  return out;
}

export const saveCompromisso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: CompromissoInput): CompromissoInput => {
    const s64=(v:unknown)=>typeof v==="string"?v.trim().slice(0,64)||null:null;
const sCap=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n)||null:null;
const httpsLink=(v:unknown)=>{const u=sCap(v,2048);return u&&/^https:\/\//i.test(u)?u:null;};
const clampMin=(v:unknown,min:number,max:number)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):null;};
    const rec: any = d?.recorrencia;
    return {
      id: s64(d?.id),
      titulo: sCap(d?.titulo, 200),
      card_id: s64(d?.card_id),
      numero: sCap(d?.numero, 32),
      nome_lead: sCap(d?.nome_lead, 200),
      empresa_nome: sCap(d?.empresa_nome, 200),
      tipo_id: s64(d?.tipo_id),
      servico_id: s64(d?.servico_id),
      profissional_id: s64(d?.profissional_id),
      participantes: Array.isArray(d?.participantes)
        ? d.participantes.filter((u): u is string => typeof u === "string").map((u) => u.trim().slice(0, 64)).filter(Boolean).slice(0, 100)
        : undefined,
      agendado_para: typeof d?.agendado_para === "string" ? d.agendado_para.trim().slice(0, 64) : "",
      duracao_min: clampMin(d?.duracao_min, 5, 1440),
      modalidade: sCap(d?.modalidade, 32),
      local: sCap(d?.local, 500),
      link_reuniao: httpsLink(d?.link_reuniao),
      google_event_id: sCap(d?.google_event_id, 256),
      google_calendar_id: sCap(d?.google_calendar_id, 256),
      mensagem: typeof d?.mensagem === "string" ? d.mensagem.slice(0, 10000) : null,
      observacoes_internas: typeof d?.observacoes_internas === "string" ? d.observacoes_internas.slice(0, 5000) : null,
      tags: Array.isArray(d?.tags)
        ? d.tags.filter((t): t is string => typeof t === "string").map((t) => t.trim().slice(0, 64)).filter(Boolean).slice(0, 50)
        : null,
      status: sCap(d?.status, 32),
      lembrete_min_antes: clampMin(d?.lembrete_min_antes, 0, 10080),
      lembrete_mensagem: typeof d?.lembrete_mensagem === "string" ? d.lembrete_mensagem.slice(0, 10000) : null,
      forcar: d?.forcar === true,
      recorrencia: rec && (rec.frequencia === "diaria" || rec.frequencia === "semanal" || rec.frequencia === "mensal")
        ? {
            frequencia: rec.frequencia,
            intervalo: clampMin(rec.intervalo, 1, 52) ?? 1,
            dias_semana: Array.isArray(rec.dias_semana)
              ? [...new Set((rec.dias_semana as unknown[]).filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 6))]
              : undefined,
            ocorrencias: clampMin(rec.ocorrencias, 1, 100),
            ate_data: sCap(rec.ate_data, 32),
          }
        : null,
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (data.id) await assertCanEdit(supabase, c, data.id);
    if (!c.isManager && data.profissional_id && data.profissional_id !== c.userId) {
      throw new Error("Você só pode agendar na sua própria agenda.");
    }

    let duracao = data.duracao_min ?? null;
    if (data.servico_id && !duracao) {
      const { data: sv } = await supabase
        .from("produto")
        .select("duracao_min")
        .eq("id", data.servico_id)
        .eq("company_id", c.companyId)
        .maybeSingle();
      if (sv?.duracao_min) duracao = sv.duracao_min;
    }
    if (!duracao) duracao = 30;

    const inicio = new Date(data.agendado_para);
    if (Number.isNaN(inicio.getTime()) || inicio.getUTCFullYear() < 2020 || inicio.getUTCFullYear() > 2099) {
      throw new Error("Fecha/hora inválida: el año debe estar entre 2020 y 2099.");
    }
    const fim = new Date(inicio.getTime() + duracao * 60_000);

    const conflitos = await detectarConflitos(
      supabase,
      c.companyId,
      inicio,
      fim,
      data.profissional_id || null,
      data.id || null,
    );
    if (conflitos.length && !data.forcar) {
      return { ok: false as const, conflitos };
    }
    if (conflitos.length && data.forcar && !c.isManager) {
      throw new Error("Apenas administradores podem salvar com conflito de horário.");
    }

    const cardId = await garantirContatoNoCrm(c.companyId, data.card_id, data.numero, data.nome_lead);

    const base: any = {
      company_id: c.companyId,
      tipo: "compromisso",
      titulo: data.titulo ?? null,
      card_id: cardId,
      numero: String(data.numero ?? "").replace(/\D/g, ""),
      nome_lead: data.nome_lead ?? null,
      empresa_nome: data.empresa_nome ?? null,
      tipo_id: data.tipo_id ?? null,
      servico_id: data.servico_id ?? null,
      profissional_id: data.profissional_id ?? null,
      agendado_para: inicio.toISOString(),
      fim_em: fim.toISOString(),
      duracao_min: duracao,
      modalidade: data.modalidade ?? null,
      local: data.local ?? null,
      link_reuniao: data.link_reuniao ?? null,
      ...(data.google_event_id
        ? { google_event_id: data.google_event_id, google_calendar_id: data.google_calendar_id ?? null }
        : {}),
      mensagem: data.mensagem ?? "",
      observacoes_internas: data.observacoes_internas ?? null,
      tags: data.tags ?? null,
      status: data.status || "agendado",
      lembrete_min_antes: data.lembrete_min_antes ?? 0,
    };

    let row: any;
    if (data.id) {
      const { data: antes } = await supabase
        .from("mensagem_agendada")
        .select("*")
        .eq("id", data.id)
        .eq("company_id", c.companyId)
        .maybeSingle();
      const { data: r, error } = await supabase
        .from("mensagem_agendada")
        .update(base)
        .eq("id", data.id)
        .eq("company_id", c.companyId)
        .select()
        .maybeSingle();
      if (error) throw error;
      if (!r) throw new Error("Compromisso não encontrado.");
      row = r;
      await supabase
        .from("mensagem_agendada")
        .delete()
        .eq("parent_id", data.id)
        .eq("company_id", c.companyId);
      await logHistorico(supabase, c, "compromisso", data.id, "editado", antes, r);
    } else {
      base.created_by = c.userId;
      // Recorrência
      let recorrenciaId: string | null = null;
      let datas: Date[] = [inicio];
      if (data.recorrencia) {
        const { data: rec } = await supabase
          .from("agenda_recorrencia")
          .insert({
            company_id: c.companyId,
            frequencia: data.recorrencia.frequencia,
            intervalo: data.recorrencia.intervalo || 1,
            dias_semana: data.recorrencia.dias_semana ?? null,
            ocorrencias: data.recorrencia.ocorrencias ?? null,
            ate_data: data.recorrencia.ate_data ?? null,
          })
          .select()
          .maybeSingle();
        recorrenciaId = rec?.id ?? null;
        datas = datasRecorrencia(inicio, data.recorrencia);
      }
      const payloads = datas.map((d) => ({
        ...base,
        recorrencia_id: recorrenciaId,
        agendado_para: d.toISOString(),
        fim_em: new Date(d.getTime() + (duracao as number) * 60_000).toISOString(),
      }));
      const { data: inseridos, error } = await supabase
        .from("mensagem_agendada")
        .insert(payloads)
        .select();
      if (error) throw error;
      row = inseridos?.[0];
      if (row) await logHistorico(supabase, c, "compromisso", row.id, "criado", null, row);
    }

    // Post-save side effects in parallel so saving an appointment finishes in <1s
    const postSaveTasks: Promise<unknown>[] = [];

    // Participantes internos
    if (row && Array.isArray(data.participantes)) {
      postSaveTasks.push(
        (async () => {
          await supabase
            .from("agenda_participante")
            .delete()
            .eq("appointment_id", row.id)
            .eq("company_id", c.companyId);
          if (data.participantes!.length) {
            await supabase.from("agenda_participante").insert(
              data.participantes!.map((uid) => ({
                company_id: c.companyId,
                appointment_id: row.id,
                user_id: uid,
                tipo: "interno",
              })),
            );
          }
        })(),
      );
    }

    // Google Agenda (bounded 2.5s timeout so slow OAuth/Google API never stalls saving for 15s)
    if (row) {
      postSaveTasks.push(
        (async () => {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { upsertCalendarEvent } = await import("./google.server");
            await Promise.race([
              upsertCalendarEvent(supabaseAdmin as any, c.companyId, {
                id: row.id,
                google_event_id: row.google_event_id ?? null,
                titulo: row.titulo,
                mensagem: row.mensagem,
                agendado_para: row.agendado_para,
                duracao_min: duracao,
                local: row.local,
                link_reuniao: row.link_reuniao,
              }),
              new Promise((resolve) => setTimeout(resolve, 2500)),
            ]);
          } catch (err) {
            console.error("Google Calendar sync:", err);
          }
        })(),
      );
    }

    // Lembrete automático
    if (row && (data.lembrete_min_antes || 0) > 0 && base.numero) {
      const lembreteEm = new Date(inicio.getTime() - (data.lembrete_min_antes as number) * 60_000);
      const quando = inicio.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
      const partes = [
        `¡Hola${data.nome_lead ? " " + data.nome_lead : ""}! Te recordamos tu cita programada para el ${quando}.`,
      ];
      if (data.titulo) partes.push(`Asunto: ${data.titulo}`);
      if (data.local) partes.push(`Lugar: ${data.local}`);
      if (data.link_reuniao) partes.push(`Enlace: ${data.link_reuniao}`);
      const textoLembrete = (typeof data.lembrete_mensagem === "string" ? data.lembrete_mensagem : "").trim() || partes.join("\n");
      postSaveTasks.push(
        Promise.resolve(
          supabase.from("mensagem_agendada").insert({
            company_id: c.companyId,
            tipo: "mensagem",
            parent_id: row.id,
            appointment_id: row.id,
            card_id: cardId,
            canal: "whatsapp",
            numero: base.numero,
            nome_lead: data.nome_lead ?? null,
            titulo: `Recordatorio: ${data.titulo || quando}`,
            mensagem: textoLembrete,
            agendado_para: lembreteEm.toISOString(),
            status: "pendente",
            created_by: c.userId,
          } as any),
        ),
      );
    }

    if (row && !data.id) {
      postSaveTasks.push(
        (async () => {
          try {
            const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
              "@/lib/automations/events.server"
            );
            const dispatchRes = await dispatchDomainEvent({
              name: "appointment.created.v1",
              companyId: c.companyId,
              entity: { type: "appointment", id: row.id },
              source: "agenda",
              payload: {
                appointmentId: row.id,
                cardId: cardId || null,
                phone: base.numero || "",
                name: data.nome_lead || row.nome_lead || "",
                service: data.tipo_id || null,
                startsAt: row.agendado_para,
                status: row.status || "agendado",
              },
            });
            if (dispatchRes?.triggered > 0) {
              await drainImmediateAutomationJobs({ workerId: "hot_agenda", maxJobs: 4, maxTimeMs: 1000 });
            }
          } catch (autoErr) {
            console.warn("[agenda.automation.created]", autoErr);
          }
        })(),
      );
    }

    if (postSaveTasks.length > 0) {
      await Promise.allSettled(postSaveTasks);
    }

    return { ok: true as const, row };
  });

export const moverCompromisso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id: string;
    agendado_para: string;
    duracao_min?: number | null;
    profissional_id?: string | null;
    forcar?: boolean;
  }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "",
    agendado_para: typeof d?.agendado_para === "string" ? d.agendado_para.trim().slice(0, 64) : "",
    duracao_min: (() => { const n = Number(d?.duracao_min); return Number.isFinite(n) && d?.duracao_min != null ? Math.min(1440, Math.max(5, Math.round(n))) : null; })(),
    profissional_id: typeof d?.profissional_id === "string" ? d.profissional_id.trim().slice(0, 64) || null : null,
    forcar: d?.forcar === true,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    await assertCanEdit(supabase, c, data.id);
    if (!c.isManager && data.profissional_id && data.profissional_id !== c.userId) {
      throw new Error("Você só pode mover compromissos na sua própria agenda.");
    }
    const { data: antes } = await supabase
      .from("mensagem_agendada")
      .select("*")
      .eq("id", data.id)
      .eq("company_id", c.companyId)
      .maybeSingle();
    if (!antes) throw new Error("Compromisso não encontrado.");
    const dur = data.duracao_min ?? antes.duracao_min ?? 30;
    const inicio = new Date(data.agendado_para);
    if (Number.isNaN(inicio.getTime()) || inicio.getUTCFullYear() < 2020 || inicio.getUTCFullYear() > 2099) {
      throw new Error("Fecha/hora inválida: el año debe estar entre 2020 y 2099.");
    }
    const fim = new Date(inicio.getTime() + dur * 60_000);
    const prof = data.profissional_id !== undefined ? data.profissional_id : antes.profissional_id;
    const conflitos = await detectarConflitos(supabase, c.companyId, inicio, fim, prof, data.id);
    if (conflitos.length && !data.forcar) return { ok: false as const, conflitos };
    if (conflitos.length && data.forcar && !c.isManager) {
      throw new Error("Apenas administradores podem salvar com conflito de horário.");
    }

    const { error } = await supabase
      .from("mensagem_agendada")
      .update({
        agendado_para: inicio.toISOString(),
        fim_em: fim.toISOString(),
        duracao_min: dur,
        profissional_id: prof,
      })
      .eq("id", data.id)
      .eq("company_id", c.companyId);
    if (error) throw error;

    // Resincroniza recordatorios hijos pendientes para no enviar con la fecha/hora anterior
    const oldStartMs = antes.agendado_para ? new Date(antes.agendado_para).getTime() : NaN;
    const deltaMs = Number.isFinite(oldStartMs) ? inicio.getTime() - oldStartMs : 0;
    if (deltaMs !== 0) {
      const { data: lembretes } = await supabase
        .from("mensagem_agendada")
        .select("id, agendado_para")
        .eq("company_id", c.companyId)
        .eq("parent_id", data.id)
        .eq("tipo", "mensagem")
        .eq("status", "pendente");
      for (const lem of lembretes ?? []) {
        const lemMs = lem.agendado_para ? new Date(lem.agendado_para).getTime() : NaN;
        if (Number.isFinite(lemMs)) {
          await supabase
            .from("mensagem_agendada")
            .update({
              agendado_para: new Date(lemMs + deltaMs).toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", lem.id)
            .eq("company_id", c.companyId);
        }
      }
    }
    await logHistorico(supabase, c, "compromisso", data.id, "reagendado", antes, {
      agendado_para: inicio.toISOString(),
      duracao_min: dur,
    });
    return { ok: true as const };
  });

export const setStatusCompromisso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: string }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "",
    status: typeof d?.status === "string" ? d.status.trim().slice(0, 32) : "",
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    await assertCanEdit(supabase, c, data.id);
    const patch: any = { status: data.status };
    if (data.status === "cancelado") patch.cancelado_em = new Date().toISOString();
    if (data.status === "concluido") patch.concluido_em = new Date().toISOString();
    if (data.status === "falta") patch.presenca = "faltou";
    if (data.status === "concluido") patch.presenca = "compareceu";
    const { error } = await supabase
      .from("mensagem_agendada")
      .update(patch)
      .eq("id", data.id)
      .eq("company_id", c.companyId);
    if (error) throw error;

    if (data.status === "cancelado") {
      const nowIso = patch.cancelado_em || new Date().toISOString();
      await supabase
        .from("mensagem_agendada")
        .update({ status: "cancelado", cancelado_em: nowIso, updated_at: nowIso })
        .eq("company_id", c.companyId)
        .eq("parent_id", data.id)
        .eq("tipo", "mensagem")
        .eq("status", "pendente");
    }

    await logHistorico(supabase, c, "compromisso", data.id, `status:${data.status}`, null, patch);

    try {
      const { data: apptMeta } = await (supabase as any)
        .from("mensagem_agendada")
        .select("numero, card_id, nome_lead, titulo")
        .eq("id", data.id)
        .eq("company_id", c.companyId)
        .maybeSingle();

      const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
        "@/lib/automations/events.server"
      );
      await dispatchDomainEvent({
        name: "appointment.status_changed.v1",
        companyId: c.companyId,
        entity: { type: "appointment", id: data.id },
        source: "agenda",
        payload: {
          appointmentId: data.id,
          status: data.status,
          phone: apptMeta?.numero || null,
          externalConversationId: apptMeta?.numero || null,
          cardId: apptMeta?.card_id || null,
          name: apptMeta?.nome_lead || null,
          service: apptMeta?.titulo || null,
        },
      });
      await drainImmediateAutomationJobs({ workerId: "hot_agenda_status", maxJobs: 8, maxTimeMs: 3000 });
    } catch (autoErr) {
      console.warn("[agenda.automation.status]", autoErr);
    }

    return { ok: true };
  });

export const excluirItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; serie?: boolean }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "",
    serie: d?.serie === true,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    await assertCanEdit(supabase, c, data.id);
    const { data: atual } = await supabase
      .from("mensagem_agendada")
      .select("id,google_event_id,google_calendar_id,recorrencia_id")
      .eq("id", data.id)
      .eq("company_id", c.companyId)
      .maybeSingle();

    if (data.serie && atual?.recorrencia_id) {
      await supabase
        .from("mensagem_agendada")
        .delete()
        .eq("company_id", c.companyId)
        .eq("recorrencia_id", atual.recorrencia_id);
    } else {
      const { error } = await supabase
        .from("mensagem_agendada")
        .delete()
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      if (error) throw error;
    }

    if (atual?.google_event_id) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deleteCalendarEvent } = await import("./google.server");
        await deleteCalendarEvent(
          supabaseAdmin as any,
          c.companyId,
          atual.google_event_id,
          atual.google_calendar_id,
        );
      } catch (err) {
        console.error("Google Calendar delete:", err);
      }
    }
    await logHistorico(supabase, c, "compromisso", data.id, "excluido", atual, null);
    return { ok: true };
  });

export const acaoEmMassa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    ids: string[];
    acao: "cancelar" | "excluir" | "responsavel" | "reagendar";
    profissional_id?: string | null;
    minutos?: number | null;
  }) => ({
    ids: Array.isArray(d?.ids)
      ? d.ids.filter((u): u is string => typeof u === "string").map((u) => u.trim().slice(0, 64)).filter(Boolean).slice(0, 500)
      : [],
    acao: (["cancelar", "excluir", "responsavel", "reagendar"] as const).includes(d?.acao) ? d.acao : "cancelar" as const,
    profissional_id: typeof d?.profissional_id === "string" ? d.profissional_id.trim().slice(0, 64) || null : null,
    minutos: (() => { const n = Number(d?.minutos); return Number.isFinite(n) && d?.minutos != null ? Math.min(10080, Math.max(-10080, Math.round(n))) : null; })(),
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager) throw new Error("Apenas administradores podem executar ações em massa.");
    if (!Array.isArray(data.ids) || !data.ids.length) return { ok: true, afetados: 0 };

    if (data.acao === "cancelar") {
      const nowIso = new Date().toISOString();
      await supabase
        .from("mensagem_agendada")
        .update({ status: "cancelado", cancelado_em: nowIso, updated_at: nowIso })
        .in("id", data.ids)
        .eq("company_id", c.companyId);
      await supabase
        .from("mensagem_agendada")
        .update({ status: "cancelado", cancelado_em: nowIso, updated_at: nowIso })
        .in("parent_id", data.ids)
        .eq("company_id", c.companyId)
        .eq("tipo", "mensagem")
        .eq("status", "pendente");
    } else if (data.acao === "excluir") {
      await supabase.from("mensagem_agendada").delete().in("id", data.ids).eq("company_id", c.companyId);
    } else if (data.acao === "responsavel") {
      await supabase
        .from("mensagem_agendada")
        .update({ profissional_id: data.profissional_id ?? null })
        .in("id", data.ids)
        .eq("company_id", c.companyId);
    } else if (data.acao === "reagendar") {
      const minutos = data.minutos || 0;
      const { data: rows } = await supabase
        .from("mensagem_agendada")
        .select("id,agendado_para,duracao_min")
        .in("id", data.ids)
        .eq("company_id", c.companyId);
      for (const r of rows ?? []) {
        const novo = new Date(new Date(r.agendado_para).getTime() + minutos * 60_000);
        await supabase
          .from("mensagem_agendada")
          .update({
            agendado_para: novo.toISOString(),
            fim_em: new Date(novo.getTime() + (r.duracao_min || 30) * 60_000).toISOString(),
          })
          .eq("id", r.id)
          .eq("company_id", c.companyId);
      }
    }
    return { ok: true, afetados: data.ids.length };
  });

export const getDetalhesCompromisso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(String(data.id || ""))) {
      return { item: null, mensagens: [], historico: [], participantes: [] };
    }
    const [item, mensagens, historico, participantes] = await Promise.all([
      supabase
        .from("mensagem_agendada")
        .select("*")
        .eq("id", data.id)
        .eq("company_id", c.companyId)
        .maybeSingle(),
      supabase
        .from("mensagem_agendada")
        .select("id,titulo,mensagem,agendado_para,status,erro,canal,enviado_em")
        .eq("company_id", c.companyId)
        .or(`appointment_id.eq.${data.id},parent_id.eq.${data.id}`)
        .order("agendado_para", { ascending: true }),
      supabase
        .from("agenda_historico")
        .select("*")
        .eq("company_id", c.companyId)
        .eq("entity_id", data.id)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("agenda_participante")
        .select("*")
        .eq("appointment_id", data.id)
        .eq("company_id", c.companyId),
    ]);
    return {
      item: item.data,
      mensagens: mensagens.data ?? [],
      historico: historico.data ?? [],
      participantes: participantes.data ?? [],
    };
  });

/* ------------------------------------------------------------------ */
/* Bloqueios                                                           */
/* ------------------------------------------------------------------ */

export const saveBloqueio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    user_id?: string | null;
    inicio: string;
    fim: string;
    motivo?: string | null;
    tipo?: string | null;
  }) => {
    const inicio = typeof d?.inicio === "string" ? d.inicio.trim().slice(0, 64) : "";
    const fim = typeof d?.fim === "string" ? d.fim.trim().slice(0, 64) : "";
    if (!inicio || !fim || Number.isNaN(Date.parse(inicio)) || Number.isNaN(Date.parse(fim))) {
      throw new Error("Período do bloqueio inválido.");
    }
    return {
      id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) || null : null,
      user_id: typeof d?.user_id === "string" ? d.user_id.trim().slice(0, 64) || null : null,
      inicio,
      fim,
      motivo: typeof d?.motivo === "string" ? d.motivo.trim().slice(0, 500) || null : null,
      tipo: typeof d?.tipo === "string" ? d.tipo.trim().slice(0, 40) || "bloqueio" : "bloqueio",
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager && (!data.user_id || data.user_id !== c.userId)) {
      throw new Error("Você só pode bloquear horários da sua agenda.");
    }
    const payload = {
      company_id: c.companyId,
      user_id: data.user_id ?? null,
      inicio: data.inicio,
      fim: data.fim,
      motivo: data.motivo ?? null,
      tipo: data.tipo || "bloqueio",
      created_by: c.userId,
    };
    if (data.id) {
      if (!c.isManager) {
        const { data: existingBlock } = await supabase
          .from("agenda_bloqueio")
          .select("user_id")
          .eq("id", data.id)
          .eq("company_id", c.companyId)
          .maybeSingle();
        if (!existingBlock || existingBlock.user_id !== c.userId) {
          throw new Error("Você só pode alterar bloqueios da sua própria agenda.");
        }
      }
      const { error } = await supabase
        .from("agenda_bloqueio")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      if (error) throw error;
      return { ok: true, id: data.id };
    }
    const { data: row, error } = await supabase
      .from("agenda_bloqueio")
      .insert(payload)
      .select()
      .maybeSingle();
    if (error) throw error;
    return { ok: true, id: row?.id };
  });

export const deleteBloqueio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    const id = typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "";
    if (!id) throw new Error("ID do bloqueio é obrigatório.");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    let delQuery = supabase
      .from("agenda_bloqueio")
      .delete()
      .eq("id", data.id)
      .eq("company_id", c.companyId);
    if (!c.isManager) delQuery = delQuery.eq("user_id", c.userId);
    const { error } = await delQuery;
    if (error) throw error;
    return { ok: true };
  });

/* ------------------------------------------------------------------ */
/* Mensagens programadas                                               */
/* ------------------------------------------------------------------ */

export const saveMensagemProgramada = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    card_id?: string | null;
    numero: string;
    nome_lead?: string | null;
    titulo?: string | null;
    mensagem: string;
    canal?: string | null;
    agendado_para: string;
    appointment_id?: string | null;
    profissional_id?: string | null;
    link_reuniao?: string | null;
  }) => {
    const numero = typeof d?.numero === "string" ? d.numero.trim().slice(0, 32) : "";
    const mensagem = typeof d?.mensagem === "string" ? d.mensagem.trim().slice(0, 4000) : "";
    const agendado_para = typeof d?.agendado_para === "string" ? d.agendado_para.trim().slice(0, 64) : "";
    if (!numero || !mensagem || !agendado_para || Number.isNaN(Date.parse(agendado_para))) {
      throw new Error("Dados da mensagem programada inválidos.");
    }
    const rawLink = typeof d?.link_reuniao === "string" ? d.link_reuniao.trim().slice(0, 1000) : "";
    const link_reuniao = rawLink && /^https?:\/\//i.test(rawLink) ? rawLink : null;
    return {
      id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) || null : null,
      card_id: typeof d?.card_id === "string" ? d.card_id.trim().slice(0, 64) || null : null,
      numero,
      nome_lead: typeof d?.nome_lead === "string" ? d.nome_lead.trim().slice(0, 160) || null : null,
      titulo: typeof d?.titulo === "string" ? d.titulo.trim().slice(0, 200) || null : null,
      mensagem,
      canal: typeof d?.canal === "string" ? d.canal.trim().slice(0, 32) || "whatsapp" : "whatsapp",
      agendado_para,
      appointment_id: typeof d?.appointment_id === "string" ? d.appointment_id.trim().slice(0, 64) || null : null,
      profissional_id: typeof d?.profissional_id === "string" ? d.profissional_id.trim().slice(0, 64) || null : null,
      link_reuniao,
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    const cardId = await garantirContatoNoCrm(c.companyId, data.card_id, data.numero, data.nome_lead);
    const payload: any = {
      company_id: c.companyId,
      tipo: "mensagem",
      card_id: cardId,
      numero: String(data.numero ?? "").replace(/\D/g, ""),
      nome_lead: data.nome_lead ?? null,
      titulo: data.titulo ?? null,
      mensagem: data.mensagem,
      canal: data.canal || "whatsapp",
      agendado_para: data.agendado_para,
      appointment_id: data.appointment_id ?? null,
      profissional_id: data.profissional_id ?? null,
      link_reuniao: data.link_reuniao ?? null,
    };
    if (data.id) {
      await assertCanEdit(supabase, c, data.id);
      const { error } = await supabase
        .from("mensagem_agendada")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      if (error) throw error;
      return { ok: true, id: data.id };
    }
    payload.created_by = c.userId;
    payload.status = "pendente";
    const { data: row, error } = await supabase
      .from("mensagem_agendada")
      .insert(payload)
      .select()
      .maybeSingle();
    if (error) throw error;
    return { ok: true, id: row?.id };
  });

const ALLOWED_MENSAGEM_ACOES = new Set(["cancelar", "reenviar", "enviar_agora", "duplicar"] as const);

export const acaoMensagem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; acao: "cancelar" | "reenviar" | "enviar_agora" | "duplicar" }) => {
    const id = typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "";
    if (!id) throw new Error("ID da mensagem é obrigatório.");
    if (typeof d?.acao !== "string" || !ALLOWED_MENSAGEM_ACOES.has(d.acao as any)) {
      throw new Error("Ação inválida.");
    }
    return { id, acao: d.acao as "cancelar" | "reenviar" | "enviar_agora" | "duplicar" };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    await assertCanEdit(supabase, c, data.id);
    const { data: row } = await supabase
      .from("mensagem_agendada")
      .select("*")
      .eq("id", data.id)
      .eq("company_id", c.companyId)
      .maybeSingle();
    if (!row) throw new Error("Mensagem não encontrada.");

    if (data.acao === "cancelar") {
      await supabase
        .from("mensagem_agendada")
        .update({ status: "cancelado", cancelado_em: new Date().toISOString() })
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      return { ok: true };
    }

    if (data.acao === "duplicar") {
      const copia: any = { ...row };
      delete copia.id;
      delete copia.created_at;
      delete copia.updated_at;
      copia.status = "pendente";
      copia.erro = null;
      copia.enviado_em = null;
      copia.created_by = c.userId;
      const { data: nova, error } = await supabase
        .from("mensagem_agendada")
        .insert(copia)
        .select()
        .maybeSingle();
      if (error) throw error;
      return { ok: true, id: nova?.id };
    }

    // enviar agora / reenviar — reclamo CAS para evitar duplicado con cron
    if (row.status === "pendente") {
      const { data: claimed } = await supabase
        .from("mensagem_agendada")
        .update({ status: "enviando", updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("company_id", c.companyId)
        .eq("status", "pendente")
        .select("id")
        .maybeSingle();
      if (!claimed) {
        throw new Error("Esta mensagem já está sendo enviada ou foi processada.");
      }
    } else if (row.status === "enviando") {
      throw new Error("Esta mensagem já está em envio.");
    }

    // Compliance: bloquear envío manual si el contacto está en opt-out o blocklist (incluyendo variantes BR/MX/AR/VE)
    const [{ supabaseAdmin }, { phoneVariants }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/br-phone"),
    ]);
    const rawNum = String(row.numero || "").trim();
    const digitsNum = rawNum.replace(/\D/g, "");
    const optCandidates = Array.from(
      new Set([rawNum, digitsNum, ...phoneVariants(rawNum)].filter((v) => v.length >= 6)),
    );
    if (optCandidates.length > 0) {
      const [{ data: optout }, { data: blocked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("campaign_optout")
          .select("id")
          .eq("company_id", c.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("campaign_blocklist")
          .select("id")
          .eq("company_id", c.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
      ]);
      if (optout || blocked) {
        const suppressedMsg = `OPT_OUT_SUPPRESSED: contacto ${digitsNum || rawNum} figura en opt-out o blocklist; envío bloqueado.`;
        await supabase
          .from("mensagem_agendada")
          .update({ status: "erro", erro: suppressedMsg, motivo_falha: suppressedMsg, updated_at: new Date().toISOString() })
          .eq("id", data.id)
          .eq("company_id", c.companyId);
        throw new Error(suppressedMsg);
      }
    }

    const { getActiveInstance, getActiveInstanceForContact, waSendText } = await import("./wa-dispatch.server");
    const inst =
      (await getActiveInstanceForContact(c.companyId, row.numero)) ||
      (await getActiveInstance(c.companyId));
    if (!inst?.instance_name || inst.paused) {
      await supabase
        .from("mensagem_agendada")
        .update({ status: row.status === "pendente" ? "pendente" : "erro", updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      throw new Error("Nenhuma conexão de WhatsApp ativa. Conecte o WhatsApp antes de enviar.");
    }
    let texto = row.mensagem as string;
    if (row.link_reuniao && !texto.includes(row.link_reuniao)) texto = `${texto}\n\n${row.link_reuniao}`;
    try {
      const sendResp = await waSendText(inst, row.numero, texto);
      const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");
      const waId = extractWhatsappMessageId(sendResp);
      const sentIso = new Date().toISOString();
      await supabase
        .from("mensagem_agendada")
        .update({ status: "enviado", enviado_em: sentIso, erro: null, motivo_falha: null, updated_at: sentIso })
        .eq("id", data.id)
        .eq("company_id", c.companyId);

      const msgPayload: any = {
        company_id: c.companyId,
        user_id: c.userId,
        numero: row.numero,
        texto,
        direcao: "saida",
        autor: "agendamento",
        instance_id: (inst as any).id || null,
        provider: (inst as any).provider || "dapi",
        whatsapp_message_id: waId,
        status_envio: waId ? "enviado" : "pendente",
      };
      const { error: msgInsErr } = await (supabaseAdmin as any).from("mensagens").insert(msgPayload);
      if (msgInsErr && (msgInsErr as any).code !== "23505") {
        console.warn("[agenda.acaoMensagem] mensagens insert warning:", msgInsErr.message);
      }
      return { ok: true };
    } catch (e: any) {
      const msg = e?.message || "Falha no envio";
      console.error("[agenda.acaoMensagem] send error:", msg);
      await supabase
        .from("mensagem_agendada")
        .update({ status: "erro", erro: msg.slice(0, 500), motivo_falha: msg.slice(0, 500), updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      throw new Error("Não foi possível enviar a mensagem no momento.");
    }
  });

/* ------------------------------------------------------------------ */
/* Configurações                                                       */
/* ------------------------------------------------------------------ */

export const saveTipoAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    nome: string;
    cor?: string;
    duracao_padrao_min?: number;
    ativo?: boolean;
  }) => {
    const nome = typeof d?.nome === "string" ? d.nome.trim().slice(0, 120) : "";
    if (!nome) throw new Error("Informe o nome do tipo de agendamento.");
    const cor = typeof d?.cor === "string" && /^#[0-9a-fA-F]{3,8}$/.test(d.cor.trim()) ? d.cor.trim() : "#0B22FE";
    const durRaw = Number(d?.duracao_padrao_min);
    const duracao_padrao_min = Number.isFinite(durRaw) ? Math.min(1440, Math.max(5, Math.round(durRaw))) : 30;
    return {
      id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) || null : null,
      nome,
      cor,
      duracao_padrao_min,
      ativo: d?.ativo === undefined ? true : d.ativo === true,
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager) throw new Error("Sem permissão para alterar tipos de agendamento.");
    const payload = {
      company_id: c.companyId,
      nome: (typeof data.nome === "string" ? data.nome : "").trim(),
      cor: data.cor || "#0B22FE",
      duracao_padrao_min: data.duracao_padrao_min || 30,
      ativo: data.ativo ?? true,
    };
    if (data.id) {
      const { error } = await supabase
        .from("agenda_tipo")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      if (error) throw error;
      return { ok: true };
    }
    const { error } = await supabase.from("agenda_tipo").insert(payload);
    if (error) throw error;
    return { ok: true };
  });

export const deleteTipoAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    const id = typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "";
    if (!id) throw new Error("ID inválido.");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager) throw new Error("Sem permissão.");
    const { error } = await supabase
      .from("agenda_tipo")
      .delete()
      .eq("id", data.id)
      .eq("company_id", c.companyId);
    if (error) throw error;
    return { ok: true };
  });

export const getDisponibilidade = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId);
    const { data } = await supabase
      .from("agenda_disponibilidade")
      .select("*")
      .eq("company_id", c.companyId)
      .order("weekday");
    return data ?? [];
  });

export const saveDisponibilidade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    user_id: string | null;
    regras: {
      weekday: number;
      ativo: boolean;
      start_time: string;
      end_time: string;
      interval_start?: string | null;
      interval_end?: string | null;
    }[];
    duracao_padrao_min?: number;
    folga_min?: number;
    antecedencia_min_min?: number;
    antecedencia_max_dias?: number;
    timezone?: string;
  }) => {
    const hhmm = /^\d{2}:\d{2}(:\d{2})?$/;
    const rawRegras = Array.isArray(d?.regras) ? d.regras.slice(0, 14) : [];
    const regras = rawRegras
      .filter((r) => r && typeof r === "object")
      .map((r) => ({
        weekday: Math.min(6, Math.max(0, Math.round(Number(r.weekday) || 0))),
        ativo: r.ativo === true,
        start_time: typeof r.start_time === "string" && hhmm.test(r.start_time.trim()) ? r.start_time.trim() : "09:00",
        end_time: typeof r.end_time === "string" && hhmm.test(r.end_time.trim()) ? r.end_time.trim() : "18:00",
        interval_start: typeof r.interval_start === "string" && hhmm.test(r.interval_start.trim()) ? r.interval_start.trim() : null,
        interval_end: typeof r.interval_end === "string" && hhmm.test(r.interval_end.trim()) ? r.interval_end.trim() : null,
      }));
    const clamp = (v: unknown, def: number, min: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
    };
    return {
      user_id: typeof d?.user_id === "string" ? d.user_id.trim().slice(0, 64) || null : null,
      regras,
      duracao_padrao_min: clamp(d?.duracao_padrao_min, 30, 5, 1440),
      folga_min: clamp(d?.folga_min, 0, 0, 480),
      antecedencia_min_min: clamp(d?.antecedencia_min_min, 0, 0, 10080),
      antecedencia_max_dias: clamp(d?.antecedencia_max_dias, 60, 1, 365),
      timezone: typeof d?.timezone === "string" && d.timezone.trim() ? d.timezone.trim().slice(0, 64) : "America/Sao_Paulo",
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager && data.user_id !== c.userId) {
      throw new Error("Você só pode configurar a sua disponibilidade.");
    }
    let q = supabase.from("agenda_disponibilidade").delete().eq("company_id", c.companyId);
    q = data.user_id ? q.eq("user_id", data.user_id) : q.is("user_id", null);
    await q;
    const rows = (Array.isArray(data.regras) ? data.regras : []).map((r) => ({
      company_id: c.companyId,
      user_id: data.user_id,
      weekday: r.weekday,
      start_time: r.start_time,
      end_time: r.end_time,
      interval_start: r.interval_start || null,
      interval_end: r.interval_end || null,
      ativo: r.ativo,
      duracao_padrao_min: data.duracao_padrao_min ?? 30,
      folga_min: data.folga_min ?? 0,
      antecedencia_min_min: data.antecedencia_min_min ?? 0,
      antecedencia_max_dias: data.antecedencia_max_dias ?? 60,
      timezone: data.timezone || "America/Sao_Paulo",
    }));
    if (rows.length) {
      const { error } = await supabase.from("agenda_disponibilidade").insert(rows);
      if (error) throw error;
    }
    return { ok: true };
  });

/* ------------------------------------------------------------------ */
/* Locais de atendimento (endereços salvos)                            */
/* ------------------------------------------------------------------ */

export const saveLocal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string | null; nome: string; endereco: string; padrao?: boolean }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) || null : null,
    nome: typeof d?.nome === "string" ? d.nome.trim().slice(0, 160) : "",
    endereco: typeof d?.endereco === "string" ? d.endereco.trim().slice(0, 500) : "",
    padrao: d?.padrao === true,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager) throw new Error("Sem permissão para alterar locais de atendimento.");
    const nome = (typeof data.nome === "string" ? data.nome : "").trim();
    const endereco = (typeof data.endereco === "string" ? data.endereco : "").trim();
    if (!nome || !endereco) throw new Error("Informe o nome e o endereço do local.");
    if (data.padrao) {
      await supabase.from("agenda_local").update({ padrao: false }).eq("company_id", c.companyId);
    }
    if (data.id) {
      const { error } = await supabase
        .from("agenda_local")
        .update({ nome, endereco, padrao: !!data.padrao })
        .eq("id", data.id)
        .eq("company_id", c.companyId);
      if (error) throw error;
      return { ok: true, id: data.id };
    }
    const { data: row, error } = await supabase
      .from("agenda_local")
      .insert({ company_id: c.companyId, nome, endereco, padrao: !!data.padrao })
      .select("id")
      .maybeSingle();
    if (error) throw error;
    return { ok: true, id: row?.id };
  });

export const deleteLocal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    const id = typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "";
    if (!id) throw new Error("ID inválido.");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId, { requireWrite: true });
    if (!c.isManager) throw new Error("Sem permissão para alterar locais de atendimento.");
    const { error } = await supabase
      .from("agenda_local")
      .delete()
      .eq("id", data.id)
      .eq("company_id", c.companyId);
    if (error) throw error;
    return { ok: true };
  });

/* ------------------------------------------------------------------ */
/* Geração de mensagem com IA                                          */
/* ------------------------------------------------------------------ */

export const gerarMensagemIA = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    nome?: string | null;
    objetivo?: string | null;
    data?: string | null;
    hora?: string | null;
    language?: string | null;
  }) => ({
    nome: typeof d?.nome === "string" ? d.nome.trim().slice(0, 160) || null : null,
    objetivo: typeof d?.objetivo === "string" ? d.objetivo.trim().slice(0, 1000) || null : null,
    data: typeof d?.data === "string" ? d.data.trim().slice(0, 32) || null : null,
    hora: typeof d?.hora === "string" ? d.hora.trim().slice(0, 16) || null : null,
    language: typeof d?.language === "string" ? d.language.trim().slice(0, 12) || null : null,
  }))
  .handler(async ({ data, context }) => {
    try {
      const { supabase, userId } = context;
      const c = await ctx(supabase, userId, { requireWrite: true, requireCredits: true });
      const { assertCompanyCanUseAi } = await import("./billing/access.server");
      await assertCompanyCanUseAi(c.companyId);

      const [{ data: empresa }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
        supabase.from("company").select("nome").eq("id", c.companyId).maybeSingle(),
        import("@/lib/ai-language.server"),
      ]);
      const lang = await resolveCompanyAiLanguage(supabase, c.companyId, data.language);

      const partes = [
        pickByAiLang(lang, {
          es: `Empresa: ${empresa?.nome || "nuestra empresa"}.`,
          pt: `Empresa: ${empresa?.nome || "nossa empresa"}.`,
          en: `Company: ${empresa?.nome || "our company"}.`,
        }),
        data.nome
          ? pickByAiLang(lang, {
              es: `Nombre del contacto: ${data.nome}.`,
              pt: `Nome do contato: ${data.nome}.`,
              en: `Contact name: ${data.nome}.`,
            })
          : pickByAiLang(lang, {
              es: "El nombre del contacto es desconocido.",
              pt: "O nome do contato é desconhecido.",
              en: "Contact name is unknown.",
            }),
        data.data
          ? pickByAiLang(lang, {
              es: `Fecha programada del envío: ${data.data}${data.hora ? ` a las ${data.hora}` : ""}.`,
              pt: `Data programada do envio: ${data.data}${data.hora ? ` às ${data.hora}` : ""}.`,
              en: `Scheduled send date: ${data.data}${data.hora ? ` at ${data.hora}` : ""}.`,
            })
          : "",
        data.objetivo
          ? pickByAiLang(lang, {
              es: `Objetivo del mensaje: ${data.objetivo}.`,
              pt: `Objetivo da mensagem: ${data.objetivo}.`,
              en: `Message objective: ${data.objetivo}.`,
            })
          : pickByAiLang(lang, {
              es: "Objetivo: mensaje cordial de contacto.",
              pt: "Objetivo: mensagem cordial de contato.",
              en: "Objective: cordial outreach message.",
            }),
      ].filter(Boolean).join("\n");

      const system = pickByAiLang(lang, {
        es:
          "Escribes mensajes cortos de WhatsApp para empresas estrictamente en Español natural. " +
          "Tono cordial y profesional, máximo 3 líneas, sin emojis en exceso (máximo 1), " +
          "sin firma y sin corchetes ni campos para rellenar. Responde únicamente con el texto del mensaje.",
        pt:
          "Você escreve mensagens curtas de WhatsApp para empresas estritamente em Português (pt-BR). " +
          "Tom cordial e profissional, no máximo 3 linhas, sem emojis em excesso (no máximo 1), " +
          "sem assinatura e sem colchetes ou campos para preencher. Responda apenas com o texto da mensagem.",
        en:
          "You write short WhatsApp messages for businesses strictly in natural English. " +
          "Cordial and professional tone, maximum 3 lines, at most 1 emoji, " +
          "no signature and no brackets or placeholders to fill in. Reply only with the message text.",
      });

      const { lovableAiChat } = await import("@/lib/lovable-ai.server");
      const texto = await lovableAiChat(
        [
          { role: "system", content: system },
          { role: "user", content: partes },
        ],
        {
          temperature: 0.35,
          maxTokens: 320,
          reasoningEffort: "low",
          telemetry: {
            companyId: c.companyId,
            userId,
            feature: "agenda_ai",
            priority: 1,
          },
        },
      );

      return { texto: (texto || "").trim() };
    } catch (err: any) {
      console.error("[agenda] gerarMensagemIA error:", err?.message || err);
      return {
        texto: "",
        error: "No se pudo generar el mensaje con IA.",
      };
    }
  });

/** Dados mínimos para o popup de nova mensagem usado nos atalhos (chat/CRM). */
export const getMensagemFormData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const c = await ctx(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [leads, membrosRaw] = await Promise.all([
      supabase
        .from("crm_cards")
        .select("id, numero, nome")
        .eq("company_id", c.companyId)
        .order("ultima_em", { ascending: false })
        .limit(500),
      supabaseAdmin
        .from("company_user")
        .select("user_id, role")
        .eq("company_id", c.companyId)
        .eq("ativo", true),
    ]);
    const membros = await enrichMembros(supabaseAdmin, (membrosRaw.data ?? []) as any[]);

    return {
      me: { userId: c.userId, role: c.role, isManager: c.isManager },
      leads: (leads.data ?? []).map((l: any) => ({ id: l.id, numero: l.numero, nome: l.nome })),
      profissionais: membros.map((m: any) => ({
        user_id: m.user_id,
        nome: m.profiles?.nome || "Sem nome",
        avatar_url: m.profiles?.avatar_url ?? null,
        role: m.role,
        horarios: null,
      })),
    };
  });
