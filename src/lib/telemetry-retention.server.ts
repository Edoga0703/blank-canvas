export const TELEMETRY_DEFAULT_BATCH_LIMIT = 2000;
export const TELEMETRY_MIN_BATCH_LIMIT = 100;
export const TELEMETRY_MAX_BATCH_LIMIT = 2000;

export interface TelemetryCleanupSummary {
  inbox_payloads_nulled: number;
  inbox_rows_deleted: number;
  fallback_jobs_deleted: number;
  automation_events_deleted: number;
  batch_limit: number;
}

export interface TelemetryCleanupResult {
  ok: boolean;
  executedAt: string;
  batchLimit: number;
  summary: TelemetryCleanupSummary | null;
  error: string | null;
}

/**
 * Normaliza y acota `batch_limit` dentro de [100, 2000] para evitar bloqueos de locks
 * largos o timeouts 524 de Cloudflare durante la limpieza en lotes.
 */
export function clampTelemetryBatchLimit(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return TELEMETRY_DEFAULT_BATCH_LIMIT;
  const floored = Math.floor(n);
  if (floored < TELEMETRY_MIN_BATCH_LIMIT) return TELEMETRY_MIN_BATCH_LIMIT;
  if (floored > TELEMETRY_MAX_BATCH_LIMIT) return TELEMETRY_MAX_BATCH_LIMIT;
  return floored;
}

/**
 * Extrae `batch_limit` opcional desde query string (?batch_limit=1000) o JSON body.
 */
export async function resolveTelemetryBatchLimit(request: Request): Promise<number> {
  try {
    const url = new URL(request.url);
    const qsVal = url.searchParams.get("batch_limit");
    if (qsVal !== null && qsVal.trim() !== "") {
      return clampTelemetryBatchLimit(qsVal);
    }
  } catch {
    // URL inválida o relativa: fallback a body/default
  }

  if (request.method === "POST") {
    try {
      const contentType = request.headers.get("content-type") ?? "";
      if (contentType.toLowerCase().includes("application/json")) {
        const body = (await request.json()) as { batch_limit?: unknown } | null;
        if (body && body.batch_limit !== undefined && body.batch_limit !== null) {
          return clampTelemetryBatchLimit(body.batch_limit);
        }
      }
    } catch {
      // Body vacío o JSON malformado: usar default seguro
    }
  }

  return TELEMETRY_DEFAULT_BATCH_LIMIT;
}

/**
 * Ejecuta la RPC `cleanup_telemetry_batch` en lotes acotados.
 * Nunca expone mensajes internos de Postgres al cliente HTTP.
 */
export async function runTelemetryCleanupBatch(
  adminClient: { rpc: (fn: string, params: Record<string, unknown>) => Promise<{ data: any; error: any }> },
  batchLimit: number,
  nowIso: string = new Date().toISOString(),
): Promise<{ status: number; payload: TelemetryCleanupResult }> {
  const safeLimit = clampTelemetryBatchLimit(batchLimit);
  const { data, error } = await adminClient.rpc("cleanup_telemetry_batch", {
    p_batch_limit: safeLimit,
  });

  if (error) {
    console.error("[cleanup-telemetry] RPC cleanup_telemetry_batch failed:", error?.message ?? error);
    return {
      status: 500,
      payload: {
        ok: false,
        executedAt: nowIso,
        batchLimit: safeLimit,
        summary: null,
        error: "Error interno ejecutando limpieza de telemetría",
      },
    };
  }

  const summary: TelemetryCleanupSummary = {
    inbox_payloads_nulled: Number(data?.inbox_payloads_nulled ?? 0),
    inbox_rows_deleted: Number(data?.inbox_rows_deleted ?? 0),
    fallback_jobs_deleted: Number(data?.fallback_jobs_deleted ?? 0),
    automation_events_deleted: Number(data?.automation_events_deleted ?? 0),
    batch_limit: Number(data?.batch_limit ?? safeLimit),
  };

  return {
    status: 200,
    payload: {
      ok: true,
      executedAt: nowIso,
      batchLimit: safeLimit,
      summary,
      error: null,
    },
  };
}
