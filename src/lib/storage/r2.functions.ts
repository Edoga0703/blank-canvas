import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";

export const prepareR2Upload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { fileName?: string | null; mimeType?: string | null; sizeBytes: number; storageAccountId?: string | null }) => ({
      fileName: (typeof input?.fileName === "string" ? input?.fileName : "").trim().slice(0, 160) || "archivo",
      mimeType: (typeof input?.mimeType === "string" ? input?.mimeType : "").trim().slice(0, 120) || "application/octet-stream",
      sizeBytes: Number(input?.sizeBytes || 0),
      storageAccountId: input?.storageAccountId || null,
    }),
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { createR2UploadTarget } = await import("@/lib/storage/r2.server");
    return await createR2UploadTarget({ companyId, ...data });
  });

export const prepareCatalogR2Upload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { fileName?: string | null; mimeType?: string | null; sizeBytes: number; storageAccountId?: string | null }) => ({
      fileName: (typeof input?.fileName === "string" ? input?.fileName : "").trim().slice(0, 160) || "producto.jpg",
      mimeType: (typeof input?.mimeType === "string" ? input?.mimeType : "").trim().slice(0, 120) || "image/jpeg",
      sizeBytes: Number(input?.sizeBytes || 0),
      storageAccountId: input?.storageAccountId || null,
    }),
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "catalogo.manage");
    const { createR2UploadTarget, buildCatalogMediaUrl } = await import("@/lib/storage/r2.server");
    const target = await createR2UploadTarget({ companyId, ...data, prefix: "catalog" });
    const catalogUrl = buildCatalogMediaUrl(target.storageKey, target.storageAccountId, target.publicBaseUrl);
    return {
      ...target,
      catalogUrl,
    };
  });

const MAX_UPLOAD_BASE64_LENGTH = 34 * 1024 * 1024; // ~25MB binario

export const uploadR2Direct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      fileName?: string | null;
      mimeType?: string | null;
      base64: string;
      storageAccountId?: string | null;
      prefix?: string | null;
    }) => ({
      fileName: (typeof input?.fileName === "string" ? input?.fileName : "").trim().slice(0, 160) || "archivo",
      mimeType: (typeof input?.mimeType === "string" ? input?.mimeType : "").trim().slice(0, 120) || "application/octet-stream",
      base64: String(input?.base64 || ""),
      storageAccountId: input?.storageAccountId || null,
      prefix: (typeof input?.prefix === "string" ? input?.prefix : "").trim().slice(0, 40) || null,
    }),
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
    await assertCompanyCanWrite(companyId);
    const safePrefix = (data.prefix || "").replace(/[^a-zA-Z0-9_-]/g, "") || null;
    if (safePrefix === "catalog") {
      const { assertPermission } = await import("@/lib/permissions.server");
      await assertPermission(context.supabase, companyId, context.userId, "catalogo.manage");
    }
    const { storeMediaObject, resolveR2DownloadUrlAsync, buildCatalogMediaUrl } = await import("@/lib/storage/r2.server");
    const commaIdx = data.base64.indexOf(",");
    const rawB64 = commaIdx !== -1 ? data.base64.slice(commaIdx + 1) : data.base64;
    if (rawB64.length > MAX_UPLOAD_BASE64_LENGTH) {
      throw new Error("Archivo excede el tamaño máximo permitido (25 MB).");
    }
    const bytes = Buffer.from(rawB64, "base64");
    const stored = await storeMediaObject({
      companyId,
      bytes,
      mimeType: data.mimeType,
      fileName: data.fileName,
      storageAccountId: data.storageAccountId,
      prefix: safePrefix,
    });
    const downloadUrl =
      stored.storageUrl || (await resolveR2DownloadUrlAsync(stored.storageKey, undefined, stored.storageAccountId));
    const catalogUrl =
      safePrefix === "catalog"
        ? buildCatalogMediaUrl(stored.storageKey, stored.storageAccountId, stored.storageUrl)
        : downloadUrl;
    return {
      storageKey: stored.storageKey,
      downloadUrl,
      catalogUrl,
      mimeType: stored.mimeType,
      storageAccountId: stored.storageAccountId,
    };
  });
