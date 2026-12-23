import type { ToolDefinition } from "../registry.server";

export const knowledgeTools: ToolDefinition[] = [
  {
    name: "list_agent_knowledge",
    title: "Listar conocimiento RAG",
    description: "Lista fragmentos (chunks) activos de agent_knowledge_chunks para un agente, con filtro opcional por fuente o texto.",
    category: "knowledge",
    scope: "agents:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        agent_id: { type: "string", description: "UUID del agente." },
        source_name: { type: "string", description: "Filtrar por nombre de documento/fuente." },
        q: { type: "string", description: "Texto de búsqueda parcial sobre el contenido." },
        include_inactive: { type: "boolean", description: "Incluir chunks desactivados (default false)." },
        limit: { type: "number", description: "Máximo 100 (default 50)." },
        offset: { type: "number", description: "Desplazamiento para paginación (default 0)." },
      },
      required: ["agent_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      if (!agentId) throw new Error("agent_id es obligatorio.");

      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 50) || 50)));
      const offset = Math.max(0, Math.floor(Number(args.offset ?? 0) || 0));

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let query = (supabaseAdmin as any)
        .from("agent_knowledge_chunks")
        .select("id, agent_id, source_name, source_path, chunk_index, content, active, valid_until, created_at")
        .eq("company_id", ctx.companyId)
        .eq("agent_id", agentId);

      if (!args.include_inactive) query = query.eq("active", true);
      if (typeof args.source_name === "string" && args.source_name.trim()) {
        query = query.ilike("source_name", `%${args.source_name.trim().replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
      }
      if (typeof args.q === "string" && args.q.trim()) {
        query = query.ilike("content", `%${args.q.trim().replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
      }

      const { data, error } = await query
        .order("source_name", { ascending: true })
        .order("chunk_index", { ascending: true })
        .range(offset, offset + limit - 1);

      if (error) throw new Error(`Error al listar conocimiento: ${error.message}`);

      return { ok: true, count: (data ?? []).length, offset, limit, chunks: data ?? [] };
    },
  },
  {
    name: "upsert_agent_knowledge_chunk",
    title: "Crear/actualizar chunk RAG",
    description:
      "Crea o actualiza un fragmento de conocimiento en agent_knowledge_chunks. content_tsv se autogenera en PostgreSQL.",
    category: "knowledge",
    scope: "agents:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opcional para actualizar un chunk existente." },
        agent_id: { type: "string", description: "UUID del agente." },
        source_name: { type: "string", description: "Nombre legible del documento o guía." },
        source_path: { type: "string", description: "Ruta o identificador lógico de la fuente." },
        chunk_index: { type: "number", description: "Índice del fragmento (default 0)." },
        content: { type: "string", description: "Contenido textual del fragmento." },
        active: { type: "boolean", description: "Default true." },
        valid_until: { type: ["string", "null"], description: "Fecha ISO de expiración opcional." },
      },
      required: ["agent_id", "content"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const agentId = String(args.agent_id || "").trim();
      const content = String(args.content || "").trim();
      if (!agentId || !content) throw new Error("agent_id y content son obligatorios.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // Verifica que el agente pertenezca a la empresa
      const { data: ag } = await (supabaseAdmin as any)
        .from("agent_config")
        .select("id")
        .eq("company_id", ctx.companyId)
        .eq("id", agentId)
        .maybeSingle();
      if (!ag) throw new Error("Agente no encontrado en esta empresa.");

      const chunkId = args.id ? String(args.id).trim() : null;
      const payload: Record<string, any> = {
        company_id: ctx.companyId,
        agent_id: agentId,
        content,
        active: args.active !== undefined ? Boolean(args.active) : true,
        chunk_index: Number.isFinite(Number(args.chunk_index)) ? Math.max(0, Math.floor(Number(args.chunk_index))) : 0,
      };
      if (typeof args.source_name === "string" && args.source_name.trim()) {
        payload.source_name = args.source_name.trim();
      } else if (!chunkId) {
        payload.source_name = "MCP Knowledge";
      }
      if (typeof args.source_path === "string" && args.source_path.trim()) {
        payload.source_path = args.source_path.trim();
      } else if (!chunkId) {
        payload.source_path = `mcp://${agentId}/${Date.now()}`;
      }
      if (args.valid_until !== undefined) {
        payload.valid_until = args.valid_until || null;
      }

      if (chunkId) {
        const { data: updated, error } = await (supabaseAdmin as any)
          .from("agent_knowledge_chunks")
          .update(payload)
          .eq("id", chunkId)
          .eq("company_id", ctx.companyId)
          .select("id, agent_id, source_name, source_path, chunk_index, content, active, valid_until, created_at")
          .maybeSingle();

        if (error) throw new Error(`Error al actualizar chunk: ${error.message}`);
        if (!updated) throw new Error("Chunk no encontrado en esta empresa.");
        return { ok: true, created: false, chunk: updated };
      }

      const { data: inserted, error } = await (supabaseAdmin as any)
        .from("agent_knowledge_chunks")
        .insert(payload)
        .select("id, agent_id, source_name, source_path, chunk_index, content, active, valid_until, created_at")
        .single();

      if (error) throw new Error(`Error al crear chunk: ${error.message}`);
      return { ok: true, created: true, chunk: inserted };
    },
  },
  {
    name: "delete_agent_knowledge_chunk",
    title: "Eliminar/desactivar chunk RAG",
    description: "Desactiva (active=false, default) o elimina físicamente (hard_delete=true) un fragmento verificando company_id.",
    category: "knowledge",
    scope: "agents:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del chunk." },
        hard_delete: { type: "boolean", description: "Si true, borra la fila; si false, marca active=false." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = String(args.id || "").trim();
      if (!id) throw new Error("id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      if (args.hard_delete === true) {
        const { data: deleted, error } = await (supabaseAdmin as any)
          .from("agent_knowledge_chunks")
          .delete()
          .eq("id", id)
          .eq("company_id", ctx.companyId)
          .select("id")
          .maybeSingle();

        if (error) throw new Error(`Error al eliminar chunk: ${error.message}`);
        if (!deleted) throw new Error("Chunk no encontrado en esta empresa.");
        return { ok: true, id, deleted: true };
      }

      const { data: updated, error } = await (supabaseAdmin as any)
        .from("agent_knowledge_chunks")
        .update({ active: false })
        .eq("id", id)
        .eq("company_id", ctx.companyId)
        .select("id, active")
        .maybeSingle();

      if (error) throw new Error(`Error al desactivar chunk: ${error.message}`);
      if (!updated) throw new Error("Chunk no encontrado en esta empresa.");
      return { ok: true, id, deleted: false, active: false };
    },
  },
];
