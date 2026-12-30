import type { ToolDefinition } from "../registry.server";

const MAX_AGENTS_PER_COMPANY = 20;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SENSITIVE_KEY_RE =
  /(authorization|api[-_]?key|x-api-key|secret|token|password|passwd|bearer|private[-_]?key|credential)/i;

function redactSensitiveSecrets(value: unknown, depth = 0): any {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveSecrets(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== null && v !== undefined && v !== "") {
        out[k] = typeof v === "object" ? redactSensitiveSecrets(v, depth + 1) : "[REDACTED]";
      } else {
        out[k] = redactSensitiveSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export const agentTools: ToolDefinition[] = [
  {
    name: "list_agents",
    title: "Listar agentes IA",
    description: "Lista todos los agentes de IA configurados para la empresa, indicando si tienen borrador pendiente.",
    category: "agents",
    scope: "agents:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    handler: async (ctx) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("agent_config")
        .select(
          "id, nome, nome_agente, tipo, is_default, canais_ativos, ai_provider, ai_model, active_version, studio_mode, draft_config, updated_at",
        )
        .eq("company_id", ctx.companyId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });

      if (error) throw new Error(`Error al listar agentes: ${error.message}`);

      const agents = (data ?? []).map((row: any) => ({
        id: row.id,
        nome: row.nome,
        nome_agente: row.nome_agente,
        tipo: row.tipo,
        is_default: Boolean(row.is_default),
        canais_ativos: redactSensitiveSecrets(row.canais_ativos ?? {}),
        ai_provider: row.ai_provider,
        ai_model: row.ai_model,
        active_version: Number(row.active_version || 1),
        studio_mode: row.studio_mode ?? "simple",
        has_draft: Boolean(
          row.draft_config && typeof row.draft_config === "object" && Object.keys(row.draft_config).length > 0,
        ),
        updated_at: row.updated_at,
      }));

      return { ok: true, count: agents.length, agents };
    },
  },
  {
    name: "get_agent_config",
    title: "Obtener configuración de agente",
    description:
      "Devuelve la configuración publicada, el borrador (draft_config), la vista efectiva combinada, canales activos y últimas 5 versiones.",
    category: "agents",
    scope: "agents:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente en agent_config." },
      },
      required: ["agent_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      if (!agentId) throw new Error("agent_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { resolveEffectiveAgentRow } = await import("@/lib/agent-versions.server");

      const [{ data: row, error }, { data: versions }] = await Promise.all([
        (supabaseAdmin as any)
          .from("agent_config")
          .select("*")
          .eq("company_id", ctx.companyId)
          .eq("id", agentId)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("agent_config_versions")
          .select("id, version_number, label, created_at")
          .eq("company_id", ctx.companyId)
          .eq("agent_id", agentId)
          .order("version_number", { ascending: false })
          .limit(5),
      ]);

      if (error) throw new Error(`Error al consultar agente: ${error.message}`);
      if (!row) throw new Error("Agente no encontrado en esta empresa.");

      const safeCanais = redactSensitiveSecrets(row.canais_ativos ?? {});
      const effectiveRaw = resolveEffectiveAgentRow(row);
      const { draft_config, ...publishedRaw } = row;

      const published = { ...publishedRaw, canais_ativos: safeCanais };
      const effective =
        effectiveRaw && typeof effectiveRaw === "object"
          ? { ...effectiveRaw, canais_ativos: safeCanais }
          : effectiveRaw;

      return {
        ok: true,
        agent_id: row.id,
        published,
        draft_config: draft_config ? redactSensitiveSecrets(draft_config) : null,
        effective,
        canais_ativos: safeCanais,
        recent_versions: versions ?? [],
      };
    },
  },
  {
    name: "create_agent",
    title: "Crear agente IA",
    description:
      "Crea un nuevo agente de IA (nace apagado por defecto salvo enabled=true). Tope de 20 agentes por empresa.",
    category: "agents",
    scope: "agents:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nombre único del agente en la empresa." },
        tipo: {
          type: "string",
          description: "Tipo de agente (ej: qualificacao, followup, posvenda, soporte).",
        },
        descricao: { type: "string", description: "Descripción inicial del negocio u objetivo." },
        idioma: { type: "string", enum: ["es", "pt", "en"], description: "Idioma por defecto: es." },
        enabled: { type: "boolean", description: "Por defecto false (apagado hasta probarlo)." },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const nome = String(args.nome || "").trim();
      if (!nome) throw new Error("nome es obligatorio.");
      if (!ctx.userId) throw new Error("El token no tiene usuario propietario activo para crear agentes.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { count, error: countErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("id", { count: "exact", head: true })
        .eq("company_id", ctx.companyId);

      if (countErr) throw new Error(`Error al verificar límite de agentes: ${countErr.message}`);
      if (Number(count || 0) >= MAX_AGENTS_PER_COMPANY) {
        throw new Error(`Límite máximo alcanzado (${MAX_AGENTS_PER_COMPANY} agentes por empresa).`);
      }

      const idioma = ["es", "pt", "en"].includes(String(args.idioma || "").toLowerCase())
        ? String(args.idioma).toLowerCase()
        : "es";
      const tipo = String(args.tipo || "qualificacao").trim().toLowerCase() || "qualificacao";
      const descricao = typeof args.descricao === "string" ? args.descricao.trim() : "";
      const defaultStyle =
        idioma === "en"
          ? "Human, warm and helpful"
          : idioma === "pt"
            ? "Humano, cordial e prestativo"
            : "Humano, cordial y servicial";

      const canaisAtivos = {
        enabled: args.enabled === true,
        whatsapp: true,
        instagram: true,
        messenger: true,
        telegram: true,
      };

      const { data: created, error } = await (supabaseAdmin as any)
        .from("agent_config")
        .insert({
          company_id: ctx.companyId,
          user_id: ctx.userId,
          nome,
          nome_agente: nome,
          tipo,
          is_default: false,
          canais_ativos: canaisAtivos,
          sobre_empresa: descricao,
          descricao_negocio: descricao,
          papel_objetivo: "",
          estilo_comunicacao: defaultStyle,
          ai_provider: "drael",
          ai_model: "drael-v1",
          idioma,
          responder_em_partes: true,
          segundos_buffer: 5,
          temperatura: 0.5,
        })
        .select("id, nome, nome_agente, tipo, is_default, canais_ativos, ai_provider, ai_model, idioma, created_at")
        .single();

      if (error) {
        if (error.code === "23505") {
          throw new Error("Ya existe un agente con ese nombre en esta empresa.");
        }
        throw new Error(`Error al crear agente: ${error.message}`);
      }

      return {
        ok: true,
        agent: created
          ? { ...created, canais_ativos: redactSensitiveSecrets(created.canais_ativos ?? {}) }
          : created,
      };
    },
  },
  {
    name: "set_agent_status",
    title: "Encender/apagar agente y canales",
    description:
      "Actualiza enabled y/o canales (whatsapp, instagram, messenger, telegram) preservando siempre canais_ativos.integrations.",
    category: "agents",
    scope: "agents:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        enabled: { type: "boolean" },
        whatsapp: { type: "boolean" },
        instagram: { type: "boolean" },
        messenger: { type: "boolean" },
        telegram: { type: "boolean" },
      },
      required: ["agent_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      if (!agentId) throw new Error("agent_id es obligatorio.");

      const patch: Record<string, boolean> = {};
      for (const key of ["enabled", "whatsapp", "instagram", "messenger", "telegram"] as const) {
        if (typeof args[key] === "boolean") patch[key] = args[key];
      }
      if (Object.keys(patch).length === 0) {
        throw new Error("Debes enviar al menos un campo booleano (enabled, whatsapp, instagram, messenger, telegram).");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: existing, error: fetchErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("id, canais_ativos")
        .eq("company_id", ctx.companyId)
        .eq("id", agentId)
        .maybeSingle();

      if (fetchErr || !existing) throw new Error("Agente no encontrado en esta empresa.");

      const currentCanais =
        existing.canais_ativos && typeof existing.canais_ativos === "object" && !Array.isArray(existing.canais_ativos)
          ? existing.canais_ativos
          : {};

      // Shallow merge preserves canais_ativos.integrations and any custom keys.
      const nextCanais = {
        enabled: false,
        whatsapp: true,
        instagram: true,
        messenger: true,
        telegram: true,
        ...currentCanais,
        ...patch,
      };

      const { error: updErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .update({
          canais_ativos: nextCanais,
          updated_at: new Date().toISOString(),
        })
        .eq("company_id", ctx.companyId)
        .eq("id", agentId);

      if (updErr) throw new Error(`Error al actualizar canales: ${updErr.message}`);

      return { ok: true, agent_id: agentId, canais_ativos: redactSensitiveSecrets(nextCanais) };
    },
  },
  {
    name: "update_agent_draft",
    title: "Actualizar borrador de agente",
    description:
      "Actualiza exclusivamente draft_config filtrando los campos permitidos por DRAFT_ALLOWED_FIELDS. Nunca modifica producción directamente.",
    category: "agents",
    scope: "agents:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        patch: {
          type: "object",
          description: "Campos permitidos del agente a combinar dentro de draft_config.",
        },
      },
      required: ["agent_id", "patch"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      const rawPatch = args.patch;
      if (!agentId) throw new Error("agent_id es obligatorio.");
      if (!rawPatch || typeof rawPatch !== "object" || Array.isArray(rawPatch)) {
        throw new Error("patch debe ser un objeto JSON.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { DRAFT_ALLOWED_FIELDS, mergeAgentDraftOverlay } = await import("@/lib/agent-versions.server");

      const { data: liveRow, error: fetchErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("*")
        .eq("company_id", ctx.companyId)
        .eq("id", agentId)
        .maybeSingle();

      if (fetchErr || !liveRow) throw new Error("Agente no encontrado en esta empresa.");

      const acceptedFields: string[] = [];
      const ignoredFields: string[] = [];
      const sanitizedPatch: Record<string, any> = {};

      for (const [k, v] of Object.entries(rawPatch)) {
        if (DRAFT_ALLOWED_FIELDS.has(k) && v !== undefined) {
          sanitizedPatch[k] = v;
          acceptedFields.push(k);
        } else {
          ignoredFields.push(k);
        }
      }

      if (acceptedFields.length === 0) {
        throw new Error("Ningún campo de patch es válido para draft_config.");
      }

      if (typeof sanitizedPatch.ai_provider === "string" && sanitizedPatch.ai_provider.trim()) {
        const [{ getCompanyPlan }, { allowsProvider, PLAN_LABEL }] = await Promise.all([
          import("@/lib/plan-limits.server"),
          import("@/lib/plan-features"),
        ]);
        const plan = await getCompanyPlan(ctx.companyId, ctx.userId || undefined);
        const requestedProvider = sanitizedPatch.ai_provider.trim();
        if (!allowsProvider(plan.slug, requestedProvider)) {
          throw new Error(
            `El proveedor ${requestedProvider.toUpperCase()} no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`,
          );
        }
      }

      const nextDraft = mergeAgentDraftOverlay(liveRow, sanitizedPatch);
      const nowIso = new Date().toISOString();

      const { error: updErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .update({
          draft_config: redactSensitiveSecrets(nextDraft),
          draft_updated_at: nowIso,
          draft_updated_by: ctx.userId,
          updated_at: nowIso,
        })
        .eq("company_id", ctx.companyId)
        .eq("id", agentId);

      if (updErr) throw new Error(`Error al guardar borrador: ${updErr.message}`);

      return {
        ok: true,
        agent_id: agentId,
        accepted_fields: acceptedFields,
        ignored_fields: ignoredFields,
        draft_config: redactSensitiveSecrets(nextDraft),
      };
    },
  },
  {
    name: "test_agent_reply",
    title: "Probar respuesta del agente",
    description:
      "Encola una simulación en agent_async_jobs (worker PM2) sobre 'draft' o 'published' y espera hasta sync_wait_ms (máx 20000 ms). Límite adicional: 10 req/min.",
    category: "agents",
    scope: "agents:test",
    risk: "write",
    rateBucket: "ai_test",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        message: { type: "string", description: "Mensaje simulado del cliente." },
        target: {
          type: "string",
          enum: ["draft", "published"],
          description: "Por defecto 'draft' (aplica draft_config sobre live).",
        },
        history: {
          type: "array",
          description: "Historial previo opcional (máx 20 turnos).",
          items: {
            type: "object",
            properties: {
              role: { type: "string", enum: ["user", "assistant"] },
              content: { type: "string" },
            },
            required: ["role", "content"],
          },
        },
        sync_wait_ms: {
          type: "number",
          description: "Tiempo máximo de espera síncrona en ms (default 12000, máx 20000).",
        },
        simulated_phone: {
          type: "string",
          description: "Teléfono E.164 real a simular (ej. '+584121234567'). Se inyecta como {{phone}} en herramientas sin enviar mensajes reales.",
        },
        execute_tools: {
          type: "boolean",
          description: "Si true, ejecuta en vivo solo herramientas read_only (en paralelo hasta 3 por ronda) y devuelve la traza completa en xray.toolsExecuted. Por defecto false.",
        },
        load_card_context: {
          type: "boolean",
          description: "Si true junto con simulated_phone, carga etapa, client_memory y active_task del cliente en modo solo lectura (sin modificar la tarjeta).",
        },
      },
      required: ["agent_id", "message"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      const message = String(args.message || "").trim();
      if (!agentId || !message) throw new Error("agent_id y message son obligatorios.");

      const target = args.target === "published" ? "published" : "draft";
      const rawWait = Number(args.sync_wait_ms ?? 12000);
      const syncWaitMs = Number.isFinite(rawWait) ? Math.max(0, Math.min(20000, Math.floor(rawWait))) : 12000;
      const executeTools = Boolean(args.execute_tools);
      const loadCardContext = Boolean(args.load_card_context);

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { resolveEffectiveAgentRow } = await import("@/lib/agent-versions.server");
      const { buildSystemPrompt } = await import("@/lib/ai-prompt");
      const { planTurnContext } = await import("@/lib/ai-router.server");
      const { retrieveKnowledgeChunks } = await import("@/lib/knowledge-rag.server");
      const { listVerifiedToolsForAgent } = await import("@/lib/agent-tools.server");
      const { loadReadOnlySimulationContext, normalizeSimulatedPhone } = await import("@/lib/agent-tools-loop.server");
      const { getCompanyPlan } = await import("@/lib/plan-limits.server");
      const { allowsProvider, PLAN_LABEL } = await import("@/lib/plan-features");
      const { finalizeAgentAsyncJob } = await import("@/lib/agent-async-jobs.server");

      const startedAtMs = Date.now();
      const simulatedPhone = normalizeSimulatedPhone(typeof args.simulated_phone === "string" ? args.simulated_phone : null);
      const simCardCtx =
        loadCardContext && simulatedPhone
          ? await loadReadOnlySimulationContext(supabaseAdmin, ctx.companyId, simulatedPhone)
          : null;

      const [{ data: dbCfg }, { data: stagesRows }, { data: prodRows }, { data: fbRows }] = await Promise.all([
        (supabaseAdmin as any)
          .from("agent_config")
          .select("*")
          .eq("company_id", ctx.companyId)
          .eq("id", agentId)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("crm_stage")
          .select("nome, tipo, ordem")
          .eq("company_id", ctx.companyId)
          .order("ordem", { ascending: true }),
        (supabaseAdmin as any)
          .from("produto")
          .select("nome, preco, descricao, sku, tipo, duracao_min, agendavel, ordem")
          .eq("company_id", ctx.companyId)
          .eq("ativo", true)
          .order("ordem", { ascending: true })
          .limit(200),
        (supabaseAdmin as any)
          .from("agent_feedback")
          .select("rating, mensagem_texto, nota")
          .eq("company_id", ctx.companyId)
          .order("created_at", { ascending: false })
          .limit(8),
      ]);

      if (!dbCfg) throw new Error("Agente no encontrado en esta empresa.");

      const cfg = target === "draft" ? resolveEffectiveAgentRow(dbCfg) : dbCfg;
      const stages = (stagesRows ?? []).map((s: any) => ({ nome: s.nome, tipo: s.tipo }));
      const produtos = (prodRows ?? []).map((p: any) => ({
        nome: p.nome,
        preco: p.preco,
        descricao: p.descricao,
        sku: p.sku,
        tipo: p.tipo,
        duracao_min: p.duracao_min,
        agendavel: p.agendavel,
      }));
      const feedback = (fbRows ?? [])
        .map((f: any) => ({ rating: f.rating, texto: f.mensagem_texto || "", nota: f.nota }))
        .filter((f: any) => f.texto);

      const turnPlan = planTurnContext({
        text: message,
        activeTask: null,
        catalogCount: produtos.length,
      });

      const [ragChunks, verifiedTools, chunksCountRes] = await Promise.all([
        turnPlan.loadRag
          ? retrieveKnowledgeChunks(supabaseAdmin, {
              companyId: ctx.companyId,
              agentId,
              query: message,
              limit: 5,
            })
          : Promise.resolve([]),
        listVerifiedToolsForAgent(supabaseAdmin, ctx.companyId, agentId),
        (supabaseAdmin as any)
          .from("agent_knowledge_chunks")
          .select("id", { count: "exact", head: true })
          .eq("company_id", ctx.companyId)
          .eq("agent_id", agentId)
          .eq("active", true),
      ]);

      const hasIndexedRagChunks = Number((chunksCountRes as any)?.count || 0) > 0;
      const ragChunksUsed = (ragChunks || []).map((c: any) => ({ id: c.id, source_name: c.source_name }));
      const verifiedToolsAvailable = (verifiedTools || []).map((t: any) => t.name);

      const system = buildSystemPrompt(cfg ?? {}, {
        responderEmPartes: cfg?.responder_em_partes ?? true,
        stages,
        produtos,
        feedbackHints: feedback,
        ragChunks,
        hasIndexedRagChunks,
        receiptDetected: turnPlan.receiptDetected,
        estagioAtual: simCardCtx?.estagioAtual ?? undefined,
        resumoContato: simCardCtx?.resumoContato ?? undefined,
        clientMemory: simCardCtx?.clientMemory ?? undefined,
        activeTask: simCardCtx?.activeTask ?? undefined,
        canal: simCardCtx?.canal ?? undefined,
        verifiedTools: verifiedTools.map((t: any) => ({
          name: t.name,
          display_name: t.display_name,
          description: t.description,
          kind: t.kind,
          permission_level: t.permission_level,
          input_schema: t.input_schema,
        })),
      });

      if (!ctx.userId) {
        throw new Error("El token no tiene usuario propietario activo para probar agentes.");
      }

      const { assertCompanyCanUseAi } = await import("@/lib/billing/access.server");
      await assertCompanyCanUseAi(ctx.companyId);

      const plan = await getCompanyPlan(ctx.companyId, ctx.userId || undefined);
      const provider = String((cfg as any)?.ai_provider || "drael");
      const model = String((cfg as any)?.ai_model || (provider === "drael" ? "drael-v1" : "gemini-3.5-flash-lite"));

      if (!allowsProvider(plan.slug, provider)) {
        throw new Error(`El proveedor ${provider.toUpperCase()} no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`);
      }

      const history = Array.isArray(args.history)
        ? args.history
            .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
            .slice(-20)
            .map((m: any) => ({ role: m.role, content: m.content }))
        : [];

      const { data: jobRow, error: jobErr } = await (supabaseAdmin as any)
        .from("agent_async_jobs")
        .insert({
          company_id: ctx.companyId,
          user_id: ctx.userId,
          agent_id: agentId,
          kind: "agent_playground",
          priority: 1,
          status: "pending",
          input_json: {
            provider,
            model,
            temperature: 0.1,
            maxTokens: 8192,
            jsonMode: true,
            reasoningEffort: "low",
            messages: [
              { role: "system", content: system },
              ...history,
              { role: "user", content: message },
            ],
            meta: {
              startedAtMs,
              target,
              stages,
              inboundText: message,
              historyTail: history.slice(-6),
              systemPrompt: system,
              executeTools,
              simulatedPhone: simulatedPhone || null,
              simulatedCardId: simCardCtx?.cardId ?? null,
              simulatedName: simCardCtx?.nome ?? null,
              simulatedChannel: simCardCtx?.canal || "whatsapp",
              xrayBase: {
                route: turnPlan.route,
                provider,
                model,
                target,
                ragChunksUsed,
                verifiedToolsAvailable,
                receiptDetected: turnPlan.receiptDetected,
                simulatedPhone: simulatedPhone || null,
                simulationMode: Boolean(executeTools || simulatedPhone),
                loadedCardFound: Boolean(simCardCtx?.found),
              },
            },
          },
        })
        .select("id")
        .single();

      if (jobErr || !jobRow?.id) {
        if (jobErr) console.error("[ai-gateway] encolar simulacion:", jobErr.message);
        throw new Error("No se pudo encolar la simulación.");
      }

      const jobId = String(jobRow.id);
      const deadline = Date.now() + syncWaitMs;

      while (Date.now() <= deadline) {
        const { data: pollRow } = await (supabaseAdmin as any)
          .from("agent_async_jobs")
          .select("status, result_json, error_message")
          .eq("id", jobId)
          .eq("company_id", ctx.companyId)
          .maybeSingle();

        if (pollRow?.status === "failed") {
          return {
            ok: false,
            status: "failed",
            job_id: jobId,
            error: pollRow.error_message || "La simulación falló en el worker.",
          };
        }

        if (pollRow?.status === "completed") {
          let result = pollRow.result_json;
          if (!result) {
            const fin = await finalizeAgentAsyncJob(jobId);
            result = fin.result;
          }
          if (result) {
            return {
              ok: true,
              status: "completed",
              job_id: jobId,
              target,
              reply: result.reply,
              parts: result.parts,
              stage: result.stage,
              sugestao: result.sugestao,
              xray: result.xray,
            };
          }
        }

        if (Date.now() + 1000 > deadline) break;
        await sleep(1000);
      }

      return {
        ok: true,
        status: "processing",
        job_id: jobId,
        target,
        message: "La simulación sigue ejecutándose. Consulta get_agent_test_result con este job_id.",
      };
    },
  },
  {
    name: "get_agent_test_result",
    title: "Consultar resultado de prueba",
    description: "Consulta el estado o resultado final de un job_id devuelto por test_agent_reply.",
    category: "agents",
    scope: "agents:test",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "string", description: "UUID del job en agent_async_jobs." },
      },
      required: ["job_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const jobId = String(args.job_id || "").trim();
      if (!jobId) throw new Error("job_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { finalizeAgentAsyncJob } = await import("@/lib/agent-async-jobs.server");

      const { data: row, error } = await (supabaseAdmin as any)
        .from("agent_async_jobs")
        .select("id, agent_id, status, result_json, error_message, created_at, completed_at")
        .eq("id", jobId)
        .eq("company_id", ctx.companyId)
        .maybeSingle();

      if (error) throw new Error(`Error al consultar job: ${error.message}`);
      if (!row) throw new Error("Job no encontrado para esta empresa.");

      if (row.status === "failed") {
        return {
          ok: false,
          status: "failed",
          job_id: row.id,
          error: row.error_message || "No se pudo completar la simulación.",
        };
      }

      if (row.status === "completed") {
        let result = row.result_json;
        if (!result) {
          const fin = await finalizeAgentAsyncJob(row.id);
          result = fin.result;
        }
        return {
          ok: true,
          status: "completed",
          job_id: row.id,
          reply: result?.reply ?? null,
          parts: result?.parts ?? [],
          stage: result?.stage ?? null,
          sugestao: result?.sugestao ?? null,
          xray: result?.xray ?? null,
          completed_at: row.completed_at,
        };
      }

      return {
        ok: true,
        status: row.status,
        job_id: row.id,
        created_at: row.created_at,
      };
    },
  },
  {
    name: "publish_agent_draft",
    title: "Publicar borrador a producción",
    description:
      "Aplica draft_config a producción, guarda snapshot inmutable en agent_config_versions, incrementa active_version y limpia draft_config.",
    category: "agents",
    scope: "agents:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        note: { type: "string", description: "Nota opcional para la versión publicada." },
      },
      required: ["agent_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      if (!agentId) throw new Error("agent_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { DRAFT_ALLOWED_FIELDS, recordAgentConfigVersion } = await import("@/lib/agent-versions.server");

      const { data: liveRow, error: fetchErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("*")
        .eq("company_id", ctx.companyId)
        .eq("id", agentId)
        .maybeSingle();

      if (fetchErr || !liveRow) throw new Error("Agente no encontrado en esta empresa.");

      const draft = liveRow.draft_config;
      if (!draft || typeof draft !== "object" || Object.keys(draft).length === 0) {
        return { ok: true, already_published: true, agent_id: agentId, active_version: liveRow.active_version };
      }

      const publishPatch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        draft_config: null,
        draft_updated_at: null,
        draft_updated_by: null,
      };
      const publishedFields: string[] = [];
      for (const [k, v] of Object.entries(draft)) {
        if (DRAFT_ALLOWED_FIELDS.has(k) && v !== undefined) {
          publishPatch[k] = v;
          publishedFields.push(k);
        }
      }

      const effectiveProvider = String(publishPatch.ai_provider ?? liveRow.ai_provider ?? "drael").trim();
      if (effectiveProvider) {
        const [{ getCompanyPlan }, { allowsProvider, PLAN_LABEL }] = await Promise.all([
          import("@/lib/plan-limits.server"),
          import("@/lib/plan-features"),
        ]);
        const plan = await getCompanyPlan(ctx.companyId, ctx.userId || undefined);
        if (!allowsProvider(plan.slug, effectiveProvider)) {
          throw new Error(
            `El proveedor ${effectiveProvider.toUpperCase()} no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`,
          );
        }
      }

      const { error: updErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .update(publishPatch)
        .eq("company_id", ctx.companyId)
        .eq("id", agentId);

      if (updErr) throw new Error(`Error al publicar borrador: ${updErr.message}`);

      const label =
        typeof args.note === "string" && args.note.trim()
          ? args.note.trim().slice(0, 140)
          : "Publicado desde MCP";

      const newVersion = await recordAgentConfigVersion(supabaseAdmin, {
        companyId: ctx.companyId,
        agentId,
        userId: ctx.userId || liveRow.user_id,
        label,
      });

      return {
        ok: true,
        agent_id: agentId,
        version_number: newVersion,
        published_fields: publishedFields,
        note: label,
      };
    },
  },
  {
    name: "rollback_agent_version",
    title: "Revertir versión del agente",
    description:
      "Restaura una versión previa desde agent_config_versions (por version_id o version_number) y crea un nuevo snapshot de rollback.",
    category: "agents",
    scope: "agents:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        version_id: { type: "string", description: "UUID en agent_config_versions." },
        version_number: { type: "number", description: "Número de versión alternativo a version_id." },
      },
      required: ["agent_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      const versionId = args.version_id ? String(args.version_id).trim() : "";
      const versionNumber = args.version_number !== undefined ? Number(args.version_number) : NaN;

      if (!agentId) throw new Error("agent_id es obligatorio.");
      if (!versionId && !Number.isFinite(versionNumber)) {
        throw new Error("Debes enviar version_id o version_number.");
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { EDITABLE_RESTORE_FIELDS, recordAgentConfigVersion } = await import("@/lib/agent-versions.server");

      let verQuery = (supabaseAdmin as any)
        .from("agent_config_versions")
        .select("*")
        .eq("company_id", ctx.companyId)
        .eq("agent_id", agentId);

      verQuery = versionId ? verQuery.eq("id", versionId) : verQuery.eq("version_number", versionNumber);
      const { data: ver, error: verErr } = await verQuery.maybeSingle();

      if (verErr || !ver) throw new Error("Versión no encontrada para este agente.");

      const snap = (ver.snapshot && typeof ver.snapshot === "object" ? ver.snapshot : {}) as Record<string, any>;
      const restorePatch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        draft_config: null,
        draft_updated_at: null,
        draft_updated_by: null,
      };
      for (const field of EDITABLE_RESTORE_FIELDS) {
        if (snap[field] !== undefined) restorePatch[field] = snap[field];
      }

      if (typeof restorePatch.ai_provider === "string" && restorePatch.ai_provider.trim()) {
        const [{ getCompanyPlan }, { allowsProvider, PLAN_LABEL }] = await Promise.all([
          import("@/lib/plan-limits.server"),
          import("@/lib/plan-features"),
        ]);
        const plan = await getCompanyPlan(ctx.companyId, ctx.userId || undefined);
        const restoredProvider = restorePatch.ai_provider.trim();
        if (!allowsProvider(plan.slug, restoredProvider)) {
          throw new Error(
            `El proveedor ${restoredProvider.toUpperCase()} de la versión objetivo no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`,
          );
        }
      }

      const { error: updErr } = await (supabaseAdmin as any)
        .from("agent_config")
        .update(restorePatch)
        .eq("company_id", ctx.companyId)
        .eq("id", agentId);

      if (updErr) throw new Error(`Error al restaurar versión: ${updErr.message}`);

      const newVersion = await recordAgentConfigVersion(supabaseAdmin, {
        companyId: ctx.companyId,
        agentId,
        userId: ctx.userId || ver.created_by,
        label: `Rollback a v${ver.version_number} (MCP)`,
      });

      return {
        ok: true,
        agent_id: agentId,
        restored_from_version: ver.version_number,
        new_version_number: newVersion,
      };
    },
  },
  {
    name: "get_agent_analytics",
    title: "Analíticas del agente",
    description:
      "Resumen de traces recientes (latencia, rutas, chunks RAG más usados, handoffs, errores) y sugerencias pendientes en audit_log.",
    category: "agents",
    scope: "agents:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID opcional del agente." },
        days: { type: "number", description: "Ventana de días (1 a 90, default 14)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = args.agent_id ? String(args.agent_id).trim() : null;
      const rawDays = Number(args.days ?? 14);
      const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.floor(rawDays))) : 14;
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let tracesQuery = (supabaseAdmin as any)
        .from("ai_turn_traces")
        .select("id, agent_id, route, chunks_used, latency_ms, handoff, error, created_at")
        .eq("company_id", ctx.companyId)
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(500);

      let feedbackQuery = (supabaseAdmin as any)
        .from("agent_feedback")
        .select("rating, created_at")
        .eq("company_id", ctx.companyId)
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(500);

      if (agentId) {
        tracesQuery = tracesQuery.eq("agent_id", agentId);
        feedbackQuery = feedbackQuery.eq("agent_id", agentId);
      }

      const [{ data: traces, error: traceErr }, { data: feedbackRows }, { data: suggRows }] = await Promise.all([
        tracesQuery,
        feedbackQuery,
        (supabaseAdmin as any)
          .from("audit_log")
          .select("id, detalhes, created_at")
          .eq("company_id", ctx.companyId)
          .eq("acao", "ai_prompt_suggestion")
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      if (traceErr) throw new Error(`Error al cargar analíticas: ${traceErr.message}`);

      const rows = traces ?? [];
      let latencySum = 0;
      let latencyCount = 0;
      let handoffs = 0;
      let errors = 0;
      const routeBreakdown: Record<string, number> = {};
      const sourceCounts = new Map<string, number>();

      for (const tr of rows) {
        if (typeof tr.latency_ms === "number" && tr.latency_ms >= 0) {
          latencySum += tr.latency_ms;
          latencyCount += 1;
        }
        if (tr.handoff) handoffs += 1;
        if (tr.error) errors += 1;
        const routeKey = String(tr.route || "general");
        routeBreakdown[routeKey] = (routeBreakdown[routeKey] || 0) + 1;

        if (Array.isArray(tr.chunks_used)) {
          for (const ch of tr.chunks_used) {
            const name = String(ch?.source_name || "").trim();
            if (name) sourceCounts.set(name, (sourceCounts.get(name) || 0) + 1);
          }
        }
      }

      const pendingSuggestions = (suggRows ?? [])
        .filter((s: any) => !s?.detalhes?.status || s.detalhes.status === "pending")
        .map((s: any) => ({
          id: s.id,
          intent: s.detalhes?.intent ?? null,
          duda: s.detalhes?.duda ?? null,
          regra_sugerida: s.detalhes?.regra_sugerida ?? null,
          created_at: s.created_at,
        }));

      const feedback = feedbackRows ?? [];
      const positiveFeedback = feedback.filter((f: any) => String(f.rating || "").toLowerCase() === "up" || f.rating === 1).length;

      return {
        ok: true,
        days,
        agent_id: agentId,
        total_turns: rows.length,
        avg_latency_ms: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
        handoff_count: handoffs,
        error_count: errors,
        route_breakdown: routeBreakdown,
        top_rag_sources: Array.from(sourceCounts.entries())
          .map(([source_name, count]) => ({ source_name, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        feedback_total: feedback.length,
        feedback_positive: positiveFeedback,
        pending_suggestions_count: pendingSuggestions.length,
        pending_suggestions: pendingSuggestions.slice(0, 15),
      };
    },
  },
  {
    name: "list_agent_traces_and_feedback",
    title: "Listar trazas, feedback y aprobaciones del agente",
    description:
      "Consulta trazas recientes de ai_turn_traces, feedback en agent_feedback y solicitudes de aprobación HITL en agent_approval_requests.",
    category: "agents",
    scope: "agents:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID opcional del agente." },
        days: { type: "number", description: "Ventana de días (default 7, máx 30)." },
        errors_or_handoffs_only: { type: "boolean", description: "Si true, filtra trazas con handoff o error." },
        limit: { type: "number", description: "Máximo 60 (default 30)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = args.agent_id ? String(args.agent_id).trim() : null;
      const days = Math.max(1, Math.min(30, Math.floor(Number(args.days ?? 7) || 7)));
      const limit = Math.max(1, Math.min(60, Math.floor(Number(args.limit ?? 30) || 30)));
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let tracesQ = (supabaseAdmin as any)
        .from("ai_turn_traces")
        .select(
          "id, agent_id, numero, channel, provider, model, route, chunks_used, tools_used, latency_ms, prompt_chars, handoff, error, created_at",
        )
        .eq("company_id", ctx.companyId)
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (agentId) tracesQ = tracesQ.eq("agent_id", agentId);
      if (args.errors_or_handoffs_only === true) {
        tracesQ = tracesQ.or("handoff.eq.true,error.not.is.null");
      }

      let fbQ = (supabaseAdmin as any)
        .from("agent_feedback")
        .select("id, agent_id, numero, rating, nota, mensagem_texto, created_at")
        .eq("company_id", ctx.companyId)
        .order("created_at", { ascending: false })
        .limit(30);
      if (agentId) fbQ = fbQ.eq("agent_id", agentId);

      let approvalsQ = (supabaseAdmin as any)
        .from("agent_approval_requests")
        .select("id, agent_id, short_code, kind, lead_numero, lead_nome, summary, status, created_at")
        .eq("company_id", ctx.companyId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (agentId) approvalsQ = approvalsQ.eq("agent_id", agentId);

      const [{ data: traces, error: tErr }, { data: feedback }, { data: approvals }] = await Promise.all([
        tracesQ,
        fbQ,
        approvalsQ,
      ]);

      if (tErr) throw new Error(`Error al consultar trazas: ${tErr.message}`);

      return {
        ok: true,
        days,
        agent_id: agentId,
        traces: traces ?? [],
        feedback: feedback ?? [],
        approvals: approvals ?? [],
      };
    },
  },
];
