import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { phoneVariants } from "./br-phone";

export type AssistResult = { texto: string; error?: string };

function buildAssistPhoneCandidates(numero: string): string[] {
  const digits = String(numero || "").replace(/\D/g, "");
  return Array.from(new Set([numero, digits, digits ? `+${digits}` : "", ...phoneVariants(numero)])).filter(Boolean);
}

const ASSIST_CONFIG_CATEGORY = "__chat_assist_config__";
const ASSIST_CONFIG_SHORTCUT = "__ai_assist_rule__";

/** Verifica se a empresa está no plano Cortesia (recurso em teste). */
async function assertCortesia(companyId: string, userId?: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: sub }, { data: comp }, suRes] = await Promise.all([
    (supabaseAdmin as any)
      .from("subscription")
      .select("cortesia, status, plan:plan(slug)")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    (supabaseAdmin as any)
      .from("company")
      .select("status_cobranca")
      .eq("id", companyId)
      .maybeSingle(),
    userId
      ? (supabaseAdmin as any)
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .eq("role", "super_admin")
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const ok =
    !!suRes?.data ||
    (comp as any)?.status_cobranca === "cortesia" ||
    (!!sub && (sub.cortesia === true || (sub.plan as any)?.slug === "cortesia"));
  if (!ok) throw new Error("Recurso disponible solo para cuentas en el plan Cortesía.");
}

function idiomaLabel(code: string | null | undefined): string {
  const c = String(code || "").toLowerCase();
  if (c.startsWith("pt")) return "Portugués";
  if (c.startsWith("en")) return "Inglés";
  return "Español";
}

function buildSystemPrompt(
  fallbackLanguage: string,
  businessContext: string,
  savedRule: string | null,
  customInstruction?: string | null,
): string {
  const rules = [
    "Eres el copiloto de atención por chat para agentes humanos.",
    "REGLA CRÍTICA DE IDIOMA: Responde SIEMPRE en el MISMO idioma en que escribe el cliente en los últimos mensajes de la conversación (o en el idioma del borrador/instrucción si el chat está vacío).",
    `Solo si el idioma no es claro, usa como idioma por defecto: ${fallbackLanguage}. Nunca respondas en otro idioma diferente al de la conversación.`,
    "REGLA DE BREVEDAD Y ESTILO: Escribe mensajes concisos, naturales, humanos y directos al grano (máximo 1 a 3 líneas cortas de WhatsApp/chat, sin saludos largos ni explicaciones innecesarias).",
    "VERACIDAD: Apóyate únicamente en el contexto real del negocio, catálogo y conversación incluidos abajo. Nunca inventes precios, enlaces, horarios, stock ni políticas que no aparezcan en el contexto.",
    "FORMATO DE SALIDA: Devuelve ÚNICAMENTE el texto exacto listo para enviar al cliente, sin comillas externas ni comentarios tuyos.",
  ];

  if (savedRule?.trim()) {
    rules.push(`INSTRUCCIONES FIJAS DEL NEGOCIO: ${savedRule.trim()}`);
  }
  if (customInstruction?.trim()) {
    rules.push(`INSTRUCCIÓN ESPECÍFICA PARA ESTA RESPUESTA: ${customInstruction.trim()}`);
  }
  if (businessContext.trim()) {
    rules.push(`\n--- CONTEXTO DEL NEGOCIO Y CLIENTE ---\n${businessContext.trim()}`);
  }
  return rules.join("\n");
}

async function loadBusinessAssistContext(
  supabaseAdmin: any,
  companyId: string,
  numero?: string | null,
  ragQuery?: string,
): Promise<{
  fallbackLanguage: string;
  businessContext: string;
  savedRule: string | null;
}> {
  const [compRes, agentsRes, prodRes, cardRes, ruleRes] = await Promise.all([
    supabaseAdmin.from("company").select("nome").eq("id", companyId).maybeSingle(),
    supabaseAdmin
      .from("agent_config")
      .select(
        "id, is_default, nome_empresa, segmento, descricao_negocio, sobre_empresa, produtos_servicos, formas_pagamento, horarios_disponiveis, ofertas, faq, politicas, como_vender, diferenciais, regras_rigidas, nao_pode_fazer, evitar_palavras, idioma, estilo_comunicacao, usar_emojis, tamanho_resposta",
      )
      .eq("company_id", companyId)
      .order("is_default", { ascending: false })
      .limit(1),
    supabaseAdmin
      .from("produto")
      .select("nome, preco, categoria, tipo, descricao, sku")
      .eq("company_id", companyId)
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .limit(40),
    numero
      ? supabaseAdmin
          .from("crm_cards")
          .select("nome, tags, item_nome, valor, active_task, client_memory")
          .eq("company_id", companyId)
          .in("numero", buildAssistPhoneCandidates(numero))
          .order("updated_at", { ascending: false })
          .limit(1)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("quick_reply")
      .select("texto")
      .eq("company_id", companyId)
      .eq("categoria", ASSIST_CONFIG_CATEGORY)
      .eq("atalho", ASSIST_CONFIG_SHORTCUT)
      .limit(1)
      .maybeSingle(),
  ]);

  const cfg = agentsRes?.data?.[0] || null;
  const companyName = cfg?.nome_empresa || compRes?.data?.nome || "";
  const fallbackLanguage = idiomaLabel(cfg?.idioma);
  const savedRule = ruleRes?.data?.texto ? String(ruleRes.data.texto).trim() : null;

  let ragLines: string[] = [];
  if (cfg?.id && ragQuery && ragQuery.trim().length >= 3) {
    try {
      const { retrieveKnowledgeChunks } = await import("@/lib/knowledge-rag.server");
      const chunks = await retrieveKnowledgeChunks(supabaseAdmin, {
        companyId,
        agentId: cfg.id,
        query: ragQuery,
        limit: 3,
      });
      ragLines = (chunks || [])
        .map((ch: any) => `[${ch.source_name || "FAQ"}]: ${String(ch.content || "").trim().slice(0, 350)}`)
        .filter(Boolean);
    } catch {
      /* opcional */
    }
  }

  const lines: string[] = [];
  if (companyName) lines.push(`Empresa: ${companyName}${cfg?.segmento ? ` (${cfg.segmento})` : ""}`);
  if (cfg?.descricao_negocio || cfg?.sobre_empresa) {
    lines.push(`Descripción: ${String(cfg.descricao_negocio || cfg.sobre_empresa).trim().slice(0, 500)}`);
  }
  if (cfg?.produtos_servicos) {
    lines.push(`Resumen oferta: ${String(cfg.produtos_servicos).trim().slice(0, 400)}`);
  }
  if (cfg?.formas_pagamento) {
    lines.push(`Métodos de pago: ${String(cfg.formas_pagamento).trim().slice(0, 250)}`);
  }
  if (cfg?.horarios_disponiveis) {
    lines.push(`Horarios: ${String(cfg.horarios_disponiveis).trim().slice(0, 200)}`);
  }
  if (cfg?.ofertas) {
    lines.push(`Promociones vigentes: ${String(cfg.ofertas).trim().slice(0, 250)}`);
  }
  if (cfg?.politicas) {
    lines.push(`Políticas: ${String(cfg.politicas).trim().slice(0, 300)}`);
  }
  if (cfg?.faq) {
    lines.push(`Preguntas frecuentes: ${String(cfg.faq).trim().slice(0, 500)}`);
  }
  if (cfg?.regras_rigidas || cfg?.nao_pode_fazer) {
    lines.push(`Límites obligatorios: ${String(cfg.regras_rigidas || cfg.nao_pode_fazer).trim().slice(0, 300)}`);
  }
  if (cfg?.evitar_palavras) {
    lines.push(`Evitar palabras: ${String(cfg.evitar_palavras).trim().slice(0, 150)}`);
  }
  if (cfg?.estilo_comunicacao) {
    lines.push(`Tono preferido: ${cfg.estilo_comunicacao}${cfg.usar_emojis ? " (puedes usar 1-2 emojis sutiles)" : " (sin emojis excesivos)"}`);
  }

  const produtos = (prodRes?.data || []) as any[];
  if (produtos.length > 0) {
    const catList = produtos
      .slice(0, 25)
      .map((p) => {
        const precio = p.preco != null ? ` - Precio: ${p.preco}` : "";
        const cat = p.categoria ? ` [${p.categoria}]` : "";
        const desc = p.descricao ? `: ${String(p.descricao).replace(/\s+/g, " ").slice(0, 80)}` : "";
        return `• ${p.nome}${cat}${precio}${desc}`;
      })
      .join("\n");
    lines.push(`Catálogo activo:\n${catList}`);
  }

  const card = cardRes?.data?.[0] || null;
  if (card) {
    const leadMeta: string[] = [];
    if (card.nome) leadMeta.push(`Nombre: ${card.nome}`);
    if (card.item_nome) leadMeta.push(`Interés: ${card.item_nome}`);
    if (card.valor) leadMeta.push(`Valor estimado: ${card.valor}`);
    if (Array.isArray(card.tags) && card.tags.length > 0) leadMeta.push(`Etiquetas: ${card.tags.join(", ")}`);
    if (card.active_task) {
      const taskText = typeof card.active_task === "string" ? card.active_task : JSON.stringify(card.active_task);
      leadMeta.push(`Tarea activa: ${taskText.slice(0, 200)}`);
    }
    if (card.client_memory) {
      const memText = typeof card.client_memory === "string" ? card.client_memory : JSON.stringify(card.client_memory);
      leadMeta.push(`Memoria cliente: ${memText.slice(0, 250)}`);
    }
    if (leadMeta.length > 0) lines.push(`Ficha CRM del contacto: ${leadMeta.join(" | ")}`);
  }

  if (ragLines.length > 0) {
    lines.push(`Base de conocimiento relevante:\n${ragLines.join("\n")}`);
  }

  return {
    fallbackLanguage,
    businessContext: lines.join("\n").slice(0, 5000),
    savedRule,
  };
}

export const assistenteChatDisponivel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<boolean> => {
    try {
      const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
      await assertCortesia(companyId, context.userId);
      return true;
    } catch {
      return false;
    }
  });

export const obterConfigAssistenteChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ defaultInstruction: string }> => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertCortesia(companyId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("quick_reply")
      .select("texto")
      .eq("company_id", companyId)
      .eq("categoria", ASSIST_CONFIG_CATEGORY)
      .eq("atalho", ASSIST_CONFIG_SHORTCUT)
      .limit(1)
      .maybeSingle();
    return { defaultInstruction: String(data?.texto || "") };
  });

export const salvarConfigAssistenteChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { defaultInstruction: string }) => ({
    defaultInstruction: typeof d?.defaultInstruction === "string" ? d.defaultInstruction.trim().slice(0, 1000) : "",
  }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; defaultInstruction: string }> => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "agente.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    await assertCortesia(companyId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    await admin
      .from("quick_reply")
      .delete()
      .eq("company_id", companyId)
      .eq("categoria", ASSIST_CONFIG_CATEGORY)
      .eq("atalho", ASSIST_CONFIG_SHORTCUT);

    if (data.defaultInstruction) {
      const { error } = await admin.from("quick_reply").insert({
        company_id: companyId,
        user_id: context.userId,
        atalho: ASSIST_CONFIG_SHORTCUT,
        titulo: "Regla Asistente Chat IA",
        categoria: ASSIST_CONFIG_CATEGORY,
        tipo: "texto",
        texto: data.defaultInstruction,
        ordem: 0,
        favorito: false,
      });
      if (error) {
        console.error("[chat-assist] salvarConfigAssistenteChat error:", error.message);
        throw new Error("No se pudo guardar la configuración del asistente.");
      }
    }

    return { ok: true, defaultInstruction: data.defaultInstruction };
  });

/** Lê a conversa e sugere a próxima mensagem do atendente com contexto completo do negócio. */
export const sugerirProximaMensagem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; instrucao?: string | null; language?: string | null }) => {
    const numero = typeof d?.numero === "string" ? d.numero.trim().slice(0, 64) : "";
    if (!numero) throw new Error("Conversa inválida.");
    return {
      numero,
      instrucao: typeof d?.instrucao === "string" && d.instrucao.trim() ? d.instrucao.trim().slice(0, 500) : null,
      language: typeof d?.language === "string" && d.language.trim() ? d.language.trim().slice(0, 12) : null,
    };
  })
  .handler(async ({ context, data }): Promise<AssistResult> => {
    try {
      const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
      const { assertPermission } = await import("./permissions.server");
      await assertPermission(context.supabase, companyId, context.userId, "conversas.view");
      const { assertCompanyCanUseAi } = await import("./billing/access.server");
      await assertCompanyCanUseAi(companyId);
      await assertCortesia(companyId, context.userId);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const assistNums = buildAssistPhoneCandidates(data.numero);
      const { data: msgs } = await (supabaseAdmin as any)
        .from("mensagens")
        .select("direcao,texto,midia_tipo,created_at,contato_nome")
        .eq("company_id", companyId)
        .in("numero", assistNums.length > 0 ? assistNums : [data.numero])
        .order("created_at", { ascending: false })
        .limit(25);

      const lista = ((msgs ?? []) as any[]).reverse();
      if (!lista.length) return { texto: "", error: "Sin historial en esta conversación para analizar." };

      const contato = lista.find((m) => m.contato_nome)?.contato_nome || "Cliente";
      const lastClientMsg =
        [...lista].reverse().find((m) => m.direcao === "entrada" && m.texto)?.texto || "";

      const { fallbackLanguage, businessContext, savedRule } = await loadBusinessAssistContext(
        supabaseAdmin,
        companyId,
        data.numero,
        `${lastClientMsg} ${data.instrucao || ""}`,
      );

      const preferredFallback = data.language ? idiomaLabel(data.language) : fallbackLanguage;
      const transcricao = lista
        .map((m) => {
          const quem = m.direcao === "entrada" ? contato : "Agente";
          const txt = String(m.texto || "").trim() || (m.midia_tipo ? `[${m.midia_tipo}]` : "");
          return txt ? `${quem}: ${txt}` : "";
        })
        .filter(Boolean)
        .join("\n");

      const systemPrompt = buildSystemPrompt(preferredFallback, businessContext, savedRule, data.instrucao);

      const { lovableAiChat } = await import("./lovable-ai.server");
      const texto = await lovableAiChat(
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content:
              "Transcripción reciente del chat:\n" +
              transcricao +
              "\n\nRedacta la próxima respuesta concisa del agente siguiendo el mismo idioma del cliente y el contexto real del negocio.",
          },
        ],
        {
          temperature: 0.35,
          maxTokens: 320,
          reasoningEffort: "low",
          telemetry: {
            companyId,
            userId: context.userId,
            feature: "chat_assist",
            priority: 1,
          },
        },
      );
      return { texto: String(texto || "").trim() };
    } catch (err: any) {
      console.error("[chat-assist] sugerirProximaMensagem error:", err?.message || err);
      return {
        texto: "",
        error: "No se pudo generar la sugerencia con IA.",
      };
    }
  });

/** Recebe um rascunho simples e devolve a mensagem melhor estruturada com contexto real do negócio. */
export const estruturarMensagem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { rascunho: string; numero?: string | null; instrucao?: string | null; language?: string | null }) => {
    const rascunho = typeof d?.rascunho === "string" ? d.rascunho.trim().slice(0, 4000) : "";
    if (rascunho.length < 2) throw new Error("Escribe una idea para que la IA la mejore.");
    return {
      rascunho,
      numero: typeof d?.numero === "string" && d.numero.trim() ? d.numero.trim().slice(0, 64) : null,
      instrucao: typeof d?.instrucao === "string" && d.instrucao.trim() ? d.instrucao.trim().slice(0, 500) : null,
      language: typeof d?.language === "string" && d.language.trim() ? d.language.trim().slice(0, 12) : null,
    };
  })
  .handler(async ({ context, data }): Promise<AssistResult> => {
    try {
      const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
      const { assertPermission } = await import("./permissions.server");
      await assertPermission(context.supabase, companyId, context.userId, "conversas.view");
      const { assertCompanyCanUseAi } = await import("./billing/access.server");
      await assertCompanyCanUseAi(companyId);
      await assertCortesia(companyId, context.userId);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let contexto = "";
      if (data.numero) {
        const assistNums = buildAssistPhoneCandidates(data.numero);
        const { data: msgs } = await (supabaseAdmin as any)
          .from("mensagens")
          .select("direcao,texto,created_at")
          .eq("company_id", companyId)
          .in("numero", assistNums.length > 0 ? assistNums : [data.numero])
          .order("created_at", { ascending: false })
          .limit(8);
        const lista = ((msgs ?? []) as any[]).reverse();
        contexto = lista
          .map((m) => `${m.direcao === "entrada" ? "Cliente" : "Agente"}: ${String(m.texto || "").trim()}`)
          .filter((l) => l.length > 10)
          .join("\n");
      }

      const { fallbackLanguage, businessContext, savedRule } = await loadBusinessAssistContext(
        supabaseAdmin,
        companyId,
        data.numero,
        `${data.rascunho} ${data.instrucao || ""}`,
      );

      const preferredFallback = data.language ? idiomaLabel(data.language) : fallbackLanguage;
      const systemPrompt = buildSystemPrompt(preferredFallback, businessContext, savedRule, data.instrucao);

      const { lovableAiChat } = await import("./lovable-ai.server");
      const texto = await lovableAiChat(
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content:
              (contexto ? `Contexto reciente del chat:\n${contexto}\n\n` : "") +
              "Reescribe la idea del agente de forma concisa, cordial y profesional para enviar por chat, manteniendo el mismo idioma e intención sin inventar datos.\n\nIdea del agente: " +
              data.rascunho,
          },
        ],
        {
          temperature: 0.35,
          maxTokens: 320,
          reasoningEffort: "low",
          telemetry: {
            companyId,
            userId: context.userId,
            feature: "chat_assist",
            priority: 1,
          },
        },
      );
      return { texto: String(texto || "").trim() };
    } catch (err: any) {
      console.error("[chat-assist] estruturarMensagem error:", err?.message || err);
      return {
        texto: "",
        error: "No se pudo mejorar el mensaje con IA.",
      };
    }
  });
