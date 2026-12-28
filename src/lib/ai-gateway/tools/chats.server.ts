import type { ToolDefinition } from "../registry.server";

export const chatTools: ToolDefinition[] = [
  {
    name: "list_conversations",
    title: "Listar conversaciones",
    description: "Lista conversaciones recientes ordenadas por ultima_em DESC con cursor opcional.",
    category: "chats",
    scope: "chats:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        unread_only: { type: "boolean", description: "Filtrar conversaciones cuya última dirección es 'entrada'." },
        channel: { type: "string", description: "Filtro opcional por canal_chat." },
        before_ultima_em: { type: "string", description: "Cursor ISO de paginación." },
        limit: { type: "number", description: "Máximo 100 (default 30)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 30) || 30)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let query = (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, numero, nome, ultima_mensagem, ultima_em, ultima_direcao, canal_chat, stage_id, owner_id, tags")
        .eq("company_id", ctx.companyId)
        .not("ultima_em", "is", null);

      if (args.unread_only === true) query = query.eq("ultima_direcao", "entrada");
      if (typeof args.channel === "string" && args.channel.trim()) {
        query = query.eq("canal_chat", args.channel.trim());
      }
      if (typeof args.before_ultima_em === "string" && !Number.isNaN(Date.parse(args.before_ultima_em))) {
        query = query.lt("ultima_em", new Date(args.before_ultima_em).toISOString());
      }

      const { data, error } = await query.order("ultima_em", { ascending: false }).limit(limit);
      if (error) throw new Error(`Error al listar conversaciones: ${error.message}`);

      const rows = (data ?? []) as Array<Record<string, any>>;
      const stageIds = Array.from(
        new Set(rows.map((r) => r.stage_id).filter((v): v is string => typeof v === "string" && v.length > 0)),
      );
      const ownerIds = Array.from(
        new Set(rows.map((r) => r.owner_id).filter((v): v is string => typeof v === "string" && v.length > 0)),
      );

      const [{ data: stagesData }, { data: ownersData }] = await Promise.all([
        stageIds.length > 0
          ? (supabaseAdmin as any)
              .from("crm_stage")
              .select("id, nome")
              .eq("company_id", ctx.companyId)
              .in("id", stageIds)
          : Promise.resolve({ data: [] }),
        ownerIds.length > 0
          ? (supabaseAdmin as any)
              .from("profiles")
              .select("user_id, nome_completo, nome, email")
              .in("user_id", ownerIds)
          : Promise.resolve({ data: [] }),
      ]);

      const stageNameById = new Map<string, string>(
        ((stagesData ?? []) as Array<{ id: string; nome?: string | null }>).map((s) => [
          s.id,
          String(s.nome || ""),
        ]),
      );
      const ownerNameById = new Map<string, string>(
        ((ownersData ?? []) as Array<{ user_id: string; nome_completo?: string | null; nome?: string | null; email?: string | null }>).map(
          (o) => [o.user_id, String(o.nome_completo || o.nome || o.email || "")],
        ),
      );

      const enriched = rows.map((r) => ({
        ...r,
        stage_name: r.stage_id ? stageNameById.get(r.stage_id) || null : null,
        owner_name: r.owner_id ? ownerNameById.get(r.owner_id) || null : null,
      }));

      return {
        ok: true,
        count: enriched.length,
        next_cursor: enriched.length === limit ? rows[rows.length - 1]?.ultima_em ?? null : null,
        conversations: enriched,
      };
    },
  },
  {
    name: "get_conversation_messages",
    title: "Obtener mensajes de conversación",
    description: "Devuelve los últimos mensajes en orden cronológico, estado de pausa de IA y notas internas recientes.",
    category: "chats",
    scope: "chats:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número/identificador del contacto." },
        limit: { type: "number", description: "Máximo 100 (default 50)." },
      },
      required: ["numero"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const numero = String(args.numero || "").trim();
      if (!numero) throw new Error("numero es obligatorio.");
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 50) || 50)));

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: msgs, error: msgErr }, { data: pauseRow }, { data: notes }] = await Promise.all([
        (supabaseAdmin as any)
          .from("mensagens")
          .select("id, numero, direcao, autor, texto, midia_url, midia_tipo, status_envio, created_at")
          .eq("company_id", ctx.companyId)
          .eq("numero", numero)
          .order("created_at", { ascending: false })
          .limit(limit),
        (supabaseAdmin as any)
          .from("contact_pause")
          .select("pausado, pausado_por, pausado_em, updated_at")
          .eq("company_id", ctx.companyId)
          .eq("numero", numero)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("chat_internal_notes")
          .select("id, author_id, author_name, body, created_at")
          .eq("company_id", ctx.companyId)
          .eq("numero", numero)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      if (msgErr) throw new Error(`Error al leer mensajes: ${msgErr.message}`);

      return {
        ok: true,
        numero,
        ai_paused: Boolean(pauseRow?.pausado),
        pause: pauseRow ?? null,
        messages: [...(msgs ?? [])].reverse(),
        internal_notes: notes ?? [],
      };
    },
  },
  {
    name: "send_chat_message",
    title: "Enviar mensaje al cliente",
    description: "Envía un mensaje real por WhatsApp usando la instancia activa de la empresa. Requiere scope chats:send.",
    category: "chats",
    scope: "chats:send",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número destino (formato internacional)." },
        texto: { type: "string", description: "Texto a enviar." },
      },
      required: ["numero", "texto"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const rawNumero = String(args.numero || "").trim();
      if (rawNumero.startsWith("manual:")) {
        throw new Error("El contacto no tiene un número de WhatsApp válido (ID manual interno).");
      }
      const numero = rawNumero.replace(/\D/g, "");
      const texto = String(args.texto || "").trim();
      if (!numero || numero.length < 8 || numero.length > 15 || /^0+$/.test(numero)) {
        throw new Error("numero inválido: debe tener entre 8 y 15 dígitos en formato internacional.");
      }
      if (!texto) throw new Error("texto es obligatorio.");
      if (texto.length > 4096) throw new Error("texto excede el límite máximo de 4096 caracteres.");
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para enviar mensajes.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { phoneVariants } = await import("@/lib/br-phone");
      const optCandidates = Array.from(
        new Set([rawNumero, numero, ...phoneVariants(rawNumero)].filter((v) => v.length >= 6)),
      );
      const [{ data: optedOut }, { data: blocked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("campaign_optout")
          .select("id, motivo")
          .eq("company_id", ctx.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("campaign_blocklist")
          .select("id")
          .eq("company_id", ctx.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
      ]);
      if (optedOut?.id || blocked?.id) {
        throw new Error("Envío bloqueado: este contacto figura en opt-out o blocklist y no puede recibir mensajes.");
      }

      const { getActiveInstanceForContact, getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
      const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");

      const inst =
        (await getActiveInstanceForContact(ctx.companyId, numero, ctx.userId)) ||
        (await getActiveInstance(ctx.companyId));
      if (!inst) throw new Error("No hay ninguna conexión de WhatsApp activa en esta empresa.");

      if (inst.provider === "oficial_meta" || inst.provider === "dapi_official") {
        const { assertMetaResponseWindow } = await import("@/lib/meta-response-window.server");
        try {
          await assertMetaResponseWindow(supabaseAdmin, {
            companyId: ctx.companyId,
            provider: inst.provider,
            contactId: numero,
            instanceId: inst.id ?? null,
          });
        } catch (winErr: any) {
          if (winErr instanceof Error && /ventana de (?:respuesta de )?(?:24 horas|7 días)|janela de resposta/i.test(winErr.message)) {
            throw winErr;
          }
          throw new Error(
            "No se pudo verificar la ventana oficial de 24 horas de Meta. Usa send_whatsapp_template con una plantilla HSM aprobada.",
          );
        }
      }

      const resp = await waSendText(inst, numero, texto);
      const waId = extractWhatsappMessageId(resp);

      const { error: insErr } = await (supabaseAdmin as any).from("mensagens").insert({
        company_id: ctx.companyId,
        user_id: ctx.userId,
        instance_id: inst.id ?? null,
        provider: inst.provider,
        whatsapp_message_id: waId,
        status_envio: waId ? "enviado" : "pendente",
        numero,
        direcao: "saida",
        autor: "automacao",
        texto,
      });
      if (insErr && insErr.code !== "23505") {
        console.warn("[mcp send_chat_message] insert warning:", insErr.message);
      }

      return { ok: true, numero, whatsapp_message_id: waId, provider: inst.provider };
    },
  },
  {
    name: "send_whatsapp_template",
    title: "Enviar plantilla HSM de WhatsApp",
    description:
      "Envía una plantilla aprobada (HSM) de WhatsApp al número destino (funciona fuera de la ventana de 24h en Meta Cloud API). Respeta campaign_optout. Requiere scope chats:send.",
    category: "chats",
    scope: "chats:send",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número destino en formato internacional (solo dígitos)." },
        template_name: { type: "string", description: "Nombre exacto de la plantilla aprobada en Meta." },
        language: { type: "string", description: "Código de idioma (ej: es, es_ES, pt_BR, en_US). Default: es." },
        body_params: {
          type: "array",
          items: { type: "string" },
          description: "Parámetros posicionales opcionales para {{1}}, {{2}} del cuerpo de la plantilla.",
        },
      },
      required: ["numero", "template_name"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const rawNumero = String(args.numero || "").trim();
      if (rawNumero.startsWith("manual:")) {
        throw new Error("El contacto no tiene un número de WhatsApp válido (ID manual interno).");
      }
      const numero = rawNumero.replace(/\D/g, "");
      const templateName = String(args.template_name || "").trim();
      const language = String(args.language || "es").trim() || "es";
      if (!numero || numero.length < 8 || numero.length > 15 || /^0+$/.test(numero)) {
        throw new Error("numero inválido: debe tener entre 8 y 15 dígitos en formato internacional.");
      }
      if (!templateName) throw new Error("template_name es obligatorio.");
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para enviar plantillas.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { phoneVariants } = await import("@/lib/br-phone");
      const optCandidates = Array.from(
        new Set([rawNumero, numero, ...phoneVariants(rawNumero)].filter((v) => v.length >= 6)),
      );
      const [{ data: optedOut }, { data: blocked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("campaign_optout")
          .select("id")
          .eq("company_id", ctx.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("campaign_blocklist")
          .select("id")
          .eq("company_id", ctx.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
      ]);
      if (optedOut?.id || blocked?.id) {
        throw new Error("Envío bloqueado: este contacto figura en opt-out o blocklist y no puede recibir plantillas.");
      }

      const { getActiveInstanceForContact, getActiveInstance, waSendTemplate } = await import("@/lib/wa-dispatch.server");
      const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");

      const inst =
        (await getActiveInstanceForContact(ctx.companyId, numero, ctx.userId)) ||
        (await getActiveInstance(ctx.companyId));
      if (!inst) throw new Error("No hay ninguna conexión de WhatsApp activa en esta empresa.");

      const bodyParams = Array.isArray(args.body_params)
        ? args.body_params.map((v: any) => ({ type: "text", text: String(v ?? "") }))
        : [];
      const components = bodyParams.length > 0 ? [{ type: "body", parameters: bodyParams }] : undefined;

      const resp = await waSendTemplate(inst, numero, { name: templateName, language, components });
      const waId = extractWhatsappMessageId(resp);

      const summaryText = `[HSM: ${templateName} (${language})]`;
      const { error: insErr } = await (supabaseAdmin as any).from("mensagens").insert({
        company_id: ctx.companyId,
        user_id: ctx.userId,
        instance_id: inst.id ?? null,
        provider: inst.provider,
        whatsapp_message_id: waId,
        status_envio: waId ? "enviado" : "pendente",
        numero,
        direcao: "saida",
        autor: "automacao",
        texto: summaryText,
      });
      if (insErr && insErr.code !== "23505") {
        console.warn("[mcp send_whatsapp_template] insert warning:", insErr.message);
      }

      return { ok: true, numero, template_name: templateName, language, whatsapp_message_id: waId, provider: inst.provider };
    },
  },
  {
    name: "toggle_conversation_ai",
    title: "Pausar/reactivar IA en chat",
    description: "Actualiza public.contact_pause para pausar o reactivar las respuestas automáticas de IA en un chat específico.",
    category: "chats",
    scope: "chats:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número del contacto." },
        pausado: { type: "boolean", description: "true para pausar IA, false para reactivarla." },
      },
      required: ["numero", "pausado"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const numero = String(args.numero || "").trim();
      if (!numero || typeof args.pausado !== "boolean") {
        throw new Error("numero y pausado (boolean) son obligatorios.");
      }
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo.");

      const nowIso = new Date().toISOString();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await (supabaseAdmin as any)
        .from("contact_pause")
        .upsert(
          {
            company_id: ctx.companyId,
            numero,
            user_id: ctx.userId,
            pausado: args.pausado,
            pausado_por: "automacao",
            pausado_em: args.pausado ? nowIso : null,
            updated_at: nowIso,
          },
          { onConflict: "company_id,numero" },
        );

      if (error) throw new Error(`Error al actualizar pausa de IA: ${error.message}`);
      return { ok: true, numero, pausado: args.pausado };
    },
  },
  {
    name: "add_internal_note",
    title: "Agregar nota interna",
    description: "Inserta una nota interna en chat_internal_notes visible solo para el equipo humano (nunca se envía al cliente).",
    category: "chats",
    scope: "chats:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número del contacto." },
        body: { type: "string", description: "Contenido de la nota interna." },
        author_name: { type: "string", description: "Nombre visible del autor (default: nombre del token)." },
      },
      required: ["numero", "body"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const numero = String(args.numero || "").trim();
      const body = String(args.body || "").trim();
      if (!numero || !body) throw new Error("numero y body son obligatorios.");
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para agregar notas internas.");

      const authorName = String(args.author_name || ctx.tokenLabel || "MCP AI").trim().slice(0, 80);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("chat_internal_notes")
        .insert({
          company_id: ctx.companyId,
          numero,
          author_id: ctx.userId,
          author_name: authorName,
          body: body.slice(0, 2000),
        })
        .select("id, numero, author_name, body, created_at")
        .single();

      if (error) throw new Error(`Error al crear nota interna: ${error.message}`);
      return { ok: true, note: data };
    },
  },
  {
    name: "search_messages",
    title: "Buscar mensajes en conversaciones",
    description: "Busca texto (mínimo 3 caracteres) en mensagens de la empresa dentro de una ventana de días.",
    category: "chats",
    scope: "chats:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto a buscar (mínimo 3 caracteres)." },
        days: { type: "number", description: "Ventana de días hacia atrás (default 30, máx 90)." },
        limit: { type: "number", description: "Máximo 30 (default 20)." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const cleanQuery = String(args.query || "").trim();
      if (cleanQuery.length < 3) throw new Error("query debe tener al menos 3 caracteres.");
      const days = Math.max(1, Math.min(90, Math.floor(Number(args.days ?? 30) || 30)));
      const limit = Math.max(1, Math.min(30, Math.floor(Number(args.limit ?? 20) || 20)));
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("mensagens")
        .select("id, numero, contato_nome, direcao, autor, texto, midia_tipo, created_at")
        .eq("company_id", ctx.companyId)
        .gte("created_at", sinceIso)
        .ilike("texto", `%${cleanQuery.replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) throw new Error(`Error al buscar mensajes: ${error.message}`);
      return { ok: true, query: cleanQuery, days, count: (data ?? []).length, messages: data ?? [] };
    },
  },
  {
    name: "list_quick_replies_and_templates",
    title: "Listar respuestas rápidas y plantillas",
    description:
      "Lista quick_reply, message_template y message_hsm_template configuradas en la empresa.",
    category: "chats",
    scope: "chats:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    handler: async (ctx) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: quickReplies }, { data: messageTemplates }, { data: hsmTemplates }] = await Promise.all([
        (supabaseAdmin as any)
          .from("quick_reply")
          .select("id, atalho, titulo, categoria, tipo, texto, favorito")
          .eq("company_id", ctx.companyId)
          .limit(50),
        (supabaseAdmin as any)
          .from("message_template")
          .select("id, atalho, texto")
          .eq("company_id", ctx.companyId)
          .limit(50),
        (supabaseAdmin as any)
          .from("message_hsm_template")
          .select("id, instance_id, nome, categoria, idioma, header_tipo, header_format, header_conteudo, corpo, rodape, botoes, variaveis, status, meta_template_id")
          .eq("company_id", ctx.companyId)
          .limit(50),
      ]);

      return {
        ok: true,
        quick_replies: quickReplies ?? [],
        message_templates: messageTemplates ?? [],
        hsm_templates: hsmTemplates ?? [],
      };
    },
  },
  {
    name: "upsert_quick_reply",
    title: "Crear o actualizar respuesta rápida",
    description: "Crea o actualiza un registro en quick_reply restringido a la empresa.",
    category: "chats",
    scope: "chats:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opcional para actualizar." },
        atalho: { type: "string", description: "Atajo corto (ej: /precio)." },
        titulo: { type: "string", description: "Título visible." },
        texto: { type: "string", description: "Contenido del mensaje." },
        categoria: { type: "string" },
        favorito: { type: "boolean" },
      },
      required: ["atalho", "titulo", "texto"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = args.id ? String(args.id).trim() : null;
      const atalho = String(args.atalho || "").trim();
      const titulo = String(args.titulo || "").trim();
      const texto = String(args.texto || "").trim();
      if (!atalho || !titulo || !texto) throw new Error("atalho, titulo y texto son obligatorios.");

      const payload: Record<string, any> = {
        atalho,
        titulo,
        texto,
      };
      if (args.categoria !== undefined) payload.categoria = args.categoria ? String(args.categoria).trim() : null;
      if (typeof args.favorito === "boolean") payload.favorito = args.favorito;

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      if (id) {
        const { data, error } = await (supabaseAdmin as any)
          .from("quick_reply")
          .update(payload)
          .eq("id", id)
          .eq("company_id", ctx.companyId)
          .select("id, atalho, titulo, categoria, tipo, texto, favorito")
          .maybeSingle();
        if (error) throw new Error(`Error al actualizar respuesta rápida: ${error.message}`);
        if (!data) throw new Error("Respuesta rápida no encontrada en esta empresa.");
        return { ok: true, created: false, quick_reply: data };
      }

      if (!ctx.userId) {
        throw new Error("El token no tiene usuario propietario activo para crear respuestas rápidas.");
      }

      const { data, error } = await (supabaseAdmin as any)
        .from("quick_reply")
        .insert({
          company_id: ctx.companyId,
          user_id: ctx.userId,
          ...payload,
        })
        .select("id, atalho, titulo, categoria, tipo, texto, favorito")
        .single();
      if (error) throw new Error(`Error al crear respuesta rápida: ${error.message}`);
      return { ok: true, created: true, quick_reply: data };
    },
  },
];
