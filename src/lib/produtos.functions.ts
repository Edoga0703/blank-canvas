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
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const nomeClean = (typeof data.nome === "string" ? data.nome : "").trim().slice(0, 200);
    if (!nomeClean) throw new Error("El nombre del ítem es obligatorio.");
    // Evitar duplicados exactos por nombre dentro de la misma empresa
    const escapedNome = nomeClean.replace(/[\\%_]/g, (m) => `\\${m}`);
    let dupQuery = supabase
      .from("produto")
      .select("id")
      .eq("company_id", companyId)
      .ilike("nome", escapedNome)
      .limit(1);
    if (data.id) {
      dupQuery = dupQuery.neq("id", data.id);
    }
    const { data: existingDup } = await dupQuery.maybeSingle();
    if (existingDup?.id) {
      throw new Error(`Ya existe un ítem llamado "${nomeClean}" en tu catálogo.`);
    }
    const sanitizePhotoUrl = (raw: unknown): string | null => {
      if (typeof raw !== "string") return null;
      const u = raw.trim().slice(0, 2048);
      if (!u) return null;
      if (u.startsWith("/") && !u.startsWith("//")) return u;
      try {
        const parsed = new URL(u);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") return u;
      } catch {}
      return null;
    };
    const tipo: CatalogoTipo = data.tipo === "servico" ? "servico" : "produto";
    const rawFotoUrl = sanitizePhotoUrl(data.foto_url);
    const fotosClean = Array.isArray(data.fotos)
      ? data.fotos.slice(0, 20).map((u) => sanitizePhotoUrl(u)).filter((u): u is string => Boolean(u))
      : (rawFotoUrl ? [rawFotoUrl] : []);
    const fotoPrincipal = fotosClean[0] || rawFotoUrl || null;
    const precoNum = Number(data.preco);
    const duracaoNum = Number(data.duracao_min);

    const payload: any = {
      company_id: companyId,
      nome: nomeClean,
      preco: Number.isFinite(precoNum) ? Math.min(1_000_000_000, Math.max(0, precoNum)) : 0,
      descricao: (typeof data.descricao === "string" ? data.descricao.trim().slice(0, 2000) : "") || null,
      foto_url: fotoPrincipal,
      fotos: fotosClean,
      sku: (typeof data.sku === "string" ? data.sku.trim().slice(0, 120) : "") || null,
      categoria: (typeof data.categoria === "string" ? data.categoria.trim().slice(0, 120) : "") || null,
      ativo: data.ativo === false ? false : true,
      tipo,
      duracao_min: tipo === "servico" ? (Number.isFinite(duracaoNum) ? Math.min(1440, Math.max(5, Math.round(duracaoNum))) : 30) : null,
      agendavel: tipo === "servico" ? data.agendavel !== false : false,
    };
    if (data.cor !== undefined) {
      payload.cor = typeof data.cor === "string" && /^#[0-9a-fA-F]{3,8}$/.test(data.cor.trim()) ? data.cor.trim() : null;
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
    const id = typeof data?.id === "string" ? data.id.trim().slice(0, 64) : "";
    if (!id) throw new Error("ID do item inválido.");
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { error } = await supabase.from("produto").delete().eq("id", id).eq("company_id", companyId);
    if (error) throw error;
    return { ok: true };
  });

// Buckets reales con prefijo ${companyId}/ demostrado en código:
// chat-media (crm.tsx, respostas-rapidas.tsx), campaign-media (campaigns.functions.ts),
// public-media (meta-publish.functions.ts). 'catalog'/'produtos' no existen como buckets.
const ALLOWED_CATALOG_LEGACY_BUCKETS = new Set(["chat-media", "campaign-media", "public-media", "produtos"]);

function getConfiguredSupabaseOrigins(): Set<string> {
  // Mismo orden de resolución que src/integrations/supabase/client.server.ts:32-47
  // (EXTERNAL primero, con el mismo fallback y el mismo ref viejo rechazado).
  const candidates = [
    process.env.EXTERNAL_SUPABASE_URL,
    process.env.VITE_EXTERNAL_SUPABASE_URL,
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL,
    "https://supabase.cuentastupana.com",
  ];
  const origins = new Set<string>();
  for (const raw of candidates) {
    if (!raw || raw.includes("llnfjhqdeeuscyqzoqfz")) continue;
    try {
      origins.add(new URL(raw).origin.toLowerCase());
    } catch {}
  }
  return origins;
}

function isLegacySupabaseUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      getConfiguredSupabaseOrigins().has(parsed.origin.toLowerCase()) &&
      /\/storage\/v1\/object\//i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function parseSupabaseBucketAndPath(url: string): { bucket: string; path: string } | null {
  if (!isLegacySupabaseUrl(url)) return null;
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?#]+)/i);
  if (!m?.[1] || !m?.[2]) return null;
  let bucket: string;
  let path: string;
  try {
    bucket = decodeURIComponent(m[1]).trim();
    path = decodeURIComponent(m[2]).replace(/^\/+/, "");
  } catch {
    return null;
  }
  if (!bucket || !path || !ALLOWED_CATALOG_LEGACY_BUCKETS.has(bucket) || path.includes("..") || path.includes("\\")) {
    return null;
  }
  return { bucket, path };
}

// Solo raster verificado por magic bytes: SVG/HTML quedan fuera aunque el
// content-type declarado en Storage diga image/* (metadata controlable por el tenant).
function sniffRasterMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) return "image/webp";
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.slice(0, 6)))) return "image/gif";
  return null;
}
/** Copia fotos legadas do catálogo (Supabase Storage) para objetos imutáveis no Cloudflare R2. */
export const migrateCatalogMediaToR2 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "catalogo.manage", "Sem permissão para gerenciar o catálogo.");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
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
    let skippedLegacy = 0;
    const migrateUrl = async (oldUrl: string, prodName: string, idx: number): Promise<string> => {
      if (!isLegacySupabaseUrl(oldUrl)) return oldUrl;
      const cached = urlCache.get(oldUrl);
      if (cached) return cached;

      const MAX_MIGRATE_BYTES = 15 * 1024 * 1024;
      let bytes: Uint8Array | null = null;
      let mimeType = "image/jpeg";
      const parsed = parseSupabaseBucketAndPath(oldUrl);
      // Sin fallback fetch (SSRF): solo Storage con service_role, bucket en allowlist
      // y prefijo de la propia empresa. Lo que no calza queda legacy y se cuenta.
      if (!parsed || !parsed.path.startsWith(`${companyId}/`)) {
        skippedLegacy += 1;
        return oldUrl;
      }
      const dl = await supabaseAdmin.storage.from(parsed.bucket).download(parsed.path);
      if (!dl.error && dl.data && dl.data.size > 0 && dl.data.size <= MAX_MIGRATE_BYTES) {
        const raw = new Uint8Array(await dl.data.arrayBuffer());
        const sniffed = sniffRasterMime(raw);
        if (sniffed) {
          mimeType = sniffed;
          bytes = raw;
        }
      }
      if (!bytes) {
        skippedLegacy += 1;
        return oldUrl;
      }      if (!bytes || bytes.byteLength === 0) return oldUrl;

      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : mimeType === "image/gif" ? "gif" : "jpg";      const safeBase = (prodName || "produto").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "produto";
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

      const finalFotos = nextFotos.length > 0 ? nextFotos : (nextFotoUrl ? [nextFotoUrl] : []);
      const changed =
        nextFotoUrl !== (p.foto_url ?? null) ||
        finalFotos.length !== rawFotos.length ||
        finalFotos.some((u, idx) => u !== rawFotos[idx]);
      if (!changed) continue;

      const { error: updErr } = await (supabaseAdmin as any)
        .from("produto")
        .update({
          foto_url: nextFotoUrl,
          fotos: finalFotos,
        } as any)
        .eq("id", p.id)
        .eq("company_id", companyId);
      if (updErr) throw updErr;

      migratedProducts += 1;
    }

    return { ok: true, migratedProducts, migratedFiles, skippedLegacy };  });
