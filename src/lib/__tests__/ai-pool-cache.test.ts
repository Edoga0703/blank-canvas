import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingleMock = vi.fn();
const eqProviderMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: rpcMock,
    from: vi.fn((table: string) => {
      if (table === "master_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: maybeSingleMock,
            }),
          }),
        };
      }
      if (table === "ai_provider_keys") {
        return {
          select: () => ({
            eq: eqProviderMock,
          }),
        };
      }
      return {};
    }),
  },
}));

import {
  cooldownPoolKey,
  getAiProviderKeysMetaCached,
  getGlobalAiConfigCached,
  invalidateAiProviderKeysCache,
  invalidateGlobalAiConfigCache,
} from "../ai-pool.server";

describe("ai-pool TTL cache & single-flight", () => {
  beforeEach(() => {
    invalidateGlobalAiConfigCache();
    invalidateAiProviderKeysCache();
    maybeSingleMock.mockReset();
    eqProviderMock.mockReset();
    rpcMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesce llamadas concurrentes a global_ai_config, sirve hits desde memoria y expira tras TTL", async () => {
    vi.useFakeTimers();
    maybeSingleMock.mockImplementation(async () => ({
      data: { value: { ai_provider: "drael", ai_model: "drael-v1" } },
    }));

    const [a, b, c] = await Promise.all([
      getGlobalAiConfigCached(15_000),
      getGlobalAiConfigCached(15_000),
      getGlobalAiConfigCached(15_000),
    ]);
    const d = await getGlobalAiConfigCached(15_000);

    expect(maybeSingleMock).toHaveBeenCalledTimes(1);
    expect(a.ai_provider).toBe("drael");
    expect(b.ai_model).toBe("drael-v1");
    expect(c).toEqual(d);

    // Expiración real tras TTL
    vi.advanceTimersByTime(15_001);
    await getGlobalAiConfigCached(15_000);
    expect(maybeSingleMock).toHaveBeenCalledTimes(2);
  });

  it("coalesce llamadas concurrentes de ai_provider_keys por proveedor e invalida inmediatamente", async () => {
    eqProviderMock.mockResolvedValue({
      data: [{ id: "k1", active: true, cooldown_until: null }],
    });

    const [first, second] = await Promise.all([
      getAiProviderKeysMetaCached("drael", 15_000),
      getAiProviderKeysMetaCached("drael", 15_000),
    ]);

    expect(eqProviderMock).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);

    invalidateAiProviderKeysCache("drael");
    await getAiProviderKeysMetaCached("drael", 15_000);
    expect(eqProviderMock).toHaveBeenCalledTimes(2);
  });

  it("descarta lecturas in-flight obsoletas si se invalida la caché durante el vuelo (generation guard)", async () => {
    let resolveStaleConfig!: (v: any) => void;
    const staleConfigStarted = new Promise<void>((r) => {
      maybeSingleMock.mockImplementationOnce(() => {
        r();
        return new Promise((res) => { resolveStaleConfig = res; });
      });
    });
    maybeSingleMock.mockResolvedValueOnce({ data: { value: { ai_model: "fresh-model" } } });

    const staleReq = getGlobalAiConfigCached(15_000);
    await staleConfigStarted;
    invalidateGlobalAiConfigCache();
    resolveStaleConfig({ data: { value: { ai_model: "stale-model" } } });
    await staleReq;

    // La lectura posterior NO debe recibir stale-model cacheado
    const fresh = await getGlobalAiConfigCached(15_000);
    expect(fresh.ai_model).toBe("fresh-model");
    expect(maybeSingleMock).toHaveBeenCalledTimes(2);

    let resolveStaleKeys!: (v: any) => void;
    const staleKeysStarted = new Promise<void>((r) => {
      eqProviderMock.mockImplementationOnce(() => {
        r();
        return new Promise((res) => { resolveStaleKeys = res; });
      });
    });
    eqProviderMock.mockResolvedValueOnce({
      data: [{ id: "k1", active: true, cooldown_until: "2099-01-01T00:00:00Z" }],
    });

    const staleKeysReq = getAiProviderKeysMetaCached("drael", 15_000);
    await staleKeysStarted;
    invalidateAiProviderKeysCache("drael");
    resolveStaleKeys({ data: [{ id: "k1", active: true, cooldown_until: null }] });
    await staleKeysReq;

    const freshKeys = await getAiProviderKeysMetaCached("drael", 15_000);
    expect(freshKeys[0]?.cooldown_until).toBe("2099-01-01T00:00:00Z");
    expect(eqProviderMock).toHaveBeenCalledTimes(2);
  });

  it("cooldownPoolKey invalida la caché DESPUÉS de completar el RPC en Postgres", async () => {
    let resolveRpc!: (v: any) => void;
    const rpcStarted = new Promise<void>((r) => {
      rpcMock.mockImplementationOnce(() => {
        r();
        return new Promise((res) => { resolveRpc = res; });
      });
    });

    eqProviderMock
      .mockResolvedValueOnce({ data: [{ id: "k1", active: true, cooldown_until: null }] })
      .mockResolvedValueOnce({ data: [{ id: "k1", active: true, cooldown_until: "2099-01-01T00:00:00Z" }] });

    // Poblar caché antes del cooldown
    await getAiProviderKeysMetaCached("drael", 15_000);
    expect(eqProviderMock).toHaveBeenCalledTimes(1);

    const cdPromise = cooldownPoolKey("k1", 600, "quota exceeded");
    await rpcStarted;
    // Mientras el RPC sigue en vuelo, la caché todavía no fue invalidada antes del commit
    const duringRpc = await getAiProviderKeysMetaCached("drael", 15_000);
    expect(duringRpc[0]?.cooldown_until).toBeNull();
    expect(eqProviderMock).toHaveBeenCalledTimes(1);

    resolveRpc({ error: null });
    await cdPromise;

    // Tras resolver el RPC, el finally invalida la caché y el siguiente turno lee cooldown_until real
    const after = await getAiProviderKeysMetaCached("drael", 15_000);
    expect(after[0]?.cooldown_until).toBe("2099-01-01T00:00:00Z");
    expect(eqProviderMock).toHaveBeenCalledTimes(2);
  });
});
