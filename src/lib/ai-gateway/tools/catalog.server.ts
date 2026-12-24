import type { ToolDefinition } from "../registry.server";

export const catalogTools: ToolDefinition[] = [
  {
    name: "list_products",
    title: "Listar catálogo",
    description: "Lista productos y servicios de la empresa (máximo 200).",
    category: "catalog",
    scope: "catalog:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        active_only: { type: "boolean", description: "Si true, devuelve solo activos." },
        categoria: { type: "string", description: "Filtro opcional por categoría." },
        q: { type: "string", description: "Búsqueda opcional por nombre o SKU." },
        limit: { type: "number", description: "Máximo 200 (default 100)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(200, Math.floor(Number(args.limit ?? 100) || 100)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let query = (supabaseAdmin as any)
        .from("produto")
        .select("id, nome, preco, descricao, ativo, sku, categoria, tipo, duracao_min, agendavel, ordem, foto_url")
        .eq("company_id", ctx.companyId);

      if (args.active_only === true) query = query.eq("ativo", true);
      if (typeof args.categoria === "string" && args.categoria.trim()) {
        query = query.ilike("categoria", `%${args.categoria.trim().replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
      }
      if (typeof args.q === "string" && args.q.trim()) {
        const clean = args.q.trim().replace(/[,()*]/g, "").replace(/[\\%_]/g, (m: string) => `\\${m}`);
        if (clean) query = query.or(`nome.ilike.%${clean}%,sku.ilike.%${clean}%`);
      }

      const { data, error } = await query.order("ordem", { ascending: true }).order("nome", { ascending: true }).limit(limit);
      if (error) throw new Error(`Error al listar catálogo: ${error.message}`);

      return { ok: true, count: (data ?? []).length, products: data ?? [] };
    },
  },
  {
    name: "upsert_product",
    title: "Crear/actualizar producto",
    description: "Crea un producto/servicio (sin id) o actualiza uno existente (con id) dentro de la empresa.",
    category: "catalog",
    scope: "catalog:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opcional para actualizar." },
        nome: { type: "string" },
        preco: { type: "number" },
        descricao: { type: "string" },
        ativo: { type: "boolean" },
        sku: { type: "string" },
        categoria: { type: "string" },
        tipo: { type: "string", description: "produto | servico" },
        duracao_min: { type: "number" },
        agendavel: { type: "boolean" },
        ordem: { type: "number" },
        foto_url: { type: "string" },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = args.id ? String(args.id).trim() : null;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const fields: Record<string, any> = { updated_at: new Date().toISOString() };
      for (const key of ["nome", "descricao", "sku", "categoria", "tipo", "foto_url"] as const) {
        if (args[key] !== undefined) fields[key] = args[key] === null ? null : String(args[key]).trim();
      }
      if (fields.tipo !== undefined && fields.tipo !== null) {
        const rawTipo = String(fields.tipo).toLowerCase();
        fields.tipo = rawTipo === "servico" || rawTipo === "servicio" || rawTipo === "service" ? "servico" : "produto";
      }
      for (const key of ["preco", "duracao_min", "ordem"] as const) {
        if (args[key] !== undefined) fields[key] = args[key] === null ? null : Number(args[key]);
      }
      if (fields.preco !== undefined && fields.preco !== null) {
        fields.preco = Math.max(0, Number(fields.preco) || 0);
      }
      if (fields.duracao_min !== undefined && fields.duracao_min !== null) {
        fields.duracao_min = Math.max(5, Math.round(Number(fields.duracao_min) || 30));
      }
      if (fields.foto_url !== undefined) {
        if (fields.foto_url) {
          if (fields.foto_url.length > 2048) {
            throw new Error("foto_url excede el límite de 2048 caracteres.");
          }
          let parsedFotoUrl: URL;
          try {
            parsedFotoUrl = new URL(fields.foto_url);
          } catch {
            throw new Error("foto_url debe ser una URL válida.");
          }
          if (parsedFotoUrl.protocol !== "https:") {
            throw new Error("foto_url debe usar protocolo https://.");
          }
          fields.foto_url = parsedFotoUrl.toString();
          fields.fotos = [fields.foto_url];
        } else {
          fields.foto_url = null;
          fields.fotos = [];
        }
      }
      for (const key of ["ativo", "agendavel"] as const) {
        if (typeof args[key] === "boolean") fields[key] = args[key];
      }

      if (id) {
        const { data, error } = await (supabaseAdmin as any)
          .from("produto")
          .update(fields)
          .eq("id", id)
          .eq("company_id", ctx.companyId)
          .select("id, nome, preco, descricao, ativo, sku, categoria, tipo, duracao_min, agendavel, ordem, foto_url")
          .maybeSingle();

        if (error) throw new Error(`Error al actualizar producto: ${error.message}`);
        if (!data) throw new Error("Producto no encontrado en esta empresa.");
        return { ok: true, created: false, product: data };
      }

      if (!fields.nome) throw new Error("nome es obligatorio al crear un producto.");
      const { data, error } = await (supabaseAdmin as any)
        .from("produto")
        .insert({
          company_id: ctx.companyId,
          ativo: true,
          ...fields,
        })
        .select("id, nome, preco, descricao, ativo, sku, categoria, tipo, duracao_min, agendavel, ordem, foto_url")
        .single();

      if (error) throw new Error(`Error al crear producto: ${error.message}`);
      return { ok: true, created: true, product: data };
    },
  },
  {
    name: "toggle_product_active",
    title: "Activar/desactivar producto",
    description: "Actualiza el campo ativo de un producto/servicio en public.produto.",
    category: "catalog",
    scope: "catalog:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del producto." },
        ativo: { type: "boolean" },
      },
      required: ["id", "ativo"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = String(args.id || "").trim();
      if (!id || typeof args.ativo !== "boolean") throw new Error("id y ativo (boolean) son obligatorios.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("produto")
        .update({ ativo: args.ativo, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", ctx.companyId)
        .select("id, nome, ativo")
        .maybeSingle();

      if (error) throw new Error(`Error al actualizar estado del producto: ${error.message}`);
      if (!data) throw new Error("Producto no encontrado en esta empresa.");
      return { ok: true, product: data };
    },
  },
  {
    name: "list_services",
    title: "Listar servicios",
    description: "Lista los servicios configurados en public.produto (tipo = 'servico') para la empresa.",
    category: "catalog",
    scope: "catalog:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        active_only: { type: "boolean", description: "Por defecto true (solo servicios activos). Pasar false para incluir inactivos." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let q = (supabaseAdmin as any)
        .from("produto")
        .select("id, nome, duracao_min, preco, cor, ativo, updated_at")
        .eq("company_id", ctx.companyId)
        .eq("tipo", "servico")
        .order("nome", { ascending: true })
        .order("id", { ascending: true })
        .limit(200);
      if (args.active_only !== false) q = q.eq("ativo", true);

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar servicios: ${error.message}`);
      const services = (data ?? []).map((r: any) => ({
        id: r.id,
        nome: r.nome,
        duracao_min: r.duracao_min ?? 30,
        valor_cents: Math.round((Number(r.preco) || 0) * 100),
        cor: r.cor ?? null,
        ativo: Boolean(r.ativo),
        updated_at: r.updated_at,
      }));
      return { ok: true, count: services.length, services };
    },
  },
  {
    name: "upsert_service",
    title: "Crear o actualizar servicio",
    description: "Crea (sin id) o actualiza (con id) un servicio en public.produto (tipo = 'servico') restringido a la empresa.",
    category: "catalog",
    scope: "catalog:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opcional para actualizar." },
        nome: { type: "string" },
        duracao_min: { type: "number" },
        valor_cents: { type: "number" },
        cor: { type: "string" },
        ativo: { type: "boolean" },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = args.id ? String(args.id).trim() : null;
      const nome = String(args.nome || "").trim();
      if (!nome) throw new Error("nome es obligatorio.");

      const payload: Record<string, any> = {
        nome,
        updated_at: new Date().toISOString(),
      };
      if (args.duracao_min !== undefined) payload.duracao_min = Math.max(5, Math.round(Number(args.duracao_min) || 30));
      if (args.valor_cents !== undefined) payload.preco = Math.max(0, Math.round(Number(args.valor_cents) || 0)) / 100;
      if (args.cor !== undefined) payload.cor = args.cor ? String(args.cor).trim() : null;
      if (typeof args.ativo === "boolean") payload.ativo = args.ativo;

      const mapRow = (r: any) => ({
        id: r.id,
        nome: r.nome,
        duracao_min: r.duracao_min ?? 30,
        valor_cents: Math.round((Number(r.preco) || 0) * 100),
        cor: r.cor ?? null,
        ativo: Boolean(r.ativo),
        updated_at: r.updated_at,
      });

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      if (id) {
        const { data, error } = await (supabaseAdmin as any)
          .from("produto")
          .update(payload)
          .eq("id", id)
          .eq("company_id", ctx.companyId)
          .eq("tipo", "servico")
          .select("id, nome, duracao_min, preco, cor, ativo, updated_at")
          .maybeSingle();
        if (error) throw new Error(`Error al actualizar servicio: ${error.message}`);
        if (!data) throw new Error("Servicio no encontrado en esta empresa.");
        return { ok: true, created: false, service: mapRow(data) };
      }

      const { data, error } = await (supabaseAdmin as any)
        .from("produto")
        .insert({
          company_id: ctx.companyId,
          ativo: true,
          tipo: "servico",
          agendavel: true,
          ...payload,
        })
        .select("id, nome, duracao_min, preco, cor, ativo, updated_at")
        .single();
      if (error) throw new Error(`Error al crear servicio: ${error.message}`);
      return { ok: true, created: true, service: mapRow(data) };
    },
  },
];
