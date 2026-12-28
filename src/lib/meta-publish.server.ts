// Servidor para publicação de conteúdo e leitura de feed na Meta (Instagram e Facebook).
// Utiliza a Content Publishing API oficial da Meta (Graph API v25.0).

const GRAPH_FB = "https://graph.facebook.com/v25.0";
const GRAPH_IG = "https://graph.instagram.com/v25.0";

export function resolveMetaPublishGraphBase(token: string): string {
  const t = cleanToken(token);
  return /^IG(AA|QV|QW)/i.test(t) ? GRAPH_IG : GRAPH_FB;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanToken(token: string): string {
  return token
    .normalize("NFKC")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "");
}

async function graphPost(path: string, token: string, bodyParams: Record<string, any>) {
  const t = cleanToken(token);
  const base = resolveMetaPublishGraphBase(t);
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(bodyParams)) {
    if (v !== undefined && v !== null) search.set(k, String(v));
  }
  search.set("access_token", t);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: search.toString(),
    signal: AbortSignal.timeout(60_000),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) {
    const msg = json?.error?.message || `Erro HTTP ${res.status}`;
    console.error("[meta-publish] Erro POST:", path, msg);
    throw new Error(msg);
  }
  return json;
}

async function graphGet(path: string, token: string, queryParams: Record<string, string> = {}) {
  const t = cleanToken(token);
  const base = resolveMetaPublishGraphBase(t);
  const url = new URL(`${base}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [k, v] of Object.entries(queryParams)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set("access_token", t);

  const res = await fetch(url.toString(), {
    method: "GET",
    signal: AbortSignal.timeout(20_000),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) {
    const msg = json?.error?.message || `Erro HTTP ${res.status}`;
    console.error("[meta-publish] Erro GET:", path, msg);
    throw new Error(msg);
  }
  return json;
}

/** Aguarda o container da Meta terminar o processamento de imagem/vídeo. */
async function waitForContainer(containerId: string, token: string, maxTries = 20, intervalMs = 2500) {
  for (let attempt = 0; attempt < maxTries; attempt++) {
    const statusResp = await graphGet(containerId, token, { fields: "status_code,status" });
    const code = statusResp?.status_code;
    if (code === "FINISHED") return;
    if (code === "ERROR" || code === "EXPIRED") {
      throw new Error(`Falha no processamento da mídia pela Meta: ${statusResp?.status || code}`);
    }
    await sleep(intervalMs);
  }
  throw new Error("Tempo esgotado aguardando o processamento da mídia pelo Instagram.");
}

/** Publica o container final no Instagram. */
async function publishContainer(igUserId: string, containerId: string, token: string) {
  const maxTries = 5;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
      return await graphPost(`${igUserId}/media_publish`, token, { creation_id: containerId });
    } catch (e: any) {
      const msg = e?.message ?? "";
      const notReady = /media id is not available|not ready|processing/i.test(msg);
      if (!notReady || attempt === maxTries - 1) throw e;
      await sleep(2500 + attempt * 1000);
    }
  }
  throw new Error("A mídia não pôde ser publicada após várias tentativas.");
}

/** Consulta el permalink real de una publicación de Instagram (timeout corto, nunca rompe el publish). */
export async function metaFetchInstagramPermalink(token: string, mediaId: string): Promise<string | null> {
  try {
    const t = cleanToken(token);
    const base = resolveMetaPublishGraphBase(t);
    const url = new URL(`${base}/${encodeURIComponent(mediaId)}`);
    url.searchParams.set("fields", "permalink");
    url.searchParams.set("access_token", t);
    const res = await fetch(url.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => ({}));
    return typeof json?.permalink === "string" && json.permalink.startsWith("http")
      ? json.permalink
      : null;
  } catch {
    return null;
  }
}

/** Publica uma imagem no feed do Instagram. */
export async function metaPublishInstagramPhoto(
  token: string,
  igUserId: string,
  imageUrl: string,
  caption?: string,
) {
  const container = await graphPost(`${igUserId}/media`, token, {
    image_url: imageUrl,
    caption: caption || undefined,
  });
  if (!container?.id) throw new Error("A Meta não retornou o identificador do container da imagem.");

  await waitForContainer(container.id, token, 15, 2000);
  const publishResp = await publishContainer(igUserId, container.id, token);
  const id = String(publishResp?.id || container.id);
  const permalink = await metaFetchInstagramPermalink(token, id);
  return { id, permalink, success: true };
}

/** Crea un contenedor Reels en Instagram sin bloquear esperando el procesamiento completo. */
export async function metaCreateInstagramVideoContainer(
  token: string,
  igUserId: string,
  videoUrl: string,
  caption?: string,
  coverUrl?: string,
): Promise<{ containerId: string }> {
  const container = await graphPost(`${igUserId}/media`, token, {
    media_type: "REELS",
    video_url: videoUrl,
    caption: caption || undefined,
    cover_url: coverUrl || undefined,
  });
  if (!container?.id) throw new Error("A Meta não retornou o identificador do container do vídeo.");
  return { containerId: String(container.id) };
}

/** Chequea el estado de un contenedor Reels; publica si ya está FINISHED o devuelve processing. */
export async function metaCheckAndPublishInstagramContainer(
  token: string,
  igUserId: string,
  containerId: string,
): Promise<
  | { state: "processing" }
  | { state: "published"; id: string; permalink: string | null }
> {
  const statusResp = await graphGet(containerId, token, { fields: "status_code,status" });
  const code = String(statusResp?.status_code || "").toUpperCase();

  if (code === "ERROR" || code === "EXPIRED") {
    throw new Error(`Falha no processamento da mídia pela Meta: ${statusResp?.status || code}`);
  }

  if (code === "PUBLISHED") {
    const permalink = await metaFetchInstagramPermalink(token, containerId);
    return { state: "published", id: containerId, permalink };
  }

  if (code !== "FINISHED") {
    return { state: "processing" };
  }

  const publishResp = await publishContainer(igUserId, containerId, token);
  const id = String(publishResp?.id || containerId);
  const permalink = await metaFetchInstagramPermalink(token, id);
  return { state: "published", id, permalink };
}

/** Publica um vídeo ou Reels no Instagram (wrapper síncrono legado limitado a 30s para evitar HTTP 524). */
export async function metaPublishInstagramVideo(
  token: string,
  igUserId: string,
  videoUrl: string,
  caption?: string,
  coverUrl?: string,
) {
  const { containerId } = await metaCreateInstagramVideoContainer(token, igUserId, videoUrl, caption, coverUrl);

  // Limite de 30s (12 x 2.5s) para evitar timeout 524 no Cloudflare Worker; vídeos longos devem usar a fila assíncrona.
  await waitForContainer(containerId, token, 12, 2500);
  const publishResp = await publishContainer(igUserId, containerId, token);
  const id = String(publishResp?.id || containerId);
  const permalink = await metaFetchInstagramPermalink(token, id);
  return { id, permalink, success: true };
}

/** Publica uma postagem de texto, imagem ou vídeo nativo em alta resolução na Página do Facebook. */
export async function metaPublishFacebookPost(
  token: string,
  pageId: string,
  message: string,
  linkOrImageUrl?: string,
  mediaType?: "image" | "video" | "carousel" | "text" | string,
) {
  const params: Record<string, any> = { message };
  if (linkOrImageUrl) {
    const normalizedType = String(mediaType || "").toLowerCase();
    const isImage =
      normalizedType === "image" ||
      (!normalizedType && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(linkOrImageUrl));
    const isVideo =
      normalizedType === "video" ||
      (!normalizedType && /\.(mp4|mov|webm)(\?|$)/i.test(linkOrImageUrl));

    if (isImage) {
      params.url = linkOrImageUrl;
      return graphPost(`${pageId}/photos`, token, params);
    }
    if (isVideo) {
      return graphPost(`${pageId}/videos`, token, {
        description: message,
        file_url: linkOrImageUrl,
      });
    }
    params.link = linkOrImageUrl;
  }
  return graphPost(`${pageId}/feed`, token, params);
}

export type FeedPost = {
  id: string;
  caption?: string | null;
  media_type?: string;
  media_url?: string;
  permalink?: string;
  thumbnail_url?: string;
  timestamp?: string;
  like_count?: number;
  comments_count?: number;
};

/** Lista as últimas publicações da conta profissional do Instagram. */
export async function metaFetchInstagramFeed(
  token: string,
  igUserId: string,
  limit = 24,
): Promise<FeedPost[]> {
  try {
    const json = await graphGet(`${igUserId}/media`, token, {
      fields: "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count",
      limit: String(limit),
    });
    return (json?.data || []) as FeedPost[];
  } catch (e: any) {
    console.warn("[meta-publish] Erro ao buscar feed do Instagram:", e?.message);
    return [];
  }
}

/** Lista as últimas postagens da Página do Facebook. */
export async function metaFetchFacebookFeed(
  token: string,
  pageId: string,
  limit = 25,
) {
  try {
    const json = await graphGet(`${pageId}/posts`, token, {
      fields: "id,message,created_time,permalink_url,full_picture",
      limit: String(limit),
    });
    return (json?.data || []).map((p: any) => ({
      id: p.id,
      caption: p.message || null,
      media_type: p.full_picture ? "IMAGE" : "STATUS",
      media_url: p.full_picture || null,
      permalink: p.permalink_url || null,
      timestamp: p.created_time || null,
      like_count: 0,
      comments_count: 0,
    })) as FeedPost[];
  } catch (e: any) {
    console.warn("[meta-publish] Erro ao buscar feed do Facebook:", e?.message);
    return [];
  }
}
