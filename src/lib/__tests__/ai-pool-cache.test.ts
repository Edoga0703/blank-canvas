import { beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingleMock = vi.fn();
const eqProviderMock = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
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
  });

  it("coalesce llamadas concurrentes a global_ai_config y sirve hits desde memoria", async () => {
    maybeSingleMock.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return { data: { value: { ai_provider: "drael", ai_model: "drael-v1" } } };
    });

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

    invalidateGlobalAiConfigCache();
    await getGlobalAiConfigCached(15_000);
    expect(maybeSingleMock).toHaveBeenCalledTimes(2);
  });

  it("cachea metadatos de ai_provider_keys por proveedor e invalida inmediatamente", async () => {
    eqProviderMock.mockResolvedValue({
      data: [{ id: "k1", active: true, cooldown_until: null }],
    });

    const first = await getAiProviderKeysMetaCached("drael", 15_000);
    const second = await getAiProviderKeysMetaCached("drael", 15_000);

    expect(eqProviderMock).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);

    invalidateAiProviderKeysCache("drael");
    await getAiProviderKeysMetaCached("drael", 15_000);
    expect(eqProviderMock).toHaveBeenCalledTimes(2);
  });
});
