import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}
export const listAgendamentos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { tipo?: "mensagem" | "compromisso" | "all"; from?: string | null; to?: string | null } | undefined) => ({
    tipo: d?.tipo === "mensagem" || d?.tipo === "compromisso" ? d.tipo : "all" as const,
    from: typeof d?.from === "string" ? d.from.trim().slice(0, 64) || null : null,
    to: typeof d?.to === "string" ? d.to.trim().slice(0, 64) || null : null,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    return fetchPagedRows<any>(
      () => {
        let q = supabase
          .from("mensagem_agendada")
          .select("*")
          .eq("company_id", companyId)
          .is("parent_id", null);
        if (data?.tipo && data.tipo !== "all") q = q.eq("tipo", data.tipo);
        if (data?.from) q = q.gte("agendado_para", data.from);
        if (data?.to) q = q.lte("agendado_para", data.to);
        return q.order("agendado_para", { ascending: true }).order("id", { ascending: true });
      },
      { maxRows: 50_000, pageSize: 1000 },
    );
  });

async function checkConflict(
  supabase: any,
  companyId: string,
  inicio: Date,
  duracaoMin: number,
  ignoreId?: string | null,
  profissionalId?: string | null,
): Promise<{ conflito: boolean; com?: any }> {
  const fim = new Date(inicio.getTime() + duracaoMin * 60_000);
  // Busca compromissos do mesmo dia (janela ±24h para reduzir)
  const janelaIni = new Date(inicio.getTime() - 24 * 60 * 60_000).toISOString();
  const janelaFim = new Date(inicio.getTime() + 24 * 60 * 60_000).toISOString();
  let q = supabase
    .from("mensagem_agendada")
    .select("id,agendado_para,duracao_min,titulo,nome_lead,profissional_id")
    .eq("company_id", companyId)
    .eq("tipo", "compromisso")
    .neq("status", "cancelado")
    .gte("agendado_para", janelaIni)
    .lte("agendado_para", janelaFim);
  if (ignoreId) q = q.neq("id", ignoreId);
  // Com profissional definido, o conflito é só na agenda dele.
  if (profissionalId) q = q.eq("profissional_id", profissionalId);
  const { data } = await q;
  for (const r of data ?? []) {
    const ri = new Date(r.agendado_para);
    const rf = new Date(ri.getTime() + (r.duracao_min || 30) * 60_000);
    if (ri < fim && rf > inicio) return { conflito: true, com: r };
  }
  return { conflito: false };
}

export const saveAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    tipo?: "mensagem" | "compromisso";
    card_id?: string | null;
    numero: string;
    nome_lead?: string | null;
    titulo?: string | null;
    mensagem: string;
    link_reuniao?: string | null;
    agendado_para: string;
    duracao_min?: number | null;
    local?: string | null;
    modalidade?: "presencial" | "online" | null;
    servico_id?: string | null;
    lembrete_min_antes?: number | null;
    profissional_id?: string | null;
  }) => {
    const s64=(v:unknown)=>typeof v==="string"?v.trim().slice(0,64)||null:null;
const sCap=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n)||null:null;
const httpsLink=(v:unknown)=>{const u=sCap(v,2048);return u&&/^https:\/\//i.test(u)?u:null;};
const clampMin=(v:unknown,min:number,max:number)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):null;};
    return {
      id: s64(d?.id),
      tipo: d?.tipo === "compromisso" ? "compromisso" as const : "mensagem" as const,
      card_id: s64(d?.card_id),
      numero: typeof d?.numero === "string" ? d.numero.trim().slice(0, 32) : "",
      nome_lead: sCap(d?.nome_lead, 200),
      titulo: sCap(d?.titulo, 200),
      mensagem: typeof d?.mensagem === "string" ? d.mensagem.slice(0, 10000) : "",
      link_reuniao: httpsLink(d?.link_reuniao),
      agendado_para: typeof d?.agendado_para === "string" ? d.agendado_para.trim().slice(0, 64) : "",
      duracao_min: clampMin(d?.duracao_min, 5, 1440),
      local: sCap(d?.local, 500),
      modalidade: d?.modalidade === "presencial" || d?.modalidade === "online" ? d.modalidade : null,
      servico_id: s64(d?.servico_id),
      lembrete_min_antes: clampMin(d?.lembrete_min_antes, 0, 10080),
      profissional_id: s64(d?.profissional_id),
    };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(
      supabase,
      companyId,
      userId,
      "crm.view",
      "Sem permissão para criar ou editar agendamentos.",
    );
    await assertCompanyCanWrite(companyId);
    const tipo = data.tipo || "mensagem";

    // Se serviço informado, herda duração
    let duracao = data.duracao_min ?? null;
    if (data.servico_id && !duracao) {
      let { data: sv } = await supabase
        .from("produto")
        .select("duracao_min")
        .eq("id", data.servico_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!sv) {
        const legacy = await supabase
          .from("servico")
          .select("duracao_min")
          .eq("id", data.servico_id)
          .eq("company_id", companyId)
          .maybeSingle();
        sv = legacy.data;
      }
      if (sv?.duracao_min) duracao = sv.duracao_min;
    }
    if (tipo === "compromisso" && !duracao) duracao = 30;

    const parsedStart = new Date(data.agendado_para);
    if (Number.isNaN(parsedStart.getTime())) {
      throw new Error("Data/hora de agendamento inválida.");
    }

    // Checa conflito para compromissos
    if (tipo === "compromisso") {
      const inicio = parsedStart;
      const c = await checkConflict(supabase, companyId, inicio, duracao || 30, data.id || null, data.profissional_id || null);
      if (c.conflito) {
        const outroNome = c.com?.titulo || c.com?.nome_lead || "outro compromisso";
        throw new Error(`Conflito com "${outroNome}" no mesmo horário.`);
      }
      // Conflito com a agenda do Google (compromissos pessoais)
      try {
        const fim = new Date(inicio.getTime() + (duracao || 30) * 60_000);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { getFreeBusy } = await import("./google.server");
        const busy = await getFreeBusy(supabaseAdmin as any, companyId, inicio.toISOString(), fim.toISOString());
        if (busy && busy.length > 0) {
          throw new Error("Este horário está ocupado na sua Google Agenda.");
        }
      } catch (e: any) {
        if (e?.message?.includes("ocupado")) throw e;
      }

    }

    const payload: any = {
      company_id: companyId,
      tipo,
      card_id: data.card_id ?? null,
      numero: String(data.numero ?? "").replace(/\D/g, ""),
      nome_lead: data.nome_lead ?? null,
      titulo: data.titulo ?? null,
      mensagem: data.mensagem,
      link_reuniao: data.link_reuniao ?? null,
      agendado_para: data.agendado_para,
      duracao_min: duracao,
      local: data.local ?? null,
      modalidade: data.modalidade ?? null,
      servico_id: data.servico_id ?? null,
      lembrete_min_antes: data.lembrete_min_antes ?? 0,
      profissional_id: data.profissional_id ?? null,
    };

    let row: any;
    if (data.id) {
      const { data: r, error } = await supabase
        .from("mensagem_agendada").update(payload).eq("id", data.id).eq("company_id", companyId)
        .select().maybeSingle();
      if (error) {
        console.error("[saveAgendamento] Erro ao atualizar:", error.message);
        throw new Error("Falha ao atualizar agendamento.");
      }
      if (!r) throw new Error("Agendamento não encontrado.");
      row = r;
      // Remove lembrete anterior; recriamos abaixo se necessário
      await supabase
        .from("mensagem_agendada")
        .delete()
        .eq("parent_id", data.id)
        .eq("company_id", companyId);
    } else {
      payload.created_by = userId;
      payload.status = tipo === "compromisso" ? "agendado" : "pendente";
      const { data: r, error } = await supabase.from("mensagem_agendada").insert(payload).select().maybeSingle();
      if (error) {
        console.error("[saveAgendamento] Erro ao criar:", error.message);
        throw new Error("Falha ao criar agendamento.");
      }
      if (!r) throw new Error("Falha ao criar agendamento.");
      row = r;
    }

    // --- INTEGRATION: Google Calendar (cria/atualiza o evento) ---
    if (tipo === "compromisso") {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { upsertCalendarEvent } = await import("./google.server");
        await upsertCalendarEvent(supabaseAdmin as any, companyId, {
          id: row.id,
          google_event_id: (row as any).google_event_id ?? null,
          titulo: data.titulo,
          mensagem: data.mensagem,
          agendado_para: data.agendado_para,
          duracao_min: duracao,
          local: data.local,
          link_reuniao: data.link_reuniao,
        });
      } catch (err) {
        console.error("Google Calendar Sync Error:", err);
      }
    }


    // Cria lembrete para compromisso no idioma configurado da empresa
    if (tipo === "compromisso" && (data.lembrete_min_antes || 0) > 0 && payload.numero) {
      const { resolveCompanyAiLanguage, pickByAiLang } = await import("./ai-language.server");
      const lang = await resolveCompanyAiLanguage(supabase, companyId);
      const locale = pickByAiLang(lang, { es: "es-VE", pt: "pt-BR", en: "en-US" });
      const inicio = parsedStart;
      const lembreteEm = new Date(inicio.getTime() - (data.lembrete_min_antes as number) * 60_000);
      const quando = inicio.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
      const nomeSuffix = data.nome_lead ? " " + data.nome_lead : "";
      const partes = [
        pickByAiLang(lang, {
          es: `¡Hola${nomeSuffix}! Te recordamos tu cita programada para el ${quando}.`,
          pt: `Olá${nomeSuffix}! Passando para lembrar do seu compromisso em ${quando}.`,
          en: `Hi${nomeSuffix}! Just a reminder about your appointment on ${quando}.`,
        }),
      ];
      if (data.titulo) {
        partes.push(pickByAiLang(lang, { es: `Asunto: ${data.titulo}`, pt: `Assunto: ${data.titulo}`, en: `Subject: ${data.titulo}` }));
      }
      if (data.modalidade === "presencial" && data.local) {
        partes.push(pickByAiLang(lang, { es: `Lugar: ${data.local}`, pt: `Local: ${data.local}`, en: `Location: ${data.local}` }));
      }
      if (data.link_reuniao) {
        partes.push(pickByAiLang(lang, { es: `Enlace: ${data.link_reuniao}`, pt: `Link: ${data.link_reuniao}`, en: `Link: ${data.link_reuniao}` }));
      }
      const texto = partes.join("\n");
      const tituloLembrete = pickByAiLang(lang, {
        es: `Recordatorio: ${data.titulo || quando}`,
        pt: `Lembrete: ${data.titulo || quando}`,
        en: `Reminder: ${data.titulo || quando}`,
      });
      await supabase.from("mensagem_agendada").insert({
        company_id: companyId,
        tipo: "mensagem",
        parent_id: row.id,
        numero: payload.numero,
        nome_lead: data.nome_lead ?? null,
        titulo: tituloLembrete,
        mensagem: texto,
        link_reuniao: null,
        agendado_para: lembreteEm.toISOString(),
        status: "pendente",
        created_by: userId,
      } as any);
    }

    if (row && tipo === "compromisso" && !data.id) {
      try {
        const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
          "@/lib/automations/events.server"
        );
        await dispatchDomainEvent({
          name: "appointment.created.v1",
          companyId,
          entity: { type: "appointment", id: row.id },
          source: "agendamentos",
          payload: {
            appointmentId: row.id,
            cardId: row.card_id || null,
            phone: row.numero || "",
            name: row.nome_lead || "",
            service: row.servico_id || null,
            startsAt: row.agendado_para,
            status: row.status || "agendado",
          },
        });
        await drainImmediateAutomationJobs({ workerId: "hot_agenda", maxJobs: 8, maxTimeMs: 3000 });
      } catch (autoErr) {
        console.warn("[agendamentos.automation.created]", autoErr);
      }
    }

    return row;
  });

export const deleteAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "" }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(
      supabase,
      companyId,
      userId,
      "crm.view",
      "Sem permissão para excluir agendamentos.",
    );
    await assertCompanyCanWrite(companyId);
    if (!data.id) throw new Error("ID de agendamento inválido.");
    const { data: atual } = await supabase
      .from("mensagem_agendada")
      .select("id,google_event_id,google_calendar_id")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();

    const { error } = await supabase
      .from("mensagem_agendada")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) {
      console.error("[deleteAgendamento] Erro ao excluir:", error.message);
      throw new Error("Falha ao excluir agendamento.");
    }

    // Remove também o evento no Google Agenda
    if ((atual as any)?.google_event_id) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deleteCalendarEvent } = await import("./google.server");
        await deleteCalendarEvent(
          supabaseAdmin as any,
          companyId,
          (atual as any).google_event_id,
          (atual as any).google_calendar_id,
        );
      } catch (err) {
        console.error("Google Calendar delete error:", err);
      }
    }
    return { ok: true };

  });

export const gerarTextoAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    contexto: string;
    nome_lead?: string | null;
    link_reuniao?: string | null;
    quando?: string | null;
    language?: string | null;
  }) => ({
    contexto: typeof d?.contexto === "string" ? d.contexto.slice(0, 2000) : "",
    nome_lead: typeof d?.nome_lead === "string" ? d.nome_lead.trim().slice(0, 200) || null : null,
    link_reuniao: typeof d?.link_reuniao === "string" ? d.link_reuniao.trim().slice(0, 2048) || null : null,
    quando: typeof d?.quando === "string" ? d.quando.trim().slice(0, 64) || null : null,
    language: typeof d?.language === "string" ? d.language.trim().slice(0, 16) || null : null,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(
      supabase,
      companyId,
      userId,
      "crm.view",
      "Sem permissão para gerar texto de agendamento.",
    );
    await assertCompanyCanUseAi(companyId);
    try {
      const [{ lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }, { data: comp }] = await Promise.all([
        import("./lovable-ai.server"),
        import("./ai-language.server"),
        supabase.from("company").select("nome").eq("id", companyId).maybeSingle(),
      ]);
      const lang = await resolveCompanyAiLanguage(supabase, companyId, data.language);
      const empresa = comp?.nome || pickByAiLang(lang, { es: "nuestra empresa", pt: "nossa empresa", en: "our company" });
      const nome = data.nome_lead || pickByAiLang(lang, { es: "cliente", pt: "cliente", en: "customer" });
      const partes: string[] = [];
      partes.push(pickByAiLang(lang, { es: `Empresa: ${empresa}`, pt: `Empresa: ${empresa}`, en: `Company: ${empresa}` }));
      partes.push(pickByAiLang(lang, { es: `Destinatario: ${nome}`, pt: `Destinatário: ${nome}`, en: `Recipient: ${nome}` }));
      if (data.quando) partes.push(pickByAiLang(lang, { es: `Cuándo: ${data.quando}`, pt: `Quando: ${data.quando}`, en: `When: ${data.quando}` }));
      if (data.link_reuniao) {
        partes.push(pickByAiLang(lang, {
          es: "Habrá un enlace de reunión (el sistema lo adjunta automáticamente al final — NO incluyas ningún enlace, URL ni marcador en el mensaje).",
          pt: "Haverá um link de reunião (o sistema anexa automaticamente ao final — NÃO inclua nenhum link, URL ou placeholder na mensagem).",
          en: "A meeting link will be attached automatically by the system at the end — DO NOT include any URL or placeholder in the message.",
        }));
      }
      partes.push(pickByAiLang(lang, {
        es: `Contexto del envío: ${data.contexto}`,
        pt: `Contexto do envio: ${data.contexto}`,
        en: `Context: ${data.contexto}`,
      }));
      const prompt = pickByAiLang(lang, {
        es: `Genera UN mensaje de WhatsApp corto, cordial y natural en Español para el cliente. Usa máximo 4 líneas. No uses hashtags, markdown, URLs, enlaces ni marcadores como [link] o {link}. Personaliza con el nombre del destinatario.\n\n${partes.join("\n")}`,
        pt: `Gere UMA mensagem de WhatsApp curta, cordial e natural em português brasileiro para o cliente. Use no máximo 4 linhas. Não use hashtags, markdown, URLs, links ou placeholders como [link] ou {link}. Personalize com o nome do destinatário.\n\n${partes.join("\n")}`,
        en: `Generate ONE short, cordial, natural WhatsApp message in English for the customer. Max 4 lines. No hashtags, markdown, URLs, links, or placeholders like [link] or {link}. Personalize with the recipient's name.\n\n${partes.join("\n")}`,
      });
      const system = pickByAiLang(lang, {
        es: "Redactas mensajes de WhatsApp objetivos y humanos en Español. Nunca incluyas URLs, enlaces ni marcadores — el sistema adjunta los enlaces automáticamente.",
        pt: "Você redige mensagens de WhatsApp objetivas e humanas em Português. Nunca inclua URLs, links ou placeholders — o sistema anexa links automaticamente.",
        en: "You write clear, human WhatsApp messages in English. Never include URLs, links, or placeholders — the system appends links automatically.",
      });
      const raw = await lovableAiChat(
        [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        {
          temperature: 0.35,
          maxTokens: 320,
          reasoningEffort: "low",
          telemetry: {
            companyId,
            userId,
            feature: "agendamentos_ai",
            priority: 1,
          },
        },
      );
      const texto = raw
        .replace(/https?:\/\/\S+/gi, "")
        .replace(/\[(link|url)[^\]]*\]/gi, "")
        .replace(/\{\{?\s*(link|url)[^}]*\}?\}/gi, "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return { texto };
    } catch (err: any) {
      console.error("[agendamentos] gerarTextoAgendamento error:", err?.message || err);
      return {
        texto: "",
        error: "No se pudo generar el texto con IA.",
      };
    }
  });

export const listLeadsForPicker = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { data } = await supabase
      .from("crm_cards")
      .select("id,numero,nome")
      .eq("company_id", companyId)
      .order("ultima_em", { ascending: false })
      .limit(500);
    return data ?? [];
  });

/** Equipe da empresa + horários individuais de atendimento (nulo = herda o da empresa). */
export const listProfissionais = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: membros }, { data: cfg }] = await Promise.all([
      supabaseAdmin
        .from("company_user")
        .select("user_id, role, horarios, profiles(nome, avatar_url)")
        .eq("company_id", companyId)
        .eq("ativo", true),
      supabaseAdmin
        .from("agent_config")
        .select("horarios_atendimento")
        .eq("company_id", companyId)
        .limit(1)
        .maybeSingle(),
    ]);
    return {
      empresa: (cfg as any)?.horarios_atendimento ?? null,
      membros: (membros ?? []).map((m: any) => ({
        user_id: m.user_id,
        nome: m.profiles?.nome || "Sem nome",
        avatar_url: m.profiles?.avatar_url ?? null,
        role: m.role,
        horarios: m.horarios ?? null,
      })),
    };
  });

/** Salva os horários de atendimento de um profissional (null = volta a herdar da empresa). */
export const saveProfissionalHorarios = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { user_id: string; horarios: any | null }) => {
    const h = d?.horarios;
    let horarios: any = null;
    if (h && typeof h === "object" && !Array.isArray(h)) {
      const hhmm = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
      let timezone = typeof h.timezone === "string" ? h.timezone.trim().slice(0, 64) : "America/Sao_Paulo";
      try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); } catch { timezone = "America/Sao_Paulo"; }
      const diasIn = h.dias && typeof h.dias === "object" && !Array.isArray(h.dias) ? h.dias : {};
      const dias: Record<string, any> = {};
      for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
        const day = diasIn[k];
        if (!day || typeof day !== "object" || Array.isArray(day)) { dias[k] = null; continue; }
        const abre = hhmm(day.abre); const fecha = hhmm(day.fecha);
        if (!abre || !fecha) { dias[k] = null; continue; }
        dias[k] = { abre, fecha, pausa_ativa: day.pausa_ativa === true, pausa_abre: hhmm(day.pausa_abre) ?? "12:00", pausa_fecha: hhmm(day.pausa_fecha) ?? "13:00" };
      }
      horarios = { enabled: h.enabled === true, timezone, dias };
    }
    return { user_id: typeof d?.user_id === "string" ? d.user_id.trim().slice(0, 64) : "", horarios };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(
      supabase,
      companyId,
      userId,
      "crm.view",
      "Sem permissão para editar horários de atendimento.",
    );
    if (data.user_id !== userId) {
      await assertPermission(
        supabase,
        companyId,
        userId,
        "configuracoes.team",
        "Permiso insuficiente: solo administradores pueden modificar horarios de otros profesionales.",
      );
    }
    await assertCompanyCanWrite(companyId);
    if (!data.user_id) throw new Error("Profissional inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("company_user")
      .update({ horarios: data.horarios })
      .eq("company_id", companyId)
      .eq("user_id", data.user_id)
      .eq("ativo", true);
    if (error) {
      console.error("[saveProfissionalHorarios] Erro ao salvar horários:", error.message);
      throw new Error("Falha ao salvar horários do profissional.");
    }
    return { ok: true };
  });

/** Compromissos já ocupados num dia (empresa + profissional + Google Agenda). */
export const getOcupacaoDia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { inicio: string; fim: string; profissional_id?: string | null; ignore_id?: string | null }) => ({
    inicio: typeof d?.inicio === "string" ? d.inicio.trim().slice(0, 64) : "",
    fim: typeof d?.fim === "string" ? d.fim.trim().slice(0, 64) : "",
    profissional_id: typeof d?.profissional_id === "string" ? d.profissional_id.trim().slice(0, 64) || null : null,
    ignore_id: typeof d?.ignore_id === "string" ? d.ignore_id.trim().slice(0, 64) || null : null,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    let q = supabase
      .from("mensagem_agendada")
      .select("id,agendado_para,duracao_min,profissional_id")
      .eq("company_id", companyId)
      .eq("tipo", "compromisso")
      .neq("status", "cancelado")
      .gte("agendado_para", data.inicio)
      .lte("agendado_para", data.fim);
    if (data.profissional_id) q = q.eq("profissional_id", data.profissional_id);
    if (data.ignore_id) q = q.neq("id", data.ignore_id);
    const { data: rows } = await q;
    const ocupados = (rows ?? []).map((r: any) => ({
      inicio: r.agendado_para,
      fim: new Date(new Date(r.agendado_para).getTime() + (r.duracao_min || 30) * 60_000).toISOString(),
    }));
    // Google Agenda conectada
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { getFreeBusy } = await import("./google.server");
      const busy = await getFreeBusy(supabaseAdmin as any, companyId, data.inicio, data.fim);
      for (const b of busy ?? []) {
        if (b?.start && b?.end) ocupados.push({ inicio: b.start, fim: b.end });
      }
    } catch {
      /* Google não conectado — ignora */
    }
    return ocupados;
  });

/** Marca presença do cliente num compromisso. */
export const setPresenca = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; presenca: "compareceu" | "faltou" | null }) => ({
    id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) : "",
    presenca: d?.presenca === "compareceu" || d?.presenca === "faltou" ? d.presenca : null,
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(
      supabase,
      companyId,
      userId,
      "crm.view",
      "Sem permissão para atualizar presença de agendamentos.",
    );
    await assertCompanyCanWrite(companyId);
    if (!data.id) throw new Error("ID de agendamento inválido.");
    const { error } = await supabase
      .from("mensagem_agendada")
      .update({ presenca: data.presenca })
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) {
      console.error("[setPresenca] Erro ao atualizar presença:", error.message);
      throw new Error("Falha ao atualizar presença.");
    }

    try {
      const { data: apptMeta } = await (supabase as any)
        .from("mensagem_agendada")
        .select("numero, card_id, nome_lead, titulo")
        .eq("id", data.id)
        .eq("company_id", companyId)
        .maybeSingle();

      const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
        "@/lib/automations/events.server"
      );
      await dispatchDomainEvent({
        name: "appointment.status_changed.v1",
        companyId,
        entity: { type: "appointment", id: data.id },
        source: "agendamentos",
        payload: {
          appointmentId: data.id,
          status: data.presenca || "alterado",
          phone: apptMeta?.numero || null,
          externalConversationId: apptMeta?.numero || null,
          cardId: apptMeta?.card_id || null,
          name: apptMeta?.nome_lead || null,
          service: apptMeta?.titulo || null,
        },
      });
      await drainImmediateAutomationJobs({ workerId: "hot_agenda_status", maxJobs: 8, maxTimeMs: 3000 });
    } catch (autoErr) {
      console.warn("[agendamentos.automation.status]", autoErr);
    }

    return { ok: true };
  });
