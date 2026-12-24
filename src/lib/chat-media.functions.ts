import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { phoneVariants } from "./br-phone";

const BUCKET = "chat-media";
const SIGN_TTL = 60 * 60 * 24 * 365; // 1 ano

/** Extrai o caminho dentro do bucket a partir de uma URL assinada/pública do storage. */
export function storagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(new RegExp(`/storage/v1/object/(?:sign|public|authenticated)/${BUCKET}/([^?]+)`));
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null; // URL com % malformado: sem caminho, nao 500
  }
}

/**
 * Devolve uma URL válida para a mídia de uma mensagem.
 * Validado com requireSupabaseAuth e filtrado rigorosamente por company_id
 * para evitar qualquer fuga multi-tenant (IDOR).
 */
export const resolveChatMediaUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { messageId: string }) => ({ messageId: String(d?.messageId || "").trim().slice(0, 64) }))
  .handler(async ({ context, data }) => {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.messageId ?? "");
    if (!isUuid) return { url: null as string | null, tipo: null as string | null };

    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para visualizar mídias das conversas.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { generateMediaToken } = await import("@/routes/api/public/chat-media");
    const { sig, exp } = generateMediaToken(data.messageId, companyId);
    const proxiedUrl = `/api/public/chat-media?id=${data.messageId}&cid=${companyId}&sig=${sig}&exp=${exp}`;

    // 1) Anexo em Google Drive (cold_drive) ou Cloudflare R2 validando company_id
    const { data: attachment } = await (supabaseAdmin as any)
      .from("message_attachments")
      .select("kind,storage_key,storage_url,provider_url,storage_tier,cold_storage_file_id")
      .eq("mensagem_id", data.messageId)
      .eq("company_id", companyId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (attachment?.storage_tier === "cold_drive" && attachment?.cold_storage_file_id) {
      return { url: proxiedUrl, tipo: attachment.kind };
    }
    if (attachment?.storage_key) {
      return { url: proxiedUrl, tipo: attachment.kind };
    }
    if (attachment?.storage_url) {
      if (attachment.storage_url.includes("/api/public/catalog-media")) {
        return { url: attachment.storage_url, tipo: attachment.kind };
      }
      if (attachment.storage_url.startsWith("http")) {
        return { url: proxiedUrl, tipo: attachment.kind };
      }
    }
    if (attachment?.provider_url) {
      if (attachment.provider_url.startsWith("data:")) {
        return { url: attachment.provider_url, tipo: attachment.kind };
      }
      return { url: proxiedUrl, tipo: attachment.kind };
    }

    // 2) Mensagem na tabela mensagens validando company_id
    const { data: msg } = await supabaseAdmin
      .from("mensagens")
      .select("id,company_id,instance_id,numero,provider,texto,midia_url,midia_tipo,midia_mime,midia_nome,whatsapp_message_id,raw_payload")
      .eq("id", data.messageId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (!msg) return { url: null as string | null, tipo: null as string | null };

    // Figurinhas / stickers salvos pelo D-API que tenham URL em raw_payload
    const rawUrl = (msg.raw_payload as any)?.data?.media_url || (msg.raw_payload as any)?.data?.media_data?.early_media_url;
    if (rawUrl && typeof rawUrl === "string" && rawUrl.startsWith("http")) {
      return { url: proxiedUrl, tipo: msg.midia_tipo || (msg.raw_payload as any)?.data?.type || "sticker" };
    }

    // Mídia legada no Supabase Storage: basta reassinar
    const path = storagePathFromUrl(msg.midia_url);
    if (path) {
      const { data: signed } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, SIGN_TTL);
      if (signed?.signedUrl) {
        await supabaseAdmin
          .from("mensagens")
          .update({ midia_url: signed.signedUrl } as any)
          .eq("id", msg.id)
          .eq("company_id", companyId);
        return { url: signed.signedUrl, tipo: msg.midia_tipo };
      }
    }

    if (msg.midia_url) {
      if (msg.midia_url.startsWith("data:") || msg.midia_url.includes("/api/public/catalog-media")) {
        return { url: msg.midia_url, tipo: msg.midia_tipo };
      }
      return { url: proxiedUrl, tipo: msg.midia_tipo };
    }

    // Fallback para itens de catálogo enviados se midia_url foi perdida
    if (msg.company_id && msg.texto && msg.texto.includes("🛍️ *")) {
      const matchName = msg.texto.match(/🛍️ \*([^*]+)\*/);
      if (matchName?.[1]) {
        const { data: prod } = await (supabaseAdmin as any)
          .from("produto")
          .select("foto_url, fotos")
          .eq("company_id", msg.company_id)
          .ilike("nome", matchName[1].trim().replace(/[\\%_]/g, (m: string) => `\\${m}`))
          .maybeSingle();
        const prodImg = prod?.foto_url || (prod?.fotos && prod?.fotos[0]);
        if (prodImg && typeof prodImg === "string" && (prodImg.startsWith("http") || prodImg.includes("/api/public/catalog-media"))) {
          return { url: prodImg, tipo: "image" };
        }
      }
    }

    // 3) Sem mídia salva: se oficial_meta, baixa via Meta Graph API (provider_attachment_id); senão via D-API
    if (msg.provider === "oficial_meta" && msg.company_id) {
      const { data: attRow } = await (supabaseAdmin as any)
        .from("message_attachments")
        .select("provider_attachment_id, mime_type, file_name, kind")
        .eq("company_id", msg.company_id)
        .eq("mensagem_id", msg.id)
        .not("provider_attachment_id", "is", null)
        .limit(1)
        .maybeSingle();
      const rawAny: any = (msg as any).raw_payload ?? {};
      const kindKey = String(msg.midia_tipo || attRow?.kind || "").toLowerCase();
      const metaMediaId =
        attRow?.provider_attachment_id ||
        (kindKey && rawAny?.[kindKey]?.id ? String(rawAny[kindKey].id) : null);

      if (metaMediaId) {
        let metaInst: { instance_token: string | null } | null = null;
        if ((msg as any).instance_id) {
          const { data: exactInst } = await supabaseAdmin
            .from("whatsapp_instances")
            .select("instance_token")
            .eq("id", (msg as any).instance_id)
            .eq("company_id", msg.company_id)
            .eq("provider", "oficial_meta")
            .maybeSingle();
          if (exactInst?.instance_token) metaInst = exactInst;
        }
        if (!metaInst) {
          const { data: fbInst } = await supabaseAdmin
            .from("whatsapp_instances")
            .select("instance_token")
            .eq("company_id", msg.company_id)
            .eq("provider", "oficial_meta")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (fbInst?.instance_token) metaInst = fbInst;
        }
        if (metaInst?.instance_token) {
          const { metaWaDownloadMedia } = await import("./meta-whatsapp.server");
          const dl = await metaWaDownloadMedia(String(metaMediaId), String(metaInst.instance_token));
          const mime = (dl.mimeType || attRow?.mime_type || msg.midia_mime || "application/octet-stream").toLowerCase();
          const bytes = Buffer.from(dl.bytes);
          const inferredType = msg.midia_tipo || attRow?.kind || (
            mime.startsWith("image/") ? "image" :
            mime.startsWith("video/") ? "video" :
            mime.startsWith("audio/") ? "audio" : "document"
          );
          let proxiedUrl = `data:${mime};base64,${bytes.toString("base64")}`;
          try {
            const { storeMediaObject } = await import("@/lib/storage/r2.server");
            const stored = await storeMediaObject({
              companyId: msg.company_id,
              bytes,
              mimeType: mime,
              fileName: dl.fileName || attRow?.file_name || msg.midia_nome || "archivo",
            });
            await (supabaseAdmin as any).from("message_attachments").upsert(
              {
                company_id: msg.company_id,
                mensagem_id: msg.id,
                attachment_key: stored.sha256,
                provider_attachment_id: String(metaMediaId),
                kind: inferredType,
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
            const { generateMediaToken } = await import("@/routes/api/public/chat-media");
            const { sig, exp } = generateMediaToken(msg.id, msg.company_id);
            proxiedUrl = `/api/public/chat-media?id=${msg.id}&cid=${msg.company_id}&sig=${sig}&exp=${exp}`;
          } catch (e) {
            console.warn("[chat-media.functions] oficial_meta R2 store warning:", e);
          }
          return { url: proxiedUrl, tipo: inferredType };
        }
      }
    }

    if (msg.provider !== "oficial_meta" && msg.whatsapp_message_id && msg.company_id) {
      let inst: { instance_name: string; provider: string } | null = null;
      if ((msg as any).instance_id) {
        const { data: exactInst } = await supabaseAdmin
          .from("whatsapp_instances")
          .select("instance_name,provider")
          .eq("id", (msg as any).instance_id)
          .eq("company_id", msg.company_id)
          .in("provider", ["dapi", "dapi_official"])
          .maybeSingle();
        if (exactInst?.instance_name) inst = exactInst;
      }
      if (!inst) {
        const { data: fallbackInst } = await supabaseAdmin
          .from("whatsapp_instances")
          .select("instance_name,provider")
          .eq("company_id", msg.company_id)
          .in("provider", ["dapi", "dapi_official"])
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (fallbackInst?.instance_name) inst = fallbackInst;
      }

      if (inst?.instance_name) {
        const { dapiDownloadMedia } = await import("./dapi.server");
        const dl = await dapiDownloadMedia(inst.instance_name, String(msg.whatsapp_message_id));
        if (dl?.base64) {
          const mime = (dl.mimetype || msg.midia_mime || "application/octet-stream").toLowerCase();
          const inferredType = msg.midia_tipo || (
            mime.startsWith("image/") ? "image" :
            mime.startsWith("video/") ? "video" :
            mime.startsWith("audio/") ? "audio" : "document"
          );
          const dataUrl = String(dl.base64).startsWith("data:")
            ? String(dl.base64)
            : `data:${mime};base64,${dl.base64}`;
          let resolvedUrl = dataUrl;

          try {
            const rawB64 = dl.base64.includes(",") ? dl.base64.split(",")[1] : dl.base64;
            const bytes = Buffer.from(rawB64, "base64");
            const { storeMediaObject } = await import("@/lib/storage/r2.server");
            const stored = await storeMediaObject({
              companyId: msg.company_id,
              bytes,
              mimeType: mime,
              fileName: msg.midia_nome || "archivo",
            });
            await (supabaseAdmin as any).from("message_attachments").upsert(
              {
                company_id: msg.company_id,
                mensagem_id: msg.id,
                attachment_key: stored.sha256,
                kind: inferredType,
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
            resolvedUrl = proxiedUrl;
          } catch (e) {
            console.warn("[resolveChatMediaUrl] background R2 archive error:", e);
          }

          return { url: resolvedUrl, tipo: inferredType };
        }
      }
    }

    return { url: null as string | null, tipo: msg.midia_tipo };
  });

export type ConversationMediaItem = {
  id: string;
  tipo: string;
  mime: string | null;
  nome: string | null;
  direcao: string | null;
  data: string;
  url: string;
};

/**
 * Lista toda a mídia de uma conversa (por número), com URLs reassinadas.
 */
export const getConversationMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string }) => ({ numero: String(d?.numero || "").trim().slice(0, 32) }))
  .handler(async ({ context, data }): Promise<ConversationMediaItem[]> => {
    const { supabase } = context;
    const companyId = await resolveCompanyIdCached(supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const rawNum = String(data?.numero || "").trim();
    if (!rawNum) return [];
    const digits = rawNum.replace(/\D/g, "");
    const numeroCandidates = Array.from(
      [...new Set([rawNum, digits, digits ? `+${digits}` : "", ...phoneVariants(rawNum)])].filter(Boolean),
    );

    const { data: msgs, error } = await supabase
      .from("mensagens")
      .select("id,direcao,midia_url,midia_tipo,midia_mime,midia_nome,created_at")
      .eq("company_id", companyId)
      .in("numero", numeroCandidates.length > 0 ? numeroCandidates : [rawNum])
      .not("midia_tipo", "is", null)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;

    const ids = (msgs ?? []).map((m) => m.id);
    const { data: attachments } = ids.length
      ? await (supabaseAdmin as any)
          .from("message_attachments")
          .select("mensagem_id,kind,storage_key,storage_url,provider_url,mime_type,file_name")
          .eq("company_id", companyId)
          .in("mensagem_id", ids)
          .limit(500)
      : { data: [] };

    const attachmentByMsgId = new Map<string, any>();
    for (const a of attachments ?? []) {
      attachmentByMsgId.set(a.mensagem_id, a);
    }

    const { generateMediaToken } = await import("@/routes/api/public/chat-media");

    const out: ConversationMediaItem[] = [];
    for (const m of msgs ?? []) {
      const att = attachmentByMsgId.get(m.id);
      const { sig, exp } = generateMediaToken(m.id, companyId);
      const url = `/api/public/chat-media?id=${m.id}&cid=${companyId}&sig=${sig}&exp=${exp}`;

      out.push({
        id: m.id,
        tipo: att?.kind || m.midia_tipo || "document",
        mime: att?.mime_type || m.midia_mime,
        nome: att?.file_name || m.midia_nome,
        direcao: m.direcao,
        data: m.created_at,
        url,
      });
    }
    return out;
  });
