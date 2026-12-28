type AnalysisCard = { numero: string; nome?: string | null; ultima_em: string };

export async function analyzeOperationalCards(supabase: any, companyId: string, cards: AnalysisCard[]) {
  if (!cards?.length) return { analisados: 0, falhas: 0 };
  const [{ companyCanWrite }, { lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
    import("./billing/access.server"),
    import("./lovable-ai.server"),
    import("./ai-language.server"),
  ]);

  if (!(await companyCanWrite(companyId))) {
    return { analisados: 0, falhas: 0, skipped: "billing_blocked" as const };
  }

  const { data: comp } = await supabase
    .from("company")
    .select("creditos_saldo")
    .eq("id", companyId)
    .maybeSingle();
  if (Number((comp as any)?.creditos_saldo ?? 0) <= 0) {
    return { analisados: 0, falhas: 0, skipped: "no_credits" as const };
  }

  const lang = await resolveCompanyAiLanguage(supabase, companyId);
  const systemPrompt = pickByAiLang(lang, {
    es: 'Monitoreas atenciones en tiempo real. No inventes hechos. Responde SOLO JSON válido en español: {"solicitacao":"qué pidió el cliente","andamento":"qué se hizo o qué falta","situacao":"resolvido"|"pendente"}.',
    pt: 'Você monitora atendimentos em tempo real. Não invente fatos. Responda só JSON válido em português: {"solicitacao":"o que o cliente pediu","andamento":"o que já foi feito ou o que falta","situacao":"resolvido"|"pendente"}.',
    en: 'You monitor live customer support conversations. Do not invent facts. Reply ONLY with valid JSON in English: {"solicitacao":"what the customer requested","andamento":"what was done or what is pending","situacao":"resolvido"|"pendente"}.',
  });

  let analisados = 0;
  let falhas = 0;

  for (const card of cards) {
    try {
      const { data: mensagens } = await supabase.from("mensagens")
        .select("texto,direcao,autor,created_at")
        .eq("company_id", companyId)
        .eq("numero", card.numero)
        .order("created_at", { ascending: false })
        .limit(40);
      if (!mensagens?.length) continue;
      const historico = mensagens.slice().reverse().map((m: any) =>
        `${m.direcao === "entrada" ? "Cliente" : m.autor === "ia" ? "IA" : "Agente"}: ${String(m.texto ?? "[media]").trim()}`,
      ).join("\n").slice(-8000);
      const resposta = await lovableAiChat(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: historico },
        ],
        {
          provider: "openai",
          model: "gpt-4o-mini",
          jsonMode: true,
          timeoutMs: 25_000,
          poolMaxWaitMs: 10_000,
          telemetry: { companyId, feature: "atendimento_live_analysis", priority: 2 },
        },
      );
      const parsed = JSON.parse(resposta.replace(/^```json\s*|\s*```$/g, "").trim());
      const { error } = await supabase.from("atendimento_live_analise").upsert({
        company_id: companyId,
        numero: card.numero,
        contato_nome: card.nome ?? null,
        solicitacao: String(parsed.solicitacao ?? "").slice(0, 2000),
        andamento: String(parsed.andamento ?? "").slice(0, 2000),
        situacao: parsed.situacao === "resolvido" ? "resolvido" : "em_andamento",
        ultima_em_analisada: card.ultima_em,
        analisado_em: new Date().toISOString(),
      }, { onConflict: "company_id,numero" });
      if (error) throw error;
      analisados += 1;
    } catch (error) {
      falhas += 1;
      console.error("[relatorio-ia] Falha ao analisar conversa", card.numero, error);
    }
  }
  return { analisados, falhas };
}