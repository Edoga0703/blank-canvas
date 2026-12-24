import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

/** Resume a conversa de um contato com IA (plugin "Resumo Automático"). */
export const resumirConversa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; language?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const numero = String(data.numero ?? "").trim();
    if (!numero) throw new Error("Número inválido.");
    const cid = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanUseAi } = await import("./billing/access.server");
    await assertCompanyCanUseAi(cid);

    const { capacidadeAtiva } = await import("@/lib/plugin-gate.server");
    if (!(await capacidadeAtiva(context.supabase, cid, "ia-resumo"))) {
      throw new Error("Instale o plugin Resumo Automático na Loja de Plugins.");
    }

    const { data: msgs, error } = await context.supabase
      .from("mensagens")
      .select("texto,direcao,autor,created_at")
      .eq("company_id", cid)
      .eq("numero", numero)
      .order("created_at", { ascending: false })
      .limit(120);
    if (error) throw error;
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
      .slice(-12000);

    const [{ lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
      import("./lovable-ai.server"),
      import("./ai-language.server"),
    ]);
    const lang = await resolveCompanyAiLanguage(context.supabase, cid, data.language);
    const system = pickByAiLang(lang, {
      es:
        "Resumes conversaciones de atención al cliente para el equipo. " +
        "Responde estrictamente en Español, objetivo, en este formato:\n" +
        "**Resumen:** 2-3 frases de lo que el cliente quiere y lo que ocurrió.\n" +
        "**Pendientes:** qué falta por resolver (o 'ninguno').\n" +
        "**Próximo paso sugerido:** 1 acción concreta para el agente.",
      pt:
        "Você resume conversas de atendimento ao cliente para a equipe. " +
        "Responda estritamente em português (pt-BR), objetivo, neste formato:\n" +
        "**Resumo:** 2-3 frases do que o cliente quer e o que aconteceu.\n" +
        "**Pendências:** o que falta resolver (ou 'nenhuma').\n" +
        "**Próximo passo sugerido:** 1 ação concreta para o atendente.",
      en:
        "You summarize customer support conversations for the team. " +
        "Reply strictly in English, concisely, in this format:\n" +
        "**Summary:** 2-3 sentences of what the customer wants and what happened.\n" +
        "**Pending:** what remains to be resolved (or 'none').\n" +
        "**Suggested next step:** 1 concrete action for the agent.",
    });

    const resumo = await lovableAiChat(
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
          feature: "chat_summary",
          priority: 1,
        },
      },
    );

    return { ok: true as const, resumo };
  });
