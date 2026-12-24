import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

const RESERVED_QUICK_REPLY_CATEGORIES = new Set(["__comment_templates__", "__chat_assist_config__"]);

export type QuickReplyTipo = "texto" | "imagem" | "video" | "audio" | "documento";

export type QuickReply = {
  id: string;
  atalho: string;
  titulo: string | null;
  categoria: string;
  tipo: QuickReplyTipo;
  texto: string | null;
  media_url: string | null;
  media_mime: string | null;
  media_nome: string | null;
  ordem: number;
  favorito: boolean;
  updated_at: string;
};

async function currentCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}

export const listQuickReplies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { getUserScope } = await import("./user-scope");
    const scope = await getUserScope(context.supabase, context.userId, cid);
    let q = context.supabase
      .from("quick_reply")
      .select("id, atalho, titulo, categoria, tipo, texto, media_url, media_mime, media_nome, ordem, favorito, updated_at")
      .eq("company_id", cid)
      .neq("categoria", "__comment_templates__")
      .neq("categoria", "__chat_assist_config__");
    // Empresas com funções individuais: atendente só vê as respostas que criou.
    if (scope.onlyMine) q = q.eq("user_id", context.userId);
    const { data, error } = await q
      .order("categoria", { ascending: true })
      .order("ordem", { ascending: true })
      .order("atalho", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as QuickReply[];
  });

export const saveQuickReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string;
    atalho: string;
    titulo?: string | null;
    categoria?: string | null;
    tipo: QuickReplyTipo;
    texto?: string | null;
    media_url?: string | null;
    media_mime?: string | null;
    media_nome?: string | null;
    favorito?: boolean;
  }) => {
    const atalho = (typeof d?.atalho === "string" ? d?.atalho : "").trim().replace(/^\/+/, "").slice(0, 40).toLowerCase();
    if (!/^[a-z0-9_-]{2,40}$/i.test(atalho)) {
      throw new Error("Atalho: 2-40 caracteres, só letras, números, _ ou -");
    }
    const tipo = d.tipo;
    if (!["texto", "imagem", "video", "audio", "documento"].includes(tipo)) {
      throw new Error("Tipo inválido");
    }
    const texto = (typeof d.texto === "string" ? d.texto : "").slice(0, 4000) || null;
    if (tipo === "texto" && !texto) throw new Error("Texto obrigatório");
    const mediaUrl = typeof d.media_url === "string" ? d.media_url.trim().slice(0, 4096) : "";
    if (tipo !== "texto" && !/^https:\/\//i.test(mediaUrl)) throw new Error("Mídia obrigatória");
    const categoriaRaw = (typeof d.categoria === "string" && d.categoria ? d.categoria : "Geral").trim().slice(0, 60) || "Geral";
    const categoria = RESERVED_QUICK_REPLY_CATEGORIES.has(categoriaRaw) ? "Geral" : categoriaRaw;
    return {
      id: typeof d.id === "string" ? d.id.trim().slice(0, 64) || undefined : undefined,
      atalho,
      titulo: (typeof d.titulo === "string" ? d.titulo : "").trim().slice(0, 120) || null,
      categoria,
      tipo,
      texto,
      media_url: mediaUrl || null,
      media_mime: typeof d.media_mime === "string" ? d.media_mime.trim().slice(0, 120) || null : null,
      media_nome: typeof d.media_nome === "string" ? d.media_nome.trim().slice(0, 255) || null : null,
      favorito: d.favorito === true,
    };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { getUserScope } = await import("./user-scope");
    const scope = await getUserScope(context.supabase, context.userId, cid);
    if (data.favorito) {
      let countQuery = context.supabase
        .from("quick_reply")
        .select("id", { count: "exact", head: true })
        .eq("company_id", cid)
        .eq("favorito", true)
        .neq("categoria", "__comment_templates__")
        .neq("categoria", "__chat_assist_config__")
        .neq("id", data.id ?? "00000000-0000-0000-0000-000000000000");
      if (scope.onlyMine) countQuery = countQuery.eq("user_id", context.userId);
      const { count, error: countError } = await countQuery;
      if (countError) throw new Error(countError.message);
      if ((count ?? 0) >= 5) throw new Error("Você pode favoritar no máximo 5 mensagens rápidas");
    }
    if (data.id) {
      let updQuery = context.supabase
        .from("quick_reply")
        .update({
          atalho: data.atalho, titulo: data.titulo, categoria: data.categoria,
          tipo: data.tipo, texto: data.texto,
          media_url: data.media_url, media_mime: data.media_mime, media_nome: data.media_nome,
          favorito: data.favorito,
        })
        .eq("id", data.id)
        .eq("company_id", cid)
        .neq("categoria", "__comment_templates__")
        .neq("categoria", "__chat_assist_config__");
      if (scope.onlyMine) updQuery = updQuery.eq("user_id", context.userId);
      const { data: updated, error } = await updQuery.select("id").maybeSingle();
      if (error) throw new Error(error.message);
      if (!updated) throw new Error("Resposta rápida não encontrada ou sem permissão.");
      return { ok: true };
    }
    const { error } = await context.supabase.from("quick_reply").insert({
      company_id: cid, user_id: context.userId,
      atalho: data.atalho, titulo: data.titulo, categoria: data.categoria,
      tipo: data.tipo, texto: data.texto,
      media_url: data.media_url, media_mime: data.media_mime, media_nome: data.media_nome,
      favorito: data.favorito,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteQuickReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (typeof d?.id !== "string" || !d.id.trim()) throw new Error("id obrigatório");
    return { id: d.id.trim().slice(0, 64) };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { getUserScope } = await import("./user-scope");
    const scope = await getUserScope(context.supabase, context.userId, cid);
    let delQuery = context.supabase
      .from("quick_reply")
      .delete()
      .eq("id", data.id)
      .eq("company_id", cid)
      .neq("categoria", "__comment_templates__")
      .neq("categoria", "__chat_assist_config__");
    if (scope.onlyMine) delQuery = delQuery.eq("user_id", context.userId);
    const { error } = await delQuery;
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleQuickReplyFavorito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; favorito: boolean }) => {
    if (typeof d?.id !== "string" || !d.id.trim()) throw new Error("id obrigatório");
    return { id: d.id.trim().slice(0, 64), favorito: d.favorito === true };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { getUserScope } = await import("./user-scope");
    const scope = await getUserScope(context.supabase, context.userId, cid);
    if (data.favorito) {
      let countQuery = context.supabase
        .from("quick_reply")
        .select("id", { count: "exact", head: true })
        .eq("company_id", cid)
        .eq("favorito", true)
        .neq("categoria", "__comment_templates__")
        .neq("categoria", "__chat_assist_config__")
        .neq("id", data.id);
      if (scope.onlyMine) countQuery = countQuery.eq("user_id", context.userId);
      const { count, error: countError } = await countQuery;
      if (countError) throw new Error(countError.message);
      if ((count ?? 0) >= 5) throw new Error("Você pode favoritar no máximo 5 mensagens rápidas");
    }
    let updQuery = context.supabase
      .from("quick_reply")
      .update({ favorito: data.favorito })
      .eq("id", data.id)
      .eq("company_id", cid)
      .neq("categoria", "__comment_templates__")
      .neq("categoria", "__chat_assist_config__");
    if (scope.onlyMine) updQuery = updQuery.eq("user_id", context.userId);
    const { data: updated, error } = await updQuery.select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) throw new Error("Resposta rápida não encontrada ou sem permissão.");
    return { ok: true };
  });
