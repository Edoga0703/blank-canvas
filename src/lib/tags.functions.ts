import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}
export type CompanyTag = { id: string; nome: string; cor: string | null };
export type CompanyTagWithCount = CompanyTag & { contatos: number };

export const listTags = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanyTag[]> => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);
    const { data } = await supabase.from("company_tag").select("id,nome,cor").eq("company_id", cid).order("nome").limit(500);
    return (data ?? []) as CompanyTag[];
  });

export const listTagsWithCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ tags: CompanyTagWithCount[]; totalContatos: number }> => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);
    const { fetchAllPagedRows } = await import("./ai-admin.server");
    const [{ data: tags }, cards] = await Promise.all([
      supabase.from("company_tag").select("id,nome,cor").eq("company_id", cid).order("nome").limit(500),
      fetchAllPagedRows<{ id: string; tags: string[] | null }>((from, to, withCount) =>
        supabase
          .from("crm_cards")
          .select("id,tags", withCount ? { count: "exact" } : undefined)
          .eq("company_id", cid)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ]);
    const counts = new Map<string, number>();
    const taggedIds = new Set<string>();
    const existingNames = new Set((tags ?? []).map((t: any) => String(t.nome ?? "").trim().toLowerCase()));
    const canonicalFromCards = new Map<string, string>();
    for (const c of (cards ?? []) as any[]) {
      const ts: string[] = (c.tags ?? []) as string[];
      if (ts.length) taggedIds.add(c.id);
      for (const raw of ts) {
        const trimmed = String(raw || "").trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (!existingNames.has(key) && !canonicalFromCards.has(key)) {
          canonicalFromCards.set(key, trimmed);
        }
      }
    }

    let mergedTags: CompanyTag[] = [...((tags ?? []) as CompanyTag[])];
    if (canonicalFromCards.size > 0) {
      const toInsert = Array.from(canonicalFromCards.values()).map((nome) => ({
        company_id: cid,
        nome,
        cor: "#8AA89A",
      }));
      const { data: inserted } = await supabase
        .from("company_tag")
        .insert(toInsert as any)
        .select("id,nome,cor");
      if (inserted?.length) {
        mergedTags = [...mergedTags, ...(inserted as CompanyTag[])];
      } else {
        for (const nome of canonicalFromCards.values()) {
          mergedTags.push({ id: `card:${nome}`, nome, cor: "#8AA89A" });
        }
      }
    }

    mergedTags.sort((a, b) => a.nome.localeCompare(b.nome));
    return {
      tags: mergedTags.map((t) => ({
        ...t,
        contatos: counts.get((t.nome ?? "").trim().toLowerCase()) ?? 0,
      })),
      totalContatos: taggedIds.size,
    };
  });

export const updateTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; nome: string; cor?: string }) => ({ id: String(d?.id || "").trim().slice(0, 64), nome: String(d?.nome || "").trim().slice(0, 80), cor: d?.cor ? String(d.cor).trim().slice(0, 16) : undefined }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const cidv = await resolveCompanyId(supabase, userId);
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Etiqueta inválida.");
    const nome = (typeof data?.nome === "string" ? data.nome : "").trim().slice(0, 80);
    if (!nome) throw new Error("Nome vazio.");
    const corRaw = typeof data?.cor === "string" ? data.cor.trim() : "";
    const cor = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(corRaw) ? corRaw : null;

    const { data: currentTag } = await supabase
      .from("company_tag")
      .select("id, nome")
      .eq("id", id)
      .eq("company_id", cidv)
      .maybeSingle();
    if (!currentTag) throw new Error("Etiqueta não encontrada.");

    const { data: clash } = await supabase
      .from("company_tag")
      .select("id")
      .eq("company_id", cidv)
      .ilike("nome", nome.replace(/[\\%_]/g, (m: string) => `\\${m}`))
      .neq("id", id)
      .maybeSingle();
    if (clash) throw new Error("Já existe outra etiqueta com esse nome.");

    const { error } = await supabase
      .from("company_tag")
      .update({ nome, cor } as any)
      .eq("id", id)
      .eq("company_id", cidv);
    if (error) throw new Error(error.message);

    const oldName = String((currentTag as any).nome ?? "").trim();
    if (oldName && oldName !== nome) {
      const oldLower = oldName.toLowerCase();
      const newLower = nome.toLowerCase();
      const { fetchAllPagedRows } = await import("./ai-admin.server");
      const cards = await fetchAllPagedRows<{ id: string; tags: string[] | null }>((from, to, withCount) =>
        supabase
          .from("crm_cards")
          .select("id, tags", withCount ? { count: "exact" } : undefined)
          .eq("company_id", cidv)
          .not("tags", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      );
      for (const card of cards) {
        const curTags: string[] = Array.isArray(card.tags) ? card.tags : [];
        if (!curTags.some((t) => String(t).trim().toLowerCase() === oldLower)) continue;
        const seen = new Set<string>();
        const nextTags: string[] = [];
        for (const raw of curTags) {
          const trimmed = String(raw || "").trim();
          if (!trimmed) continue;
          const mapped = trimmed.toLowerCase() === oldLower ? nome : trimmed;
          const key = mapped.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          nextTags.push(key === newLower ? nome : mapped);
        }
        const { error: updErr } = await supabase
          .from("crm_cards")
          .update({ tags: nextTags } as any)
          .eq("id", card.id)
          .eq("company_id", cidv);
        if (updErr) {
          throw new Error(`Não foi possível atualizar a etiqueta no lead ${card.id}: ${updErr.message}`);
        }
      }
    }
    return { ok: true };
  });

export const createTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { nome: string; cor?: string }) => ({ nome: String(d?.nome || "").trim().slice(0, 80), cor: d?.cor ? String(d.cor).trim().slice(0, 16) : undefined }))
  .handler(async ({ context, data }): Promise<CompanyTag> => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);
    const nome = (typeof data?.nome === "string" ? data.nome : "").trim().slice(0, 80);
    if (!nome) throw new Error("Nome vazio.");
    const corRaw = typeof data?.cor === "string" ? data.cor.trim() : "";
    const cor = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(corRaw) ? corRaw : "#8AA89A";
    const { data: existing } = await supabase.from("company_tag").select("id,nome,cor").eq("company_id", cid).ilike("nome", nome.replace(/[\\%_]/g, (m: string) => `\\${m}`)).maybeSingle();
    if (existing) return existing as CompanyTag;
    const { data: row, error } = await supabase.from("company_tag").insert({ company_id: cid, nome, cor } as any).select("id,nome,cor").maybeSingle();
    if (error || !row) throw new Error(error?.message ?? "Falha ao criar tag.");
    return row as CompanyTag;
  });

export const deleteTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id || "").trim().slice(0, 128) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);

    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Etiqueta inválida.");

    let tagNameToRemove: string | null = null;
    if (id.startsWith("card:")) {
      tagNameToRemove = id.slice("card:".length).trim() || null;
    } else {
      const { data: existing } = await supabase
        .from("company_tag")
        .select("nome")
        .eq("id", id)
        .eq("company_id", cid)
        .maybeSingle();
      tagNameToRemove = (existing as any)?.nome ? String((existing as any).nome).trim() : null;
      const { error } = await supabase.from("company_tag").delete().eq("id", id).eq("company_id", cid);
      if (error) throw new Error(error.message);
    }

    if (tagNameToRemove) {
      const targetLower = tagNameToRemove.toLowerCase();
      const { fetchAllPagedRows } = await import("./ai-admin.server");
      const matchingCards = await fetchAllPagedRows<{ id: string; tags: string[] | null }>((from, to, withCount) =>
        supabase
          .from("crm_cards")
          .select("id, tags", withCount ? { count: "exact" } : undefined)
          .eq("company_id", cid)
          .not("tags", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      );
      for (const card of matchingCards) {
        const curTags: string[] = Array.isArray(card.tags) ? card.tags : [];
        if (curTags.some((t) => String(t).trim().toLowerCase() === targetLower)) {
          const nextTags = curTags.filter((t) => String(t).trim().toLowerCase() !== targetLower);
          const { error: updErr } = await supabase
            .from("crm_cards")
            .update({ tags: nextTags } as any)
            .eq("id", card.id)
            .eq("company_id", cid);
          if (updErr) {
            throw new Error(`No se pudo limpiar la etiqueta en el lead ${card.id}: ${updErr.message}`);
          }
        }
      }
    }
    return { ok: true };
  });
