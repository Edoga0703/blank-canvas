import crypto from "node:crypto";
import { deleteR2Object, resolveR2DownloadUrlAsync } from "./r2.server";
import { recordStorageUsageDelta } from "./storage-pool.server";

export interface GoogleServiceAccountJson {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface GoogleOAuthCredentialsJson {
  client_id: string;
  client_secret: string;
  refresh_token: string;
  token_uri?: string;
}

export interface GoogleDriveQuotaInfo {
  limitBytes: number | null;
  usageBytes: number;
  usageInDriveBytes: number;
  usageInTrashBytes: number;
  userEmail: string | null;
}

export interface ColdArchiveRunResult {
  ok: boolean;
  archivedCount: number;
  archivedBytes: number;
  remainingPending: number;
  retentionDays: number;
  errors: string[];
  quota: GoogleDriveQuotaInfo | null;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

const GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token";

function assertGoogleTokenUri(uri?: string | null): string {
  const val = (uri || GOOGLE_TOKEN_URI).trim();
  let parsed: URL;
  try {
    parsed = new URL(val);
  } catch {
    throw new Error("token_uri inválido nas credenciais Google.");
  }
  if (parsed.protocol !== "https:" || (parsed.hostname !== "oauth2.googleapis.com" && parsed.hostname !== "accounts.google.com")) {
    throw new Error(`token_uri bloqueado por segurança (somente oauth2.googleapis.com): ${parsed.hostname}`);
  }
  return val;
}

function extractOAuthCredentials(raw: any): GoogleOAuthCredentialsJson | null {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  const source = parsed?.installed || parsed?.web || parsed;
  if (source?.client_id && source?.client_secret && (parsed?.refresh_token || source?.refresh_token)) {
    return {
      client_id: String(source.client_id).trim(),
      client_secret: String(source.client_secret).trim(),
      refresh_token: String(parsed?.refresh_token || source?.refresh_token).trim(),
      token_uri: assertGoogleTokenUri(source.token_uri ? String(source.token_uri) : GOOGLE_TOKEN_URI),
    };
  }
  return null;
}

function normalizeServiceAccount(raw: any): GoogleServiceAccountJson {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!parsed?.client_email || !parsed?.private_key) {
    throw new Error(
      "Credenciais inválidas: informe OAuth (client_id, client_secret, refresh_token) ou Service Account (client_email, private_key).",
    );
  }
  return {
    client_email: String(parsed.client_email).trim(),
    private_key: String(parsed.private_key).replace(/\\n/g, "\n"),
    token_uri: assertGoogleTokenUri(parsed.token_uri ? String(parsed.token_uri) : GOOGLE_TOKEN_URI),
  };
}

export async function getGoogleDriveAccessToken(rawCredentials: any): Promise<string> {
  const parsed = typeof rawCredentials === "string" ? JSON.parse(rawCredentials) : rawCredentials;
  const oauth = extractOAuthCredentials(parsed);

  if (oauth) {
    const tokenUrl = assertGoogleTokenUri(oauth.token_uri);
    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: oauth.client_id,
        client_secret: oauth.client_secret,
        refresh_token: oauth.refresh_token,
        grant_type: "refresh_token",
      }).toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao renovar token OAuth do Google Drive (${res.status}): ${text.slice(0, 300)}`);
    }
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new Error("Google OAuth2 não retornou access_token.");
    }
    return json.access_token;
  }

  const sa = normalizeServiceAccount(parsed);
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/drive",
      aud: sa.token_uri || GOOGLE_TOKEN_URI,
      exp: now + 3600,
      iat: now,
    }),
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const tokenUrl = assertGoogleTokenUri(sa.token_uri);
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Falha ao autenticar no Google Drive (${res.status}): ${text.slice(0, 300)}`);
  }

  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error("Google OAuth2 não retornou access_token.");
  }
  return json.access_token;
}

export async function fetchGoogleDriveQuota(rawServiceAccount: any): Promise<GoogleDriveQuotaInfo> {
  const token = await getGoogleDriveAccessToken(rawServiceAccount);
  const res = await fetch(
    "https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)",
    {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro ao consultar cota do Google Drive (${res.status}): ${text.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
    user?: { emailAddress?: string };
  };

  const q = data.storageQuota || {};
  const limitNum = q.limit ? Number(q.limit) : null;

  return {
    limitBytes: limitNum && Number.isFinite(limitNum) && limitNum > 0 ? limitNum : null,
    usageBytes: Number(q.usage || 0) || 0,
    usageInDriveBytes: Number(q.usageInDrive || 0) || 0,
    usageInTrashBytes: Number(q.usageInDriveTrash || 0) || 0,
    userEmail: data.user?.emailAddress || null,
  };
}

async function ensureDriveSubfolder(
  token: string,
  parentId: string,
  folderName: string,
  cache: Map<string, string>,
): Promise<string> {
  const safeName = folderName.replace(/['\\]/g, "").trim().slice(0, 80) || "Sem_Nome";
  const cacheKey = `${parentId}::${safeName}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const q = encodeURIComponent(
    `'${parentId}' in parents and name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=1`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) },
  );

  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> };
    const existingId = searchData.files?.[0]?.id;
    if (existingId) {
      cache.set(cacheKey, existingId);
      return existingId;
    }
  }

  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id",
    {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: safeName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [parentId],
      }),
    },
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Erro ao criar subpasta '${safeName}' no Drive (${createRes.status}): ${errText.slice(0, 220)}`);
  }

  const created = (await createRes.json()) as { id: string };
  cache.set(cacheKey, created.id);
  return created.id;
}

async function uploadFileToDrive(
  token: string,
  parentId: string,
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<{ id: string; sizeBytes: number }> {
  const boundary = `capiversa_${crypto.randomUUID().replace(/-/g, "")}`;
  const metadata = JSON.stringify({
    name: fileName || "archivo",
    parents: [parentId],
  });

  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType || "application/octet-stream"}\r\n\r\n`,
    "utf8",
  );
  const part3 = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const body = Buffer.concat([part1, Buffer.from(bytes), part3]);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,size",
    {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
        "Content-Length": String(body.byteLength),
      },
      body,
    },
  );

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Drive (${res.status}): ${detail.slice(0, 260)}`);
  }

  const data = (await res.json()) as { id: string; size?: string };
  return {
    id: data.id,
    sizeBytes: data.size ? Number(data.size) : bytes.byteLength,
  };
}

export async function runColdArchiveToGoogleDrive(options?: {
  maxFiles?: number;
  retentionDaysOverride?: number;
}): Promise<ColdArchiveRunResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: driveAcc, error: accErr } = await (supabaseAdmin as any)
    .from("storage_accounts")
    .select("*")
    .is("company_id", null)
    .eq("provider", "google_drive")
    .eq("is_active", true)
    .order("priority", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (accErr) throw new Error(accErr.message);
  if (!driveAcc || !driveAcc.google_service_account || !driveAcc.google_root_folder_id) {
    throw new Error("Conecte e ative uma bóveda Google Drive com JSON e ID de pasta antes de arquivar.");
  }

  const { data: poolSettings } = await (supabaseAdmin as any)
    .from("storage_pool_settings")
    .select("hot_retention_days")
    .is("company_id", null)
    .limit(1)
    .maybeSingle();

  const retentionDays = Math.max(
    1,
    Math.min(365, Number(options?.retentionDaysOverride ?? poolSettings?.hot_retention_days ?? 30)),
  );
  const maxFiles = Math.max(1, Math.min(100, Number(options?.maxFiles ?? 25)));
  const cutoffIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();

  const { count: pendingBefore } = await (supabaseAdmin as any)
    .from("message_attachments")
    .select("id", { count: "exact", head: true })
    .or("storage_tier.is.null,storage_tier.eq.hot_r2")
    .or("mime_type.is.null,mime_type.neq.image/webp")
    .is("cold_storage_file_id", null)
    .not("storage_key", "is", null)
    .not("storage_key", "ilike", "%/catalog/%")
    .lt("created_at", cutoffIso);

  const { data: candidates, error: candErr } = await (supabaseAdmin as any)
    .from("message_attachments")
    .select("id, company_id, storage_key, storage_account_id, file_name, mime_type, size_bytes, created_at")
    .or("storage_tier.is.null,storage_tier.eq.hot_r2")
    .or("mime_type.is.null,mime_type.neq.image/webp")
    .is("cold_storage_file_id", null)
    .not("storage_key", "is", null)
    .not("storage_key", "ilike", "%/catalog/%")
    .lt("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(maxFiles);

  if (candErr) throw new Error(candErr.message);

  const rows = (candidates ?? []) as Array<{
    id: string;
    company_id: string | null;
    storage_key: string;
    storage_account_id: string | null;
    file_name: string | null;
    mime_type: string | null;
    size_bytes: number | null;
    created_at: string;
  }>;

  if (rows.length === 0) {
    const quota = await fetchGoogleDriveQuota(driveAcc.google_service_account).catch(() => null);
    return {
      ok: true,
      archivedCount: 0,
      archivedBytes: 0,
      remainingPending: 0,
      retentionDays,
      errors: [],
      quota,
    };
  }

  const token = await getGoogleDriveAccessToken(driveAcc.google_service_account);
  const rootFolderId = String(driveAcc.google_root_folder_id).trim();
  const folderCache = new Map<string, string>();

  const companyIds = Array.from(new Set(rows.map((r) => r.company_id).filter(Boolean))) as string[];
  const companyNames = new Map<string, string>();
  if (companyIds.length > 0) {
    const { data: comps } = await supabaseAdmin
      .from("company")
      .select("id, nome")
      .in("id", companyIds);
    for (const c of comps ?? []) {
      companyNames.set(c.id, c.nome || c.id);
    }
  }

  let archivedCount = 0;
  let archivedBytes = 0;
  const errors: string[] = [];

  for (const att of rows) {
    if (!att.storage_key || att.storage_key.includes("/catalog/")) continue;
    try {
      const downloadUrl = await resolveR2DownloadUrlAsync(att.storage_key, 300, att.storage_account_id);
      const r2Res = await fetch(downloadUrl, { signal: AbortSignal.timeout(60_000) });
      if (!r2Res.ok) {
        errors.push(`${att.file_name || att.id}: R2 HTTP ${r2Res.status}`);
        continue;
      }

      const bytes = new Uint8Array(await r2Res.arrayBuffer());
      if (bytes.byteLength === 0) {
        errors.push(`${att.file_name || att.id}: arquivo vazio`);
        continue;
      }

      const compLabel = att.company_id ? companyNames.get(att.company_id) || att.company_id : "Sistema";
      const ym = String(att.created_at || "").slice(0, 7) || new Date().toISOString().slice(0, 7);

      const compFolderId = await ensureDriveSubfolder(token, rootFolderId, compLabel, folderCache);
      const monthFolderId = await ensureDriveSubfolder(token, compFolderId, ym, folderCache);

      const uploaded = await uploadFileToDrive(
        token,
        monthFolderId,
        att.file_name || pathBasename(att.storage_key),
        att.mime_type || "application/octet-stream",
        bytes,
      );

      const { error: updErr } = await (supabaseAdmin as any)
        .from("message_attachments")
        .update({
          storage_tier: "cold_drive",
          cold_storage_file_id: uploaded.id,
          archived_at: new Date().toISOString(),
        })
        .eq("id", att.id);

      if (updErr) {
        errors.push(`${att.file_name || att.id}: erro ao atualizar DB (${updErr.message})`);
        continue;
      }

      // Apagar do R2 para liberar espaço faturado agora que o arquivo já está salvo no Drive
      try {
        const delRes = await deleteR2Object(att.storage_key, att.storage_account_id);
        if (delRes.ok) {
          await (supabaseAdmin as any)
            .from("message_attachments")
            .update({ storage_key: null, storage_url: null })
            .eq("id", att.id);
          if (att.storage_account_id) {
            void recordStorageUsageDelta(
              att.storage_account_id,
              -Number(att.size_bytes || bytes.byteLength),
              -1,
            ).catch(() => null);
          }
        }
      } catch (delErr: any) {
        errors.push(`${att.file_name || att.id}: salvo no Drive, mas falhou limpeza R2 (${delErr?.message})`);
      }

      archivedCount += 1;
      archivedBytes += uploaded.sizeBytes || bytes.byteLength;
    } catch (err: any) {
      errors.push(`${att.file_name || att.id}: ${err?.message || "falha ao arquivar"}`);
    }
  }

  const quota = await fetchGoogleDriveQuota(driveAcc.google_service_account).catch(() => null);
  const nextUsage = quota?.usageBytes ?? (Number(driveAcc.current_usage_bytes || 0) + archivedBytes);
  const nextCount = Number(driveAcc.file_count || 0) + archivedCount;
  const nextMaxCap = quota?.limitBytes ?? Number(driveAcc.max_capacity_bytes || 0);

  await (supabaseAdmin as any)
    .from("storage_accounts")
    .update({
      current_usage_bytes: nextUsage,
      file_count: nextCount,
      ...(nextMaxCap > 0 ? { max_capacity_bytes: nextMaxCap } : {}),
      last_health_check_at: new Date().toISOString(),
      health_status: errors.length > 0 && archivedCount === 0 ? "error" : "ok",
      updated_at: new Date().toISOString(),
    })
    .eq("id", driveAcc.id);

  return {
    ok: errors.length === 0 || archivedCount > 0,
    archivedCount,
    archivedBytes,
    remainingPending: Math.max(0, Number(pendingBefore ?? rows.length) - archivedCount),
    retentionDays,
    errors,
    quota,
  };
}

function pathBasename(key: string): string {
  const parts = String(key || "").split("/");
  return parts[parts.length - 1] || "arquivo";
}

let cachedDriveToken: { token: string; expiresAt: number } | null = null;

async function getActiveDriveTokenCached(): Promise<string> {
  if (cachedDriveToken && cachedDriveToken.expiresAt > Date.now()) {
    return cachedDriveToken.token;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: driveAcc } = await (supabaseAdmin as any)
    .from("storage_accounts")
    .select("google_service_account")
    .is("company_id", null)
    .eq("provider", "google_drive")
    .eq("is_active", true)
    .order("priority", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!driveAcc?.google_service_account) {
    throw new Error("Bóveda Google Drive não conectada.");
  }

  const token = await getGoogleDriveAccessToken(driveAcc.google_service_account);
  cachedDriveToken = { token, expiresAt: Date.now() + 45 * 60 * 1000 };
  return token;
}

/** Lê um arquivo diretamente da bóveda Google Drive (sem passar pelo R2), seguindo redireções 3xx seguras do Google. */
export async function fetchGoogleDriveFileResponse(
  fileId: string,
  rangeHeader?: string | null,
): Promise<Response> {
  let token = await getActiveDriveTokenCached();
  const baseUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

  const fetchDriveWithSafeRedirects = async (accessToken: string): Promise<Response> => {
    let currentUrl = baseUrl;
    for (let hop = 0; hop <= 2; hop++) {
      let host = "";
      try {
        const parsed = new URL(currentUrl);
        if (parsed.protocol !== "https:") {
          return new Response("Blocked non-HTTPS Drive redirect", { status: 403 });
        }
        host = parsed.hostname.toLowerCase();
      } catch {
        return new Response("Invalid Drive URL", { status: 400 });
      }
      const isAllowedGoogleHost =
        host === "www.googleapis.com" ||
        host.endsWith(".googleapis.com") ||
        host.endsWith(".googleusercontent.com") ||
        host === "drive.google.com" ||
        host.endsWith(".drive.google.com");
      if (!isAllowedGoogleHost) {
        return new Response("Blocked untrusted Drive redirect host", { status: 403 });
      }

      const headers: Record<string, string> = {};
      // Solo enviar Bearer al host oficial de Google APIs (no en URLs firmadas de googleusercontent)
      if (host === "www.googleapis.com" || host.endsWith(".googleapis.com")) {
        headers["Authorization"] = `Bearer ${accessToken}`;
      }
      if (rangeHeader) headers["Range"] = rangeHeader;

      const res = await fetch(currentUrl, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(25_000),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        if (!loc || hop === 2) return res;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }

      return res;
    }
    return new Response("Drive redirect limit exceeded", { status: 502 });
  };

  let res = await fetchDriveWithSafeRedirects(token);
  if (res.status === 401) {
    cachedDriveToken = null;
    token = await getActiveDriveTokenCached();
    res = await fetchDriveWithSafeRedirects(token);
  }
  return res;
}

/** Remove do R2 os arquivos que já foram migrados anteriormente para o Google Drive. */
export async function purgeAlreadyArchivedFromR2(maxFiles = 50): Promise<{
  purgedCount: number;
  freedBytes: number;
  remainingToPurge: number;
  errors: string[];
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const limit = Math.max(1, Math.min(200, Number(maxFiles) || 50));

  const { count: pendingCount } = await (supabaseAdmin as any)
    .from("message_attachments")
    .select("id", { count: "exact", head: true })
    .eq("storage_tier", "cold_drive")
    .not("cold_storage_file_id", "is", null)
    .not("storage_key", "is", null)
    .not("storage_key", "ilike", "%/catalog/%");

  const { data: rows, error } = await (supabaseAdmin as any)
    .from("message_attachments")
    .select("id, storage_key, storage_account_id, size_bytes, file_name")
    .eq("storage_tier", "cold_drive")
    .not("cold_storage_file_id", "is", null)
    .not("storage_key", "is", null)
    .not("storage_key", "ilike", "%/catalog/%")
    .order("archived_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error(error.message);

  let purgedCount = 0;
  let freedBytes = 0;
  const errors: string[] = [];

  for (const row of rows ?? []) {
    if (!row.storage_key || String(row.storage_key).includes("/catalog/")) continue;
    try {
      const delRes = await deleteR2Object(row.storage_key, row.storage_account_id);
      if (!delRes.ok) continue;
      await (supabaseAdmin as any)
        .from("message_attachments")
        .update({ storage_key: null, storage_url: null })
        .eq("id", row.id);
      const sz = Number(row.size_bytes || 0);
      if (row.storage_account_id) {
        void recordStorageUsageDelta(row.storage_account_id, -sz, -1).catch(() => null);
      }
      purgedCount += 1;
      freedBytes += sz;
    } catch (e: any) {
      errors.push(`${row.file_name || row.id}: ${e?.message || "erro ao limpar R2"}`);
    }
  }

  return {
    purgedCount,
    freedBytes,
    remainingToPurge: Math.max(0, Number(pendingCount ?? 0) - purgedCount),
    errors,
  };
}
