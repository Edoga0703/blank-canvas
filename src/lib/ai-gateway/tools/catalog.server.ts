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
        query = query.ilike("categoria", `%${args.categoria.trim()}%`);
      }
      if (typeof args.q === "string" && args.q.trim()) {
        const clean = args.q.trim().replace(/[,()*]/g, "");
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
        tipo: { type: "string", description: "producto | servico" },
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
      for (const key of ["preco", "duracao_min", "ordem"] as const) {
        if (args[key] !== undefined) fields[key] = args[key] === null ? null : Number(args[key]);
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
];
