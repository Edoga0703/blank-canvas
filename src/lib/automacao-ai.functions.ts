import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Gera uma mensagem curta para régua de automação a partir de um prompt.
export const generateAutomacaoMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { prompt: string; contexto?: string; language?: string | null }) => {
    const prompt = typeof d?.prompt === "string" ? d.prompt.trim() : "";
    if (!prompt) throw new Error("Describe en el prompt lo que la IA debe generar.");
    return {
      prompt: prompt.slice(0, 2000),
      contexto: typeof d?.contexto === "string" ? d.contexto.slice(0, 500) : "",
      language: typeof d?.language === "string" && d.language.trim() ? d.language.trim().slice(0, 12) : null,
    };
  })
  .handler(async ({ context, data }) => {
    try {
      const { supabase, userId } = context;
      const { data: cu } = await supabase
        .from("company_user")
        .select("company_id")
        .eq("user_id", userId)
        .eq("ativo", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      let companyId = cu?.company_id as string | undefined;
      if (!companyId) {
        const { data: isSuper } = await supabase.rpc("is_super_admin");
        if (isSuper) {
          const { data: anyC } = await supabase.from("company").select("id").order("created_at", { ascending: true }).limit(1).maybeSingle();
          companyId = anyC?.id as string | undefined;
        }
      }
      if (!companyId) throw new Error("Empresa no encontrada.");

      const { getUserEffectivePermissions } = await import("./permissions.server");
      const resolvedPerms = await getUserEffectivePermissions(supabase, companyId, userId);
      if (!resolvedPerms.permissions["crm.edit_stages"] && !resolvedPerms.permissions["automacoes.manage"]) {
        return { texto: "", error: "Sin permiso para generar mensajes de automatización con IA." };
      }

      const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
      await assertCompanyCanWrite(companyId);

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: compBilling } = await (supabaseAdmin as any)
        .from("company")
        .select("creditos_saldo")
        .eq("id", companyId)
        .maybeSingle();
      if (!compBilling || Number(compBilling.creditos_saldo ?? 0) <= 0) {
        return { texto: "", error: "Saldo de créditos de IA agotado. Recarga tus créditos para continuar." };
      }

      const [{ lovableAiChat }, { resolveCompanyAiLanguage, pickByAiLang }] = await Promise.all([
        import("./lovable-ai.server"),
        import("./ai-language.server"),
      ]);
      const lang = await resolveCompanyAiLanguage(supabase, companyId, data.language);
      const sistema = pickByAiLang(lang, {
        es:
          "Generas UN único mensaje corto de WhatsApp (máx. 2–3 líneas), tono natural, humano y amigable, estrictamente en Español. " +
          "Usa las variables {{nome}}, {{valor}} o {{dias_sem_resposta}} cuando tenga sentido. " +
          "Responde ÚNICAMENTE con el mensaje final, sin comillas, sin explicaciones, sin prefijos.",
        pt:
          "Você gera UMA única mensagem de WhatsApp curta (máx. 2–3 linhas), tom natural, humano e amigável, em português do Brasil. " +
          "Use as variáveis {{nome}}, {{valor}} ou {{dias_sem_resposta}} quando fizer sentido. " +
          "Responda APENAS com a mensagem final, sem aspas, sem explicações, sem prefixos.",
        en:
          "You generate ONE short WhatsApp message (max 2–3 lines), natural, human and friendly tone, strictly in English. " +
          "Use the variables {{nome}}, {{valor}} or {{dias_sem_resposta}} when helpful. " +
          "Reply ONLY with the final message, without quotes, explanations, or prefixes.",
      });
      const user = data.contexto
        ? `Context: ${data.contexto}\n\nPrompt: ${data.prompt}`
        : data.prompt;
      const texto = await lovableAiChat(
        [
          { role: "system", content: sistema },
          { role: "user", content: user },
        ],
        {
          temperature: 0.35,
          maxTokens: 320,
          reasoningEffort: "low",
          telemetry: {
            companyId,
            userId,
            feature: "automacao_ai",
            priority: 1,
          },
        },
      );
      return { texto: (texto || "").trim() };
    } catch (err: any) {
      console.error("[automacao-ai] error:", err?.message || err);
      return {
        texto: "",
        error: "No se pudo generar el mensaje con IA.",
      };
    }
  });
