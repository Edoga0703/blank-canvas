import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type {
  StorageProvider,
  StorageRole,
  RotationStrategy,
} from "./storage-pool.server";

export interface StorageAccountView {
  id: string;
  provider: StorageProvider;
  label: string;
  role: StorageRole;
  is_active: boolean;
  priority: number;
  bucket_name?: string | null;
  public_domain?: string | null;
  max_capacity_bytes: number;
  current_usage_bytes: number;
  file_count: number;
  status: "ready" | "warning" | "full" | "error" | "syncing";
  health_status: string;
  last_health_check_at?: string | null;
  is_system_fallback?: boolean;
}

export interface StoragePoolSummary {
  hotPool: {
    totalAccounts: number;
    activeAccounts: number;
    totalCapacityBytes: number;
    totalUsageBytes: number;
    usagePercent: number;
    filesCount: number;
    estimatedMonthlyUsd: number;
    freeTierBytes: number;
    billableBytes: number;
    pendingPurgeFromR2Count: number;
    liveMeasured: boolean;
    measureError?: string | null;
  };
  coldVault: {
    connected: boolean;
    provider: string;
    totalCapacityBytes: number;
    totalUsageBytes: number;
    crmArchivedBytes: number;
    usagePercent: number;
    filesCount: number;
    rootFolderId?: string | null;
    pendingArchiveCount: number;
    quotaError?: string | null;
  };
  settings: {
    rotationStrategy: RotationStrategy;
    hotRetentionDays: number;
    autoArchiveEnabled: boolean;
    warningThresholdPercent: number;
  };
}

/**
 * Infraestrutura de armazenamento híbrido (R2 Cache + Google Drive Cold Vault) é global e exclusiva do Master.
 */
async function assertSuperAdmin(supabase: any): Promise<void> {
  const { data, error } = await supabase.rpc("is_super_admin");
  if (error) throw new Error(error.message);
  if (!data) {
    throw new Error("Acesso negado: apenas o Master pode gerenciar bóvedas globais de armazenamento.");
  }
}

export const getStoragePoolSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StoragePoolSummary> => {
    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: accounts } = await (supabaseAdmin as any)
      .from("storage_accounts")
      .select("*")
      .is("company_id", null)
      .order("priority", { ascending: true });

    const allAccounts = accounts || [];
    const r2Accounts = allAccounts.filter(
      (a: any) => a.provider === "cloudflare_r2" || a.role === "hot_pool",
    );
    const driveAccounts = allAccounts.filter(
      (a: any) => a.provider === "google_drive" || a.role === "cold_archive",
    );

    const { data: poolSettings } = await (supabaseAdmin as any)
      .from("storage_pool_settings")
      .select("*")
      .is("company_id", null)
      .limit(1)
      .maybeSingle();

    const rotationStrategy: RotationStrategy = poolSettings?.rotation_strategy || "smart_failover";
    const hotRetentionDays = poolSettings?.hot_retention_days ?? 30;
    const autoArchiveEnabled = poolSettings?.auto_archive_enabled ?? true;
    const warningThresholdPercent = poolSettings?.warning_threshold_percent ?? 80;

    let hotCapacity = 0;
    let hotUsage = 0;
    let hotFiles = 0;
    let activeR2Count = 0;
    let liveMeasured = false;
    let r2MeasureError: string | null = null;

    const { isR2Configured, measureR2BucketUsage, estimateR2MonthlyUsd } = await import("./r2.server");

    if (r2Accounts.length > 0) {
      for (const acc of r2Accounts) {
        if (acc.is_active) activeR2Count++;
        hotCapacity += Number(acc.max_capacity_bytes || 10 * 1024 * 1024 * 1024);
        hotUsage += Number(acc.current_usage_bytes || 0);
        hotFiles += Number(acc.file_count || 0);
      }
    } else {
      activeR2Count = 1;
      hotCapacity = 10 * 1024 * 1024 * 1024;
      if (isR2Configured()) {
        try {
          const live = await measureR2BucketUsage(null);
          hotUsage = live.totalBytes;
          hotFiles = live.totalObjects;
          liveMeasured = true;
        } catch (err: any) {
          r2MeasureError = err?.message || "Erro ao medir ocupação do Cloudflare R2.";
        }
      }
    }

    const r2Billing = estimateR2MonthlyUsd(hotUsage);
    const hotUsagePercent = hotCapacity > 0 ? Math.min(100, Number(((hotUsage / hotCapacity) * 100).toFixed(2))) : 0;

    const { count: pendingPurgeRaw } = await (supabaseAdmin as any)
      .from("message_attachments")
      .select("id", { count: "exact", head: true })
      .eq("storage_tier", "cold_drive")
      .not("cold_storage_file_id", "is", null)
      .not("storage_key", "is", null);

    const driveAcc = driveAccounts[0];
    const driveConnected = Boolean(driveAcc?.is_active);
    let driveCapacity = Number(driveAcc?.max_capacity_bytes || 5 * 1024 * 1024 * 1024 * 1024);
    let driveUsage = Number(driveAcc?.current_usage_bytes || 0);
    const driveFiles = Number(driveAcc?.file_count || 0);
    let quotaError: string | null = null;

    if (driveConnected && driveAcc?.google_service_account) {
      try {
        const { fetchGoogleDriveQuota } = await import("./google-drive-vault.server");
        const quota = await fetchGoogleDriveQuota(driveAcc.google_service_account);
        driveUsage = quota.usageBytes;
        if (quota.limitBytes && quota.limitBytes > 0) {
          driveCapacity = quota.limitBytes;
        }
      } catch (err: any) {
        quotaError = err?.message || "Não foi possível consultar a cota do Google Drive.";
      }
    }

    const cutoffIso = new Date(Date.now() - hotRetentionDays * 86_400_000).toISOString();
    const { count: pendingArchiveRaw } = await (supabaseAdmin as any)
      .from("message_attachments")
      .select("id", { count: "exact", head: true })
      .or("storage_tier.is.null,storage_tier.eq.hot_r2")
      .or("mime_type.is.null,mime_type.neq.image/webp")
      .is("cold_storage_file_id", null)
      .not("storage_key", "is", null)
      .lt("created_at", cutoffIso);

    let crmArchivedBytes = 0;
    for (let page = 0; page < 50; page++) {
      const from = page * 1000;
      const { data: coldRows } = await (supabaseAdmin as any)
        .from("message_attachments")
        .select("id, size_bytes")
        .eq("storage_tier", "cold_drive")
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (!coldRows?.length) break;
      for (const r of coldRows) {
        crmArchivedBytes += Number(r.size_bytes) || 0;
      }
      if (coldRows.length < 1000) break;
    }

    const driveUsagePercent =
      driveCapacity > 0 ? Number(((driveUsage / driveCapacity) * 100).toFixed(2)) : 0;

    return {
      hotPool: {
        totalAccounts: r2Accounts.length || 1,
        activeAccounts: activeR2Count,
        totalCapacityBytes: hotCapacity,
        totalUsageBytes: hotUsage,
        usagePercent: hotUsagePercent,
        filesCount: hotFiles,
        estimatedMonthlyUsd: r2Billing.estimatedMonthlyUsd,
        freeTierBytes: r2Billing.freeTierBytes,
        billableBytes: r2Billing.billableBytes,
        pendingPurgeFromR2Count: Number(pendingPurgeRaw || 0),
        liveMeasured,
        measureError: r2MeasureError,
      },
      coldVault: {
        connected: driveConnected,
        provider: "Google Drive",
        totalCapacityBytes: driveCapacity,
        totalUsageBytes: driveUsage,
        crmArchivedBytes,
        usagePercent: driveUsagePercent,
        filesCount: driveFiles,
        rootFolderId: driveAcc?.google_root_folder_id || null,
        pendingArchiveCount: Number(pendingArchiveRaw || 0),
        quotaError,
      },
      settings: {
        rotationStrategy,
        hotRetentionDays,
        autoArchiveEnabled,
        warningThresholdPercent,
      },
    };
  });

export const listStorageAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StorageAccountView[]> => {
    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: accounts, error } = await (supabaseAdmin as any)
      .from("storage_accounts")
      .select(
        "id,provider,label,role,is_active,priority,bucket_name,public_domain,max_capacity_bytes,current_usage_bytes,file_count,status,health_status,last_health_check_at,company_id",
      )
      .is("company_id", null)
      .order("priority", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      console.error("[StorageAdmin] Error listando contas globais:", error);
    }

    const list: StorageAccountView[] = (accounts || []).map((acc: any) => ({
      id: acc.id,
      provider: acc.provider,
      label: acc.label,
      role: acc.role,
      is_active: Boolean(acc.is_active),
      priority: Number(acc.priority || 1),
      bucket_name: acc.bucket_name,
      public_domain: acc.public_domain,
      max_capacity_bytes: Number(acc.max_capacity_bytes || 8589934592),
      current_usage_bytes: Number(acc.current_usage_bytes || 0),
      file_count: Number(acc.file_count || 0),
      status: acc.status || "ready",
      health_status: acc.health_status || "ok",
      last_health_check_at: acc.last_health_check_at,
      is_system_fallback: false,
    }));

    const hasR2 = list.some((a) => a.provider === "cloudflare_r2");
    if (!hasR2) {
      const { getDefaultR2EnvConfig } = await import("./storage-pool.server");
      const def = getDefaultR2EnvConfig();
      list.unshift({
        id: "system-default-r2",
        provider: "cloudflare_r2",
        label: `${def.label} (${def.bucket})`,
        role: "hot_pool",
        is_active: true,
        priority: 1,
        bucket_name: def.bucket,
        public_domain: def.publicBaseUrl,
        max_capacity_bytes: 10 * 1024 * 1024 * 1024,
        current_usage_bytes: 0,
        file_count: 0,
        status: "ready",
        health_status: "ok",
        last_health_check_at: new Date().toISOString(),
        is_system_fallback: true,
      });
    }

    return list;
  });

export const saveR2StorageAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id?: string | null;
      label: string;
      accountId: string;
      accessKeyId: string;
      secretAccessKey: string;
      bucketName: string;
      publicDomain?: string | null;
      priority?: number;
      maxCapacityGb?: number;
    }) => ({
      id: input?.id || null,
      label: (typeof input?.label === "string" ? input?.label : "").trim() || "Nova Conta R2",
      accountId: (typeof input?.accountId === "string" ? input?.accountId : "").trim() || "",
      accessKeyId: (typeof input?.accessKeyId === "string" ? input?.accessKeyId : "").trim() || "",
      secretAccessKey: (typeof input?.secretAccessKey === "string" ? input?.secretAccessKey : "").trim() || "",
      bucketName: (typeof input?.bucketName === "string" ? input?.bucketName : "").trim() || "",
      publicDomain: (typeof input?.publicDomain === "string" ? input?.publicDomain : "").trim() || null,
      priority: Number(input?.priority || 1),
      maxCapacityGb: Number(input?.maxCapacityGb || 8),
    }),
  )
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase);

    if (!data.accountId || !data.accessKeyId || !data.secretAccessKey || !data.bucketName) {
      throw new Error("Todos os campos de Cloudflare R2 são obrigatórios.");
    }

    const { testR2Connection } = await import("./storage-pool.server");
    const testResult = await testR2Connection({
      accountId: data.accountId,
      accessKeyId: data.accessKeyId,
      secretAccessKey: data.secretAccessKey,
      bucket: data.bucketName,
    });

    if (!testResult.ok) {
      throw new Error(`Teste de conexão falhou: ${testResult.message}`);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const maxCapacityBytes = Math.round(data.maxCapacityGb * 1024 * 1024 * 1024);

    const payload = {
      company_id: null,
      provider: "cloudflare_r2",
      label: data.label,
      role: "hot_pool",
      is_active: true,
      priority: data.priority,
      account_id: data.accountId,
      access_key_id: data.accessKeyId,
      secret_access_key: data.secretAccessKey,
      bucket_name: data.bucketName,
      public_domain: data.publicDomain,
      max_capacity_bytes: maxCapacityBytes,
      status: "ready",
      health_status: "ok",
      last_health_check_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (data.id && data.id !== "system-default-r2") {
      const { data: updated, error } = await (supabaseAdmin as any)
        .from("storage_accounts")
        .update(payload)
        .eq("id", data.id)
        .is("company_id", null)
        .select("id")
        .maybeSingle();

      if (error || !updated) {
        throw new Error("Conta global não encontrada ou erro ao atualizar.");
      }
      return { ok: true, message: "Conta global Cloudflare R2 atualizada com sucesso." };
    } else {
      const { data: inserted, error } = await (supabaseAdmin as any)
        .from("storage_accounts")
        .insert(payload)
        .select("id")
        .single();

      if (error || !inserted) {
        throw new Error(error?.message || "Erro ao adicionar conta R2 ao pool global.");
      }
      return { ok: true, message: "Nova conta global Cloudflare R2 adicionada ao pool." };
    }
  });

export const saveGoogleDriveAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id?: string | null;
      label: string;
      credentialsJson: string;
      rootFolderId?: string | null;
      maxCapacityTb?: number;
    }) => ({
      id: input?.id || null,
      label: (typeof input?.label === "string" ? input?.label : "").trim() || "Bóveda Global Google Drive",
      credentialsJson: (typeof input?.credentialsJson === "string" ? input?.credentialsJson : "").trim() || "",
      rootFolderId: (typeof input?.rootFolderId === "string" ? input?.rootFolderId : "").trim() || null,
      maxCapacityTb: Number(input?.maxCapacityTb || 5),
    }),
  )
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase);

    let parsedJson: any = null;
    try {
      parsedJson = JSON.parse(data.credentialsJson);
      const oauthSrc = parsedJson?.installed || parsedJson?.web || parsedJson;
      const isOAuth = Boolean(
        oauthSrc?.client_id && oauthSrc?.client_secret && (parsedJson?.refresh_token || oauthSrc?.refresh_token),
      );
      const isServiceAccount = Boolean(parsedJson?.client_email && parsedJson?.private_key);
      if (!isOAuth && !isServiceAccount) {
        throw new Error(
          "O JSON precisa conter credenciais OAuth (client_id, client_secret, refresh_token) ou Service Account (client_email, private_key).",
        );
      }
    } catch (e: any) {
      throw new Error(e?.message || "O arquivo ou texto fornecido não é um JSON válido do Google Drive.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const maxCapacityBytes = Math.round(data.maxCapacityTb * 1024 * 1024 * 1024 * 1024);

    let initialUsageBytes = 0;
    let detectedCapacityBytes = maxCapacityBytes;
    try {
      const { fetchGoogleDriveQuota } = await import("./google-drive-vault.server");
      const quota = await fetchGoogleDriveQuota(parsedJson);
      initialUsageBytes = quota.usageBytes;
      if (quota.limitBytes && quota.limitBytes > 0) {
        detectedCapacityBytes = quota.limitBytes;
      }
    } catch {
      // Se falhar a checagem inicial, salva mesmo assim e exibe aviso na UI
    }

    const payload = {
      company_id: null,
      provider: "google_drive",
      label: data.label,
      role: "cold_archive",
      is_active: true,
      priority: 1,
      google_service_account: parsedJson,
      google_root_folder_id: data.rootFolderId,
      max_capacity_bytes: detectedCapacityBytes,
      current_usage_bytes: initialUsageBytes,
      status: "ready",
      health_status: "ok",
      last_health_check_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (data.id) {
      const { data: updated, error } = await (supabaseAdmin as any)
        .from("storage_accounts")
        .update(payload)
        .eq("id", data.id)
        .is("company_id", null)
        .select("id")
        .maybeSingle();

      if (error || !updated) {
        throw new Error("Bóveda global não encontrada ou erro ao atualizar.");
      }
      return { ok: true, message: "Conexão global com Google Drive atualizada com sucesso." };
    } else {
      const { data: inserted, error } = await (supabaseAdmin as any)
        .from("storage_accounts")
        .insert(payload)
        .select("id")
        .single();

      if (error || !inserted) {
        throw new Error(error?.message || "Erro ao conectar bóveda global Google Drive.");
      }
      return { ok: true, message: "Bóveda global Google Drive conectada com sucesso para arquivo frio." };
    }
  });

export const updatePoolSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      rotationStrategy: RotationStrategy;
      hotRetentionDays: number;
      autoArchiveEnabled: boolean;
    }) => ({
      rotationStrategy: input?.rotationStrategy || "smart_failover",
      hotRetentionDays: Number(input?.hotRetentionDays || 30),
      autoArchiveEnabled: Boolean(input?.autoArchiveEnabled),
    }),
  )
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const payload = {
      company_id: null,
      rotation_strategy: data.rotationStrategy,
      hot_retention_days: data.hotRetentionDays,
      auto_archive_enabled: data.autoArchiveEnabled,
      updated_at: new Date().toISOString(),
    };

    const { data: existing } = await (supabaseAdmin as any)
      .from("storage_pool_settings")
      .select("id")
      .is("company_id", null)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await (supabaseAdmin as any)
        .from("storage_pool_settings")
        .update(payload)
        .eq("id", existing.id)
        .is("company_id", null);

      if (error) throw new Error(`Falha ao salvar configurações globais do pool: ${error.message}`);
    } else {
      const { error } = await (supabaseAdmin as any)
        .from("storage_pool_settings")
        .insert(payload);

      if (error) throw new Error(`Falha ao registrar configurações globais do pool: ${error.message}`);
    }

    return { ok: true, message: "Estratégia global do pool e retenção salvas com sucesso." };
  });

export const deleteStorageAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => ({ id: String(input?.id || "") }))
  .handler(async ({ context, data }) => {
    if (data.id === "system-default-r2") {
      throw new Error("A conta primária de sistema não pode ser removida.");
    }

    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: deleted, error } = await (supabaseAdmin as any)
      .from("storage_accounts")
      .delete()
      .eq("id", data.id)
      .is("company_id", null)
      .select("id")
      .maybeSingle();

    if (error || !deleted) {
      throw new Error("Conta global não encontrada ou erro ao excluir.");
    }

    return { ok: true, message: "Conta removida do pool global com sucesso." };
  });

export const syncGoogleDriveQuota = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => input ?? {})
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { fetchGoogleDriveQuota } = await import("./google-drive-vault.server");

    const { data: driveAcc, error } = await (supabaseAdmin as any)
      .from("storage_accounts")
      .select("*")
      .is("company_id", null)
      .eq("provider", "google_drive")
      .eq("is_active", true)
      .order("priority", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!driveAcc?.google_service_account) {
      throw new Error("Nenhuma bóveda Google Drive conectada no momento.");
    }

    const quota = await fetchGoogleDriveQuota(driveAcc.google_service_account);
    const patch: Record<string, any> = {
      current_usage_bytes: quota.usageBytes,
      last_health_check_at: new Date().toISOString(),
      health_status: "ok",
      updated_at: new Date().toISOString(),
    };
    if (quota.limitBytes && quota.limitBytes > 0) {
      patch.max_capacity_bytes = quota.limitBytes;
    }

    await (supabaseAdmin as any)
      .from("storage_accounts")
      .update(patch)
      .eq("id", driveAcc.id);

    return { ok: true, quota };
  });

export const runColdArchiveNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input?: { maxFiles?: number }) => ({
    maxFiles: Math.max(1, Math.min(100, Number(input?.maxFiles ?? 25))),
  }))
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase);
    const { runColdArchiveToGoogleDrive } = await import("./google-drive-vault.server");
    return await runColdArchiveToGoogleDrive({ maxFiles: data.maxFiles });
  });

export const syncR2UsageNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => input ?? {})
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { measureR2BucketUsage } = await import("./r2.server");

    const { data: r2Accounts } = await (supabaseAdmin as any)
      .from("storage_accounts")
      .select("id")
      .is("company_id", null)
      .eq("provider", "cloudflare_r2")
      .eq("is_active", true);

    if (r2Accounts && r2Accounts.length > 0) {
      let totalObjects = 0;
      let totalBytes = 0;
      for (const acc of r2Accounts) {
        const stats = await measureR2BucketUsage(acc.id);
        totalObjects += stats.totalObjects;
        totalBytes += stats.totalBytes;
        await (supabaseAdmin as any)
          .from("storage_accounts")
          .update({
            current_usage_bytes: stats.totalBytes,
            file_count: stats.totalObjects,
            last_health_check_at: new Date().toISOString(),
            health_status: "ok",
            updated_at: new Date().toISOString(),
          })
          .eq("id", acc.id);
      }
      const { estimateR2MonthlyUsd } = await import("./r2.server");
      return { ok: true, totalObjects, totalBytes, ...estimateR2MonthlyUsd(totalBytes) };
    }

    const stats = await measureR2BucketUsage(null);
    return { ok: true, ...stats };
  });

export const purgeArchivedFromR2Now = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input?: { maxFiles?: number }) => ({
    maxFiles: Math.max(1, Math.min(200, Number(input?.maxFiles ?? 50))),
  }))
  .handler(async ({ context, data }) => {
    await assertSuperAdmin(context.supabase);
    const { purgeAlreadyArchivedFromR2 } = await import("./google-drive-vault.server");
    return await purgeAlreadyArchivedFromR2(data.maxFiles);
  });
