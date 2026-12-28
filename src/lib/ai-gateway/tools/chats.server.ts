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
      "Envía una plantilla aprobada (HSM) de WhatsApp al número destino (funciona fuera de la ventana de 24h en Meta Cloud API). Soporta parámetros de cuerpo, encabezado de texto/multimedia y botones URL dinámicos. Respeta campaign_optout y blocklist. Requiere scope chats:send.",
    category: "chats",
    scope: "chats:send",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número destino en formato internacional (solo dígitos)." },
        template_name: { type: "string", description: "Nombre exacto de la plantilla aprobada en Meta." },
        language: { type: "string", description: "Código de idioma (ej: es, es_ES, pt_BR, en_US). Default: es." },
        instance_id: { type: "string", description: "UUID opcional de la conexión oficial de WhatsApp a usar." },
        body_params: {
          type: "array",
          items: { type: "string" },
          description: "Parámetros posicionales opcionales para {{1}}, {{2}} del cuerpo de la plantilla.",
        },
        header_text: {
          type: "string",
          description: "Parámetro opcional para encabezado TEXT con variable {{1}}.",
        },
        header_media_url: {
          type: "string",
          description: "URL pública https:// opcional para encabezado multimedia (IMAGE, VIDEO o DOCUMENT).",
        },
        header_media_type: {
          type: "string",
          enum: ["IMAGE", "VIDEO", "DOCUMENT"],
          description: "Tipo del encabezado multimedia cuando se pasa header_media_url. Default: IMAGE.",
        },
        button_url_params: {
          type: "array",
          items: { type: "string" },
          description: "Parámetros opcionales para botones URL dinámicos ({{1}}), en orden de índice de botón.",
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
      const requestedInstanceId = args.instance_id ? String(args.instance_id).trim() : null;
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

      let inst: any = null;
      if (requestedInstanceId) {
        const { data: specific } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("*")
          .eq("id", requestedInstanceId)
          .eq("company_id", ctx.companyId)
          .maybeSingle();
        if (!specific) throw new Error("Conexión de WhatsApp no encontrada para esta empresa.");
        inst = specific;
      } else {
        inst =
          (await getActiveInstanceForContact(ctx.companyId, numero, ctx.userId)) ||
          (await getActiveInstance(ctx.companyId));
      }
      if (!inst) throw new Error("No hay ninguna conexión de WhatsApp activa en esta empresa.");

      const components: any[] = [];
      const headerMediaUrl = typeof args.header_media_url === "string" ? args.header_media_url.trim() : "";
      const headerText = typeof args.header_text === "string" ? args.header_text.trim() : "";
      if (headerMediaUrl) {
        if (!/^https?:\/\/.+/i.test(headerMediaUrl)) {
          throw new Error("header_media_url debe ser una URL http:// o https:// válida.");
        }
        const mediaType = String(args.header_media_type || "IMAGE").toUpperCase();
        const key = mediaType === "VIDEO" ? "video" : mediaType === "DOCUMENT" ? "document" : "image";
        components.push({
          type: "header",
          parameters: [{ type: key, [key]: { link: headerMediaUrl } }],
        });
      } else if (headerText) {
        components.push({
          type: "header",
          parameters: [{ type: "text", text: headerText }],
        });
      }

      const bodyParams = Array.isArray(args.body_params)
        ? args.body_params.map((v: any) => ({ type: "text", text: String(v ?? "") }))
        : [];
      if (bodyParams.length > 0) {
        components.push({ type: "body", parameters: bodyParams });
      }

      if (Array.isArray(args.button_url_params)) {
        args.button_url_params.forEach((param: any, idx: number) => {
          const val = String(param ?? "").trim();
          if (val) {
            components.push({
              type: "button",
              sub_type: "url",
              index: String(idx),
              parameters: [{ type: "text", text: val }],
            });
          }
        });
      }

      const resp = await waSendTemplate(inst, numero, {
        name: templateName,
        language,
        components: components.length > 0 ? components : undefined,
      });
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
    name: "send_interactive_message",
    title: "Enviar mensaje interactivo con botones o lista",
    description:
      "Envía un mensaje interactivo de sesión GRATIS dentro de la ventana de 24h en WhatsApp Oficial (hasta 3 botones nativos quick_reply <=20 chars, lista desplegable de 4-10 opciones <=24 chars o 1 botón CTA URL). Respeta campaign_optout, blocklist y ventana de 24h. Requiere scope chats:send.",
    category: "chats",
    scope: "chats:send",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número destino en formato internacional (solo dígitos)." },
        body: { type: "string", description: "Texto principal del mensaje interactivo (máx. 1024 caracteres)." },
        title: { type: "string", description: "Encabezado de texto opcional (máx. 60 caracteres)." },
        footer: { type: "string", description: "Pie de página opcional (máx. 60 caracteres)." },
        image_url: { type: "string", description: "URL https:// opcional de imagen de encabezado (solo para botones)." },
        list_button_text: { type: "string", description: "Texto del botón de apertura cuando hay 4-10 opciones (máx. 20 chars). Default: 'Ver opciones'." },
        instance_id: { type: "string", description: "UUID opcional de la conexión de WhatsApp a usar." },
        options: {
          type: "array",
          description: "Entre 1 y 10 opciones. Cada objeto: { id, label, type?: 'quick_reply'|'url'|'cta_url', url?: string }.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              type: { type: "string", enum: ["quick_reply", "url", "cta_url"] },
              url: { type: "string" },
            },
            required: ["id", "label"],
          },
        },
      },
      required: ["numero", "body", "options"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const rawNumero = String(args.numero || "").trim();
      if (rawNumero.startsWith("manual:")) {
        throw new Error("El contacto no tiene un número de WhatsApp válido (ID manual interno).");
      }
      const numero = rawNumero.replace(/\D/g, "");
      if (!numero || numero.length < 8 || numero.length > 15 || /^0+$/.test(numero)) {
        throw new Error("numero inválido: debe tener entre 8 y 15 dígitos en formato internacional.");
      }
      const body = String(args.body || "").trim();
      if (!body || body.length > 1024) {
        throw new Error("body es obligatorio y admite un máximo de 1024 caracteres.");
      }
      const rawOptions = Array.isArray(args.options) ? args.options : [];
      if (rawOptions.length < 1 || rawOptions.length > 10) {
        throw new Error("options debe contener entre 1 y 10 opciones.");
      }
      const options = rawOptions.map((o: any, idx: number) => {
        const rawType = String(o?.type || "quick_reply").toLowerCase();
        const type: "quick_reply" | "url" = rawType === "cta_url" || rawType === "url" ? "url" : "quick_reply";
        const label = String(o?.label || "").trim().slice(0, 24);
        const id = String(o?.id || `opt_${idx + 1}`).trim().slice(0, 64);
        const url = o?.url ? String(o.url).trim() : undefined;
        if (!label) throw new Error(`La opción #${idx + 1} requiere label.`);
        if (type === "url" && (!url || !/^https?:\/\/.+/i.test(url))) {
          throw new Error(`La opción CTA URL '${label}' requiere una url http:// o https:// válida.`);
        }
        return { id, label, type, ...(url ? { url } : {}) };
      });
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para enviar mensajes.");

      const title = typeof args.title === "string" ? args.title.trim().slice(0, 60) : undefined;
      const footer = typeof args.footer === "string" ? args.footer.trim().slice(0, 60) : undefined;
      const imageUrl = typeof args.image_url === "string" ? args.image_url.trim() : undefined;
      if (imageUrl && !/^https?:\/\/.+/i.test(imageUrl)) {
        throw new Error("image_url debe ser una URL http:// o https:// válida.");
      }
      const listButtonText = typeof args.list_button_text === "string" ? args.list_button_text.trim().slice(0, 20) : undefined;
      const requestedInstanceId = args.instance_id ? String(args.instance_id).trim() : null;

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
        throw new Error("Envío bloqueado: este contacto figura en opt-out o blocklist y no puede recibir mensajes.");
      }

      const { getActiveInstanceForContact, getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
      const { isDirectMetaWaToken, metaWaSendInteractive } = await import("@/lib/meta-whatsapp.server");
      const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");

      let inst: any = null;
      if (requestedInstanceId) {
        const { data: specific } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("*")
          .eq("id", requestedInstanceId)
          .eq("company_id", ctx.companyId)
          .maybeSingle();
        if (!specific) throw new Error("Conexión de WhatsApp no encontrada para esta empresa.");
        inst = specific;
      } else {
        inst =
          (await getActiveInstanceForContact(ctx.companyId, numero, ctx.userId)) ||
          (await getActiveInstance(ctx.companyId));
      }
      if (!inst) throw new Error("No hay ninguna conexión de WhatsApp activa en esta empresa.");

      const rawProv = String(inst.provider || inst.provider_type || "").toLowerCase();
      const isOfficialMeta =
        rawProv === "oficial_meta" ||
        (rawProv === "dapi_official" && isDirectMetaWaToken(inst.instance_token));

      if (rawProv === "oficial_meta" || rawProv === "dapi_official") {
        const { assertMetaResponseWindow } = await import("@/lib/meta-response-window.server");
        await assertMetaResponseWindow(supabaseAdmin, {
          companyId: ctx.companyId,
          provider: rawProv === "dapi_official" ? "dapi_official" : "oficial_meta",
          contactId: numero,
          instanceId: inst.id ?? null,
        });
      }

      const fallbackSummary = [
        title ? `*${title}*` : "",
        body,
        ...options.map((o: any, i: number) => (o.url ? `${i + 1}. ${o.label}: ${o.url}` : `${i + 1}. ${o.label}`)),
        footer ? `_${footer}_` : "",
      ]
        .filter(Boolean)
        .join("\n");

      let sentNative = false;
      let waId: string | null = null;
      let mode: "buttons" | "list" | "cta_url" | "fallback_text" = "fallback_text";

      if (isOfficialMeta && inst.phone_number_id && inst.instance_token) {
        const metaRes = await metaWaSendInteractive({
          phoneNumberId: inst.phone_number_id,
          token: inst.instance_token,
          to: numero,
          title,
          body,
          footer,
          imageUrl,
          listButtonText,
          options,
        });
        waId = extractWhatsappMessageId(metaRes) || (metaRes as any)?.id || null;
        sentNative = true;
        mode =
          options.length === 1 && options[0].type === "url"
            ? "cta_url"
            : options.length <= 3
              ? "buttons"
              : "list";
      } else {
        const resp = await waSendText(inst, numero, fallbackSummary);
        waId = extractWhatsappMessageId(resp);
      }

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
        texto: fallbackSummary,
        ...(imageUrl ? { midia_url: imageUrl, midia_tipo: "image" } : {}),
      });
      if (insErr && insErr.code !== "23505") {
        console.warn("[mcp send_interactive_message] insert warning:", insErr.message);
      }

      return {
        ok: true,
        numero,
        mode,
        sent_native: sentNative,
        options_count: options.length,
        whatsapp_message_id: waId,
        provider: inst.provider,
      };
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
  {
    name: "create_whatsapp_template",
    title: "Crear plantilla HSM de WhatsApp",
    description:
      "Crea un borrador de plantilla HSM en message_hsm_template y, opcionalmente, la envía a aprobación en Meta (submit_to_meta=true requiere scope chats:send). Valida reglas de Meta (#2388299, límites de botones y pie sin variables).",
    category: "chats",
    scope: "chats:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Slug único de la plantilla (minúsculas, números y _, 3-512 chars)." },
        categoria: { type: "string", enum: ["MARKETING", "UTILITY", "AUTHENTICATION"], description: "Categoría Meta. Default: MARKETING." },
        idioma: { type: "string", description: "Código de idioma Meta (ej: es, es_ES, pt_BR). Default: es." },
        corpo: { type: "string", description: "Cuerpo de la plantilla (máx. 1024 chars; variables {{1}}, {{2}} nunca al inicio/fin)." },
        header_text: { type: "string", description: "Encabezado de texto opcional (máx. 60 chars; no empezar/terminar con {{1}})." },
        rodape: { type: "string", description: "Pie de página opcional (máx. 60 chars, sin variables)." },
        instance_id: { type: "string", description: "UUID opcional de la conexión oficial Meta. Si se omite, usa la conexión oficial activa." },
        botoes: {
          type: "array",
          description: "Hasta 3 botones opcionales: { type: 'QUICK_REPLY'|'URL'|'PHONE', texto, valor? }.",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["QUICK_REPLY", "URL", "PHONE"] },
              texto: { type: "string" },
              valor: { type: "string" },
            },
            required: ["type", "texto"],
          },
        },
        variaveis: {
          type: "object",
          description: "Ejemplos opcionales por índice (ej: { '1': 'Juan', '2': 'Combo #1', 'header_1': 'Oferta' }).",
        },
        submit_to_meta: {
          type: "boolean",
          description: "Si true, envía la plantilla directamente a aprobación en Meta Graph API (requiere también scope chats:send). Default: false (borrador).",
        },
      },
      required: ["nome", "corpo"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const SLUG_RE = /^[a-z0-9_]{3,512}$/;
      const nome = String(args.nome || "").trim().toLowerCase();
      if (!SLUG_RE.test(nome)) {
        throw new Error("nome inválido: usa 3-512 caracteres (solo minúsculas, números y _).");
      }
      const corpo = String(args.corpo || "").trim();
      if (!corpo || corpo.length > 1024) {
        throw new Error("corpo es obligatorio y admite un máximo de 1024 caracteres.");
      }
      const categoria = String(args.categoria || "MARKETING").trim().toUpperCase();
      if (!["MARKETING", "UTILITY", "AUTHENTICATION"].includes(categoria)) {
        throw new Error("categoria inválida: usa MARKETING, UTILITY o AUTHENTICATION.");
      }
      const idioma = String(args.idioma || "es").trim().slice(0, 10) || "es";
      const headerText = typeof args.header_text === "string" ? args.header_text.trim().slice(0, 60) : "";
      const header_tipo = headerText ? "TEXT" : "NONE";
      const header_format = headerText ? "TEXT" : null;
      const rodape = typeof args.rodape === "string" ? args.rodape.trim().slice(0, 60) || null : null;
      const submitToMeta = args.submit_to_meta === true;

      if (submitToMeta && !ctx.scopes.includes("chats:send")) {
        throw new Error("Se requiere el scope 'chats:send' para enviar plantillas directamente a aprobación en Meta (submit_to_meta=true).");
      }
      if (rodape && /\{\{\s*\d+\s*\}\}/.test(rodape)) {
        throw new Error("Meta no permite variables ({{1}}) en el pie de página (rodape).");
      }
      const edgeVarRe = /^\s*\{\{\s*\d+\s*\}\}|\{\{\s*\d+\s*\}\}\s*$/;
      if (submitToMeta && edgeVarRe.test(corpo)) {
        throw new Error("Meta no permite que el cuerpo empiece ni termine directamente con una variable ({{1}}).");
      }
      if (submitToMeta && headerText && edgeVarRe.test(headerText)) {
        throw new Error("Meta no permite que el encabezado empiece ni termine directamente con una variable ({{1}}).");
      }

      const rawButtons = Array.isArray(args.botoes) ? args.botoes.slice(0, 3) : [];
      let phoneCount = 0;
      let urlCount = 0;
      const botoes = rawButtons.map((b: any, idx: number) => {
        const rawType = String(b?.type || "QUICK_REPLY").toUpperCase();
        const type = rawType === "PHONE_NUMBER" ? "PHONE" : (["URL", "PHONE", "QUICK_REPLY"].includes(rawType) ? rawType : "QUICK_REPLY");
        const texto = String(b?.texto || "").trim().slice(0, 25);
        const valor = String(b?.valor || "").trim().slice(0, 2048);
        if (!texto) throw new Error(`El botón #${idx + 1} requiere texto visible.`);
        if (type === "URL") {
          urlCount++;
          if (!/^https?:\/\/.+/i.test(valor)) throw new Error(`Botón URL '${texto}' requiere valor http:// o https://.`);
        } else if (type === "PHONE") {
          phoneCount++;
          const digits = valor.replace(/\D/g, "");
          if (digits.length < 8 || digits.length > 15) throw new Error(`Botón PHONE '${texto}' requiere número E.164 válido.`);
        }
        return { type, texto, ...(valor ? { valor } : {}) };
      });
      if (phoneCount > 1) throw new Error("Meta permite como máximo 1 botón PHONE.");
      if (urlCount > 2) throw new Error("Meta permite como máximo 2 botones URL.");

      const variaveis: Record<string, string> = {};
      if (args.variaveis && typeof args.variaveis === "object" && !Array.isArray(args.variaveis)) {
        for (const [k, v] of Object.entries(args.variaveis).slice(0, 30)) {
          variaveis[String(k).slice(0, 64)] = String(v ?? "").slice(0, 512);
        }
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let inst: any = null;
      const reqInstId = args.instance_id ? String(args.instance_id).trim() : null;
      if (reqInstId) {
        const { data } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
          .eq("id", reqInstId)
          .eq("company_id", ctx.companyId)
          .maybeSingle();
        inst = data ?? null;
      } else {
        const { data } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
          .eq("company_id", ctx.companyId)
          .in("provider", ["oficial_meta", "dapi_official"])
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        inst = data ?? null;
      }

      let status: "rascunho" | "pendente" | "aprovado" | "reprovado" = submitToMeta ? "pendente" : "rascunho";
      let metaTemplateId: string | null = null;
      let metaUltimoErro: string | null = null;

      if (submitToMeta) {
        if (!inst) {
          throw new Error("No se encontró ninguna conexión oficial de WhatsApp Meta configurada en la empresa.");
        }
        const { extractTemplateVariableIndices } = await import("@/lib/campaign-hsm");
        const components: any[] = [];
        if (headerText) {
          const headerComp: any = { type: "HEADER", format: "TEXT", text: headerText };
          if (/\{\{\s*1\s*\}\}/.test(headerText)) {
            headerComp.example = { header_text: [String(variaveis.header_1 || variaveis["1"] || "Cliente").trim() || "Cliente"] };
          }
          components.push(headerComp);
        }
        const bodyComp: any = { type: "BODY", text: corpo };
        const bodyIndices = extractTemplateVariableIndices(corpo);
        if (bodyIndices.length > 0) {
          const maxIdx = Math.max(...bodyIndices);
          const examples: string[] = [];
          for (let i = 1; i <= maxIdx; i++) {
            examples.push(String(variaveis[String(i)] || (i === 1 ? "Juan" : `Ejemplo ${i}`)).trim() || `Ejemplo ${i}`);
          }
          bodyComp.example = { body_text: [examples] };
        }
        components.push(bodyComp);
        if (rodape) components.push({ type: "FOOTER", text: rodape });
        if (botoes.length > 0) {
          components.push({
            type: "BUTTONS",
            buttons: botoes.map((b: any, idx: number) => {
              if (b.type === "URL") {
                const btnObj: any = { type: "URL", text: b.texto, url: b.valor };
                if (/\{\{\s*1\s*\}\}/.test(String(b.valor || ""))) {
                  const ex = String(variaveis[`button_${idx}`] || "12345").trim();
                  btnObj.example = [String(b.valor).replace(/\{\{\s*1\s*\}\}/g, ex)];
                }
                return btnObj;
              }
              if (b.type === "PHONE") return { type: "PHONE_NUMBER", text: b.texto, phone_number: b.valor };
              return { type: "QUICK_REPLY", text: b.texto };
            }),
          });
        }

        const { isDirectMetaWaToken, metaWaCreateTemplate } = await import("@/lib/meta-whatsapp.server");
        const hasDirectMeta =
          Boolean(inst.waba_id) &&
          Boolean(inst.instance_token) &&
          (String(inst.provider || "") === "oficial_meta" || isDirectMetaWaToken(inst.instance_token));

        if (hasDirectMeta) {
          try {
            const metaJson = await metaWaCreateTemplate(String(inst.waba_id), String(inst.instance_token), {
              name: nome,
              category: categoria,
              language: idioma,
              components,
            });
            if (metaJson?.id) {
              metaTemplateId = String(metaJson.id);
              if (String(metaJson.status || "").toUpperCase() === "APPROVED") status = "aprovado";
            }
          } catch (err: any) {
            metaUltimoErro = err?.message || "Error al crear plantilla en Meta Graph API.";
          }
        } else if (String(inst.provider || "") === "dapi_official" && inst.instance_name) {
          const { dapiCreateTemplate } = await import("@/lib/dapi.server");
          const dapiRes = await dapiCreateTemplate(inst.instance_name, {
            name: nome,
            category: categoria,
            language: idioma,
            components,
          });
          if (dapiRes.success && dapiRes.id) {
            metaTemplateId = String(dapiRes.id);
            if (String(dapiRes.status || "").toUpperCase() === "APPROVED") status = "aprovado";
          } else if (dapiRes.error) {
            metaUltimoErro = dapiRes.error;
          }
        } else {
          metaUltimoErro = "Faltan credenciales WABA/Token para esta conexión oficial de Meta.";
        }

        if (metaUltimoErro) status = "reprovado";
      }

      const { data: saved, error } = await (supabaseAdmin as any)
        .from("message_hsm_template")
        .insert({
          company_id: ctx.companyId,
          instance_id: inst?.id ?? null,
          nome,
          categoria,
          idioma,
          header_tipo,
          header_format,
          header_conteudo: headerText || null,
          corpo,
          rodape,
          botoes,
          variaveis,
          status,
          ...(metaTemplateId ? { meta_template_id: metaTemplateId } : {}),
          meta_ultimo_erro: metaUltimoErro,
        })
        .select("id, nome, categoria, idioma, status, meta_template_id, meta_ultimo_erro")
        .single();
      if (error) throw new Error(`Error al guardar plantilla HSM: ${error.message}`);

      return {
        ok: !metaUltimoErro,
        submitted_to_meta: submitToMeta,
        template: saved,
        ...(metaUltimoErro ? { meta_error: metaUltimoErro } : {}),
      };
    },
  },
  {
    name: "sync_whatsapp_templates",
    title: "Sincronizar plantillas HSM desde Meta",
    description:
      "Importa y actualiza desde Meta WhatsApp Business API (o D-API Oficial) todas las plantillas HSM y sus estados reales (aprovado, pendente, reprovado) en message_hsm_template. Requiere scope chats:write.",
    category: "chats",
    scope: "chats:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        instance_id: { type: "string", description: "UUID opcional de una conexión oficial específica. Si se omite, sincroniza todas las conexiones oficiales de la empresa." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const reqInstId = args.instance_id ? String(args.instance_id).trim() : null;

      let instancesToSync: any[] = [];
      if (reqInstId) {
        const { data: inst } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
          .eq("id", reqInstId)
          .eq("company_id", ctx.companyId)
          .maybeSingle();
        if (!inst) throw new Error("Conexión oficial de WhatsApp no encontrada en esta empresa.");
        instancesToSync = [inst];
      } else {
        const { data: allOfficial } = await (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
          .eq("company_id", ctx.companyId)
          .in("provider", ["dapi_official", "oficial_meta"]);
        instancesToSync = allOfficial ?? [];
      }

      if (instancesToSync.length === 0) {
        return { ok: false, imported: 0, total: 0, errors: ["No hay ninguna conexión oficial de Meta configurada."] };
      }

      const { dapiListTemplates } = await import("@/lib/dapi.server");
      const { isDirectMetaWaToken, metaWaListTemplates } = await import("@/lib/meta-whatsapp.server");
      const { upsertMetaTemplatesForInstance } = await import("@/lib/hsm-sync.server");

      let imported = 0;
      let totalFound = 0;
      const errors: string[] = [];

      for (const inst of instancesToSync) {
        const prov = String(inst.provider || inst.provider_type || "");
        if (!["dapi_official", "oficial_meta"].includes(prov)) continue;
        const instLabel = String(inst.display_name || inst.instance_name || inst.id);
        const hasDirectMeta =
          Boolean(inst.waba_id) &&
          Boolean(inst.instance_token) &&
          (prov === "oficial_meta" || isDirectMetaWaToken(inst.instance_token));

        let list: any[] = [];
        if (hasDirectMeta) {
          try {
            list = await metaWaListTemplates(String(inst.waba_id), String(inst.instance_token), 100);
          } catch (e: any) {
            errors.push(`${instLabel}: ${e?.message || "Error al consultar Meta Graph API"}`);
            continue;
          }
        } else if (prov === "dapi_official" && inst.instance_name) {
          list = await dapiListTemplates(inst.instance_name);
        } else {
          errors.push(`${instLabel}: Faltan credenciales WABA/Token de Meta.`);
          continue;
        }

        totalFound += list.length;
        const res = await upsertMetaTemplatesForInstance(supabaseAdmin, {
          companyId: ctx.companyId,
          instanceId: inst.id,
          metaTemplates: list,
        });
        imported += res.imported;
      }

      return { ok: errors.length === 0 || imported > 0, imported, total: totalFound, errors };
    },
  },
];
