import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";
import { phoneVariants } from "@/lib/br-phone";

export type ChatInternalNote = {
  id: string;
  company_id: string;
  numero: string;
  author_id: string;
  author_name: string | null;
  body: string;
  mentioned_user_ids: string[];
  created_at: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const listChatInternalNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; limit?: number }) => ({
    numero: String(d?.numero ?? "").trim(),
    limit: d?.limit,
  }))
  .handler(async ({ context, data }): Promise<ChatInternalNote[]> => {
    const { supabase, userId } = context;
    if (!data.numero) return [];
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const candidates = data.numero.includes("@g.us")
      ? [data.numero]
      : Array.from(new Set([data.numero, ...phoneVariants(data.numero)])).filter(Boolean);

    const limit = Math.min(200, Math.max(10, Number(data.limit) || 100));
    const { data: rows, error } = await (supabase as any)
      .from("chat_internal_notes")
      .select("id, company_id, numero, author_id, author_name, body, mentioned_user_ids, created_at")
      .eq("company_id", companyId)
      .in("numero", candidates)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);
    return ((rows ?? []) as ChatInternalNote[]).reverse();
  });

export const createChatInternalNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { numero: string; body: string; mentionedUserIds?: string[]; contatoNome?: string | null }) => ({
      numero: String(d?.numero ?? "").trim(),
      body: String(d?.body ?? ""),
      mentionedUserIds: Array.isArray(d?.mentionedUserIds) ? d.mentionedUserIds : [],
      contatoNome: d?.contatoNome ?? null,
    }),
  )
  .handler(async ({ context, data }): Promise<ChatInternalNote> => {
    const { supabase, userId } = context;
    const trimmed = data.body.trim();
    if (!data.numero) throw new Error("Número ausente.");
    if (trimmed.length === 0 || trimmed.length > 4000) {
      throw new Error("A nota interna deve ter entre 1 e 4000 caracteres.");
    }

    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let authorName: string | null = null;
    try {
      const { data: prof } = await (supabaseAdmin as any)
        .from("profiles")
        .select("nome, email")
        .eq("user_id", userId)
        .maybeSingle();
      const nome = String(prof?.nome ?? "").trim();
      if (nome) authorName = nome;
      else if (prof?.email) authorName = String(prof.email).split("@")[0];
    } catch {}

    const rawMentionIds = Array.from(
      new Set(
        data.mentionedUserIds
          .map((id) => String(id || "").trim())
          .filter((id) => UUID_RE.test(id) && id !== userId),
      ),
    ).slice(0, 20);

    let validMentionIds: string[] = [];
    if (rawMentionIds.length > 0) {
      const { data: validMembers } = await (supabaseAdmin as any)
        .from("company_user")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("ativo", true)
        .in("user_id", rawMentionIds);
      validMentionIds = Array.from(
        new Set(((validMembers ?? []) as any[]).map((m) => String(m.user_id))),
      );
    }

    const { data: inserted, error } = await (supabase as any)
      .from("chat_internal_notes")
      .insert({
        company_id: companyId,
        numero: data.numero,
        author_id: userId,
        author_name: authorName,
        body: trimmed,
        mentioned_user_ids: validMentionIds,
      })
      .select("id, company_id, numero, author_id, author_name, body, mentioned_user_ids, created_at")
      .single();

    if (error || !inserted) throw new Error(error?.message || "Falha ao salvar nota interna.");

    for (const targetUid of validMentionIds) {
      try {
        await (supabaseAdmin as any).rpc("push_notificacao", {
          _company_id: companyId,
          _tipo: "mencao_nota",
          _titulo: `${authorName || "Colega"} mencionou você em ${data.contatoNome || data.numero}`,
          _descricao: trimmed.slice(0, 160),
          _link: `/app/conversas?n=${encodeURIComponent(data.numero)}`,
          _ref_id: inserted.id,
          _user_id: targetUid,
        });
      } catch {
        // best-effort: não falhar criação da nota se notificação falhar
      }
    }

    return inserted as ChatInternalNote;
  });

export const deleteChatInternalNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { noteId: string }) => ({ noteId: String(d?.noteId ?? "").trim() }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (!UUID_RE.test(data.noteId)) throw new Error("Nota inválida.");
    const companyId = await resolveCompanyIdCached(supabase, userId);

    const { error } = await (supabase as any)
      .from("chat_internal_notes")
      .delete()
      .eq("company_id", companyId)
      .eq("id", data.noteId);

    if (error) throw new Error(error.message);
    return { ok: true };
  });
