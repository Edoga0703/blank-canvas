import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";

export type PublishChannel = {
  id: string;
  instanceName: string;
  name: string;
  provider: "meta_instagram" | "meta_messenger";
  externalId: string;
  hasToken: boolean;
};

/** Lista os canais Meta conectados na empresa disponíveis para publicação. */
export const getConnectedPublishChannels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ channels: PublishChannel[] }> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(supabase, companyId, userId, "conteudo.publish");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows, error } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("id, instance_name, display_name, provider, phone_number_id, instance_token, status")
      .eq("company_id", companyId)
      .in("provider", ["meta_instagram", "meta_messenger"])
      .in("status", ["connected", "open", "active"]);

    if (error) {
      console.error("[getConnectedPublishChannels] Erro ao buscar instâncias:", error.message);
      return { channels: [] };
    }

    const channels: PublishChannel[] = (rows ?? []).map((r: any) => ({
      id: r.id,
      instanceName: r.instance_name,
      name: r.display_name || (r.provider === "meta_instagram" ? "Instagram Direct" : "Facebook Messenger"),
      provider: r.provider,
      externalId: r.phone_number_id,
      hasToken: Boolean(r.instance_token),
    }));

    return { channels };
  });

/** Publica um post (foto ou vídeo) no canal selecionado. */
export const publishPostToMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      channelId: string;
      mediaUrl: string;
      caption?: string;
      mediaType?: "image" | "video";
    }) => {
      const rawUrl = typeof input?.mediaUrl === "string" ? input.mediaUrl.trim().slice(0, 2048) : "";
      return {
        channelId: typeof input?.channelId === "string" ? input.channelId.trim().slice(0, 64) : "",
        mediaUrl: /^https:\/\//i.test(rawUrl) ? rawUrl : "",
        caption: typeof input?.caption === "string" ? input.caption.trim().slice(0, 5000) : "",
        mediaType: input?.mediaType === "video" ? ("video" as const) : ("image" as const),
      };
    },
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    if (!data.channelId) throw new Error("Canal inválido.");
    if (!data.mediaUrl) throw new Error("URL de mídia inválida (use HTTPS).");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: inst } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("instance_name, display_name, provider, phone_number_id, instance_token")
      .eq("id", data.channelId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (!inst || !inst.instance_token) {
      throw new Error("Canal não encontrado ou sem token de acesso ativo.");
    }

    const {
      metaPublishInstagramPhoto,
      metaPublishInstagramVideo,
      metaPublishFacebookPost,
    } = await import("./meta-publish.server");

    let result: any = null;

    if (inst.provider === "meta_instagram") {
      if (data.mediaType === "video") {
        result = await metaPublishInstagramVideo(
          inst.instance_token,
          inst.phone_number_id,
          data.mediaUrl,
          data.caption,
        );
      } else {
        result = await metaPublishInstagramPhoto(
          inst.instance_token,
          inst.phone_number_id,
          data.mediaUrl,
          data.caption,
        );
      }
    } else {
      // Facebook Page
      result = await metaPublishFacebookPost(
        inst.instance_token,
        inst.phone_number_id,
        data.caption,
        data.mediaUrl,
        data.mediaType,
      );
    }

    return { ok: true, result };
  });

/** Obtém as publicações do feed para visualização no painel. */
export const getChannelFeed = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { channelId: string; limit?: number }) => {
    const n = Number(input?.limit);
    return {
      channelId: typeof input?.channelId === "string" ? input.channelId.trim().slice(0, 64) : "",
      limit: Number.isFinite(n) ? Math.min(100, Math.max(1, Math.round(n))) : 24,
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conteudo.publish");
    if (!data.channelId) return { posts: [] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: inst } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("provider, phone_number_id, instance_token")
      .eq("id", data.channelId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (!inst || !inst.instance_token) {
      return { posts: [] };
    }

    const { metaFetchInstagramFeed, metaFetchFacebookFeed } = await import("./meta-publish.server");

    if (inst.provider === "meta_instagram") {
      const posts = await metaFetchInstagramFeed(inst.instance_token, inst.phone_number_id, data.limit);
      return { posts };
    } else {
      const posts = await metaFetchFacebookFeed(inst.instance_token, inst.phone_number_id, data.limit);
      return { posts };
    }
  });

/** Faz upload direto para o bucket público do Supabase, sem depender de R2. */
const ALLOWED_PUBLIC_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);
const MAX_PUBLIC_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB

export const uploadPublicMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { fileName: string; mimeType: string; base64Data: string }) => ({
    fileName: typeof input?.fileName === "string" ? input.fileName.trim().slice(0, 200) : "media",
    mimeType: typeof input?.mimeType === "string" ? input.mimeType.trim().toLowerCase().slice(0, 100) : "image/jpeg",
    base64Data: typeof input?.base64Data === "string" ? input.base64Data : "",
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conteudo.publish");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);

    const mimeType = data.mimeType || "image/jpeg";
    if (!ALLOWED_PUBLIC_MEDIA_MIMES.has(mimeType)) {
      throw new Error(`Tipo de arquivo não suportado (${mimeType}). Envie JPG, PNG, WebP, GIF, MP4, MOV ou WebM.`);
    }

    const rawBase64 = data.base64Data.replace(/^data:[^;]+;base64,/i, "").trim();
    const maxBase64Chars = Math.ceil((MAX_PUBLIC_MEDIA_BYTES * 4) / 3) + 128;
    if (rawBase64.length > maxBase64Chars) {
      throw new Error("O arquivo excede o limite máximo de 25 MB.");
    }
    const buffer = Buffer.from(rawBase64, "base64");
    if (!buffer.length) {
      throw new Error("Arquivo vazio ou base64 inválido.");
    }
    if (buffer.length > MAX_PUBLIC_MEDIA_BYTES) {
      throw new Error("O arquivo excede o limite máximo de 25 MB.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cleanName = String(data.fileName || "media").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const path = `${companyId}/uploads/${Date.now()}_${cleanName}`;

    const { error } = await supabaseAdmin.storage
      .from("public-media")
      .upload(path, buffer, {
        contentType: mimeType,
        upsert: true,
      });

    if (error) {
      console.error("[uploadPublicMedia] Erro upload:", error.message);
      throw new Error("Falha ao salvar arquivo no servidor.");
    }

    const { data: pub } = supabaseAdmin.storage
      .from("public-media")
      .getPublicUrl(path);

    return { publicUrl: pub.publicUrl };
  });

