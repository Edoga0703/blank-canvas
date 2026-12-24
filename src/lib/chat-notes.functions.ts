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

export const CHAT_SYSTEM_EVENT_PREFIX = "__SYS_EVENT__:";

export type ChatSystemEventKind =
  | "taken"
  | "transferred"
  | "invite_accepted"
  | "invite_declined"
  | "closed";

export type ChatSystemEventPayload = {
  kind: ChatSystemEventKind;
  actor: string;
  prevOwnerId?: string | null;
  prevOwnerName?: string | null;
  targetName?: string | null;
  setorNome?: string | null;
  etapaNome?: string | null;
  reason?: string | null;
  keepOwner?: boolean;
};

/** Parses structured timeline events stored inside chat_internal_notes. */
export function parseChatSystemEvent(body?: string | null): ChatSystemEventPayload | null {
  if (typeof body !== "string") return null;
  const trimmed = body.trimStart();
  if (!trimmed.startsWith(CHAT_SYSTEM_EVENT_PREFIX)) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(CHAT_SYSTEM_EVENT_PREFIX.length));
    if (parsed && typeof parsed === "object" && typeof parsed.kind === "string") {
      return parsed as ChatSystemEventPayload;
    }
  } catch {}
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildPhoneCandidates(numero: string): string[] {
  if (numero.includes("@g.us")) return [numero];
  const digits = numero.replace(/\D/g, "");
  return Array.from(new Set([numero, digits, digits ? `+${digits}` : "", ...phoneVariants(numero)])).filter(Boolean);
}

async function resolveUserDisplayName(supabaseAdmin: any, uid: string): Promise<string | null> {
  try {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("nome, email")
      .eq("user_id", uid)
      .maybeSingle();
    const nome = String(prof?.nome ?? "").trim();
    if (nome) return nome;
    if (prof?.email) return String(prof.email).split("@")[0];
  } catch {}
  return null;
}

/** Inserts a non-customer internal system event into chat_internal_notes. */
export async function insertChatSystemEventServer(
  supabaseAdmin: any,
  params: {
    companyId: string;
    numero: string;
    actorId: string;
    actorName?: string | null;
    payload: ChatSystemEventPayload;
  },
): Promise<ChatInternalNote | null> {
  const actorName = params.actorName || (await resolveUserDisplayName(supabaseAdmin, params.actorId)) || "Agente";
  const body = `${CHAT_SYSTEM_EVENT_PREFIX}${JSON.stringify({ ...params.payload, actor: actorName })}`;
  const { data: inserted, error } = await supabaseAdmin
    .from("chat_internal_notes")
    .insert({
      company_id: params.companyId,
      numero: params.numero,
      author_id: params.actorId,
      author_name: actorName,
      body,
      mentioned_user_ids: [],
    })
    .select("id, company_id, numero, author_id, author_name, body, mentioned_user_ids, created_at")
    .maybeSingle();
  if (error) return null;
  return (inserted as ChatInternalNote) ?? null;
}

export const listChatInternalNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; limit?: number }) => ({
    numero: (typeof d?.numero === "string" ? d.numero : "").trim().slice(0, 64),
    limit: d?.limit,
  }))
  .handler(async ({ context, data }): Promise<ChatInternalNote[]> => {
    const { supabase, userId } = context;
    if (!data.numero) return [];
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const candidates = data.numero.includes("@g.us")
      ? [data.numero]
      : Array.from(new Set([data.numero, ...phoneVariants(data.numero)])).filter(Boolean);

    const rawLimit = Number(data.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(10, Math.floor(rawLimit))) : 100;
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
      numero: (typeof d?.numero === "string" ? d.numero : "").trim().slice(0, 64),
      body: typeof d?.body === "string" ? d.body : "",
      mentionedUserIds: Array.isArray(d?.mentionedUserIds) ? d.mentionedUserIds.slice(0, 100) : [],
      contatoNome: typeof d?.contatoNome === "string" ? d.contatoNome.trim().slice(0, 120) || null : null,
    }),
  )
  .handler(async ({ context, data }): Promise<ChatInternalNote> => {
    const { supabase, userId } = context;
    const trimmed = data.body.trim();
    if (!data.numero) throw new Error("Número ausente.");
    if (trimmed.length === 0 || trimmed.length > 4000) {
      throw new Error("A nota interna deve ter entre 1 e 4000 caracteres.");
    }
    if (trimmed.startsWith(CHAT_SYSTEM_EVENT_PREFIX)) {
      throw new Error("Conteúdo reservado para eventos do sistema.");
    }

    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para adicionar notas internas.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const actorName = await resolveUserDisplayName(supabaseAdmin, userId);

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
        author_name: actorName,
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
          _titulo: `${actorName || "Colega"} mencionou você em ${data.contatoNome || data.numero}`,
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

    const { data: noteRow } = await (supabase as any)
      .from("chat_internal_notes")
      .select("id, body, author_id")
      .eq("company_id", companyId)
      .eq("id", data.noteId)
      .maybeSingle();
    if (!noteRow) throw new Error("Nota não encontrada.");
    if (parseChatSystemEvent((noteRow as any)?.body)) {
      throw new Error("Eventos do sistema não podem ser excluídos.");
    }
    if ((noteRow as any).author_id && (noteRow as any).author_id !== userId) {
      const { assertPermission } = await import("./permissions.server");
      await assertPermission(
        supabase,
        companyId,
        userId,
        "conversas.delete",
        "Você só pode excluir suas próprias notas internas.",
      );
    }

    const { error } = await (supabase as any)
      .from("chat_internal_notes")
      .delete()
      .eq("company_id", companyId)
      .eq("id", data.noteId);

    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Assina/toma um chat com validação de permissão, evento no histórico e notificação ao dono anterior. */
export const takeChatWithAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      numero: string;
      cardId?: string | null;
      contatoNome?: string | null;
      prevOwnerId?: string | null;
      prevOwnerName?: string | null;
      reason?: string | null;
    }) => ({
      numero: (typeof d?.numero === "string" ? d.numero : "").trim().slice(0, 64),
      cardId: typeof d?.cardId === "string" ? d.cardId.trim().slice(0, 64) || null : null,
      contatoNome: typeof d?.contatoNome === "string" ? d.contatoNome.trim().slice(0, 120) || null : null,
      prevOwnerId: typeof d?.prevOwnerId === "string" && UUID_RE.test(d.prevOwnerId.trim()) ? d.prevOwnerId.trim() : null,
      prevOwnerName: typeof d?.prevOwnerName === "string" ? d.prevOwnerName.trim().slice(0, 120) || null : null,
      reason: typeof d?.reason === "string" ? d.reason.trim().slice(0, 400) || null : null,
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (!data.numero) throw new Error("Número ausente.");
    const companyId = await resolveCompanyIdCached(supabase, userId);

    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const candidates = buildPhoneCandidates(data.numero);

    let existingCard: { id: string; numero: string; owner_id: string | null; transfer_status?: string | null } | null = null;
    if (data.cardId && UUID_RE.test(data.cardId)) {
      const { data: row } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, numero, owner_id, transfer_status")
        .eq("company_id", companyId)
        .eq("id", data.cardId)
        .maybeSingle();
      existingCard = row ?? null;
    }
    if (!existingCard && candidates.length > 0) {
      const { data: row } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, numero, owner_id, transfer_status")
        .eq("company_id", companyId)
        .in("numero", candidates)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      existingCard = row ?? null;
    }
    if (!existingCard) {
      const digits = data.numero.replace(/\D/g, "");
      if (digits.length >= 8) {
        const { data: rows } = await (supabaseAdmin as any)
          .from("crm_cards")
          .select("id, numero, owner_id, transfer_status")
          .eq("company_id", companyId)
          .ilike("numero", `%${digits.slice(-8)}`)
          .limit(10);
        const match = (rows ?? []).find((r: any) => String(r.numero || "").replace(/\D/g, "") === digits);
        if (match) existingCard = match;
      }
    }

    // Idempotencia: si este agente ya es el responsable y no hay invitación pendiente,
    // no re-tomar ni generar otra píldora duplicada "tomó este chat".
    if (existingCard?.id && existingCard.owner_id === userId && existingCard.transfer_status !== "pendente") {
      return { ok: true, alreadyOwner: true, card: existingCard, note: null };
    }

    const actualPrevOwnerId = existingCard ? (existingCard.owner_id ?? null) : (data.prevOwnerId ?? null);
    if (actualPrevOwnerId && actualPrevOwnerId !== userId) {
      await assertPermission(
        supabase,
        companyId,
        userId,
        "conversas.take_assigned",
        "Você não tem permissão para assumir conversas que já estão em atendimento por outro colega.",
      );
    }

    const ownerPatch = {
      owner_id: userId,
      transfer_para_user_id: null,
      transfer_de_user_id: null,
      transfer_status: null,
      transfer_em: null,
    };

    let updatedCard: any = null;
    if (existingCard?.id) {
      let updateQuery = (supabaseAdmin as any)
        .from("crm_cards")
        .update(ownerPatch)
        .eq("company_id", companyId)
        .eq("id", existingCard.id);

      if (actualPrevOwnerId) {
        updateQuery = updateQuery.eq("owner_id", actualPrevOwnerId);
      } else {
        updateQuery = updateQuery.is("owner_id", null);
      }

      const { data: upd, error } = await updateQuery.select("*").maybeSingle();
      if (error) throw new Error(error.message);
      if (!upd) {
        throw new Error("Este chat acaba de ser tomado por otro compañero. Actualiza la conversación.");
      }
      updatedCard = upd;
    } else {
      const { data: ins, error } = await (supabaseAdmin as any)
        .from("crm_cards")
        .insert({
          company_id: companyId,
          user_id: userId,
          numero: data.numero,
          nome: data.contatoNome ?? data.numero,
          owner_id: userId,
          ultima_em: new Date().toISOString(),
          status: "novo",
        })
        .select("*")
        .maybeSingle();
      if (error) {
        if (error.code === "23505") {
          throw new Error("Este chat acaba de ser tomado por otro compañero. Actualiza la conversación.");
        }
        throw new Error(error.message);
      }
      updatedCard = ins;
    }

    // Pausar IA en el servidor de forma atómica al tomar el chat (evita fallo parcial / reversión en cliente)
    try {
      const pauseNumero = updatedCard?.numero || existingCard?.numero || data.numero;
      await (supabaseAdmin as any)
        .from("contact_pause")
        .upsert(
          {
            company_id: companyId,
            user_id: userId,
            numero: pauseNumero,
            pausado: true,
            pausado_por: "humano",
            pausado_em: new Date().toISOString(),
          },
          { onConflict: "company_id,numero" },
        );
    } catch {
      // best-effort: no revertir la toma de propiedad del chat
    }

    const actorName = (await resolveUserDisplayName(supabaseAdmin, userId)) || "Agente";
    const resolvedPrevOwnerName =
      actualPrevOwnerId && actualPrevOwnerId !== userId
        ? (await resolveUserDisplayName(supabaseAdmin, actualPrevOwnerId)) || data.prevOwnerName || "otro operador"
        : null;

    // Anti-duplicación ante clics paralelos: si en los últimos 30s ya existe un evento "taken" del mismo actor
    // para este contacto, evitar insertar una segunda píldora idéntica.
    const recentCutoffIso = new Date(Date.now() - 30_000).toISOString();
    const { data: recentTaken } = await (supabaseAdmin as any)
      .from("chat_internal_notes")
      .select("id, company_id, numero, author_id, author_name, body, mentioned_user_ids, created_at")
      .eq("company_id", companyId)
      .in("numero", candidates.length > 0 ? candidates : [data.numero])
      .eq("author_id", userId)
      .gte("created_at", recentCutoffIso)
      .like("body", `${CHAT_SYSTEM_EVENT_PREFIX}%"kind":"taken"%`)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const note = recentTaken ?? (await insertChatSystemEventServer(supabaseAdmin, {
      companyId,
      numero: data.numero,
      actorId: userId,
      actorName,
      payload: {
        kind: "taken",
        actor: actorName,
        prevOwnerId: actualPrevOwnerId !== userId ? actualPrevOwnerId : null,
        prevOwnerName: resolvedPrevOwnerName,
        reason: data.reason || null,
      },
    }));

    if (actualPrevOwnerId && actualPrevOwnerId !== userId) {
      try {
        await (supabaseAdmin as any).rpc("push_notificacao", {
          _company_id: companyId,
          _tipo: "geral",
          _titulo: `${actorName} assumiu seu chat com ${data.contatoNome || data.numero}`,
          _descricao: data.reason ? `Motivo: ${data.reason.slice(0, 140)}` : "A conversa foi assumida por outro membro da equipe.",
          _link: `/app/conversas?n=${encodeURIComponent(data.numero)}`,
          _ref_id: note?.id ?? updatedCard?.id ?? null,
          _user_id: actualPrevOwnerId,
        });
      } catch {
        // best-effort
      }
    }

    return { ok: true, card: updatedCard, note };
  });

/** Registra evento interno quando um atendimento é encerrado no CRM. */
export const recordCloseChatAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; keepOwner: boolean }) => ({
    numero: (typeof d?.numero === "string" ? d.numero : "").trim().slice(0, 64),
    keepOwner: d?.keepOwner === true,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (!data.numero) return { ok: false };
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const note = await insertChatSystemEventServer(supabaseAdmin, {
      companyId,
      numero: data.numero,
      actorId: userId,
      payload: {
        kind: "closed",
        actor: "",
        keepOwner: data.keepOwner,
      },
    });
    return { ok: true, note };
  });

/** Libera la propiedad (owner_id = null) de un chat de forma autoritativa desde el servidor. */
export const releaseChatWithAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; cardId?: string | null }) => ({
    numero: (typeof d?.numero === "string" ? d.numero : "").trim().slice(0, 64),
    cardId: typeof d?.cardId === "string" ? d.cardId.trim().slice(0, 64) || null : null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (!data.numero && !data.cardId) throw new Error("Contato inválido.");
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let targetCard: { id: string; owner_id: string | null } | null = null;
    if (data.cardId && UUID_RE.test(data.cardId.trim())) {
      const { data: row } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, owner_id")
        .eq("company_id", companyId)
        .eq("id", data.cardId.trim())
        .maybeSingle();
      targetCard = row ?? null;
    } else if (data.numero) {
      const candidates = buildPhoneCandidates(data.numero);
      const { data: row } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, owner_id")
        .eq("company_id", companyId)
        .in("numero", candidates.length > 0 ? candidates : [data.numero])
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      targetCard = row ?? null;
    }

    if (!targetCard) return { ok: true, card: null };
    if (targetCard.owner_id && targetCard.owner_id !== userId) {
      await assertPermission(
        supabase,
        companyId,
        userId,
        "conversas.take_assigned",
        "Você não tem permissão para liberar conversas atribuídas a outro colega.",
      );
    }

    const { data: upd, error } = await (supabaseAdmin as any)
      .from("crm_cards")
      .update({ owner_id: null })
      .eq("company_id", companyId)
      .eq("id", targetCard.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { ok: true, card: upd ?? null };
  });
