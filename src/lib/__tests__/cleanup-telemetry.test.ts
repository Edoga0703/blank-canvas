import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertCronRequest } from "@/lib/cron-auth.server";
import {
  clampTelemetryBatchLimit,
  resolveTelemetryBatchLimit,
  runTelemetryCleanupBatch,
  TELEMETRY_DEFAULT_BATCH_LIMIT,
  TELEMETRY_MAX_BATCH_LIMIT,
  TELEMETRY_MIN_BATCH_LIMIT,
} from "@/lib/telemetry-retention.server";

describe("assertCronRequest (auth cron cleanup-telemetry)", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = "test-cron-secret-ola3";
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("retorna 500 si CRON_SECRET no está configurado", () => {
    delete process.env.CRON_SECRET;
    const req = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
    });
    const res = assertCronRequest(req);
    expect(res).not.toBeNull();
    expect(res?.status).toBe(500);
  });

  it("retorna 401 si falta header o el secreto no coincide", () => {
    const reqNoHeader = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
    });
    expect(assertCronRequest(reqNoHeader)?.status).toBe(401);

    const reqBad = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
      headers: { "x-cron-secret": "wrong-secret" },
    });
    expect(assertCronRequest(reqBad)?.status).toBe(401);
  });

  it("permite x-cron-secret y Authorization Bearer válidos", () => {
    const reqHeader = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
      headers: { "x-cron-secret": "test-cron-secret-ola3" },
    });
    expect(assertCronRequest(reqHeader)).toBeNull();

    const reqBearer = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
      headers: { authorization: "Bearer test-cron-secret-ola3" },
    });
    expect(assertCronRequest(reqBearer)).toBeNull();
  });
});

describe("telemetry-retention.server", () => {
  it("acota batch_limit al rango seguro [100..2000]", () => {
    expect(clampTelemetryBatchLimit(undefined)).toBe(TELEMETRY_DEFAULT_BATCH_LIMIT);
    expect(clampTelemetryBatchLimit("abc")).toBe(TELEMETRY_DEFAULT_BATCH_LIMIT);
    expect(clampTelemetryBatchLimit(10)).toBe(TELEMETRY_MIN_BATCH_LIMIT);
    expect(clampTelemetryBatchLimit(50000)).toBe(TELEMETRY_MAX_BATCH_LIMIT);
    expect(clampTelemetryBatchLimit(750.9)).toBe(750);
  });

  it("resuelve batch_limit desde query string o JSON body con fallback seguro", async () => {
    const reqQs = new Request(
      "https://app.capiconversa.com/api/public/hooks/cleanup-telemetry?batch_limit=500",
      { method: "POST" },
    );
    expect(await resolveTelemetryBatchLimit(reqQs)).toBe(500);

    const reqBody = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batch_limit: 1200 }),
    });
    expect(await resolveTelemetryBatchLimit(reqBody)).toBe(1200);

    const reqBroken = new Request("https://app.capiconversa.com/api/public/hooks/cleanup-telemetry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad-json",
    });
    expect(await resolveTelemetryBatchLimit(reqBroken)).toBe(TELEMETRY_DEFAULT_BATCH_LIMIT);
  });

  it("invoca cleanup_telemetry_batch con p_batch_limit acotado y devuelve resumen estructurado", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        inbox_payloads_nulled: 2000,
        inbox_rows_deleted: 412,
        fallback_jobs_deleted: 89,
        automation_events_deleted: 310,
        batch_limit: 2000,
      },
      error: null,
    });

    const result = await runTelemetryCleanupBatch({ rpc }, 99999, "2026-12-23T19:00:00.000Z");

    expect(rpc).toHaveBeenCalledWith("cleanup_telemetry_batch", { p_batch_limit: 2000 });
    expect(result.status).toBe(200);
    expect(result.payload).toEqual({
      ok: true,
      executedAt: "2026-12-23T19:00:00.000Z",
      batchLimit: 2000,
      summary: {
        inbox_payloads_nulled: 2000,
        inbox_rows_deleted: 412,
        fallback_jobs_deleted: 89,
        automation_events_deleted: 310,
        batch_limit: 2000,
      },
      error: null,
    });
  });

  it("enmascara errores internos de Postgres en HTTP 500 sin filtrar detalles SQL", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'permission denied for relation "messaging_inbox_events"' },
    });

    const result = await runTelemetryCleanupBatch({ rpc }, 1000, "2026-12-23T19:00:00.000Z");

    expect(result.status).toBe(500);
    expect(result.payload.ok).toBe(false);
    expect(result.payload.summary).toBeNull();
    expect(result.payload.error).not.toContain("messaging_inbox_events");
    expect(errSpy).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });
});
