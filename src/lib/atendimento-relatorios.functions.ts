import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export type AtendimentoSituacao = "resolvido" | "pendente";
export type AtendimentoSugestao = {
  solicitacao: string;
  resolucao: string;
  situacao: AtendimentoSituacao;
};

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertIsoDay(val: unknown, label: string): string {
  const s = typeof val === "string" ? val.trim() : "";
  if (!ISO_DAY_RE.test(s)) throw new Error(`Data inválida (${label}).`);
  return s;
}

function isManagementRole(role: string): boolean {
  return role === "owner" || role === "admin" || role === "super_admin";
}

async function operationalContext(supabase: any, userId: string) {
  const companyId = await resolveCompanyIdCached(supabase, userId);
  const [{ data: company }, { data: membership }, { data: superRole }] = await Promise.all([
    supabase.from("company").select("atendimento_operacional, status_cobranca").eq("id", companyId).maybeSingle(),
    supabase.from("company_user").select("role").eq("company_id", companyId).eq("user_id", userId).eq("ativo", true).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle(),
  ]);
  const allowed =
    Boolean(company?.atendimento_operacional) ||
    company?.status_cobranca === "cortesia" ||
    Boolean(superRole?.role);
  if (!allowed) {
    throw new Error("REPORT_MODULE_DISABLED");
  }
  const role = superRole?.role ? "super_admin" : String(membership?.role ?? "atendente");
  return { companyId, role };
}

export const sugerirRelatorioAtendimento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; language?: string | null }) => ({
    numero: typeof d?.numero === "string" ? d.numero.trim().slice(0, 64) : "",
    language: typeof d?.language === "string" ? d.language.trim().slice(0, 16) || null : null,
  }))
  .handler(async ({ context, data }): Promise<AtendimentoSugestao> => {
    const numero = String(data.numero ?? "").trim();
    if (!numero) throw new Error("Conversación inválida.");
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conversas.view");
    const { assertCompanyCanUseAi } = await import("./billing/access.server");
    await assertCompanyCanUseAi(companyId);
    const { data: mensagens } = await context.supabase
      .from("mensagens")
      .select("texto,direcao,autor,created_at")
      .eq("company_id", companyId)
      .eq("numero", numero)
      .order("created_at", { ascending: false })
      .limit(120);
    if (!mensagens?.length) return { solicitacao: "", resolucao: "", situacao: "pendente" };
    const historico = mensagens.slice().reverse().map((m: any) =>
      `${m.direcao === "entrada" ? "Cliente" : m.autor === "ia" ? "IA" : "Agente"}: ${String(m.texto ?? "[media]").trim()}`,
    ).join("\n").slice(-14000);
    const [{ lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
      import("./lovable-ai.server"),
      import("./ai-language.server"),
    ]);
    const lang = await resolveCompanyAiLanguage(context.supabase, companyId, data.language);
    const system = pickByAiLang(lang, {
      es: "Analiza la atención sin inventar hechos. Devuelve únicamente JSON válido con `solicitacao` (en Español), `resolucao` (en Español) y `situacao` ('resolvido' o 'pendente'). Si algo no está claro, deja el texto vacío o marca pendente.",
      pt: "Analise o atendimento sem inventar fatos. Retorne somente JSON válido com solicitacao (em Português), resolucao (em Português) e situacao ('resolvido' ou 'pendente'). Se algo não estiver claro, deixe o texto vazio ou marque pendente.",
      en: "Analyze the support conversation without inventing facts. Return only valid JSON with `solicitacao` (in English), `resolucao` (in English), and `situacao` ('resolvido' or 'pendente'). If unclear, leave text empty or mark pendente.",
    });
    const resposta = await lovableAiChat(
      [
        { role: "system", content: system },
        { role: "user", content: historico },
      ],
      {
        provider: "openai",
        model: "gpt-4o-mini",
        telemetry: {
          companyId,
          userId: context.userId,
          feature: "atendimento_relatorio",
          priority: 1,
        },
      },
    );
    try {
      const clean = resposta.replace(/^```json\s*|\s*```$/g, "").trim();
      const parsed = JSON.parse(clean);
      return {
        solicitacao: String(parsed.solicitacao ?? "").slice(0, 2000),
        resolucao: String(parsed.resolucao ?? "").slice(0, 2000),
        situacao: parsed.situacao === "resolvido" ? "resolvido" : "pendente",
      };
    } catch {
      return { solicitacao: "", resolucao: "", situacao: "pendente" };
    }
  });

export const salvarRelatorioAtendimento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    numero: string; contatoNome?: string | null; solicitacao: string; resolucao: string;
    situacao: AtendimentoSituacao; pendenteCom?: string | null; aiSugerido?: boolean;
  }) => {
    const numero = typeof d?.numero === "string" ? d.numero.trim().slice(0, 64) : "";
    if (!numero) throw new Error("Número de conversa obrigatório.");
    const solicitacao = typeof d?.solicitacao === "string" ? d.solicitacao.trim().slice(0, 4000) : "";
    const resolucao = typeof d?.resolucao === "string" ? d.resolucao.trim().slice(0, 4000) : "";
    const situacao: AtendimentoSituacao = d?.situacao === "resolvido" ? "resolvido" : "pendente";
    return {
      numero,
      contatoNome: typeof d?.contatoNome === "string" ? d.contatoNome.trim().slice(0, 200) || null : null,
      solicitacao,
      resolucao,
      situacao,
      pendenteCom: typeof d?.pendenteCom === "string" ? d.pendenteCom.trim().slice(0, 64) || null : null,
      aiSugerido: d?.aiSugerido === true,
    };
  })
  .handler(async ({ context, data }) => {
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "conversas.view");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { data: card } = await context.supabase.from("crm_cards")
      .select("id,owner_id,department_id,primeiro_contato_em")
      .eq("company_id", companyId).eq("numero", data.numero)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await context.supabase.from("atendimento_relatorio").insert({
      company_id: companyId,
      card_id: card?.id ?? null,
      numero: data.numero,
      contato_nome: data.contatoNome ?? null,
      solicitacao: data.solicitacao,
      resolucao: data.resolucao,
      situacao: data.situacao,
      resolvido_por: data.situacao === "resolvido" ? context.userId : null,
      pendente_com: data.situacao === "pendente" ? (data.pendenteCom ?? card?.owner_id ?? context.userId) : null,
      setor_id: card?.department_id ?? null,
      atendente_id: card?.owner_id ?? context.userId,
      criado_por: context.userId,
      iniciado_em: card?.primeiro_contato_em ?? null,
      ai_sugerido: data.aiSugerido === true,
    });
    if (error) {
      console.error("[salvarRelatorioAtendimento] insert error:", error.message);
      throw new Error("Não foi possível salvar o relatório de atendimento.");
    }
    return { ok: true };
  });

export const listarRelatoriosAtendimento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { de: string; ate: string; atendenteId?: string | null; situacao?: string | null; tzOffsetMin?: number | null }) => ({
    de: typeof d?.de === "string" ? d.de.trim().slice(0, 16) : "",
    ate: typeof d?.ate === "string" ? d.ate.trim().slice(0, 16) : "",
    atendenteId: typeof d?.atendenteId === "string" ? d.atendenteId.trim().slice(0, 64) || null : null,
    situacao: d?.situacao === "resolvido" || d?.situacao === "pendente" || d?.situacao === "em_atendimento" || d?.situacao === "aguardando" ? d.situacao : null,
    tzOffsetMin:
      typeof d?.tzOffsetMin === "number" && Number.isFinite(d.tzOffsetMin)
        ? Math.max(-840, Math.min(840, Math.trunc(d.tzOffsetMin)))
        : 0,
  }))
  .handler(async ({ context, data }) => {
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "relatorios.view");
    const de = assertIsoDay(data?.de, "de");
    const ate = assertIsoDay(data?.ate, "ate");
    const tzMs = (data.tzOffsetMin ?? 0) * 60_000;
    const [y1, m1, d1] = de.split("-").map(Number);
    const [y2, m2, d2] = ate.split("-").map(Number);
    const inicio = new Date(Date.UTC(y1, m1 - 1, d1, 0, 0, 0, 0) + tzMs).toISOString();
    const fim = new Date(Date.UTC(y2, m2 - 1, d2, 23, 59, 59, 999) + tzMs).toISOString();
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [rows, { data: members }, { data: departments }] = await Promise.all([
      fetchPagedRows<any>(
        () => {
          let q = context.supabase
            .from("atendimento_relatorio")
            .select("*")
            .eq("company_id", companyId)
            .gte("finalizado_em", inicio)
            .lte("finalizado_em", fim);
          if (data.atendenteId) q = q.eq("atendente_id", data.atendenteId);
          if (data.situacao) q = q.eq("situacao", data.situacao);
          return q
            .order("finalizado_em", { ascending: false })
            .order("id", { ascending: false });
        },
        { maxRows: 10_000, pageSize: 1000 },
      ),
      context.supabase.from("company_user").select("user_id").eq("company_id", companyId).eq("ativo", true),
      context.supabase.from("department").select("id,nome").eq("company_id", companyId),
    ]);
    const ids = (members ?? []).map((m: any) => m.user_id).filter(Boolean);
    const { data: perfis } = ids.length
      ? await context.supabase.from("profiles").select("user_id,nome,email").in("user_id", ids)
      : { data: [] as any[] };
    const perfilMap = new Map((perfis ?? []).map((p: any) => [p.user_id, p.nome || p.email || "Usuário"]));
    const people = ids.map((id: string) => ({ id, nome: perfilMap.get(id) ?? "Usuário" }));
    const names = new Map(people.map((p: any) => [p.id, p.nome]));
    const sectors = new Map((departments ?? []).map((d: any) => [d.id, d.nome]));
    return {
      atendentes: people,
      rows: (rows ?? []).map((r: any) => ({
        ...r,
        atendente_nome: names.get(r.atendente_id) ?? "—",
        resolvido_por_nome: names.get(r.resolvido_por) ?? "—",
        pendente_com_nome: names.get(r.pendente_com) ?? "—",
        setor_nome: sectors.get(r.setor_id) ?? "—",
      })),
    };
  });

// ---------------- Panorama em tempo real ----------------

export type PanoramaRow = {
  numero: string; cliente: string; solicitacao: string; andamento: string;
  situacao: "resolvido" | "pendente" | "em_atendimento" | "aguardando";
  atendente_nome: string; responsavel_nome: string; setor_nome: string;
  ultima_em: string | null; ultima_direcao: string | null; origem: "relatorio" | "ia" | "—";
  finalizado_em: string | null;
};

export const panoramaAtendimentos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { de: string; ate: string; atendenteId?: string | null; situacao?: string | null; tzOffsetMin?: number | null }) => ({
    de: typeof d?.de === "string" ? d.de.trim().slice(0, 16) : "",
    ate: typeof d?.ate === "string" ? d.ate.trim().slice(0, 16) : "",
    atendenteId: typeof d?.atendenteId === "string" ? d.atendenteId.trim().slice(0, 64) || null : null,
    situacao: d?.situacao === "resolvido" || d?.situacao === "pendente" || d?.situacao === "em_atendimento" || d?.situacao === "aguardando" ? d.situacao : null,
    tzOffsetMin:
      typeof d?.tzOffsetMin === "number" && Number.isFinite(d.tzOffsetMin)
        ? Math.max(-840, Math.min(840, Math.trunc(d.tzOffsetMin)))
        : 0,
  }))
  .handler(async ({ context, data }) => {
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "relatorios.view");
    const de = assertIsoDay(data?.de, "de");
    const ate = assertIsoDay(data?.ate, "ate");
    const tzMs = (data.tzOffsetMin ?? 0) * 60_000;
    const [y1, m1, d1] = de.split("-").map(Number);
    const [y2, m2, d2] = ate.split("-").map(Number);
    const inicio = new Date(Date.UTC(y1, m1 - 1, d1, 0, 0, 0, 0) + tzMs).toISOString();
    const fim = new Date(Date.UTC(y2, m2 - 1, d2, 23, 59, 59, 999) + tzMs).toISOString();

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const [cards, relatorios, { data: members }, { data: departments }] = await Promise.all([
      fetchPagedRows<any>(
        () =>
          context.supabase
            .from("crm_cards")
            .select("id,numero,nome,owner_id,department_id,status,ultima_em,ultima_direcao,ultima_mensagem,primeiro_contato_em")
            .eq("company_id", companyId)
            .gte("ultima_em", inicio)
            .lte("ultima_em", fim)
            .order("ultima_em", { ascending: false })
            .order("id", { ascending: true }),
        { maxRows: 50_000, pageSize: 1000 },
      ),
      fetchPagedRows<any>(
        () =>
          context.supabase
            .from("atendimento_relatorio")
            .select("*")
            .eq("company_id", companyId)
            .gte("finalizado_em", inicio)
            .lte("finalizado_em", fim)
            .order("finalizado_em", { ascending: false })
            .order("id", { ascending: false }),
        { maxRows: 20_000, pageSize: 1000 },
      ),
      context.supabase.from("company_user").select("user_id").eq("company_id", companyId).eq("ativo", true),
      context.supabase.from("department").select("id,nome").eq("company_id", companyId),
    ]);

    // Consultar atendimento_live_analise por lotes de números dos cards do período (evita truncamiento de 1,000 filas)
    const uniqueCardNums = Array.from(new Set((cards ?? []).map((c: any) => c.numero).filter(Boolean)));
    const analises: any[] = [];
    for (let i = 0; i < uniqueCardNums.length; i += 200) {
      const slice = uniqueCardNums.slice(i, i + 200);
      const { data: chunkAnalises } = await context.supabase
        .from("atendimento_live_analise")
        .select("*")
        .eq("company_id", companyId)
        .in("numero", slice);
      if (chunkAnalises?.length) analises.push(...chunkAnalises);
    }

    const ids = (members ?? []).map((m: any) => m.user_id).filter(Boolean);
    const { data: perfis } = ids.length
      ? await context.supabase.from("profiles").select("user_id,nome,email").in("user_id", ids)
      : { data: [] as any[] };
    const names = new Map((perfis ?? []).map((p: any) => [p.user_id, p.nome || p.email || "Usuário"]));
    const people = ids.map((id: string) => ({ id, nome: names.get(id) ?? "Usuário" }));
    const sectors = new Map((departments ?? []).map((d: any) => [d.id, d.nome]));
    const relPorNumero = new Map<string, any>();
    for (const r of relatorios ?? []) if (!relPorNumero.has(r.numero)) relPorNumero.set(r.numero, r);
    const aiPorNumero = new Map<string, any>((analises ?? []).map((a: any) => [a.numero, a]));

    const filteredCards = data.atendenteId
      ? ((cards ?? []) as any[]).filter((c: any) => c.owner_id === data.atendenteId)
      : ((cards ?? []) as any[]);
    let rows: PanoramaRow[] = filteredCards.map((c: any) => {
      const rel = relPorNumero.get(c.numero);
      const ia = aiPorNumero.get(c.numero);
      const situacao: PanoramaRow["situacao"] = rel
        ? (rel.situacao === "resolvido" ? "resolvido" : "pendente")
        : (c.owner_id ? "em_atendimento" : "aguardando");
      return {
        numero: c.numero,
        cliente: c.nome || c.numero,
        solicitacao: rel?.solicitacao || ia?.solicitacao || "",
        andamento: rel?.resolucao || ia?.andamento || String(c.ultima_mensagem ?? ""),
        situacao,
        atendente_nome: c.owner_id ? (names.get(c.owner_id) ?? "—") : "—",
        responsavel_nome: rel
          ? (names.get(rel.situacao === "resolvido" ? rel.resolvido_por : rel.pendente_com) ?? "—")
          : (c.owner_id ? (names.get(c.owner_id) ?? "—") : ""),
        setor_nome: sectors.get(c.department_id) ?? "—",
        ultima_em: c.ultima_em ?? null,
        ultima_direcao: c.ultima_direcao ?? null,
        origem: rel ? "relatorio" : ia ? "ia" : "—",
        finalizado_em: rel?.finalizado_em ?? null,
      };
    });
    if (data.situacao) rows = rows.filter((r) => r.situacao === data.situacao);

    return {
      atendentes: people,
      rows,
      resumo: {
        total: rows.length,
        resolvidos: rows.filter((r) => r.situacao === "resolvido").length,
        pendentes: rows.filter((r) => r.situacao === "pendente").length,
        emAtendimento: rows.filter((r) => r.situacao === "em_atendimento").length,
        aguardando: rows.filter((r) => r.situacao === "aguardando").length,
      },
    };
  });

export const analisarAtendimentosAtivos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { de?: string; ate?: string; offset?: number; limite?: number; somentePendentes?: boolean; tzOffsetMin?: number | null }) => ({
    de: typeof d?.de === "string" ? d.de.trim().slice(0, 16) || undefined : undefined,
    ate: typeof d?.ate === "string" ? d.ate.trim().slice(0, 16) || undefined : undefined,
    offset: Number.isFinite(Number(d?.offset)) ? Math.min(Math.max(Math.floor(Number(d?.offset)), 0), 100000) : 0,
    limite: Number.isFinite(Number(d?.limite ?? 10)) ? Math.min(Math.max(Math.floor(Number(d?.limite ?? 10)), 1), 20) : 10,
    somentePendentes: d?.somentePendentes === false ? false : true,
    tzOffsetMin:
      typeof d?.tzOffsetMin === "number" && Number.isFinite(d.tzOffsetMin)
        ? Math.max(-840, Math.min(840, Math.trunc(d.tzOffsetMin)))
        : 0,
  }))
  .handler(async ({ context, data }) => {
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "relatorios.view");
    const { assertCompanyCanUseAi } = await import("./billing/access.server");
    await assertCompanyCanUseAi(companyId);
    const limite = Number.isFinite(Number(data?.limite ?? 10)) ? Math.min(Math.max(Math.floor(Number(data?.limite ?? 10)), 1), 20) : 10;
    const offset = Number.isFinite(Number(data?.offset ?? 0)) ? Math.max(Math.floor(Number(data?.offset ?? 0)), 0) : 0;
    const tzMs = (data.tzOffsetMin ?? 0) * 60_000;
    let inicio: string | null = null;
    if (data.de) {
      const [y1, m1, d1] = assertIsoDay(data.de, "de").split("-").map(Number);
      inicio = new Date(Date.UTC(y1, m1 - 1, d1, 0, 0, 0, 0) + tzMs).toISOString();
    }
    let fim: string | null = null;
    if (data.ate) {
      const [y2, m2, d2] = assertIsoDay(data.ate, "ate").split("-").map(Number);
      fim = new Date(Date.UTC(y2, m2 - 1, d2, 23, 59, 59, 999) + tzMs).toISOString();
    }

    let cardsQuery = context.supabase.from("crm_cards")
      .select("numero,nome,ultima_em", { count: "exact" }).eq("company_id", companyId)
      .not("ultima_em", "is", null).order("ultima_em", { ascending: false });
    if (inicio) cardsQuery = cardsQuery.gte("ultima_em", inicio);
    if (fim) cardsQuery = cardsQuery.lte("ultima_em", fim);
    const { data: cards, count } = await cardsQuery.range(offset, offset + limite - 1);
    const batchNums = Array.from(new Set((cards ?? []).map((c: any) => c.numero).filter(Boolean)));
    const { data: analises } = batchNums.length
      ? await context.supabase
          .from("atendimento_live_analise")
          .select("numero,ultima_em_analisada")
          .eq("company_id", companyId)
          .in("numero", batchNums)
      : { data: [] as any[] };
    const analisado = new Map((analises ?? []).map((a: any) => [a.numero, a.ultima_em_analisada]));
    const selecionados = data.somentePendentes === false ? (cards ?? []) : (cards ?? []).filter((c: any) => {
      const prev = analisado.get(c.numero);
      return !prev || new Date(c.ultima_em) > new Date(prev);
    });
    const { analyzeOperationalCards } = await import("./atendimento-live-analysis.server");
    const result = await analyzeOperationalCards(context.supabase, companyId, selecionados);
    return { ...result, total: count ?? 0, proximoOffset: offset + (cards?.length ?? 0) };
  });

export const listarContatosEnvioRelatorio = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { companyId } = await operationalContext(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "relatorios.view");
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const data = await fetchPagedRows<any>(
      () =>
        context.supabase
          .from("crm_cards")
          .select("id,numero,nome")
          .eq("company_id", companyId)
          .not("numero", "like", "%@g.us%")
          .order("nome", { ascending: true })
          .order("id", { ascending: true }),
      { maxRows: 50_000, pageSize: 1000 },
    );
    return data.map((card: any) => ({ id: card.id, numero: card.numero, nome: card.nome }));
  });
