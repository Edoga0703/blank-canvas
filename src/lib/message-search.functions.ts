import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";
import { hasPermission } from "@/lib/permissions";

export interface MessageSearchResult {
  id: string;
  numero: string;
  contato_nome: string | null;
  lead_nome: string | null;
  lead_foto_url: string | null;
  texto: string;
  created_at: string;
  direcao: string;
  autor: string;
  midia_tipo: string | null;
}

/**
 * Validação rigorosa de acesso à conversa:
 * No modo 'atendimento_operacional', atendentes comuns só podem buscar, abrir ou interagir
 * com conversas de contatos/leads que estejam estritamente atribuídos a eles (crm_cards.owner_id = userId).
 * Proprietários (owner), administradores (admin) ou empresas sem modo operacional possuem acesso integral.
 */
export async function requireConversationAccess(
  companyId: string,
  userId: string,
  numero: string,
): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { getUserEffectivePermissions } = await import("@/lib/permissions.server");
  const [{ data: company }, resolved] = await Promise.all([
    supabaseAdmin
      .from("company")
      .select("atendimento_operacional")
      .eq("id", companyId)
      .maybeSingle(),
    getUserEffectivePermissions(supabaseAdmin, companyId, userId),
  ]);

  // Quem possui 'conversas.view_all' (owner, admin, super_admin ou atendente com permissão)
  // ou empresas fora do modo operacional possuem acesso integral às conversas.
  if (hasPermission(resolved.permissions, "conversas.view_all") || !company?.atendimento_operacional) {
    return true;
  }

  // Modo operacional restrito sem 'conversas.view_all':
  // permite acessar conversas atribuídas ao usuário ou transferência pendente para ele.
  const { data: cards, error: cardErr } = await supabaseAdmin
    .from("crm_cards")
    .select("id")
    .eq("company_id", companyId)
    .eq("numero", numero)
    .or(`owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`)
    .limit(1);

  if (cardErr || !cards || cards.length === 0) {
    throw new Error("Acesso negado: esta conversa não está atribuída ao seu usuário.");
  }

  return true;
}

export const searchMessagesGlobal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { query: string; limit?: number; offset?: number; channel?: string | null; folder?: string | null }) => ({
    query: (typeof d?.query === "string" ? d?.query : "").trim().slice(0, 200),
    limit: Math.min(Math.max(Number.isFinite(Number(d?.limit)) && d?.limit != null ? Number(d.limit) : 35, 5), 100),
    offset: Math.min(Math.max(Number(d?.offset ?? 0) || 0, 0), 100000),
    channel: typeof d?.channel === "string" && d.channel.trim() ? d.channel.trim().toLowerCase() : null,
    folder: typeof d?.folder === "string" && d.folder.trim() ? d.folder.trim().toLowerCase() : null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);

    const query = data.query;
    const limit = data.limit;
    const offset = data.offset;
    const channelFilter = data.channel;
    const folderFilter = data.folder;
    const hasFilter = Boolean(channelFilter || (folderFilter && folderFilter !== "todas"));
    const fetchLimit = hasFilter ? Math.min(limit * 3, 120) : limit;

    if (!query || query.length < 2) {
      return { results: [], hasMore: false };
    }

    // Verificar se a empresa está em modo operacional e se o usuário possui 'conversas.view_all'
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getUserEffectivePermissions } = await import("@/lib/permissions.server");
    const [{ data: company }, resolved] = await Promise.all([
      supabaseAdmin
        .from("company")
        .select("atendimento_operacional")
        .eq("id", companyId)
        .maybeSingle(),
      getUserEffectivePermissions(supabaseAdmin, companyId, userId),
    ]);

    const canViewAllChats = hasPermission(resolved.permissions, "conversas.view_all");
    const isOperational = company?.atendimento_operacional === true;
    const isRestricted = !canViewAllChats && isOperational;

    // P1.7: Tenta primeiro via RPC atômica search_company_messages (com p_offset e limit+1 para detectar hasMore)
    let rows: any[] = [];
    const { data: rpcRows, error: rpcErr } = await (supabaseAdmin as any).rpc("search_company_messages", {
      p_company_id: companyId,
      p_user_id: userId,
      p_query: query,
      p_limit: fetchLimit + 1,
      p_is_restricted: isRestricted,
      p_offset: offset,
    });

    if (!rpcErr && Array.isArray(rpcRows)) {
      rows = rpcRows;
    } else {
      // Fallback em código caso a RPC não esteja aplicada no ambiente
      let allowedNumbers: string[] | null = null;
      if (isRestricted) {
        const allNumbers: string[] = [];
        let page = 0;
        const PAGE_SIZE = 1000;
        while (true) {
          const { data: userCards, error: pageErr } = await supabaseAdmin
            .from("crm_cards")
            .select("numero")
            .eq("company_id", companyId)
            .eq("owner_id", userId)
            .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

          if (pageErr || !userCards || userCards.length === 0) break;
          for (const c of userCards) {
            if (c.numero) allNumbers.push(c.numero);
          }
          if (userCards.length < PAGE_SIZE) break;
          page++;
        }

        allowedNumbers = allNumbers;
        if (allowedNumbers.length === 0) {
          return { results: [], hasMore: false };
        }
      }

      if (allowedNumbers && allowedNumbers.length > 150) {
        // Divide em blocos de até 150 números para não estourar URL do PostgREST
        const chunks: string[][] = [];
        for (let i = 0; i < allowedNumbers.length; i += 150) {
          chunks.push(allowedNumbers.slice(i, i + 150));
        }

        const escapedQuery = query.replace(/[\\%_]/g, (m) => `\\${m}`);
        // P1.F: Consulta todos os blocos de números sem limitar a 10 para suportar carteiras > 1500 leads
        const chunkPromises = chunks.map((chunk) =>
          supabaseAdmin
            .from("mensagens")
            .select("id,numero,contato_nome,texto,created_at,direcao,autor,midia_tipo")
            .eq("company_id", companyId)
            .in("numero", chunk)
            .ilike("texto", `%${escapedQuery}%`)
            .order("created_at", { ascending: false })
            .limit(offset + limit + 1)
        );

        const chunkResults = await Promise.all(chunkPromises);
        const collected: any[] = [];
        for (const res of chunkResults) {
          if (res.error) {
            console.error("[searchMessagesGlobal fallback] Erro ao consultar bloco:", res.error);
          }
          if (res.data) collected.push(...res.data);
        }
        collected.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        rows = collected.slice(offset, offset + limit + 1);
      } else {
        const escapedQuery = query.replace(/[\\%_]/g, (m) => `\\${m}`);
        let msgQuery = supabaseAdmin
          .from("mensagens")
          .select("id,numero,contato_nome,texto,created_at,direcao,autor,midia_tipo")
          .eq("company_id", companyId)
          .ilike("texto", `%${escapedQuery}%`)
          .order("created_at", { ascending: false })
          .range(offset, offset + limit);

        if (allowedNumbers && allowedNumbers.length > 0) {
          msgQuery = msgQuery.in("numero", allowedNumbers);
        }

        const { data: rawRows } = await msgQuery;
        rows = rawRows || [];
      }
    }

    const hasMoreRaw = rows.length > fetchLimit;
    const pageRows = hasMoreRaw ? rows.slice(0, fetchLimit) : rows;

    const uniqueNumeros = Array.from(new Set(pageRows.map((r: any) => r.numero)));
    const { data: cards } = uniqueNumeros.length
      ? await supabaseAdmin
          .from("crm_cards")
          .select("numero,nome,foto_url,canal_chat,archived_at,owner_id,ultima_direcao")
          .eq("company_id", companyId)
          .in("numero", uniqueNumeros)
      : { data: [] };

    const cardMap = new Map<
      string,
      {
        nome: string | null;
        foto_url: string | null;
        canal_chat: string | null;
        archived_at: string | null;
        owner_id: string | null;
        ultima_direcao: string | null;
      }
    >();
    (cards || []).forEach((c: any) => {
      cardMap.set(c.numero, {
        nome: c.nome || null,
        foto_url: c.foto_url || null,
        canal_chat: c.canal_chat || null,
        archived_at: c.archived_at || null,
        owner_id: c.owner_id || null,
        ultima_direcao: c.ultima_direcao || null,
      });
    });

    const filteredRows = pageRows.filter((r: any) => {
      const card = cardMap.get(r.numero);
      const isGroup = String(r.numero || "").endsWith("@g.us");
      const effChannel = (card?.canal_chat || (String(r.numero || "").startsWith("ig_") ? "instagram" : String(r.numero || "").startsWith("fb_") ? "messenger" : String(r.numero || "").startsWith("tg_") ? "telegram" : "whatsapp")).toLowerCase();
      if (channelFilter && effChannel !== channelFilter) return false;
      if (folderFilter === "grupos") return isGroup;
      if (isGroup && folderFilter && folderFilter !== "todas") return false;
      if (folderFilter === "arquivadas") return Boolean(card?.archived_at);
      if (card?.archived_at) return false;
      if (folderFilter === "minhas") return card?.owner_id === userId;
      if (folderFilter === "sem_responsavel") return !card?.owner_id;
      if (folderFilter === "nao_lidas") return card?.ultima_direcao === "in" || card?.ultima_direcao === "entrada";
      if (folderFilter === "equipe") return Boolean(card?.owner_id && card.owner_id !== userId);
      return true;
    });

    const hasMore = hasMoreRaw || filteredRows.length > limit;
    const slicedRows = filteredRows.slice(0, limit);

    const results: MessageSearchResult[] = slicedRows.map((r: any) => {
      const card = cardMap.get(r.numero);
      return {
        id: r.id,
        numero: r.numero,
        contato_nome: r.contato_nome || null,
        lead_nome: card?.nome || null,
        lead_foto_url: card?.foto_url || null,
        texto: r.texto || "",
        created_at: r.created_at,
        direcao: r.direcao,
        autor: r.autor,
        midia_tipo: r.midia_tipo || null,
      };
    });

    return { results, hasMore };
  });

export interface ContactSearchResult {
  id: string;
  numero: string;
  nome: string | null;
  foto_url: string | null;
  email: string | null;
  ultima_mensagem: string | null;
  ultima_direcao: string | null;
  ultima_em: string | null;
  owner_id: string | null;
  stage_id: string | null;
  department_id: string | null;
  canal_chat: string | null;
  tags: string[] | null;
}

export const searchContactsGlobal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { query: string; limit?: number; offset?: number; channel?: string | null; folder?: string | null }) => ({
    query: (typeof d?.query === "string" ? d?.query : "").trim().slice(0, 200),
    limit: Math.min(Math.max(Number.isFinite(Number(d?.limit)) && d?.limit != null ? Number(d.limit) : 35, 5), 100),
    offset: Math.min(Math.max(Number(d?.offset ?? 0) || 0, 0), 100000),
    channel: typeof d?.channel === "string" && d.channel.trim() ? d.channel.trim().toLowerCase() : null,
    folder: typeof d?.folder === "string" && d.folder.trim() ? d.folder.trim().toLowerCase() : null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const query = data.query;
    const limit = data.limit;
    const offset = data.offset;
    const channelFilter = data.channel;
    const folderFilter = data.folder;

    if (!query || query.length < 2) {
      return { contacts: [], hasMore: false };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getUserEffectivePermissions } = await import("@/lib/permissions.server");
    const [{ data: company }, resolved] = await Promise.all([
      supabaseAdmin
        .from("company")
        .select("atendimento_operacional")
        .eq("id", companyId)
        .maybeSingle(),
      getUserEffectivePermissions(supabaseAdmin, companyId, userId),
    ]);

    const canViewAllChats = hasPermission(resolved.permissions, "conversas.view_all");
    const isOperational = company?.atendimento_operacional === true;

    // Sanitizar termo para evitar conflitos na sintaxe PostgREST
    const sanitized = query.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
    if (!sanitized) return { contacts: [], hasMore: false };

    let cardQuery = (supabaseAdmin as any)
      .from("crm_cards")
      .select("id,numero,nome,foto_url,email,ultima_mensagem,ultima_direcao,ultima_em,owner_id,stage_id,department_id,canal_chat,tags,archived_at")
      .eq("company_id", companyId)
      .or(`nome.ilike.%${sanitized}%,numero.ilike.%${sanitized}%,email.ilike.%${sanitized}%`)
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .range(offset, offset + limit);

    if (channelFilter === "whatsapp") {
      cardQuery = cardQuery.or("canal_chat.is.null,canal_chat.eq.whatsapp");
    } else if (channelFilter) {
      cardQuery = cardQuery.eq("canal_chat", channelFilter);
    }

    if (folderFilter === "arquivadas") {
      cardQuery = cardQuery.not("archived_at", "is", null);
    } else if (folderFilter === "grupos") {
      cardQuery = cardQuery.like("numero", "%@g.us");
    } else {
      cardQuery = cardQuery.is("archived_at", null);
      if (folderFilter === "minhas") {
        cardQuery = cardQuery.eq("owner_id", userId);
      } else if (folderFilter === "sem_responsavel") {
        cardQuery = cardQuery.is("owner_id", null);
      } else if (folderFilter === "nao_lidas") {
        cardQuery = cardQuery.in("ultima_direcao", ["in", "entrada"]);
      } else if (folderFilter === "equipe") {
        cardQuery = cardQuery.not("owner_id", "is", null).neq("owner_id", userId);
      }
    }

    if (!canViewAllChats) {
      if (isOperational) {
        cardQuery = cardQuery.or(`owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`);
      } else {
        // Fora do modo operacional, usuários sem 'conversas.view_all' podem encontrar conversas sem responsável para assumir.
        cardQuery = cardQuery.or(`owner_id.is.null,owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`);
      }
    }

    const { data: cards, error } = await cardQuery;
    if (error) {
      console.error("[searchContactsGlobal] Erro ao consultar crm_cards:", error);
      return { contacts: [], hasMore: false };
    }

    const rows = (cards || []) as unknown as ContactSearchResult[];
    const hasMore = rows.length > limit;
    return { contacts: hasMore ? rows.slice(0, limit) : rows, hasMore };
  });

const INBOX_CARD_COLS =
  "id,company_id,numero,nome,foto_url,owner_id,pipeline_id,stage_id,canal_chat,department_id,transfer_para_user_id,transfer_de_user_id,transfer_status,tags,valor,email,campos_extras,ctwa_clid,fbclid,gclid,utm_source,utm_medium,utm_campaign,utm_content,utm_term,origem,referrer,first_page,status,ultima_em,ultima_direcao,ultima_mensagem,created_at,archived_at";

/**
 * Paginación de conversaciones en servidor para scroll infinito en /app/conversas
 * (soporta todo el historial en Postgres, incluyendo "Esperando Respuesta" más allá de los últimos 3000 mensajes).
 */
export const fetchInboxCardsPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      filter?: string;
      agentFilter?: string | null;
      sectorFilter?: string | null;
      channelFilter?: string | null;
      pipelineFilter?: string | null;
      stageFilter?: string | null;
      offset?: number;
      beforeUltimaEm?: string | null;
      beforeId?: string | null;
      limit?: number;
    }) => ({
      filter: typeof d?.filter === "string" ? d.filter.slice(0, 32) || "todas" : "todas",
      agentFilter: typeof d?.agentFilter === "string" ? d.agentFilter.slice(0, 64) || null : null,
      sectorFilter: typeof d?.sectorFilter === "string" ? d.sectorFilter.slice(0, 64) || null : null,
      channelFilter: typeof d?.channelFilter === "string" ? d.channelFilter.slice(0, 64) || null : null,
      pipelineFilter: typeof d?.pipelineFilter === "string" ? d.pipelineFilter.slice(0, 64) || null : null,
      stageFilter: typeof d?.stageFilter === "string" ? d.stageFilter.slice(0, 64) || null : null,
      offset: Math.min(Math.max(Number(d?.offset ?? 0) || 0, 0), 100000),
      beforeUltimaEm: (() => {
        const raw = typeof d?.beforeUltimaEm === "string" ? d.beforeUltimaEm.trim() : "";
        if (!raw) return null;
        const parsed = Date.parse(raw);
        return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
      })(),
      beforeId: (() => {
        const raw = typeof d?.beforeId === "string" ? d.beforeId.trim() : "";
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
      })(),
      limit: Math.min(Math.max(Number(d?.limit ?? 50) || 50, 10), 100),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getUserEffectivePermissions } = await import("@/lib/permissions.server");

    const [{ data: company }, resolved] = await Promise.all([
      supabaseAdmin
        .from("company")
        .select("atendimento_operacional")
        .eq("id", companyId)
        .maybeSingle(),
      getUserEffectivePermissions(supabaseAdmin, companyId, userId),
    ]);

    const canViewAllChats = hasPermission(resolved.permissions, "conversas.view_all");
    const isOperational = company?.atendimento_operacional === true;

    let q: any = supabaseAdmin
      .from("crm_cards")
      .select(INBOX_CARD_COLS)
      .eq("company_id", companyId)
      .not("ultima_em", "is", null);

    if (data.filter === "arquivadas") {
      q = q.not("archived_at", "is", null);
    } else {
      q = q.is("archived_at", null);
    }

    if (!canViewAllChats) {
      if (isOperational) {
        q = q.or(`owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`);
      } else {
        q = q.or(`owner_id.is.null,owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`);
      }
    }

    if (data.agentFilter) q = q.eq("owner_id", data.agentFilter);
    if (data.sectorFilter) q = q.eq("department_id", data.sectorFilter);
    if (data.channelFilter && data.channelFilter !== "whatsapp") {
      q = q.eq("canal_chat", data.channelFilter);
    } else if (data.channelFilter === "whatsapp") {
      q = q.or("canal_chat.is.null,canal_chat.eq.whatsapp");
    }
    if (data.pipelineFilter) q = q.eq("pipeline_id", data.pipelineFilter);
    if (data.stageFilter === "_none") {
      q = q.is("stage_id", null);
    } else if (data.stageFilter) {
      q = q.eq("stage_id", data.stageFilter);
    }

    switch (data.filter) {
      case "nao_lidas":
        q = q.eq("ultima_direcao", "entrada");
        break;
      case "minhas":
        q = q.or(`owner_id.eq.${userId},and(transfer_status.eq.pendente,transfer_para_user_id.eq.${userId})`);
        break;
      case "equipe":
        q = q.not("owner_id", "is", null).neq("owner_id", userId);
        break;
      case "sem_responsavel":
        q = q.is("owner_id", null);
        break;
      default:
        break;
    }

    const useCursor = Boolean(data.beforeUltimaEm && data.beforeId);
    if (useCursor) {
      q = q.or(`ultima_em.lt.${data.beforeUltimaEm},and(ultima_em.eq.${data.beforeUltimaEm},id.lt.${data.beforeId})`);
    }
    const orderedQ = q
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false });
    const { data: rows, error } = useCursor
      ? await orderedQ.limit(data.limit + 1)
      : await orderedQ.range(data.offset, data.offset + data.limit);

    if (error) {
      console.error("[fetchInboxCardsPage] Erro:", error.message);
      return {
        cards: [] as any[],
        hasMore: false,
        nextCursor: null as { beforeUltimaEm: string; beforeId: string } | null,
        totalWaiting: null as number | null,
        serverCounts: null as {
          todas: number;
          nao_lidas: number;
          minhas: number;
          equipe: number;
          sem_responsavel: number;
          arquivadas: number;
        } | null,
        serverChannelCounts: null as {
          todos: number;
          whatsapp: number;
          instagram: number;
          messenger: number;
          telegram: number;
        } | null,
      };
    }

    const list = (rows || []) as any[];
    const hasMore = list.length > data.limit;
    const pageCards = hasMore ? list.slice(0, data.limit) : list;
    const lastCard = pageCards.length > 0 ? pageCards[pageCards.length - 1] : null;
    const nextCursor =
      hasMore && lastCard?.ultima_em && lastCard?.id
        ? { beforeUltimaEm: String(lastCard.ultima_em), beforeId: String(lastCard.id) }
        : null;

    let totalWaiting: number | null = null;
    let serverCounts: {
      todas: number;
      nao_lidas: number;
      minhas: number;
      equipe: number;
      sem_responsavel: number;
      arquivadas: number;
    } | null = null;
    let serverChannelCounts: {
      todos: number;
      whatsapp: number;
      instagram: number;
      messenger: number;
      telegram: number;
    } | null = null;
    if (!useCursor && data.offset === 0) {
      const { data: rpcCounts, error: rpcErr } = await (supabaseAdmin as any).rpc(
        "inbox_folder_and_channel_counts",
        {
          _company_id: companyId,
          _user_id: userId,
          _can_view_all: canViewAllChats,
          _is_operational: isOperational,
        },
      );
      if (!rpcErr && rpcCounts && typeof rpcCounts === "object") {
        const f = rpcCounts.folders ?? {};
        const ch = rpcCounts.channels ?? {};
        const cAll = Number(f.todas ?? 0);
        const cWait = Number(f.nao_lidas ?? 0);
        totalWaiting = cWait;
        serverCounts = {
          todas: Math.max(cAll, cWait),
          nao_lidas: cWait,
          minhas: Number(f.minhas ?? 0),
          equipe: Number(f.equipe ?? 0),
          sem_responsavel: Number(f.sem_responsavel ?? 0),
          arquivadas: Number(f.arquivadas ?? 0),
        };
        serverChannelCounts = {
          todos: Math.max(Number(ch.todos ?? 0), cAll),
          whatsapp: Number(ch.whatsapp ?? 0),
          instagram: Number(ch.instagram ?? 0),
          messenger: Number(ch.messenger ?? 0),
          telegram: Number(ch.telegram ?? 0),
        };
      } else if (rpcErr) {
        console.warn("[fetchInboxCardsPage] inbox_folder_and_channel_counts fallback:", rpcErr.message);
      }
    }

    return { cards: pageCards, hasMore, nextCursor, totalWaiting, serverCounts, serverChannelCounts };
  });

export const fetchMessagesForContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; limit?: number; before?: string | null }) => ({
    numero: (typeof d?.numero === "string" ? d?.numero : "").trim().slice(0, 64),
    limit: Math.min(Math.max(Number.isFinite(Number(d?.limit)) && d?.limit != null ? Number(d.limit) : 50, 10), 200),
    before: typeof d?.before === "string" ? d.before.trim().slice(0, 64) || null : null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);

    if (!data.numero) {
      throw new Error("Número de contato não fornecido.");
    }

    // Blindagem de permissão: bloqueia atendente de abrir conversas que não são suas
    await requireConversationAccess(companyId, userId, data.numero);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const MSG_COLS =
      "id,numero,contato_nome,direcao,autor,texto,created_at,user_id,remetente_nome,midia_url,midia_tipo,midia_mime,midia_nome,reacao,editado_em,deletado_em,whatsapp_message_id,reply_to_id,status_envio,provider,instance_id,raw_payload";

    let query = supabaseAdmin
      .from("mensagens")
      .select(MSG_COLS)
      .eq("company_id", companyId)
      .eq("numero", data.numero)
      .order("created_at", { ascending: false })
      .limit(data.limit);

    if (data.before) {
      query = query.lt("created_at", data.before);
    }

    const { data: rows, error } = await query;

    if (error) {
      throw new Error(`Erro ao consultar mensagens: ${error.message}`);
    }

    const messages = rows || [];
    const hasMore = messages.length === data.limit;

    return { messages, hasMore };
  });
