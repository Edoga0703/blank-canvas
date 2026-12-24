import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export type Humor = "positivo" | "neutro" | "negativo";

/** Analisa o sentimento do cliente na conversa (plugin "Análise de Sentimento"). */
export const analisarSentimento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; language?: string | null }) => {
    const numero = typeof d?.numero === "string" ? d.numero.trim().slice(0, 64) : "";
    if (!numero) throw new Error("Número inválido.");
    return {
      numero,
      language: typeof d?.language === "string" && d.language.trim() ? d.language.trim().slice(0, 12) : null,
    };
  })
  .handler(async ({ context, data }) => {
    const numero = data.numero;
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);

    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "conversas.view");

    const { assertCompanyCanWrite, assertCompanyCanUseAi } = await import("@/lib/billing/access.server");
    await assertCompanyCanWrite(cid);
    await assertCompanyCanUseAi(cid);

    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
    if (!(await capacidadeAtiva(context.supabase, cid, "ia-sentimento"))) {
      throw new Error("Instale o plugin Análise de Sentimento na Loja de Plugins.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: compBilling } = await (supabaseAdmin as any)
      .from("company")
      .select("creditos_saldo")
      .eq("id", cid)
      .maybeSingle();
    if (!compBilling || Number(compBilling.creditos_saldo ?? 0) <= 0) {
      return { ok: false as const, erro: "Saldo de créditos de IA esgotado. Recarregue seus créditos para continuar." };
    }

    const { data: msgs, error } = await context.supabase
      .from("mensagens")
      .select("texto,direcao,autor,created_at")
      .eq("company_id", cid)
      .eq("numero", numero)
      .order("created_at", { ascending: false })
      .limit(80);
    if (error) {
      console.error("[analisarSentimento] DB error:", error.message);
      throw new Error("Não foi possível carregar as mensagens da conversa.");
    }
    if (!msgs?.length) return { ok: false as const, erro: "Esta conversa aún no tiene mensajes." };

    const linhas = msgs
      .slice()
      .reverse()
      .map((m: any) => {
        const quem = m.direcao === "saida" ? (m.autor === "ia" ? "IA" : "Agente") : "Cliente";
        const texto = String(m.texto ?? "").trim() || "[archivo/media]";
        return `${quem}: ${texto}`;
      })
      .join("\n")
      .slice(-10000);

    const [{ lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
      import("./lovable-ai.server"),
      import("./ai-language.server"),
    ]);
    const lang = await resolveCompanyAiLanguage(context.supabase, cid, data.language);
    const system = pickByAiLang(lang, {
      es:
        "Evalúas el sentimiento del CLIENTE en conversaciones de atención. " +
        "Responde ÚNICAMENTE un JSON válido, sin texto adicional, en el formato: " +
        '{"humor":"positivo|neutro|negativo","nota":0-10,"risco":true|false,"motivo":"1 frase en Español","sinais":["hasta 3 fragmentos cortos en Español"]}. ' +
        '"risco" = true cuando haya señal de insatisfacción seria, amenaza de cancelación o reclamo grave.',
      pt:
        "Você avalia o sentimento do CLIENTE em conversas de atendimento. " +
        "Responda SOMENTE um JSON válido, sem texto extra, no formato: " +
        '{"humor":"positivo|neutro|negativo","nota":0-10,"risco":true|false,"motivo":"1 frase em pt-BR","sinais":["até 3 trechos curtos"]}. ' +
        '"risco" = true quando há sinal de insatisfação séria, ameaça de cancelamento ou reclamação grave.',
      en:
        "You evaluate CUSTOMER sentiment in support conversations. " +
        "Reply ONLY with valid JSON, no extra text, in the format: " +
        '{"humor":"positivo|neutro|negativo","nota":0-10,"risco":true|false,"motivo":"1 sentence in English","sinais":["up to 3 short excerpts in English"]}. ' +
        '"risco" = true when there are signs of serious dissatisfaction, cancellation threat, or severe complaint.',
    });

    const bruto = await lovableAiChat(
      [
        { role: "system", content: system },
        { role: "user", content: linhas },
      ],
      {
        provider: "openai",
        model: "gpt-4o-mini",
        telemetry: {
          companyId: cid,
          userId: context.userId,
          feature: "chat_sentiment",
          priority: 1,
        },
      },
    );

    let parsed: any = null;
    try {
      const m = String(bruto).match(/\{[\s\S]*\}/);
      parsed = m ? JSON.parse(m[0]) : null;
    } catch {
      parsed = null;
    }
    if (!parsed) return { ok: false as const, erro: "Não foi possível analisar agora. Tente novamente." };

    const humor: Humor =
      parsed.humor === "positivo" || parsed.humor === "negativo" ? parsed.humor : "neutro";
    const nota = Math.max(0, Math.min(10, Number(parsed.nota) || 5));
    const sinais = Array.isArray(parsed.sinais)
      ? parsed.sinais.slice(0, 3).map((s: any) => String(s))
      : [];

    return {
      ok: true as const,
      humor,
      nota,
      risco: !!parsed.risco,
      motivo: String(parsed.motivo ?? ""),
      sinais,
    };
  });
