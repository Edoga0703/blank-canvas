import type { ToolDefinition } from "../registry.server";

export const crmTools: ToolDefinition[] = [
  {
    name: "list_pipelines_and_stages",
    title: "Listar embudos y etapas",
    description: "Lista los pipelines activos de CRM (incluyendo crm_master_prompt y agent_id) y sus etapas con criterios IA, bloqueada_para_ia, sla_horas y conteos de leads.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        include_counts: { type: "boolean", description: "Si es true (default), incluye total_leads, waiting_reply y unassigned por etapa." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const includeCounts = args?.include_counts !== false;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: pipelines, error: pErr }, { data: stages, error: sErr }] = await Promise.all([
        (supabaseAdmin as any)
          .from("crm_pipeline")
          .select("id, nome, tipo, ativo, ordem, oculto, entrada, agent_id, crm_master_prompt")
          .eq("company_id", ctx.companyId)
          .eq("ativo", true)
          .order("ordem", { ascending: true }),
        (supabaseAdmin as any)
          .from("crm_stage")
          .select("id, pipeline_id, nome, ordem, cor, tipo, modo_atendimento, bloqueada_para_ia, sla_horas, criterio_ia")
          .eq("company_id", ctx.companyId)
          .order("ordem", { ascending: true }),
      ]);

      if (pErr) throw new Error(`Error al listar pipelines: ${pErr.message}`);
      if (sErr) throw new Error(`Error al listar etapas: ${sErr.message}`);

      const countsByStage = new Map<string, { total_leads: number; waiting_reply: number; unassigned: number }>();
      if (includeCounts) {
        const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
        const cards = await fetchPagedRows<{ stage_id: string | null; ultima_direcao: string | null; owner_id: string | null }>(
          () =>
            (supabaseAdmin as any)
              .from("crm_cards")
              .select("stage_id, ultima_direcao, owner_id")
              .eq("company_id", ctx.companyId)
              .order("id", { ascending: true }),
          { maxRows: 5000, pageSize: 1000 },
        );
        for (const c of cards) {
          const sid = String(c.stage_id || "");
          if (!sid) continue;
          const acc = countsByStage.get(sid) || { total_leads: 0, waiting_reply: 0, unassigned: 0 };
          acc.total_leads += 1;
          if (c.ultima_direcao === "entrada") acc.waiting_reply += 1;
          if (!c.owner_id) acc.unassigned += 1;
          countsByStage.set(sid, acc);
        }
      }

      const stagesByPipeline = new Map<string, any[]>();
      for (const s of stages ?? []) {
        const key = String(s.pipeline_id || "");
        const arr = stagesByPipeline.get(key) || [];
        const counts = countsByStage.get(String(s.id)) || { total_leads: 0, waiting_reply: 0, unassigned: 0 };
        arr.push(includeCounts ? { ...s, ...counts } : s);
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
        const clean = args.query.trim().replace(/[,()*]/g, "").replace(/[\\%_]/g, (m: string) => `\\${m}`);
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
      if (args.owner_id !== undefined) {
        const cleanOwnerId = args.owner_id ? String(args.owner_id).trim() : null;
        if (cleanOwnerId) {
          const { data: member } = await (supabaseAdmin as any)
            .from("company_user")
            .select("user_id")
            .eq("company_id", ctx.companyId)
            .eq("user_id", cleanOwnerId)
            .maybeSingle();
          if (!member) throw new Error("El responsable (owner_id) no pertenece a esta empresa.");
        }
        patch.owner_id = cleanOwnerId;
      }
      if (args.department_id !== undefined) {
        const cleanDeptId = args.department_id ? String(args.department_id).trim() : null;
        if (cleanDeptId) {
          const { data: dept } = await (supabaseAdmin as any)
            .from("department")
            .select("id")
            .eq("company_id", ctx.companyId)
            .eq("id", cleanDeptId)
            .maybeSingle();
          if (!dept) throw new Error("El departamento (department_id) no existe en esta empresa.");
        }
        patch.department_id = cleanDeptId;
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
  {
    name: "get_pipeline_health_and_movements",
    title: "Salud y movimientos del embudo",
    description: "Devuelve la matriz de transiciones entre etapas (crm_card_stage_history) y el estado de leads por etapa (sin dueño, esperando respuesta) para detectar ping-pong y cuellos de botella.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        pipeline_id: { type: "string", description: "UUID opcional del embudo." },
        limit_history: { type: "number", description: "Máximo de transiciones recientes a analizar (default 1000, max 3000)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limitHistory = Math.max(50, Math.min(3000, Math.floor(Number(args?.limit_history ?? 1000) || 1000)));
      const pipelineId = args?.pipeline_id ? String(args.pipeline_id).trim() : "";
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchPagedRows } = await import("@/lib/supabase-paging.server");

      let stagesQ = (supabaseAdmin as any)
        .from("crm_stage")
        .select("id, pipeline_id, nome, ordem, tipo, bloqueada_para_ia, sla_horas")
        .eq("company_id", ctx.companyId)
        .order("ordem", { ascending: true });
      if (pipelineId) stagesQ = stagesQ.eq("pipeline_id", pipelineId);

      const [{ data: stages, error: stagesErr }, history, cards] = await Promise.all([
        stagesQ,
        fetchPagedRows<{ stage_from: string | null; stage_to: string | null; created_at: string }>(
          () => {
            let q = (supabaseAdmin as any)
              .from("crm_card_stage_history")
              .select("stage_from, stage_to, created_at")
              .eq("company_id", ctx.companyId)
              .order("created_at", { ascending: false });
            if (pipelineId) q = q.eq("pipeline_id", pipelineId);
            return q;
          },
          { maxRows: limitHistory, pageSize: 1000 },
        ),
        fetchPagedRows<{ stage_id: string | null; ultima_direcao: string | null; owner_id: string | null }>(
          () => {
            let q = (supabaseAdmin as any)
              .from("crm_cards")
              .select("stage_id, ultima_direcao, owner_id")
              .eq("company_id", ctx.companyId)
              .order("id", { ascending: true });
            if (pipelineId) q = q.eq("pipeline_id", pipelineId);
            return q;
          },
          { maxRows: 5000, pageSize: 1000 },
        ),
      ]);
      if (stagesErr) throw new Error(`Error al consultar etapas: ${stagesErr.message}`);

      const stageNameById = new Map<string, string>(
        ((stages ?? []) as Array<{ id: string; nome: string }>).map((s) => [s.id, s.nome]),
      );

      const transitionCounts = new Map<string, { from: string; to: string; count: number }>();
      for (const h of history ?? []) {
        const fromName = h.stage_from ? stageNameById.get(String(h.stage_from)) || String(h.stage_from) : "(inicio)";
        const toName = h.stage_to ? stageNameById.get(String(h.stage_to)) || String(h.stage_to) : "(desconocida)";
        const key = `${fromName} -> ${toName}`;
        const cur = transitionCounts.get(key) || { from: fromName, to: toName, count: 0 };
        cur.count += 1;
        transitionCounts.set(key, cur);
      }

      const stageHealth = new Map<string, { stage_id: string; nome: string; total_leads: number; waiting_reply: number; unassigned: number; bloqueada_para_ia: boolean; sla_horas: number | null }>();
      for (const s of stages ?? []) {
        stageHealth.set(String(s.id), {
          stage_id: s.id,
          nome: s.nome,
          total_leads: 0,
          waiting_reply: 0,
          unassigned: 0,
          bloqueada_para_ia: Boolean(s.bloqueada_para_ia),
          sla_horas: s.sla_horas ?? null,
        });
      }
      for (const c of cards ?? []) {
        const bucket = stageHealth.get(String(c.stage_id || ""));
        if (!bucket) continue;
        bucket.total_leads += 1;
        if (c.ultima_direcao === "entrada") bucket.waiting_reply += 1;
        if (!c.owner_id) bucket.unassigned += 1;
      }

      const topTransitions = Array.from(transitionCounts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 25);

      return {
        ok: true,
        analyzed_history_rows: (history ?? []).length,
        stages: Array.from(stageHealth.values()),
        top_transitions: topTransitions,
      };
    },
  },
  {
    name: "get_message_patterns_summary",
    title: "Patrones y ganchos de mensajes",
    description: "Agrega mensajes recientes de la empresa para identificar totales, top plantillas repetidas (outbound) y frases/palabras clave frecuentes (inbound) sin descargar todo el historial.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        limit_messages: { type: "number", description: "Cantidad máxima de mensajes recientes a analizar (default 1500, max 3000)." },
        keywords: {
          type: "array",
          items: { type: "string" },
          description: "Lista opcional de palabras clave/ganchos a contar exactamente.",
        },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limitMsgs = Math.max(100, Math.min(3000, Math.floor(Number(args?.limit_messages ?? 1500) || 1500)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchPagedRows } = await import("@/lib/supabase-paging.server");

      const rows = await fetchPagedRows<{ direcao: string | null; midia_tipo: string | null; texto: string | null }>(
        () =>
          (supabaseAdmin as any)
            .from("mensagens")
            .select("direcao, midia_tipo, texto")
            .eq("company_id", ctx.companyId)
            .order("created_at", { ascending: false }),
        { maxRows: limitMsgs, pageSize: 1000 },
      );

      const outboundPrefixes = new Map<string, number>();
      const inboundPhrases = new Map<string, number>();
      const keywordCounts: Record<string, number> = {};
      const keywords = Array.isArray(args?.keywords)
        ? args.keywords.map((k: any) => String(k || "").trim().toLowerCase()).filter(Boolean).slice(0, 30)
        : [];
      for (const kw of keywords) keywordCounts[kw] = 0;

      let inbound = 0;
      let outbound = 0;
      let inboundImages = 0;
      let inboundAudio = 0;

      for (const m of rows ?? []) {
        const rawText = String(m.texto || "").replace(/\s+/g, " ").trim();
        const lower = rawText.toLowerCase();

        for (const kw of keywords) {
          if (lower.includes(kw)) keywordCounts[kw] += 1;
        }

        if (m.direcao === "entrada") {
          inbound += 1;
          if (m.midia_tipo === "image") inboundImages += 1;
          if (m.midia_tipo === "audio") inboundAudio += 1;
          if (rawText.length >= 3) {
            const key = lower.slice(0, 45);
            inboundPhrases.set(key, (inboundPhrases.get(key) || 0) + 1);
          }
        } else if (m.direcao === "saida") {
          outbound += 1;
          if (rawText.length >= 12) {
            const key = rawText.slice(0, 60);
            outboundPrefixes.set(key, (outboundPrefixes.get(key) || 0) + 1);
          }
        }
      }

      const topOutbound = Array.from(outboundPrefixes.entries())
        .filter(([, cnt]) => cnt >= 3)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([prefix, count]) => ({ prefix, count }));

      const topInbound = Array.from(inboundPhrases.entries())
        .filter(([, cnt]) => cnt >= 3)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([phrase, count]) => ({ phrase, count }));

      return {
        ok: true,
        analyzed_messages: (rows ?? []).length,
        totals: { inbound, outbound, inbound_images: inboundImages, inbound_audio: inboundAudio },
        top_outbound_templates: topOutbound,
        top_inbound_phrases: topInbound,
        keyword_counts: keywords.length > 0 ? keywordCounts : undefined,
      };
    },
  },
  {
    name: "update_pipeline_master_prompt",
    title: "Actualizar prompt maestro del embudo",
    description: "Actualiza crm_master_prompt de un pipeline de CRM perteneciente a la empresa.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        pipeline_id: { type: "string", description: "UUID del pipeline." },
        crm_master_prompt: { type: "string", description: "Nuevo prompt maestro del embudo." },
      },
      required: ["pipeline_id", "crm_master_prompt"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const pipelineId = String(args.pipeline_id || "").trim();
      const prompt = String(args.crm_master_prompt || "").trim();
      if (!pipelineId) throw new Error("pipeline_id es obligatorio.");
      if (!prompt) throw new Error("crm_master_prompt no puede estar vacío.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("crm_pipeline")
        .update({ crm_master_prompt: prompt, updated_at: new Date().toISOString() })
        .eq("company_id", ctx.companyId)
        .eq("id", pipelineId)
        .select("id, nome, agent_id, crm_master_prompt")
        .maybeSingle();

      if (error) throw new Error(`Error al actualizar prompt maestro: ${error.message}`);
      if (!data) throw new Error("Pipeline no encontrado en esta empresa.");
      return { ok: true, pipeline: data };
    },
  },
  {
    name: "update_stage_ai_config",
    title: "Actualizar configuración IA de etapa",
    description: "Actualiza criterio_ia, bloqueada_para_ia, sla_horas, modo_atendimento, nome o tipo de una etapa del embudo y limpia opcionalmente mensagem_prompt duplicado.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        stage_id: { type: "string", description: "UUID de la etapa." },
        nome: { type: "string" },
        tipo: { type: "string", enum: ["normal", "ganho", "perda"] },
        modo_atendimento: { type: "string", enum: ["ia", "auto", "manual"] },
        bloqueada_para_ia: { type: "boolean" },
        sla_horas: { type: ["number", "null"] },
        criterio_ia: { type: "string" },
        clear_legacy_mensagem_prompt: { type: "boolean", description: "Si es true, limpia mensagem_prompt para evitar duplicación." },
      },
      required: ["stage_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const stageId = String(args.stage_id || "").trim();
      if (!stageId) throw new Error("stage_id es obligatorio.");

      const patch: Record<string, any> = {};
      if (typeof args.nome === "string" && args.nome.trim()) patch.nome = args.nome.trim();
      if (typeof args.tipo === "string") {
        const allowedTipos = ["normal", "ganho", "perda"];
        const nextTipo = args.tipo.trim();
        if (!allowedTipos.includes(nextTipo)) {
          throw new Error(`tipo inválido: usa ${allowedTipos.join(", ")}.`);
        }
        patch.tipo = nextTipo;
      }
      if (typeof args.modo_atendimento === "string") {
        const allowedModos = ["ia", "auto", "manual"];
        const nextModo = args.modo_atendimento.trim();
        if (!allowedModos.includes(nextModo)) {
          throw new Error(`modo_atendimento inválido: usa ${allowedModos.join(", ")}.`);
        }
        patch.modo_atendimento = nextModo;
      }
      if (typeof args.bloqueada_para_ia === "boolean") patch.bloqueada_para_ia = args.bloqueada_para_ia;
      if (args.sla_horas === null) {
        patch.sla_horas = null;
      } else if (typeof args.sla_horas === "number" && Number.isFinite(args.sla_horas)) {
        patch.sla_horas = Math.max(0, Math.round(args.sla_horas));
      }
      if (typeof args.criterio_ia === "string") patch.criterio_ia = args.criterio_ia.trim();
      if (args.clear_legacy_mensagem_prompt === true) patch.mensagem_prompt = "";

      if (Object.keys(patch).length === 0) {
        throw new Error("Debes enviar al menos un campo para actualizar.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("crm_stage")
        .update(patch)
        .eq("company_id", ctx.companyId)
        .eq("id", stageId)
        .select("id, pipeline_id, nome, ordem, tipo, modo_atendimento, bloqueada_para_ia, sla_horas, criterio_ia")
        .maybeSingle();

      if (error) throw new Error(`Error al actualizar etapa: ${error.message}`);
      if (!data) throw new Error("Etapa no encontrada en esta empresa.");
      return { ok: true, stage: data };
    },
  },
  {
    name: "tag_lead",
    title: "Agregar o quitar etiquetas a un lead",
    description:
      "Agrega y/o quita etiquetas en crm_card.tags de forma idempotente (sin duplicados) buscando por card_id o numero.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        card_id: { type: "string", description: "UUID de la tarjeta en crm_card." },
        numero: { type: "string", description: "Número del contacto (alternativa a card_id)." },
        add: { type: "array", items: { type: "string" }, description: "Etiquetas a agregar." },
        remove: { type: "array", items: { type: "string" }, description: "Etiquetas a quitar." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const cardId = args.card_id ? String(args.card_id).trim() : "";
      const numero = args.numero ? String(args.numero).trim() : "";
      if (!cardId && !numero) throw new Error("Debes enviar card_id o numero.");

      const toAdd = Array.isArray(args.add)
        ? args.add.map((t: any) => String(t || "").trim()).filter(Boolean)
        : [];
      const toRemove = new Set(
        Array.isArray(args.remove)
          ? args.remove.map((t: any) => String(t || "").trim().toLowerCase()).filter(Boolean)
          : [],
      );
      if (toAdd.length === 0 && toRemove.size === 0) {
        throw new Error("Debes enviar al menos una etiqueta en add o remove.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let q = (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, numero, nome, tags")
        .eq("company_id", ctx.companyId);
      q = cardId ? q.eq("id", cardId) : q.eq("numero", numero);
      const { data: card, error: fetchErr } = await q.limit(1).maybeSingle();

      if (fetchErr) throw new Error(`Error al buscar lead: ${fetchErr.message}`);
      if (!card) throw new Error("Lead no encontrado en esta empresa.");

      const current: string[] = Array.isArray(card.tags) ? card.tags.map((t: any) => String(t)) : [];
      const filtered = current.filter((t) => !toRemove.has(t.trim().toLowerCase()));
      const seen = new Set(filtered.map((t) => t.trim().toLowerCase()));
      for (const tag of toAdd) {
        const key = tag.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          filtered.push(tag);
        }
      }

      const { data: updated, error: updErr } = await (supabaseAdmin as any)
        .from("crm_cards")
        .update({ tags: filtered } as any)
        .eq("company_id", ctx.companyId)
        .eq("id", card.id)
        .select("id, numero, nome, tags")
        .single();

      if (updErr) throw new Error(`Error al actualizar etiquetas: ${updErr.message}`);
      return { ok: true, lead: updated };
    },
  },
  {
    name: "manage_optout",
    title: "Consultar o gestionar opt-out (baja)",
    description:
      "Verifica (check), registra (add) o elimina (remove) un número en public.campaign_optout para la empresa actual.",
    category: "crm",
    scope: "crm:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "Número en formato internacional (solo dígitos)." },
        action: { type: "string", enum: ["check", "add", "remove"], description: "Acción a ejecutar." },
        motivo: { type: "string", description: "Motivo opcional cuando action='add'." },
      },
      required: ["numero", "action"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const rawNumero = String(args.numero || "").trim();
      const numero = rawNumero.replace(/\D/g, "");
      const action = String(args.action || "").trim();
      if (!numero || numero.length < 8) throw new Error("numero inválido.");
      if (!["check", "add", "remove"].includes(action)) throw new Error("action debe ser check, add o remove.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const optCandidates = Array.from(new Set([rawNumero, numero].filter((v) => v.length >= 6)));

      if (action === "check") {
        const [{ data, error }, { data: blockedRow }] = await Promise.all([
          (supabaseAdmin as any)
            .from("campaign_optout")
            .select("id, numero, motivo, origem, created_at")
            .eq("company_id", ctx.companyId)
            .in("numero", optCandidates)
            .limit(1)
            .maybeSingle(),
          (supabaseAdmin as any)
            .from("campaign_blocklist")
            .select("id, numero")
            .eq("company_id", ctx.companyId)
            .in("numero", optCandidates)
            .limit(1)
            .maybeSingle(),
        ]);
        if (error) throw new Error(`Error al consultar opt-out: ${error.message}`);
        return {
          ok: true,
          numero,
          opted_out: Boolean(data?.id),
          blocked: Boolean(blockedRow?.id),
          record: data ?? null,
        };
      }

      if (action === "add") {
        const { data: existing } = await (supabaseAdmin as any)
          .from("campaign_optout")
          .select("id, numero, motivo, origem, created_at")
          .eq("company_id", ctx.companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle();

        let record = existing;
        let alreadyExisted = Boolean(existing?.id);
        if (!existing?.id) {
          const { data: inserted, error } = await (supabaseAdmin as any)
            .from("campaign_optout")
            .insert({
              company_id: ctx.companyId,
              numero,
              motivo: String(args.motivo || "Registrado vía MCP").trim().slice(0, 200),
              origem: "mcp_gateway",
            } as any)
            .select("id, numero, motivo, origem, created_at")
            .single();
          if (error) throw new Error(`Error al registrar opt-out: ${error.message}`);
          record = inserted;
        }

        // Cancelar envíos pendientes en campañas para este contacto (paridad con optout.server.ts)
        await (supabaseAdmin as any)
          .from("campaign_target")
          .update({
            status: "pulado",
            erro: "Opt-out registrado vía MCP",
          } as any)
          .eq("company_id", ctx.companyId)
          .in("contato_numero", optCandidates)
          .eq("status", "pendente");

        return { ok: true, numero, opted_out: true, already_existed: alreadyExisted, record };
      }

      const { error } = await (supabaseAdmin as any)
        .from("campaign_optout")
        .delete()
        .eq("company_id", ctx.companyId)
        .in("numero", optCandidates);
      if (error) throw new Error(`Error al quitar opt-out: ${error.message}`);
      return { ok: true, numero, opted_out: false };
    },
  },
];
