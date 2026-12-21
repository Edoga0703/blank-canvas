import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export type CatalogoTipo = "produto" | "servico";

export type Produto = {
  id: string;
  company_id: string;
  nome: string;
  preco: number;
  descricao: string | null;
  foto_url: string | null;
  fotos?: string[] | null;
  sku: string | null;
  categoria: string | null;
  ativo: boolean;
  ordem: number;
  created_at: string;
  tipo: CatalogoTipo;
  duracao_min: number | null;
  agendavel: boolean;
  cor: string | null;
};

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}

export const listProdutos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const rows = await fetchPagedRows<Produto>(
      () =>
        supabase
          .from("produto")
          .select("*")
          .eq("company_id", companyId)
          .order("ativo", { ascending: false })
          .order("categoria", { ascending: true, nullsFirst: false })
          .order("ordem", { ascending: true })
          .order("nome", { ascending: true })
          .order("id", { ascending: true }),
      { maxRows: 50_000, pageSize: 1000 },
    );
    return rows;
  });

export const saveProduto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string | null;
    nome: string;
    preco: number;
    descricao?: string | null;
    foto_url?: string | null;
    fotos?: string[] | null;
    sku?: string | null;
    categoria?: string | null;
    ativo?: boolean;
    tipo?: CatalogoTipo;
    duracao_min?: number | null;
    agendavel?: boolean;
    cor?: string | null;
  }) => d)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const tipo: CatalogoTipo = data.tipo === "servico" ? "servico" : "produto";
    const fotosClean = Array.isArray(data.fotos)
      ? data.fotos.map((u) => String(u || "").trim()).filter(Boolean)
      : (data.foto_url ? [data.foto_url.trim()] : []);
    const fotoPrincipal = fotosClean[0] || data.foto_url?.trim() || null;

    const payload: any = {
      company_id: companyId,
      nome: data.nome.trim(),
      preco: Math.max(0, Number(data.preco) || 0),
      descricao: data.descricao?.trim() || null,
      foto_url: fotoPrincipal,
      fotos: fotosClean,
      sku: data.sku?.trim() || null,
      categoria: data.categoria?.trim() || null,
      ativo: data.ativo ?? true,
      tipo,
      duracao_min: tipo === "servico" ? Math.max(5, Math.round(Number(data.duracao_min) || 30)) : null,
      agendavel: tipo === "servico" ? (data.agendavel ?? true) : false,
    };
    if (data.cor !== undefined) {
      payload.cor = data.cor || null;
    } else if (!data.id) {
      payload.cor = null;
    }
    if (data.id) {
      const { data: row, error } = await supabase
        .from("produto").update(payload).eq("id", data.id).eq("company_id", companyId)
        .select().maybeSingle();
      if (error) throw error;
      return row;
    }
    const { data: row, error } = await supabase.from("produto").insert(payload).select().maybeSingle();
    if (error) throw error;
    return row;
  });

export const deleteProduto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const { error } = await supabase.from("produto").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw error;
    return { ok: true };
  });

function isLegacySupabaseUrl(url: string | null | undefined): boolean {
  return Boolean(url && /\/storage\/v1\/object\//i.test(url));
}

function parseSupabaseBucketAndPath(url: string): { bucket: string; path: string } | null {
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?]+)/i);
  if (!m?.[1] || !m?.[2]) return null;
  return { bucket: decodeURIComponent(m[1]), path: decodeURIComponent(m[2]) };
}

/** Copia fotos legadas do catálogo (Supabase Storage) para objetos imutáveis no Cloudflare R2. */
export const migrateCatalogMediaToR2 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { storeMediaObject, buildCatalogMediaUrl } = await import("@/lib/storage/r2.server");
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");

    const products = await fetchPagedRows<any>(
      () =>
        (supabaseAdmin as any)
          .from("produto")
          .select("id, nome, foto_url, fotos")
          .eq("company_id", companyId)
          .order("id", { ascending: true }),
      { maxRows: 50_000, pageSize: 1000 },
    );

    const urlCache = new Map<string, string>();
    let migratedProducts = 0;
    let migratedFiles = 0;

    const migrateUrl = async (oldUrl: string, prodName: string, idx: number): Promise<string> => {
      if (!isLegacySupabaseUrl(oldUrl)) return oldUrl;
      const cached = urlCache.get(oldUrl);
      if (cached) return cached;

      let bytes: Uint8Array | null = null;
      let mimeType = "image/jpeg";
      const parsed = parseSupabaseBucketAndPath(oldUrl);
      if (parsed) {
        const dl = await supabaseAdmin.storage.from(parsed.bucket).download(parsed.path);
        if (!dl.error && dl.data) {
          mimeType = dl.data.type || mimeType;
          bytes = new Uint8Array(await dl.data.arrayBuffer());
        }
      }
      if (!bytes) {
        const res = await fetch(oldUrl, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
        if (res?.ok) {
          mimeType = res.headers.get("content-type") || mimeType;
          bytes = new Uint8Array(await res.arrayBuffer());
        }
      }
      if (!bytes || bytes.byteLength === 0) return oldUrl;

      const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
      const safeBase = (prodName || "produto").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "produto";
      const stored = await storeMediaObject({
        companyId,
        bytes,
        mimeType,
        fileName: `${safeBase}-${idx + 1}.${ext}`,
        prefix: "catalog",
      });
      const newUrl = buildCatalogMediaUrl(stored.storageKey, stored.storageAccountId, stored.storageUrl);
      urlCache.set(oldUrl, newUrl);
      migratedFiles += 1;
      return newUrl;
    };

    for (const p of products ?? []) {
      const rawFotos = Array.isArray((p as any).fotos) ? ((p as any).fotos as string[]).filter(Boolean) : [];
      const hadLegacy =
        isLegacySupabaseUrl(p.foto_url) || rawFotos.some((u) => isLegacySupabaseUrl(u));
      if (!hadLegacy) continue;

      const nextFotos: string[] = [];
      for (let i = 0; i < rawFotos.length; i++) {
        nextFotos.push(await migrateUrl(rawFotos[i], p.nome, i));
      }
      const nextFotoUrl = p.foto_url
        ? await migrateUrl(p.foto_url, p.nome, 0)
        : nextFotos[0] || null;

      await (supabaseAdmin as any)
        .from("produto")
        .update({
          foto_url: nextFotoUrl,
          fotos: nextFotos.length > 0 ? nextFotos : (nextFotoUrl ? [nextFotoUrl] : []),
        } as any)
        .eq("id", p.id)
        .eq("company_id", companyId);

      migratedProducts += 1;
    }

    return { ok: true, migratedProducts, migratedFiles };
  });
