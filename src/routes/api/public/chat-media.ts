import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";

const allowLegacyV1 = () => process.env.MEDIA_ALLOW_LEGACY_V1 === "true";

function getMediaSigningSecret(): string {
  const dedicated = (
    process.env.MEDIA_SIGNING_SECRET ||
    (process.env as any)?.["MEDIA_SIGNING_SECRET"] ||
    ""
  ).trim();
  if (dedicated) return dedicated;
  throw new Error("MEDIA_SIGNING_SECRET no está configurado en el servidor.");
}

function getVerificationSecrets(): string[] {
  const set = new Set<string>();
  const add = (v?: string | null) => {
    const t = (v || "").trim();
    if (t) set.add(t);
  };
  add(process.env.MEDIA_SIGNING_SECRET || (process.env as any)?.["MEDIA_SIGNING_SECRET"]);
  if (allowLegacyV1()) {
    add(process.env.MEDIA_SIGNING_SECRET_PREVIOUS);
  }
  return Array.from(set);
}

export function generateMediaToken(
  messageId: string,
  companyId?: string,
  ttlMs = 86400000,
): { sig: string; exp: number } {
  const exp = Date.now() + ttlMs;
  const secret = getMediaSigningSecret();
  const payload = companyId ? `${messageId}:${companyId}:${exp}` : `${messageId}:${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return { sig, exp };
}

function verifyMediaToken(
  messageId: string,
  companyId: string,
  sig: string,
  expStr: string,
): { valid: boolean; legacyV1: boolean } {
  if (!messageId || !sig || !expStr) return { valid: false, legacyV1: false };
  const exp = parseInt(expStr, 10);
  if (isNaN(exp) || exp < Date.now()) return { valid: false, legacyV1: false };
  if (!/^[a-f0-9]{64}$/i.test(sig)) return { valid: false, legacyV1: false };

  const candidateSecrets = getVerificationSecrets();
  const b = Buffer.from(sig, "hex");

  // v2 (preferido): vincula messageId + companyId + exp
  if (companyId) {
    for (const sec of candidateSecrets) {
      const expectedV2 = createHmac("sha256", sec)
        .update(`${messageId}:${companyId}:${exp}`)
        .digest("hex");
      const a = Buffer.from(expectedV2, "hex");
      if (a.length === b.length && timingSafeEqual(a, b)) {
        return { valid: true, legacyV1: false };
      }
    }
  }

  // Ventana de transición explícita (fail-closed): solo aceptar v1 si MEDIA_ALLOW_LEGACY_V1 === "true"
  if (!companyId && allowLegacyV1()) {
    for (const sec of candidateSecrets) {
      const expectedV1 = createHmac("sha256", sec)
        .update(`${messageId}:${exp}`)
        .digest("hex");
      const a1 = Buffer.from(expectedV1, "hex");
      if (a1.length === b.length && timingSafeEqual(a1, b)) {
        return { valid: true, legacyV1: true };
      }
    }
  }

  return { valid: false, legacyV1: false };
}

const ACTIVE_MIME_RE = /(?:^|[;\s])(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|application\/xml|text\/xml|text\/javascript|application\/javascript|application\/x-javascript)/i;

function buildUpstreamMediaResponse(
  upstream: Response,
  sourceHint: string,
  fallbackMime?: string | null,
  downloadName?: string | null,
  bodyOverride?: Uint8Array | ArrayBuffer | null,
  headOnly = false,
): Response {
  let contentType = upstream.headers.get("content-type") || fallbackMime || "application/octet-stream";
  if (contentType === "application/octet-stream" && fallbackMime && fallbackMime !== "application/octet-stream") {
    contentType = fallbackMime;
  }
  if (sourceHint.includes(".ogg") && (!contentType || contentType === "application/octet-stream")) {
    contentType = "audio/ogg; codecs=opus";
  }
  if ((sourceHint.includes(".webp") || fallbackMime === "image/webp") && (!contentType || contentType === "application/octet-stream")) {
    contentType = "image/webp";
  }
  const isActiveMime = ACTIVE_MIME_RE.test(contentType);
  const safeContentType = isActiveMime ? "application/octet-stream" : contentType;

  const isPdfMime = safeContentType.toLowerCase().startsWith("application/pdf");
  const headers = new Headers();
  headers.set("Content-Type", safeContentType);
  headers.set("X-Content-Type-Options", "nosniff");
  // Chrome bloquea el visor integrado de PDF dentro de <iframe> si la respuesta lleva CSP `sandbox`.
  headers.set(
    "Content-Security-Policy",
    isPdfMime ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox",
  );
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("Vary", "Cookie");

  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);

  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);

  if (downloadName) {
    headers.set("Content-Disposition", `attachment; filename="${encodeURIComponent(downloadName)}"`);
  } else if (isActiveMime) {
    headers.set("Content-Disposition", "attachment");
  } else {
    headers.set("Content-Disposition", "inline");
  }

  if (headOnly) {
    try {
      void upstream.body?.cancel();
    } catch {
      // ignore
    }
    return new Response(null, { status: upstream.status, headers });
  }

  if (bodyOverride) {
    headers.set("Content-Length", String(bodyOverride.byteLength));
    return new Response(bodyOverride as BodyInit, { status: upstream.status, headers });
  }

  return new Response(upstream.body, { status: upstream.status, headers });
}

const EPHEMERAL_PROVIDER_HOST_RE = /(?:media\.d-api\.cloud|backblazeb2\.com|lookaside\.fbsbx\.com|cdninstagram\.com|fbcdn\.net)/i;
const MAX_AUTO_ARCHIVE_BYTES = 20 * 1024 * 1024;

async function tryProxyStream(
  targetUrl: string,
  req: Request,
  fallbackMime?: string | null,
  downloadName?: string | null,
  method: "GET" | "HEAD" = "GET",
): Promise<Response | null> {
  const { fetchSafeWithRedirects } = await import("@/lib/storage/media-fetch.server");

  const fetchHeaders: Record<string, string> = {};
  const range = method === "GET" ? req.headers.get("range") : null;
  if (range) {
    fetchHeaders["Range"] = range;
  }

  let fetched = await fetchSafeWithRedirects(targetUrl, {
    method,
    headers: fetchHeaders,
    maxHops: 2,
    timeoutMs: 25_000,
  });
  let upstream = fetched.response;

  if ((!upstream || (!upstream.ok && upstream.status !== 206)) && range) {
    fetched = await fetchSafeWithRedirects(targetUrl, {
      method,
      maxHops: 2,
      timeoutMs: 25_000,
    });
    upstream = fetched.response;
  }

  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    return null;
  }

  return buildUpstreamMediaResponse(upstream, fetched.finalUrl || targetUrl, fallbackMime, downloadName, null, method === "HEAD");
}

function respondBase64Data(
  dataUri: string,
  fallbackMime?: string | null,
  downloadName?: string | null,
  headOnly = false,
): Response {
  const commaIdx = dataUri.indexOf(",");
  if (commaIdx === -1) return new Response("Invalid data URI", { status: 400 });
  const meta = dataUri.slice(0, commaIdx);
  const rawBase64 = dataUri.slice(commaIdx + 1);
  const mimeMatch = meta.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : (fallbackMime || "application/octet-stream");
  const isActiveMime = ACTIVE_MIME_RE.test(mime);
  const safeMime = isActiveMime ? "application/octet-stream" : mime;
  const buf = Buffer.from(rawBase64, "base64");

  const isPdfMime = safeMime.toLowerCase().startsWith("application/pdf");
  const headers = new Headers();
  headers.set("Content-Type", safeMime);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Security-Policy",
    isPdfMime ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox",
  );
  headers.set("Content-Length", String(buf.length));
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("Vary", "Cookie");

  if (downloadName) {
    headers.set("Content-Disposition", `attachment; filename="${encodeURIComponent(downloadName)}"`);
  } else if (isActiveMime) {
    headers.set("Content-Disposition", "attachment");
  } else {
    headers.set("Content-Disposition", "inline");
  }

  return new Response(headOnly ? null : buf, {
    status: 200,
    headers,
  });
}

async function handleChatMedia(request: Request, method: "GET" | "HEAD"): Promise<Response> {
        const url = new URL(request.url);
        const messageId = url.searchParams.get("id") || "";
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId);
        if (!isUuid) {
          return new Response("Invalid message id", { status: 400 });
        }

        const isDownload = url.searchParams.get("download") === "1" || url.searchParams.has("download");
        const customFilename = url.searchParams.get("filename") || null;

        const sig = url.searchParams.get("sig") || "";
        const exp = url.searchParams.get("exp") || "";
        const cid = url.searchParams.get("cid") || "";
        const authHeader = request.headers.get("authorization") || "";

        // Blindaje Multi-Tenant: acepta (1) HMAC v2 vigente, (2) cookie HttpOnly de sesión multimedia, o (3) Bearer JWT
        const tokenCheck = verifyMediaToken(messageId, cid, sig, exp);
        const isHmacValid = tokenCheck.valid;
        let authorizedCompanyId: string | null = tokenCheck.valid && !tokenCheck.legacyV1 ? cid : null;

        if (!isHmacValid) {
          const { verifyMediaSessionFromRequest } = await import("@/lib/storage/media-session.server");
          const cookieSession = verifyMediaSessionFromRequest(request);
          if (cookieSession?.companyId) {
            authorizedCompanyId = cookieSession.companyId;
          }
        }

        if (!authorizedCompanyId && !isHmacValid) {
          if (!authHeader.startsWith("Bearer ")) {
            return new Response("Unauthorized", { status: 401 });
          }
          const jwtToken = authHeader.replace("Bearer ", "").trim();
          const { createClient } = await import("@supabase/supabase-js");
          const sbUrl = (
            process.env.EXTERNAL_SUPABASE_URL ||
            (process.env.SUPABASE_URL && !process.env.SUPABASE_URL.includes("llnfjhqdeeuscyqzoqfz")
              ? process.env.SUPABASE_URL
              : "")
          ).trim();
          const sbKey = (
            process.env.EXTERNAL_SUPABASE_ANON_KEY ||
            (process.env.SUPABASE_PUBLISHABLE_KEY && !process.env.SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_AWtQzPmKl")
              ? process.env.SUPABASE_PUBLISHABLE_KEY
              : "")
          ).trim();
          if (!sbUrl || !sbKey) {
            console.error("[chat-media] Missing EXTERNAL_SUPABASE_URL or EXTERNAL_SUPABASE_ANON_KEY");
            return new Response("Server misconfigured", { status: 500 });
          }
          const sbAuth = createClient(sbUrl, sbKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              headers: {
                Authorization: `Bearer ${jwtToken}`,
              },
            },
          });
          const { data: claimsData, error: claimsErr } = await sbAuth.auth.getClaims(jwtToken);
          const userId = claimsData?.claims?.sub;
          if (claimsErr || !userId) {
            return new Response("Unauthorized", { status: 401 });
          }
          const { resolveCompanyIdCached } = await import("@/lib/company-cache");
          authorizedCompanyId = await resolveCompanyIdCached(sbAuth, userId).catch(() => null);
          if (!authorizedCompanyId) {
            return new Response("Forbidden", { status: 403 });
          }
        }

        if (!authorizedCompanyId && !allowLegacyV1()) {
          return new Response("Unauthorized", { status: 401 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // 1) Chequear message_attachments (Google Drive si cold_drive; si no, Cloudflare R2)
        let attQuery = (supabaseAdmin as any)
          .from("message_attachments")
          .select("id,kind,storage_key,storage_url,provider_url,mime_type,file_name,company_id,storage_tier,cold_storage_file_id,storage_account_id")
          .eq("mensagem_id", messageId);
        if (authorizedCompanyId) {
          attQuery = attQuery.eq("company_id", authorizedCompanyId);
        }
        const { data: attachment } = await attQuery.order("created_at", { ascending: true }).limit(1).maybeSingle();

        // 2) Chequear tabla mensagens
        let msgQuery = supabaseAdmin
          .from("mensagens")
          .select("id,company_id,instance_id,numero,provider,texto,midia_url,midia_tipo,midia_mime,midia_nome,whatsapp_message_id,raw_payload")
          .eq("id", messageId);
        if (authorizedCompanyId) {
          msgQuery = msgQuery.eq("company_id", authorizedCompanyId);
        }
        const { data: msg } = await msgQuery.maybeSingle();

        if (!attachment && !msg) {
          return new Response("Not found", { status: 404 });
        }

        const fallbackMime =
          msg?.midia_mime ||
          attachment?.mime_type ||
          (msg?.midia_tipo === "sticker" || attachment?.kind === "sticker"
            ? "image/webp"
            : msg?.midia_tipo === "audio" || attachment?.kind === "audio"
            ? "audio/ogg"
            : msg?.midia_tipo === "image" || attachment?.kind === "image"
            ? "image/jpeg"
            : "application/octet-stream");
        const downloadFileName = customFilename || msg?.midia_nome || attachment?.file_name || "archivo";

        // Si el archivo ya fue archivado (>30d) a Google Drive, servirlo desde Drive;
        // si todavía existe copia en R2 y Drive falla, caer a R2 sin romper la reproducción.
        if (attachment?.storage_tier === "cold_drive" && attachment?.cold_storage_file_id) {
          try {
            const { fetchGoogleDriveFileResponse } = await import("@/lib/storage/google-drive-vault.server");
            let driveRes = await fetchGoogleDriveFileResponse(
              attachment.cold_storage_file_id,
              method === "GET" ? request.headers.get("range") : null,
            );
            if (driveRes.status === 416 && request.headers.get("range")) {
              driveRes = await fetchGoogleDriveFileResponse(attachment.cold_storage_file_id, null);
            }
            if (driveRes && (driveRes.ok || driveRes.status === 206)) {
              return buildUpstreamMediaResponse(
                driveRes,
                downloadFileName,
                fallbackMime,
                isDownload ? downloadFileName : null,
                null,
                method === "HEAD",
              );
            }
            if (!attachment?.storage_key) {
              return new Response("Media upstream error", { status: driveRes?.status || 502 });
            }
          } catch (driveErr) {
            console.warn("[chat-media] Google Drive cold_drive read warning:", driveErr);
            if (!attachment?.storage_key) {
              return new Response("Media upstream error", { status: 502 });
            }
          }
        }

        // Caso R2 con storage_key: redirigir 302 directo al Edge de R2 para tipos seguros con MIME real (0 bytes en servidor),
        // manteniendo proxy para descargas forzadas, MIMEs activos, octet-stream (Safari) o HEAD.
        if (attachment?.storage_key) {
          const { resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
          const storageAccountId = (attachment as any)?.storage_account_id || null;
          const downloadUrl = await resolveR2DownloadUrlAsync(attachment.storage_key, 3600, storageAccountId);
          const storedMime = String(attachment.mime_type || "").toLowerCase();
          const hasReliableMime = Boolean(storedMime) && storedMime !== "application/octet-stream";
          const isSafeDirectRedirect =
            method === "GET" &&
            !isDownload &&
            hasReliableMime &&
            !ACTIVE_MIME_RE.test(fallbackMime);

          if (isSafeDirectRedirect) {
            return new Response(null, {
              status: 302,
              headers: {
                Location: downloadUrl,
                "Cache-Control": "private, max-age=3000",
                Vary: "Cookie",
                "X-Content-Type-Options": "nosniff",
              },
            });
          }

          const proxied = await tryProxyStream(downloadUrl, request, fallbackMime, isDownload ? downloadFileName : null, method);
          if (proxied) return proxied;
          return new Response("Media upstream error", { status: 502 });
        }

        const serveDirectOrCatalog = async (candidate: string): Promise<Response | null> => {
          if (candidate.includes("/api/public/catalog-media")) {
            const { parseCatalogMediaUrl, resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
            const parsed = parseCatalogMediaUrl(candidate);
            if (!parsed) return null;
            const r2Url = await resolveR2DownloadUrlAsync(parsed.storageKey, 3600, parsed.storageAccountId);
            if (method === "GET" && !isDownload && !ACTIVE_MIME_RE.test(fallbackMime)) {
              return new Response(null, {
                status: 302,
                headers: {
                  Location: r2Url,
                  "Cache-Control": "private, max-age=3000",
                  Vary: "Cookie",
                  "X-Content-Type-Options": "nosniff",
                },
              });
            }
            return tryProxyStream(r2Url, request, fallbackMime, isDownload ? downloadFileName : null, method);
          }
          if (candidate.startsWith("data:")) {
            return respondBase64Data(candidate, fallbackMime, isDownload ? downloadFileName : null, method === "HEAD");
          }
          if (candidate.startsWith("http")) {
            // Auto-curación hacia R2: si es una URL efímera de proveedor sin storage_key,
            // la descargamos siguiendo 302 seguros, la servimos y la preservamos en R2 para siempre.
            const shouldAutoArchive =
              method === "GET" &&
              !request.headers.get("range") &&
              !attachment?.storage_key &&
              Boolean(msg?.company_id) &&
              EPHEMERAL_PROVIDER_HOST_RE.test(candidate);

            if (shouldAutoArchive && msg?.company_id) {
              const { fetchSafeWithRedirects, readResponseBytesCapped } = await import("@/lib/storage/media-fetch.server");
              const fetched = await fetchSafeWithRedirects(candidate, { maxHops: 2, timeoutMs: 25_000 });
              const upstream = fetched.response;
              if (!upstream || (!upstream.ok && upstream.status !== 206)) {
                return null; // caer a Paso 3 (dapiDownloadMedia / metaWaDownloadMedia)
              }
              const declaredLen = Number(upstream.headers.get("content-length") || 0);
              if (!Number.isFinite(declaredLen) || declaredLen <= MAX_AUTO_ARCHIVE_BYTES) {
                const bytes = await readResponseBytesCapped(upstream, MAX_AUTO_ARCHIVE_BYTES);
                if (bytes && bytes.byteLength > 0) {
                  const resolvedMime = upstream.headers.get("content-type") || fallbackMime;
                  try {
                    const { storeMediaObject } = await import("@/lib/storage/r2.server");
                    const stored = await storeMediaObject({
                      companyId: msg.company_id,
                      bytes,
                      mimeType: resolvedMime,
                      fileName: downloadFileName,
                    });
                    if (attachment?.id) {
                      await (supabaseAdmin as any)
                        .from("message_attachments")
                        .update({
                          storage_tier: "hot_r2",
                          storage_account_id: stored.storageAccountId ?? null,
                          storage_key: stored.storageKey,
                          storage_url: stored.storageUrl,
                          mime_type: stored.mimeType,
                          file_name: stored.fileName,
                          size_bytes: stored.sizeBytes,
                          sha256: stored.sha256,
                        })
                        .eq("id", attachment.id)
                        .eq("company_id", msg.company_id);
                    } else {
                      await (supabaseAdmin as any).from("message_attachments").upsert(
                        {
                          company_id: msg.company_id,
                          mensagem_id: msg.id,
                          attachment_key: stored.sha256,
                          kind: msg.midia_tipo || (resolvedMime.startsWith("image/") ? "image" : "document"),
                          storage_tier: "hot_r2",
                          storage_account_id: stored.storageAccountId ?? null,
                          storage_key: stored.storageKey,
                          storage_url: stored.storageUrl,
                          mime_type: stored.mimeType,
                          file_name: stored.fileName,
                          size_bytes: stored.sizeBytes,
                          sha256: stored.sha256,
                        },
                        { onConflict: "mensagem_id,attachment_key" },
                      );
                    }
                  } catch (archErr) {
                    console.warn("[chat-media] Auto-archive to R2 warning:", archErr);
                  }
                  return buildUpstreamMediaResponse(
                    upstream,
                    fetched.finalUrl || candidate,
                    fallbackMime,
                    isDownload ? downloadFileName : null,
                    bytes,
                    false,
                  );
                }
                return null;
              }
              return buildUpstreamMediaResponse(
                upstream,
                fetched.finalUrl || candidate,
                fallbackMime,
                isDownload ? downloadFileName : null,
                null,
                false,
              );
            }

            return tryProxyStream(candidate, request, fallbackMime, isDownload ? downloadFileName : null, method);
          }
          return null;
        };

        // Caso attachment con storage_url
        if (attachment?.storage_url) {
          const res = await serveDirectOrCatalog(attachment.storage_url);
          if (res) return res;
        }

        // Caso attachment con provider_url
        if (attachment?.provider_url) {
          const res = await serveDirectOrCatalog(attachment.provider_url);
          if (res) return res;
        }

        // Caso mensagens.raw_payload
        const rawUrl = (msg?.raw_payload as any)?.data?.media_url || (msg?.raw_payload as any)?.data?.media_data?.early_media_url;
        if (rawUrl && typeof rawUrl === "string" && rawUrl.startsWith("http")) {
          const res = await serveDirectOrCatalog(rawUrl);
          if (res) return res;
        }

        // Caso mensagens.midia_url
        if (msg?.midia_url) {
          const res = await serveDirectOrCatalog(msg.midia_url);
          if (res) return res;
        }

        // Caso produto de catálogo anexado
        if (msg?.company_id && msg?.texto && msg.texto.includes("🛍️ *")) {
          const matchName = msg.texto.match(/🛍️ \*([^*]+)\*/);
          if (matchName?.[1]) {
            const { data: prod } = await (supabaseAdmin as any)
              .from("produto")
              .select("foto_url, fotos")
              .eq("company_id", msg.company_id)
              .ilike("nome", matchName[1].trim().replace(/[\\%_]/g, (m: string) => `\\${m}`))
              .maybeSingle();
            const prodImg = prod?.foto_url || (prod?.fotos && prod?.fotos[0]);
            if (prodImg && typeof prodImg === "string") {
              const res = await serveDirectOrCatalog(prodImg);
              if (res) return res;
            }
          }
        }

        // 3) Intentar descarga directa desde D-API si aún no está guardada (priorizando instance_id exacto)
        const isDapiMsg = !msg?.provider || msg.provider === "dapi" || msg.provider === "dapi_official";
        if (isDapiMsg && msg?.whatsapp_message_id && msg?.company_id) {
          try {
            let inst: { instance_name: string; external_connection_id?: string | null; instance_token?: string | null } | null = null;
            if ((msg as any).instance_id) {
              const { data: exactInst } = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select("instance_name,external_connection_id,instance_token")
                .eq("id", (msg as any).instance_id)
                .in("provider", ["dapi", "dapi_official"])
                .maybeSingle();
              if (exactInst?.instance_name) inst = exactInst;
            }
            if (!inst) {
              const { data: fallbackInst } = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select("instance_name,external_connection_id,instance_token")
                .eq("company_id", msg.company_id)
                .in("provider", ["dapi", "dapi_official"])
                .order("updated_at", { ascending: false })
                .limit(1)
                .maybeSingle();
              if (fallbackInst?.instance_name) inst = fallbackInst;
            }

            if (inst?.instance_name) {
              const { dapiDownloadMedia } = await import("@/lib/dapi.server");
              const dl = await dapiDownloadMedia(
                inst.external_connection_id || inst.instance_name,
                String(msg.whatsapp_message_id),
                { mimetype: msg.midia_mime || undefined },
                inst.instance_token,
              );
              if (dl?.base64) {
                const rawB64 = dl.base64.includes(",") ? dl.base64.split(",")[1] : dl.base64;
                const buf = Buffer.from(rawB64, "base64");
                const mime = dl.mimetype || msg.midia_mime || "application/octet-stream";

                try {
                  const { storeMediaObject } = await import("@/lib/storage/r2.server");
                  const stored = await storeMediaObject({
                    companyId: msg.company_id,
                    bytes: buf,
                    mimeType: mime,
                    fileName: msg.midia_nome || "archivo",
                  });
                  const { error: upsertErr } = await (supabaseAdmin as any).from("message_attachments").upsert(
                    {
                      company_id: msg.company_id,
                      mensagem_id: msg.id,
                      attachment_key: stored.sha256,
                      kind: msg.midia_tipo || (mime.startsWith("image/") ? "image" : "document"),
                      storage_tier: "hot_r2",
                      storage_account_id: stored.storageAccountId ?? null,
                      storage_key: stored.storageKey,
                      storage_url: stored.storageUrl,
                      mime_type: mime,
                      file_name: stored.fileName,
                      size_bytes: stored.sizeBytes,
                      sha256: stored.sha256,
                    },
                    { onConflict: "mensagem_id,attachment_key" },
                  );
                  if (upsertErr) console.warn("[chat-media] D-API attachment upsert warning:", upsertErr.message);
                } catch (e) {
                  console.warn("[chat-media] R2 store error:", e);
                }

                const isActiveMime = ACTIVE_MIME_RE.test(mime);
                const safeMime = isActiveMime ? "application/octet-stream" : mime;
                const isPdfMime = safeMime.toLowerCase().startsWith("application/pdf");
                const headers = new Headers();
                headers.set("Content-Type", safeMime);
                headers.set("X-Content-Type-Options", "nosniff");
                headers.set(
                  "Content-Security-Policy",
                  isPdfMime ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox",
                );
                headers.set("Content-Length", String(buf.length));
                headers.set("Accept-Ranges", "bytes");
                headers.set("Cache-Control", "private, max-age=3600");
                headers.set("Vary", "Cookie");

                if (isDownload) {
                  headers.set("Content-Disposition", `attachment; filename="${encodeURIComponent(downloadFileName)}"`);
                } else if (isActiveMime) {
                  headers.set("Content-Disposition", "attachment");
                } else {
                  headers.set("Content-Disposition", "inline");
                }

                return new Response(method === "HEAD" ? null : buf, {
                  status: 200,
                  headers,
                });
              }
            }
          } catch (e) {
            console.warn("[chat-media] D-API fetch error:", e);
          }
        }

        // 3b) Si es oficial_meta, descargar bajo demanda usando provider_attachment_id (media ID de Meta, no wamid)
        if (msg?.provider === "oficial_meta" && msg?.company_id) {
          try {
            const { data: attRow } = await (supabaseAdmin as any)
              .from("message_attachments")
              .select("provider_attachment_id, mime_type, file_name, kind")
              .eq("mensagem_id", msg.id)
              .not("provider_attachment_id", "is", null)
              .limit(1)
              .maybeSingle();

            const rawAny: any = msg.raw_payload ?? {};
            const kindKey = String(msg.midia_tipo || attRow?.kind || "").toLowerCase();
            const metaMediaId =
              attRow?.provider_attachment_id ||
              (kindKey && rawAny?.[kindKey]?.id ? String(rawAny[kindKey].id) : null);

            if (metaMediaId) {
              let inst: { instance_token: string | null } | null = null;
              if ((msg as any).instance_id) {
                const { data: exactInst } = await supabaseAdmin
                  .from("whatsapp_instances")
                  .select("instance_token")
                  .eq("id", (msg as any).instance_id)
                  .eq("company_id", msg.company_id)
                  .eq("provider", "oficial_meta")
                  .maybeSingle();
                if (exactInst?.instance_token) inst = exactInst;
              }
              if (!inst) {
                const { data: fallbackInst } = await supabaseAdmin
                  .from("whatsapp_instances")
                  .select("instance_token")
                  .eq("company_id", msg.company_id)
                  .eq("provider", "oficial_meta")
                  .order("updated_at", { ascending: false })
                  .limit(1)
                  .maybeSingle();
                if (fallbackInst?.instance_token) inst = fallbackInst;
              }

              if (inst?.instance_token) {
                const { metaWaDownloadMedia } = await import("@/lib/meta-whatsapp.server");
                const dl = await metaWaDownloadMedia(String(metaMediaId), String(inst.instance_token));
                const buf = Buffer.from(dl.bytes);
                const mime = dl.mimeType || attRow?.mime_type || msg.midia_mime || "application/octet-stream";

                try {
                  const { storeMediaObject } = await import("@/lib/storage/r2.server");
                  const stored = await storeMediaObject({
                    companyId: msg.company_id,
                    bytes: buf,
                    mimeType: mime,
                    fileName: dl.fileName || attRow?.file_name || msg.midia_nome || "archivo",
                  });
                  await (supabaseAdmin as any).from("message_attachments").upsert(
                    {
                      company_id: msg.company_id,
                      mensagem_id: msg.id,
                      attachment_key: stored.sha256,
                      provider_attachment_id: String(metaMediaId),
                      kind: msg.midia_tipo || attRow?.kind || (mime.startsWith("image/") ? "image" : "document"),
                      storage_tier: "hot_r2",
                      storage_account_id: stored.storageAccountId ?? null,
                      storage_key: stored.storageKey,
                      storage_url: stored.storageUrl,
                      mime_type: mime,
                      file_name: stored.fileName,
                      size_bytes: stored.sizeBytes,
                      sha256: stored.sha256,
                    },
                    { onConflict: "mensagem_id,attachment_key" },
                  );
                } catch (e) {
                  console.warn("[chat-media] oficial_meta R2 store error:", e);
                }

                const isActiveMime = ACTIVE_MIME_RE.test(mime);
                const safeMime = isActiveMime ? "application/octet-stream" : mime;
                const isPdfMime = safeMime.toLowerCase().startsWith("application/pdf");
                const headers = new Headers();
                headers.set("Content-Type", safeMime);
                headers.set("X-Content-Type-Options", "nosniff");
                headers.set(
                  "Content-Security-Policy",
                  isPdfMime ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox",
                );
                headers.set("Content-Length", String(buf.length));
                headers.set("Accept-Ranges", "bytes");
                headers.set("Cache-Control", "private, max-age=3600");
                headers.set("Vary", "Cookie");
                headers.set(
                  "Content-Disposition",
                  isDownload
                    ? `attachment; filename="${encodeURIComponent(downloadFileName)}"`
                    : isActiveMime
                      ? "attachment"
                      : "inline",
                );
                return new Response(method === "HEAD" ? null : buf, { status: 200, headers });
              }
            }
          } catch (e) {
            console.warn("[chat-media] oficial_meta fetch error:", e);
          }
        }

        // 4) Intentar descarga directa desde Telegram si aún no está guardada (mensajes de Telegram)
        if (msg?.company_id && (msg?.provider === "telegram" || (msg as any)?.canal_chat === "telegram")) {
          try {
            const rawTg = (msg.raw_payload as any)?.telegram;
            const tgPhoto = Array.isArray(rawTg?.photo) ? rawTg.photo[rawTg.photo.length - 1] : null;
            const tgMedia = tgPhoto || rawTg?.video || rawTg?.voice || rawTg?.audio || rawTg?.document || rawTg?.sticker;
            const fileId = tgMedia?.file_id;

            if (fileId) {
              const { data: tgInst } = await supabaseAdmin
                .from("whatsapp_instances")
                .select("instance_token")
                .eq("company_id", msg.company_id)
                .eq("provider", "telegram")
                .order("updated_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              const botToken = tgInst?.instance_token;
              if (botToken) {
                const { tgDownloadAndStoreMedia } = await import("@/lib/telegram.server");
                const stored = await tgDownloadAndStoreMedia({
                  botToken,
                  fileId,
                  companyId: msg.company_id,
                  fileName: msg.midia_nome || "archivo",
                  mimeType: msg.midia_mime,
                });

                if (stored?.storageKey) {
                  await (supabaseAdmin as any).from("message_attachments").upsert(
                    {
                      company_id: msg.company_id,
                      mensagem_id: msg.id,
                      attachment_key: stored.sha256,
                      kind: msg.midia_tipo || (stored.mimeType.startsWith("image/") ? "image" : "document"),
                      storage_tier: "hot_r2",
                      storage_key: stored.storageKey,
                      storage_url: stored.storageUrl,
                      mime_type: stored.mimeType,
                      file_name: stored.fileName,
                      size_bytes: stored.sizeBytes,
                      sha256: stored.sha256,
                      storage_account_id: stored.storageAccountId ?? null,
                    },
                    { onConflict: "mensagem_id,attachment_key" },
                  );

                  const { resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
                  const dlUrl = await resolveR2DownloadUrlAsync(stored.storageKey, 3600, stored.storageAccountId);
                  const proxied = await tryProxyStream(dlUrl, request, stored.mimeType, isDownload ? downloadFileName : null, method);
                  if (proxied) return proxied;
                }
              }
            }
          } catch (e) {
            console.warn("[chat-media] Telegram on-demand fetch error:", e);
          }
        }

        return new Response("Media not found", { status: 404 });
}

export const Route = createFileRoute("/api/public/chat-media")({
  server: {
    handlers: {
      OPTIONS: async () => {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
          },
        });
      },
      HEAD: async ({ request }) => handleChatMedia(request, "HEAD"),
      GET: async ({ request }) => handleChatMedia(request, "GET"),
    },
  },
});
