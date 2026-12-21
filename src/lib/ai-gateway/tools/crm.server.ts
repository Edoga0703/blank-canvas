import type { ToolDefinition } from "../registry.server";

export const crmTools: ToolDefinition[] = [
  {
    name: "list_pipelines_and_stages",
    title: "Listar embudos y etapas",
    description: "Lista los pipelines activos de CRM y sus etapas ordenadas por ordem.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    handler: async (ctx) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: pipelines, error: pErr }, { data: stages, error: sErr }] = await Promise.all([
        (supabaseAdmin as any)
          .from("crm_pipeline")
          .select("id, nome, tipo, ativo, ordem, oculto, entrada")
          .eq("company_id", ctx.companyId)
          .eq("ativo", true)
          .order("ordem", { ascending: true }),
        (supabaseAdmin as any)
          .from("crm_stage")
          .select("id, pipeline_id, nome, ordem, cor, tipo")
          .eq("company_id", ctx.companyId)
          .order("ordem", { ascending: true }),
      ]);

      if (pErr) throw new Error(`Error al listar pipelines: ${pErr.message}`);
      if (sErr) throw new Error(`Error al listar etapas: ${sErr.message}`);

      const stagesByPipeline = new Map<string, any[]>();
      for (const s of stages ?? []) {
        const key = String(s.pipeline_id || "");
        const arr = stagesByPipeline.get(key) || [];
        arr.push(s);
        stagesByPipeline.set(key, arr);
      }

      const result = (pipelines ?? []).map((p: any) => ({
        ...p,
        stages: stagesByPipeline.get(String(p.id)) || [],
      }));

      return { ok: true, count: result.length, pipelines: result };
    },
  },
  {
    name: "search_leads",
    title: "Buscar leads en CRM",
    description: "Busca leads en crm_cards usando índices GIN en nome, numero y tags, además de stage_id y pipeline_id.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto para buscar por nombre o número." },
        stage_id: { type: "string" },
        pipeline_id: { type: "string" },
        tag: { type: "string" },
        limit: { type: "number", description: "Máximo 100 (default 30)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 30) || 30)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let query = (supabaseAdmin as any)
        .from("crm_cards")
        .select(
          "id, numero, nome, email, empresa, valor, tags, stage_id, pipeline_id, owner_id, ultima_em, ultima_mensagem, canal_entrada",
        )
        .eq("company_id", ctx.companyId);

      if (typeof args.stage_id === "string" && args.stage_id.trim()) {
        query = query.eq("stage_id", args.stage_id.trim());
      }
      if (typeof args.pipeline_id === "string" && args.pipeline_id.trim()) {
        query = query.eq("pipeline_id", args.pipeline_id.trim());
      }
      if (typeof args.tag === "string" && args.tag.trim()) {
        query = query.contains("tags", [args.tag.trim()]);
      }
      if (typeof args.query === "string" && args.query.trim()) {
        const clean = args.query.trim().replace(/[,()*%]/g, "");
        if (clean) {
          query = query.or(`nome.ilike.%${clean}%,numero.ilike.%${clean}%`);
        }
      }

      const { data, error } = await query.order("ultima_em", { ascending: false }).limit(limit);
      if (error) throw new Error(`Error al buscar leads: ${error.message}`);

      return { ok: true, count: (data ?? []).length, leads: data ?? [] };
    },
  },
  {
    name: "get_lead_profile",
    title: "Obtener ficha de lead",
    description: "Devuelve la ficha completa de un lead por id, lead_id o numero.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del lead." },
        lead_id: { type: "string", description: "Alias opcional de id (UUID del lead)." },
        numero: { type: "string", description: "Número del lead." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = String(args.id || args.lead_id || "").trim();
      const numero = args.numero ? String(args.numero).trim() : "";
      if (!id && !numero) throw new Error("Debes enviar id, lead_id o numero.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let query = (supabaseAdmin as any)
        .from("crm_cards")
        .select(
          "id, numero, nome, email, empresa, valor, tags, stage_id, pipeline_id, status, owner_id, observacao, proxima_acao, client_memory, active_task, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campos_extras, canal_entrada, ultima_em, created_at",
        )
        .eq("company_id", ctx.companyId);

      query = id ? query.eq("id", id) : query.eq("numero", numero);
      const { data, error } = await query.maybeSingle();

      if (error) throw new Error(`Error al obtener lead: ${error.message}`);
      if (!data) throw new Error("Lead no encontrado en esta empresa.");
      return { ok: true, lead: data };
    },
  },
  {
    name: "upsert_lead",
    title: "Crear o actualizar lead",
    description: "Crea o actualiza un lead en crm_cards restringido a la empresa del token.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opcional para actualizar." },
        numero: { type: "string", description: "Número del contacto (obligatorio al crear)." },
        nome: { type: "string" },
        email: { type: "string" },
        empresa: { type: "string" },
        valor: { type: "number" },
        tags: { type: "array", items: { type: "string" } },
        observacao: { type: "string" },
        proxima_acao: { type: "string" },
        campos_extras: { type: "object" },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = args.id ? String(args.id).trim() : "";
      const numero = args.numero ? String(args.numero).trim() : "";
      if (!id && !numero) throw new Error("Debes enviar numero (o id para actualizar).");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let existingId = id || null;
      if (!existingId && numero) {
        const { data: found } = await (supabaseAdmin as any)
          .from("crm_cards")
          .select("id")
          .eq("company_id", ctx.companyId)
          .eq("numero", numero)
          .maybeSingle();
        existingId = found?.id ?? null;
      }

      const nowIso = new Date().toISOString();
      const fields: Record<string, any> = { updated_at: nowIso };
      for (const key of ["nome", "email", "empresa", "observacao", "proxima_acao"] as const) {
        if (args[key] !== undefined) fields[key] = args[key] === null ? null : String(args[key]).trim();
      }
      if (args.valor !== undefined && Number.isFinite(Number(args.valor))) fields.valor = Number(args.valor);
      if (Array.isArray(args.tags)) fields.tags = args.tags.map((t: any) => String(t).trim()).filter(Boolean);
      if (args.campos_extras !== undefined) fields.campos_extras = args.campos_extras;

      if (existingId) {
        const { data, error } = await (supabaseAdmin as any)
          .from("crm_cards")
          .update(fields)
          .eq("id", existingId)
          .eq("company_id", ctx.companyId)
          .select("id, numero, nome, email, empresa, valor, tags, observacao, proxima_acao, stage_id, pipeline_id")
          .maybeSingle();

        if (error) throw new Error(`Error al actualizar lead: ${error.message}`);
        if (!data) throw new Error("Lead no encontrado en esta empresa.");
        return { ok: true, created: false, lead: data };
      }

      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para crear leads.");
      const { data, error } = await (supabaseAdmin as any)
        .from("crm_cards")
        .insert({
          company_id: ctx.companyId,
          user_id: ctx.userId,
          numero,
          ultima_em: nowIso,
          entrou_stage_em: nowIso,
          canal_entrada: "api_mcp",
          tags: [],
          valor: 0,
          ...fields,
        })
        .select("id, numero, nome, email, empresa, valor, tags, observacao, proxima_acao, stage_id, pipeline_id")
        .single();

      if (error) throw new Error(`Error al crear lead: ${error.message}`);
      return { ok: true, created: true, lead: data };
    },
  },
  {
    name: "move_lead_stage",
    title: "Mover lead de etapa",
    description: "Valida que stage_id pertenezca a la empresa y mueve el lead actualizando stage_id, pipeline_id y timestamps.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "UUID del lead (o usa numero)." },
        numero: { type: "string", description: "Número del lead alternativo a lead_id." },
        stage_id: { type: "string", description: "UUID de la etapa destino en crm_stage." },
      },
      required: ["stage_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const stageId = String(args.stage_id || "").trim();
      const leadId = args.lead_id ? String(args.lead_id).trim() : "";
      const numero = args.numero ? String(args.numero).trim() : "";
      if (!stageId) throw new Error("stage_id es obligatorio.");
      if (!leadId && !numero) throw new Error("Debes enviar lead_id o numero.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: stage, error: stErr } = await (supabaseAdmin as any)
        .from("crm_stage")
        .select("id, pipeline_id, nome")
        .eq("company_id", ctx.companyId)
        .eq("id", stageId)
        .maybeSingle();

      if (stErr || !stage) throw new Error("Etapa no encontrada en esta empresa.");

      const nowIso = new Date().toISOString();
      let updQuery = (supabaseAdmin as any)
        .from("crm_cards")
        .update({
          stage_id: stage.id,
          pipeline_id: stage.pipeline_id,
          status: stage.nome,
          entrou_stage_em: nowIso,
          stage_entrou_em: nowIso,
          updated_at: nowIso,
        })
        .eq("company_id", ctx.companyId);

      updQuery = leadId ? updQuery.eq("id", leadId) : updQuery.eq("numero", numero);
      const { data, error } = await updQuery
        .select("id, numero, nome, stage_id, pipeline_id, status, entrou_stage_em, stage_entrou_em")
        .maybeSingle();

      if (error) throw new Error(`Error al mover lead: ${error.message}`);
      if (!data) throw new Error("Lead no encontrado en esta empresa.");

      return { ok: true, lead: data };
    },
  },
  {
    name: "get_lead_timeline",
    title: "Línea de tiempo del lead",
    description:
      "Devuelve notas, eventos, cambios de etapa y ventas asociadas a un lead ordenados cronológicamente descendente.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "UUID del lead en crm_cards." },
        limit: { type: "number", description: "Máximo de ítems (default 30)." },
      },
      required: ["lead_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const leadId = String(args.lead_id || "").trim();
      if (!leadId) throw new Error("lead_id es obligatorio.");
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 30) || 30)));

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: card } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id")
        .eq("company_id", ctx.companyId)
        .eq("id", leadId)
        .maybeSingle();
      if (!card) throw new Error("Lead no encontrado en esta empresa.");

      const [{ data: notas }, { data: eventos }, { data: stageHist }, { data: vendas }] = await Promise.all([
        (supabaseAdmin as any)
          .from("lead_nota")
          .select("id, texto, created_at")
          .eq("company_id", ctx.companyId)
          .eq("card_id", leadId)
          .order("created_at", { ascending: false })
          .limit(limit),
        (supabaseAdmin as any)
          .from("lead_evento")
          .select("id, tipo, descricao, created_at")
          .eq("company_id", ctx.companyId)
          .eq("card_id", leadId)
          .order("created_at", { ascending: false })
          .limit(limit),
        (supabaseAdmin as any)
          .from("crm_card_stage_history")
          .select("id, stage_from_nome, stage_to_nome, tempo_na_etapa_seg, created_at")
          .eq("company_id", ctx.companyId)
          .eq("card_id", leadId)
          .order("created_at", { ascending: false })
          .limit(limit),
        (supabaseAdmin as any)
          .from("crm_venda")
          .select("id, descricao, valor_cents, vendido_em, canal")
          .eq("company_id", ctx.companyId)
          .eq("card_id", leadId)
          .order("vendido_em", { ascending: false })
          .limit(limit),
      ]);

      const timeline = [
        ...(notas ?? []).map((n: any) => ({ kind: "note", at: n.created_at, data: n })),
        ...(eventos ?? []).map((e: any) => ({ kind: "event", at: e.created_at, data: e })),
        ...(stageHist ?? []).map((h: any) => ({ kind: "stage_change", at: h.created_at, data: h })),
        ...(vendas ?? []).map((v: any) => ({ kind: "sale", at: v.vendido_em, data: v })),
      ]
        .sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())
        .slice(0, limit);

      return { ok: true, lead_id: leadId, count: timeline.length, timeline };
    },
  },
  {
    name: "add_lead_note",
    title: "Agregar nota a lead",
    description: "Registra una nota interna en lead_nota para un lead de la empresa.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "UUID del lead." },
        texto: { type: "string", description: "Contenido de la nota." },
      },
      required: ["lead_id", "texto"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const leadId = String(args.lead_id || "").trim();
      const texto = String(args.texto || "").trim();
      if (!leadId || !texto) throw new Error("lead_id y texto son obligatorios.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: card } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id")
        .eq("company_id", ctx.companyId)
        .eq("id", leadId)
        .maybeSingle();
      if (!card) throw new Error("Lead no encontrado en esta empresa.");

      const { data, error } = await (supabaseAdmin as any)
        .from("lead_nota")
        .insert({
          company_id: ctx.companyId,
          card_id: leadId,
          autor_id: ctx.userId,
          texto: texto.slice(0, 4000),
        })
        .select("id, card_id, texto, created_at")
        .single();

      if (error) throw new Error(`Error al agregar nota: ${error.message}`);
      return { ok: true, note: data };
    },
  },
  {
    name: "record_sale",
    title: "Registrar venta",
    description: "Registra una venta cerrada en crm_venda asociada a un lead de la empresa.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "UUID del lead." },
        valor_cents: { type: "number", description: "Monto en centavos." },
        descricao: { type: "string" },
        canal: { type: "string" },
        metodo_pagamento: { type: "string" },
        item_nome: { type: "string" },
        observacao: { type: "string" },
      },
      required: ["lead_id", "valor_cents", "descricao"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const leadId = String(args.lead_id || "").trim();
      const valorCents = Math.round(Number(args.valor_cents));
      const descricao = String(args.descricao || "").trim();
      if (!leadId || !Number.isFinite(valorCents) || valorCents < 0 || !descricao) {
        throw new Error("lead_id, valor_cents (>=0) y descricao son obligatorios.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: card } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, pipeline_id, stage_id, owner_id, numero, nome")
        .eq("company_id", ctx.companyId)
        .eq("id", leadId)
        .maybeSingle();
      if (!card) throw new Error("Lead no encontrado en esta empresa.");

      const { data, error } = await (supabaseAdmin as any)
        .from("crm_venda")
        .insert({
          company_id: ctx.companyId,
          card_id: card.id,
          pipeline_id: card.pipeline_id ?? null,
          stage_id: card.stage_id ?? null,
          owner_id: card.owner_id ?? ctx.userId,
          contato_nome: card.nome ?? null,
          contato_numero: card.numero ?? null,
          descricao,
          valor_cents: valorCents,
          canal: args.canal ? String(args.canal).trim() : null,
          metodo_pagamento: args.metodo_pagamento ? String(args.metodo_pagamento).trim() : null,
          item_nome: args.item_nome ? String(args.item_nome).trim() : null,
          observacao: args.observacao ? String(args.observacao).trim() : null,
          vendido_em: new Date().toISOString(),
          created_by: ctx.userId,
        })
        .select("id, card_id, descricao, valor_cents, vendido_em, canal")
        .single();

      if (error) throw new Error(`Error al registrar venta: ${error.message}`);
      return { ok: true, sale: data };
    },
  },
  {
    name: "list_team_and_tags",
    title: "Listar equipo, departamentos y etiquetas",
    description: "Lista usuarios de la empresa (company_user + profiles), departamentos y etiquetas (company_tag).",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    handler: async (ctx) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: members }, { data: departments }, { data: tags }] = await Promise.all([
        (supabaseAdmin as any)
          .from("company_user")
          .select("user_id, role, ativo, is_in_distribution")
          .eq("company_id", ctx.companyId)
          .limit(200),
        (supabaseAdmin as any)
          .from("department")
          .select("id, nome, cor, ativo, pipeline_id")
          .eq("company_id", ctx.companyId)
          .limit(100),
        (supabaseAdmin as any)
          .from("company_tag")
          .select("id, nome, cor")
          .eq("company_id", ctx.companyId)
          .limit(200),
      ]);

      const userIds = Array.from(new Set(((members ?? []) as any[]).map((m) => m.user_id).filter(Boolean)));
      let profileMap = new Map<string, any>();
      if (userIds.length > 0) {
        const { data: profiles } = await (supabaseAdmin as any)
          .from("profiles")
          .select("user_id, nome, nome_completo, email")
          .in("user_id", userIds);
        profileMap = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id, p]));
      }

      const team = ((members ?? []) as any[]).map((m) => {
        const p = profileMap.get(m.user_id);
        return {
          ...m,
          nome: p?.nome_completo || p?.nome || null,
          email: p?.email || null,
        };
      });

      return {
        ok: true,
        team,
        departments: departments ?? [],
        tags: tags ?? [],
      };
    },
  },
  {
    name: "assign_lead",
    title: "Asignar responsable, departamento o etiquetas",
    description: "Actualiza owner_id, department_id y/o agrega/quita tags en un lead con merge seguro.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "UUID del lead." },
        owner_id: { type: ["string", "null"] },
        department_id: { type: ["string", "null"] },
        add_tags: { type: "array", items: { type: "string" } },
        remove_tags: { type: "array", items: { type: "string" } },
      },
      required: ["lead_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const leadId = String(args.lead_id || "").trim();
      if (!leadId) throw new Error("lead_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: card } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, tags")
        .eq("company_id", ctx.companyId)
        .eq("id", leadId)
        .maybeSingle();
      if (!card) throw new Error("Lead no encontrado en esta empresa.");

      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      if (args.owner_id !== undefined) patch.owner_id = args.owner_id ? String(args.owner_id).trim() : null;
      if (args.department_id !== undefined) {
        patch.department_id = args.department_id ? String(args.department_id).trim() : null;
      }

      if (Array.isArray(args.add_tags) || Array.isArray(args.remove_tags)) {
        const currentTags = new Set<string>(Array.isArray(card.tags) ? card.tags.map(String) : []);
        for (const t of args.add_tags ?? []) {
          const clean = String(t || "").trim();
          if (clean) currentTags.add(clean);
        }
        for (const t of args.remove_tags ?? []) {
          const clean = String(t || "").trim();
          if (clean) currentTags.delete(clean);
        }
        patch.tags = Array.from(currentTags);
      }

      const { data, error } = await (supabaseAdmin as any)
        .from("crm_cards")
        .update(patch)
        .eq("company_id", ctx.companyId)
        .eq("id", leadId)
        .select("id, numero, nome, owner_id, department_id, tags, updated_at")
        .maybeSingle();

      if (error) throw new Error(`Error al asignar lead: ${error.message}`);
      return { ok: true, lead: data };
    },
  },
];
