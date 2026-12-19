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
    description: "Devuelve la ficha completa de un lead por id o numero.",
    category: "crm",
    scope: "crm:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del lead." },
        numero: { type: "string", description: "Número del lead." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = args.id ? String(args.id).trim() : "";
      const numero = args.numero ? String(args.numero).trim() : "";
      if (!id && !numero) throw new Error("Debes enviar id o numero.");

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
];
