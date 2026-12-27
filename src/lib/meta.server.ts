// Adapter Meta (Messenger + Instagram Direct) via Graph API.
// Server-only. Usa o Page Access Token salvo em whatsapp_instances.instance_token.
export const META_GRAPH_VERSION = "v25.0";
const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
// Tokens da "Instagram API com login do Instagram" (IGAA...) usam outro host.
const GRAPH_IG = `https://graph.instagram.com/${META_GRAPH_VERSION}`;

function normalizeToken(value: string) {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "");
}

function isInstagramToken(token: string) {
  return token.startsWith("IGAA") || token.startsWith("IGQV") || token.startsWith("IGQW");
}

function baseFor(token: string) {
  return isInstagramToken(token) ? GRAPH_IG : GRAPH;
}

export class MetaApiError extends Error {
  status: number;
  code?: number | string;
  subcode?: number | string;
  constructor(message: string, status: number, code?: number | string, subcode?: number | string) {
    super(message);
    this.status = status;
    this.code = code;
    this.subcode = subcode;
  }
}

async function graph(path: string, token: string, init?: RequestInit) {
  const cleanToken = normalizeToken(token);
  const instagramLogin = isInstagramToken(cleanToken);
  const rawUrl = /^https?:\/\//i.test(path)
    ? path
    : `${baseFor(cleanToken)}${path.startsWith("/") ? path : `/${path}`}`;
  // A Instagram API with Instagram Login documenta o token como query param;
  // o Graph do Facebook aceita Authorization Bearer.
  const url = instagramLogin && !/[?&]access_token=/i.test(rawUrl)
    ? `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(cleanToken)}`
    : rawUrl;
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(instagramLogin ? {} : { Authorization: `Bearer ${cleanToken}` }),
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* noop */ }
  if (!res.ok) {
    const msg = json?.error?.message || text || res.statusText;
    const errCode = json?.error?.code;
    const errSubcode = json?.error?.error_subcode;
    console.error("[meta] graph error", res.status, msg, "code:", errCode, "subcode:", errSubcode);
    if (res.status === 401 && /cannot parse access token/i.test(msg)) {
      throw new MetaApiError(
        "A Meta não reconheceu o token. Gere e copie um novo token completo no painel da Meta; não use o código OAuth nem o App Secret.",
        res.status,
        errCode,
        errSubcode,
      );
    }
    if (
      /does not have advanced access|não tem acesso avançado/i.test(msg) ||
      /does not exist, cannot be loaded due to missing permissions/i.test(msg)
    ) {
      throw new MetaApiError(
        "O app da Meta ainda está em modo de desenvolvimento: só é possível responder pessoas que tenham função no app (admin/testador) até a análise ser aprovada. Adicione esse perfil como testador ou finalize a App Review.",
        res.status,
        errCode,
        errSubcode,
      );
    }

    throw new MetaApiError(`Meta API [${res.status}]: ${msg}`, res.status, errCode, errSubcode);
  }
  return json;
}

/** Cliente Graph server-only. Mantém tokens fora do navegador e centraliza a versão da API. */
export async function metaGraphRequest(path: string, token: string, init?: RequestInit) {
  return graph(path, token, init);
}

async function graphCollection(path: string, token: string, maxPages = 5) {
  const rows: any[] = [];
  let next: string | null = path;
  let pages = 0;
  while (next && pages < maxPages) {
    const json = await graph(next, token, { method: "GET" });
    if (Array.isArray(json?.data)) rows.push(...json.data);
    next = typeof json?.paging?.next === "string" ? json.paging.next : null;
    pages += 1;
  }
  return { data: rows, pages, next };
}

function qs(values: Record<string, string | number | boolean | null | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Conversas e mensagens do Messenger/Instagram para sincronização inicial e reconciliação. */
export async function metaListConversations(token: string, ownerId: string, options?: { since?: string; until?: string; limit?: number; instagram?: boolean }) {
  const cleanToken = normalizeToken(token);
  const instagramLogin = isInstagramToken(cleanToken);
  const instagram = options?.instagram ?? instagramLogin;
  return graphCollection(`/${encodeURIComponent(ownerId)}/conversations${qs({
    platform: instagramLogin ? undefined : instagram ? "instagram" : "messenger",
    fields: "id,updated_time,participants,snippet,messages.limit(100){id,created_time,from,to,message,attachments,sticker}",
    since: options?.since,
    until: options?.until,
    limit: options?.limit ?? 25,
  })}`, cleanToken, 5);
}

export async function metaListConversationMessages(token: string, conversationId: string, options?: { since?: string; until?: string; limit?: number }) {
  return graphCollection(`/${encodeURIComponent(conversationId)}/messages${qs({
    fields: "id,created_time,from,to,message,attachments,sticker",
    since: options?.since,
    until: options?.until,
    limit: options?.limit ?? 100,
  })}`, token, 10);
}

function metaPostFields(instagram: boolean, withEngagement = true) {
  if (instagram) {
    return [
      "id",
      "caption",
      "media_type",
      "media_product_type",
      "media_url",
      "thumbnail_url",
      "permalink",
      "timestamp",
      "username",
      "like_count",
      "comments_count",
      "children.limit(20){id,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp}",
      "comments.limit(100){id,text,timestamp,username,from,like_count,replies.limit(100){id,text,timestamp,username,from}}",
    ].join(",");
  }
  if (!withEngagement) {
    return "id,message,created_time,permalink_url,attachments,shares";
  }
  return "id,message,created_time,permalink_url,attachments,shares,reactions.limit(0).summary(true),comments.limit(100).summary(true){id,message,created_time,from,like_count,parent,comments.limit(100){id,message,created_time,from,like_count,parent}}";
}

/** Feed, comentários e métricas de uma Página. As permissões dependem do modo do app e da revisão Meta. */
export async function metaListPagePosts(token: string, pageId: string, options?: { since?: string; until?: string; limit?: number; instagram?: boolean }) {
  const instagram = options?.instagram ?? isInstagramToken(normalizeToken(token));
  const endpoint = instagram ? "media" : "published_posts";

  try {
    return await graphCollection(`/${encodeURIComponent(pageId)}/${endpoint}${qs({
      fields: metaPostFields(instagram, true),
      since: options?.since,
      until: options?.until,
      limit: options?.limit ?? 25,
    })}`, token, 5);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!instagram && (msg.includes("pages_read_engagement") || msg.includes("pages_read_user_content") || msg.includes("(#10)"))) {
      console.warn("[metaListPagePosts] Permissões de engajamento limitadas pela Meta. Carregando publicações em modo básico.");
      return await graphCollection(`/${encodeURIComponent(pageId)}/published_posts${qs({
        fields: metaPostFields(false, false),
        since: options?.since,
        until: options?.until,
        limit: options?.limit ?? 25,
      })}`, token, 5);
    }
    throw error;
  }
}

/** Recupera uma publicação específica para abrir links vindos da notificação. */
export async function metaGetPost(token: string, postId: string, options?: { instagram?: boolean }) {
  const instagram = options?.instagram ?? isInstagramToken(normalizeToken(token));
  try {
    return await graph(`/${encodeURIComponent(postId)}${qs({ fields: metaPostFields(instagram, true) })}`, token, { method: "GET" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!instagram && (msg.includes("pages_read_engagement") || msg.includes("pages_read_user_content") || msg.includes("(#10)"))) {
      return await graph(`/${encodeURIComponent(postId)}${qs({ fields: metaPostFields(false, false) })}`, token, { method: "GET" });
    }
    throw error;
  }
}

export async function metaListPostComments(token: string, postId: string, options?: { limit?: number; instagram?: boolean }) {
  const instagram = options?.instagram ?? isInstagramToken(normalizeToken(token));
  try {
    return await graphCollection(`/${encodeURIComponent(postId)}/comments${qs({
      fields: instagram
        ? "id,text,timestamp,username,from,like_count,replies.limit(100){id,text,timestamp,username,from}"
        : "id,message,created_time,from,like_count,parent,comments.limit(100){id,message,created_time,from,like_count,parent}",
      limit: options?.limit ?? 100,
    })}`, token, 10);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!instagram && (msg.includes("pages_read_user_content") || msg.includes("pages_read_engagement") || msg.includes("(#10)"))) {
      console.warn("[metaListPostComments] Acesso a comentários de terceiros no Facebook restrito por permissões Meta (#10).");
      return { data: [], pages: {} };
    }
    throw error;
  }
}

export async function metaReplyToComment(
  token: string,
  commentId: string,
  message: string,
  options?: { instagram?: boolean },
) {
  const cleanToken = normalizeToken(token);
  const isIg = Boolean(options?.instagram || isInstagramToken(cleanToken));
  const endpoint = isIg
    ? `/${encodeURIComponent(commentId)}/replies`
    : `/${encodeURIComponent(commentId)}/comments`;

  return graph(endpoint, token, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

/** Oculta o muestra un comentario público en Instagram (`hide=true`) o Facebook (`is_hidden=true`). */
export async function metaHideComment(
  token: string,
  commentId: string,
  hide = true,
  options?: { instagram?: boolean },
) {
  const cleanToken = normalizeToken(token);
  const isIg = Boolean(options?.instagram || isInstagramToken(cleanToken));
  if (isIg) {
    return graph(`/${encodeURIComponent(commentId)}${qs({ hide: hide ? "true" : "false" })}`, token, {
      method: "POST",
    });
  }
  return graph(`/${encodeURIComponent(commentId)}`, token, {
    method: "POST",
    body: JSON.stringify({ is_hidden: hide }),
  });
}

/**
 * Envía una respuesta privada (Private Reply) a un comentario de Facebook o Instagram.
 * Endpoint: POST /me/messages con recipient: { comment_id }
 * Devuelve { recipient_id: string, message_id: string }.
 */
export async function metaSendPrivateReply(token: string, commentId: string, message: string) {
  return graph(`/me/messages`, token, {
    method: "POST",
    body: JSON.stringify({
      recipient: { comment_id: commentId },
      message: { text: message },
    }),
  });
}

/**
 * Detecta si un error devuelto por la Meta Graph API para Private Reply es permanente (no reintentable).
 * Esto previene atascar la cola de automation_jobs con reintentos inútiles cuando:
 * - La ventana de 7 días expiró (2018278)
 * - Ya se envió un Private Reply previo a ese comentario (10900, 2018001, 2018109)
 * - Private reply no permitido en este objeto (10903)
 * - El usuario tiene DMs cerrados, bloqueados o no alcanzables (551, 2018028)
 * - El comentario fue borrado o no existe (subcode 33)
 * - Tokens inválidos/expirados o permisos faltantes (10, 190, 200)
 */
export function isPermanentMetaPrivateReplyError(err: any): boolean {
  if (!err) return false;
  const msg = String(err?.message || err).toLowerCase();
  const code = String(err?.code ?? "");
  const subcode = String(err?.subcode ?? err?.error_subcode ?? "");

  // Chequeo directo de códigos numéricos
  const permanentCodes = ["10900", "10903", "551", "2018109", "2018278", "2018001", "2018028", "10", "190", "200", "33"];
  if (permanentCodes.includes(code) || permanentCodes.includes(subcode)) {
    return true;
  }

  // Chequeo en la cadena de error (ej: "(#10900)", "code 10903", "subcode: 2018109", etc.)
  if (
    msg.includes("10900") ||
    msg.includes("10903") ||
    msg.includes("551") ||
    msg.includes("2018109") ||
    msg.includes("2018278") ||
    msg.includes("2018001") ||
    msg.includes("2018028") ||
    msg.includes("(#10)") ||
    msg.includes("(#190)") ||
    msg.includes("(#200)") ||
    msg.includes("error 10 ") ||
    msg.includes("error 190 ") ||
    msg.includes("error 200 ") ||
    msg.includes("code: 10") ||
    msg.includes("code: 190") ||
    msg.includes("code: 200") ||
    msg.includes("subcode: 33") ||
    msg.includes("subcode 33")
  ) {
    return true;
  }

  // 1. Ventana de 7 días expirada para Private Reply
  if (
    msg.includes("7-day window") ||
    msg.includes("outside the allowed window") ||
    msg.includes("window has expired")
  ) {
    return true;
  }

  // 2. Private Reply ya enviado a este comentario (límite de 1 DM por comentario)
  if (
    msg.includes("only one private reply is allowed") ||
    msg.includes("already replied") ||
    msg.includes("has already been replied to")
  ) {
    return true;
  }

  // 3. Contacto con DMs bloqueados o no alcanzable
  if (
    msg.includes("user cannot be messaged") ||
    msg.includes("not reachable") ||
    msg.includes("opted out") ||
    msg.includes("cannot message this user") ||
    msg.includes("messaging has been disabled") ||
    msg.includes("user is not available") ||
    msg.includes("person is not available")
  ) {
    return true;
  }

  // 4. Comentario eliminado o no existente
  if (
    msg.includes("does not exist") ||
    msg.includes("unsupported post request") ||
    msg.includes("cannot be loaded due to missing permissions")
  ) {
    return true;
  }

  // 5. Sesión / token inválido o revocado
  if (
    msg.includes("invalid oauth access token") ||
    msg.includes("error validating access token") ||
    msg.includes("session has expired")
  ) {
    return true;
  }

  return false;
}

export async function metaPublishPagePost(token: string, pageId: string, input: { message?: string; link?: string; photoUrl?: string }) {
  const body: Record<string, string> = {};
  if (input.message?.trim()) body.message = input.message.trim();
  if (input.link?.trim()) body.link = input.link.trim();
  if (input.photoUrl?.trim()) body.url = input.photoUrl.trim();
  return graph(`/${encodeURIComponent(pageId)}/${input.photoUrl ? "photos" : "feed"}`, token, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Publicação de imagem no perfil profissional do Instagram (contêiner + publicação). */
export async function metaPublishInstagramImage(token: string, instagramUserId: string, input: { imageUrl: string; caption?: string }) {
  const container = await graph(`/${encodeURIComponent(instagramUserId)}/media`, token, {
    method: "POST",
    body: JSON.stringify({ image_url: input.imageUrl, caption: input.caption?.trim() || undefined }),
  });
  if (!container?.id) throw new MetaApiError("A Meta não devolveu o contêiner do Instagram.", 502);
  return graph(`/${encodeURIComponent(instagramUserId)}/media_publish`, token, {
    method: "POST",
    body: JSON.stringify({ creation_id: container.id }),
  });
}

export async function metaListPageInsights(token: string, pageId: string, metrics: string[], options?: { since?: string; until?: string }) {
  return graph(`/${encodeURIComponent(pageId)}/insights${qs({
    metric: metrics.join(","),
    since: options?.since,
    until: options?.until,
  })}`, token, { method: "GET" });
}

export async function metaGetMediaInsights(token: string, mediaId: string, metrics: string[]) {
  const cleanToken = normalizeToken(token);
  const results = await Promise.allSettled(
    metrics.map(async (metric) => {
      const response = await graph(
        `/${encodeURIComponent(mediaId)}/insights${qs({ metric })}`,
        cleanToken,
        { method: "GET" },
      );
      return Array.isArray(response?.data) ? response.data : [];
    }),
  );
  const data = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  return {
    data,
    unavailable: results
      .map((result, index) => (result.status === "rejected" ? metrics[index] : null))
      .filter(Boolean),
  };
}

export async function metaListLeadForms(token: string, pageId: string, options?: { limit?: number }) {
  return graphCollection(`/${encodeURIComponent(pageId)}/leadgen_forms${qs({ limit: options?.limit ?? 50 })}`, token, 5);
}

export async function metaListFormLeads(token: string, formId: string, options?: { since?: string; until?: string; limit?: number }) {
  return graphCollection(`/${encodeURIComponent(formId)}/leads${qs({
    fields: "id,created_time,field_data,ad_id,form_id",
    since: options?.since,
    until: options?.until,
    limit: options?.limit ?? 100,
  })}`, token, 10);
}

/** Recursos de anúncios. Requer token de sistema/usuário com ads_read ou ads_management. */
export async function metaListAdAccounts(token: string) {
  return graphCollection(`/me/adaccounts${qs({ fields: "id,name,account_status,currency", limit: 50 })}`, token, 5);
}

export async function metaListAdCampaigns(token: string, adAccountId: string, options?: { limit?: number }) {
  const account = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
  return graphCollection(`/${encodeURIComponent(account)}/campaigns${qs({ fields: "id,name,status,effective_status,objective,updated_time", limit: options?.limit ?? 100 })}`, token, 10);
}

export async function metaListAdInsights(token: string, adAccountId: string, options?: { datePreset?: string; since?: string; until?: string; level?: string }) {
  const account = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
  return graph(`/${encodeURIComponent(account)}/insights${qs({ fields: "campaign_id,campaign_name,impressions,reach,clicks,spend,actions,ctr,cpc", date_preset: options?.datePreset ?? "last_7d", since: options?.since, until: options?.until, level: options?.level ?? "campaign" })}`, token, { method: "GET" });
}

export async function metaUpdateCampaignStatus(token: string, campaignId: string, status: "ACTIVE" | "PAUSED" | "ARCHIVED") {
  return graph(`/${encodeURIComponent(campaignId)}`, token, { method: "POST", body: JSON.stringify({ status }) });
}

/** Envia texto para um PSID (Messenger) ou IGSID (Instagram Direct) com fallback para tag HUMAN_AGENT quando autorizado. */
export async function metaSendText(
  token: string,
  recipientId: string,
  text: string,
  options?: { allowHumanAgentTag?: boolean },
) {
  console.log("[meta] enviando texto para:", recipientId);
  try {
    const json = await graph("/me/messages", token, {
      method: "POST",
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: "RESPONSE",
        message: { text },
      }),
    });
    console.log("[meta] resposta de envio:", JSON.stringify(json));
    // O MID precisa ser preservado sem sufixos: delivery/read webhooks usam
    // exatamente este valor para conciliar o estado da mensagem.
    return { key: { id: json?.message_id ?? null, remoteJid: recipientId, fromMe: true } };
  } catch (err: any) {
    const msg = String(err?.message || "").toLowerCase();
    const code = String(err?.code || "");
    const subcode = String(err?.subcode || err?.error_subcode || "");
    const isWindowExpired =
      code === "10" ||
      subcode === "2018028" ||
      subcode === "2018278" ||
      msg.includes("24 hour") ||
      msg.includes("window") ||
      msg.includes("outside the allowed window") ||
      msg.includes("human_agent");

    if (isWindowExpired && options?.allowHumanAgentTag) {
      console.log("[meta] janela padrão de 24h expirada, enviando com tag oficial HUMAN_AGENT (janela de 7 dias)...");
      const json = await graph("/me/messages", token, {
        method: "POST",
        body: JSON.stringify({
          recipient: { id: recipientId },
          messaging_type: "MESSAGE_TAG",
          tag: "HUMAN_AGENT",
          message: { text },
        }),
      });
      console.log("[meta] resposta de envio com HUMAN_AGENT:", JSON.stringify(json));
      return { key: { id: json?.message_id ?? null, remoteJid: recipientId, fromMe: true } };
    }
    throw err;
  }
}

/** Envia mídia por URL pública com suporte à janela estendida HUMAN_AGENT quando autorizada. */
export async function metaSendMedia(
  token: string,
  recipientId: string,
  params: { mediatype: "image" | "video" | "document" | "audio"; media: string; caption?: string },
  options?: { allowHumanAgentTag?: boolean },
) {
  let mediaUrl = params.media;
  if (mediaUrl.startsWith("data:")) {
    try {
      const { storeMediaObject, createR2DownloadUrl } = await import("@/lib/storage/r2.server");
      const commaIdx = mediaUrl.indexOf(",");
      const header = mediaUrl.slice(0, commaIdx);
      const mime = header.split(";")[0]?.replace(/^data:/, "") || "application/octet-stream";
      const ext = mime.split("/")[1]?.split("+")[0] || "bin";
      const b64 = mediaUrl.slice(commaIdx + 1);
      const buf = Buffer.from(b64, "base64");
      const stored = await storeMediaObject({
        companyId: (params as any).companyId || "system",
        bytes: buf,
        mimeType: mime,
        fileName: `meta_out_${Date.now()}.${ext}`,
      });
      mediaUrl = stored.storageUrl || createR2DownloadUrl(stored.storageKey, 3600);
    } catch (e: any) {
      console.error("[metaSendMedia] Error al subir data: URI a R2:", e?.message);
    }
  }

  const type =
    params.mediatype === "document" ? "file" :
    params.mediatype === "audio" ? "audio" :
    params.mediatype === "video" ? "video" : "image";

  let json: any;
  try {
    json = await graph("/me/messages", token, {
      method: "POST",
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: "RESPONSE",
        message: { attachment: { type, payload: { url: mediaUrl, is_reusable: true } } },
      }),
    });
  } catch (err: any) {
    const msg = String(err?.message || "").toLowerCase();
    const code = String(err?.code || "");
    const subcode = String(err?.subcode || err?.error_subcode || "");
    const isWindowExpired =
      code === "10" ||
      subcode === "2018028" ||
      subcode === "2018278" ||
      msg.includes("24 hour") ||
      msg.includes("window") ||
      msg.includes("outside the allowed window") ||
      msg.includes("human_agent");

    if (isWindowExpired && options?.allowHumanAgentTag) {
      console.log("[meta] janela padrão de 24h expirada para mídia, enviando com tag HUMAN_AGENT...");
      json = await graph("/me/messages", token, {
        method: "POST",
        body: JSON.stringify({
          recipient: { id: recipientId },
          messaging_type: "MESSAGE_TAG",
          tag: "HUMAN_AGENT",
          message: { attachment: { type, payload: { url: mediaUrl, is_reusable: true } } },
        }),
      });
    } else {
      throw err;
    }
  }

  if (params.caption) {
    try { await metaSendText(token, recipientId, params.caption, options); } catch { /* best-effort */ }
  }
  return { key: { id: json?.message_id ?? null, remoteJid: recipientId, fromMe: true } };
}

/** "Digitando..." — Meta aceita typing_on / typing_off / mark_seen. */
export async function metaSendPresence(
  token: string,
  recipientId: string,
  presence: "composing" | "paused" | "available",
) {
  const action = presence === "composing" ? "typing_on" : presence === "paused" ? "typing_off" : "mark_seen";
  return graph("/me/messages", token, {
    method: "POST",
    body: JSON.stringify({ recipient: { id: recipientId }, sender_action: action }),
  });
}

/** Nome e foto do contato (quando a política da Meta permite). */
export async function metaFetchProfile(
  token: string,
  userId: string,
  channel?: "instagram" | "messenger",
) {
  const cleanToken = normalizeToken(token);
  const isIgToken = isInstagramToken(cleanToken);
  const isIgChannel = channel === "instagram" || isIgToken;
  const isMsgChannel = channel === "messenger";

  const formatInstagram = (json: any) => {
    const rawName = typeof json?.name === "string" ? json.name.trim() : null;
    const rawUsername = typeof json?.username === "string" ? json.username.trim() : null;
    let name: string | null = null;
    if (rawName && rawUsername) {
      name = rawName.toLowerCase() === rawUsername.toLowerCase()
        ? `@${rawUsername}`
        : `${rawName} (@${rawUsername})`;
    } else if (rawUsername) {
      name = `@${rawUsername}`;
    } else if (rawName) {
      name = rawName;
    }
    const picture = (json?.profile_pic || json?.profile_picture_url || null) as string | null;
    return { name, picture };
  };

  const formatMessenger = (json: any) => {
    const fullName = json?.name || (json?.first_name ? `${json.first_name}${json.last_name ? ` ${json.last_name}` : ""}`.trim() : null);
    const picture = (json?.profile_pic || json?.profile_picture_url || null) as string | null;
    return { name: fullName || null, picture };
  };

  // 1. Canal Instagram: InstagramScopedID aceita exclusivamente name, username e profile_pic (first_name/last_name causam erro #100)
  if (isIgChannel) {
    try {
      const json = await graph(
        `/${encodeURIComponent(userId)}?fields=name,username,profile_pic`,
        cleanToken,
        { method: "GET" },
      );
      const res = formatInstagram(json);
      if (res.name || res.picture) return res;
    } catch (err: any) {
      try {
        const json2 = await graph(
          `/${encodeURIComponent(userId)}?fields=username,profile_pic`,
          cleanToken,
          { method: "GET" },
        );
        const res2 = formatInstagram(json2);
        if (res2.name || res2.picture) return res2;
      } catch (err2: any) {
        console.warn(`[metaFetchProfile] Perfil restrito ou indisponível no Instagram (${userId}):`, err2?.message || err?.message);
      }
    }
    return { name: null, picture: null };
  }

  // 2. Canal Messenger: User PSID aceita name, first_name, last_name, profile_pic (username causa erro #100)
  if (isMsgChannel) {
    try {
      const json = await graph(
        `/${encodeURIComponent(userId)}?fields=name,first_name,last_name,profile_pic`,
        cleanToken,
        { method: "GET" },
      );
      const res = formatMessenger(json);
      if (res.name || res.picture) return res;
    } catch (err: any) {
      try {
        const json2 = await graph(
          `/${encodeURIComponent(userId)}?fields=name,profile_pic`,
          cleanToken,
          { method: "GET" },
        );
        const res2 = formatMessenger(json2);
        if (res2.name || res2.picture) return res2;
      } catch (err2: any) {
        console.warn(`[metaFetchProfile] Perfil restrito ou indisponível no Messenger (${userId}):`, err2?.message || err?.message);
      }
    }
    return { name: null, picture: null };
  }

  // 3. Canal não especificado: tenta campos compatíveis com Instagram primeiro, depois Messenger
  try {
    const json = await graph(
      `/${encodeURIComponent(userId)}?fields=name,username,profile_pic`,
      cleanToken,
      { method: "GET" },
    );
    const res = formatInstagram(json);
    if (res.name || res.picture) return res;
  } catch {
    try {
      const json2 = await graph(
        `/${encodeURIComponent(userId)}?fields=name,first_name,last_name,profile_pic`,
        cleanToken,
        { method: "GET" },
      );
      const res2 = formatMessenger(json2);
      if (res2.name || res2.picture) return res2;
    } catch (err: any) {
      console.warn(`[metaFetchProfile] Falha ao resolver perfil genérico Meta (${userId}):`, err?.message);
    }
  }

  return { name: null, picture: null };
}

/** Lista as Páginas do Facebook disponíveis em um User Token. */
export async function metaListPages(token: string) {
  const cleanToken = normalizeToken(token);
  if (isInstagramToken(cleanToken)) return [];
  try {
    const accounts = await graph(`/me/accounts?fields=id,name,access_token&limit=50`, cleanToken, { method: "GET" });
    return (accounts?.data ?? []).map((p: any) => ({
      id: String(p.id),
      name: (p.name || null) as string | null,
    }));
  } catch {
    return [];
  }
}

/** Valida o token e retorna dados da página/conta (+ token efetivo da Página). */
export async function metaFetchPage(token: string, pageId?: string | null) {
  const cleanToken = normalizeToken(token);

  if (isInstagramToken(cleanToken)) {
    let json: any;
    try {
      json = await graph(`/me?fields=user_id,username,name`, cleanToken, { method: "GET" });
    } catch (e) {
      if (e instanceof MetaApiError && e.status === 400) json = await graph(`/me`, cleanToken, { method: "GET" });
      else throw e;
    }
    return {
      id: String(json?.user_id ?? json?.id ?? ""),
      name: (json?.name || json?.username || null) as string | null,
      token: cleanToken,
      instagramId: String(json?.user_id ?? json?.id ?? ""),
      instagramName: (json?.username || json?.name || null) as string | null,
    };
  }

  // Token do Facebook: pode ser User Token ou Page Token.
  // /me/accounts devolve as Páginas e seus Page Access Tokens (funciona com User Token).
  let accountsError: unknown = null;
  try {
    const accounts = await graph(`/me/accounts?fields=id,name,access_token&limit=50`, cleanToken, { method: "GET" });
    const pages = accounts?.data ?? [];
    const page = pageId ? pages.find((p: any) => String(p.id) === String(pageId)) : pages[0];
    if (pageId && !page) {
      throw new MetaApiError("A Página selecionada não está disponível neste token.", 400);
    }
    if (page?.id) {
      const pageToken = String(page.access_token || cleanToken);
      let instagramId: string | null = null;
      let instagramName: string | null = null;
      try {
        const linked = await graph(`/${encodeURIComponent(page.id)}?fields=instagram_business_account{id,username}`, pageToken, { method: "GET" });
        instagramId = linked?.instagram_business_account?.id ? String(linked.instagram_business_account.id) : null;
        instagramName = (linked?.instagram_business_account?.username || null) as string | null;
      } catch {
        // A Página sem Instagram vinculado ou sem permissão continua válida para Messenger.
      }
      return {
        id: String(page.id),
        name: (page.name || null) as string | null,
        token: pageToken,
        instagramId,
        instagramName,
      };
    }
    throw new MetaApiError(
      "Nenhuma Página foi encontrada neste token. Gere-o novamente incluindo pages_show_list, pages_messaging, pages_manage_metadata e pages_read_engagement.",
      400,
    );
  } catch (error) {
    accountsError = error;
    /* segue para /me — provavelmente já é um Page Token */
  }


  const accountsMessage = accountsError instanceof Error ? accountsError.message : "";
  const isPageToken = /nonexisting field \(accounts\)|unknown path components.*accounts/i.test(accountsMessage);
  if (accountsError && !isPageToken) {
    if (/pages_read_engagement|Page Public (Content|Metadata) Access/i.test(accountsMessage)) {
      throw new MetaApiError(
        "O token do Messenger está sem permissões. Gere um novo token da Página com pages_show_list, pages_messaging, pages_manage_metadata e pages_read_engagement.",
        400,
      );
    }
    throw accountsError;
  }

  let json: any;
  try {
    json = await graph(`/me?fields=id,name`, cleanToken, { method: "GET" });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (/pages_read_engagement|Page Public (Content|Metadata) Access/i.test(message)) {
      throw new MetaApiError(
        "O token do Messenger está sem permissões. Gere um novo token da Página com pages_show_list, pages_messaging, pages_manage_metadata e pages_read_engagement.",
        400,
      );
    }
    if (accountsError instanceof MetaApiError) throw accountsError;
    throw e;
  }
  return {
    id: String(json?.id ?? ""),
    name: (json?.name || null) as string | null,
    token: cleanToken,
    instagramId: null,
    instagramName: null,
  };
}


/** Assina o app nos eventos de mensagem da Página / conta IG. Sem isso a Meta não envia webhooks. */
export async function metaSubscribePage(token: string, pageId: string, _options?: { instagram?: boolean }) {
  const cleanToken = normalizeToken(token);
  // O tipo de token decide o endpoint: campos de IG (comments, mentions) não existem
  // numa Página e fazem a Meta rejeitar a assinatura inteira.
  const ig = isInstagramToken(cleanToken);
  const fields = ig
    ? "messages,messaging_postbacks,message_reactions,comments,mentions"
    : "messages,messaging_postbacks,messaging_referrals,messaging_optins,message_deliveries,message_reads,message_reactions,feed,leadgen";
  const path = ig
    ? `/me/subscribed_apps?subscribed_fields=${fields}`
    : `/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=${fields}`;
  try {
    const json = await graph(path, cleanToken, { method: "POST" });
    return { ok: json?.success !== false, error: null as string | null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Falha ao assinar webhooks." };
  }
}

/** Envia reação a uma mensagem no Messenger / Instagram Direct / WhatsApp Cloud API. */
export async function metaSendReaction(token: string, recipientId: string, messageId: string, emoji: string) {
  const cleanToken = normalizeToken(token);
  const cleanTo = recipientId.replace(/\D/g, "");
  
  if (messageId.startsWith("wamid.") || /^\d+$/.test(cleanTo)) {
    try {
      const json = await graph("/me/messages", cleanToken, {
        method: "POST",
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanTo,
          type: "reaction",
          reaction: {
            message_id: messageId,
            emoji: emoji || "",
          },
        }),
      });
      return { ok: true, json };
    } catch (e: any) {
      console.warn("[meta] erro ao enviar reação WhatsApp Cloud API:", e?.message);
    }
  }

  // Fallback Messenger / Instagram Direct
  const json = await graph("/me/messages", cleanToken, {
    method: "POST",
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: {
        reaction: emoji ? { action: "react", emoji } : { action: "unreact" },
      },
    }),
  }).catch(() => null);
  return { ok: true, json };
}

