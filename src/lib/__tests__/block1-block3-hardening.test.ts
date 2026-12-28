import { describe, it, expect, afterEach } from "vitest";
import { resolveMetaPublishGraphBase } from "../meta-publish.server";
import { syncAgentKnowledgeChunks } from "../knowledge-rag.server";
import { leadPhotoSignature } from "../lead-photo.server";

describe("Block 1 & Block 3 hardening regressions", () => {
  const savedEnv = {
    LEAD_PHOTO_SECRET: process.env.LEAD_PHOTO_SECRET,
    EXTERNAL_SERVICE_ROLE_KEY: process.env.EXTERNAL_SERVICE_ROLE_KEY,
    APP_SERVICE_ROLE_KEY: process.env.APP_SERVICE_ROLE_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete (process.env as any)[k];
      else (process.env as any)[k] = v;
    }
  });

  it("routes Instagram Login tokens (IGAA/IGQV/IGQW) to graph.instagram.com and EAA to graph.facebook.com", () => {
    expect(resolveMetaPublishGraphBase("IGAAtesttoken123")).toBe("https://graph.instagram.com/v25.0");
    expect(resolveMetaPublishGraphBase("IGQVtesttoken123")).toBe("https://graph.instagram.com/v25.0");
    expect(resolveMetaPublishGraphBase("IGQWtesttoken123")).toBe("https://graph.instagram.com/v25.0");
    expect(resolveMetaPublishGraphBase("Bearer IGAAtesttoken123")).toBe("https://graph.instagram.com/v25.0");
    expect(resolveMetaPublishGraphBase("EAABtesttoken123")).toBe("https://graph.facebook.com/v25.0");
  });

  it("preserves prior active RAG chunks when a mid-batch insert fails (insert-before-deactivate)", async () => {
    let deactivatedPrev = false;
    let rolledBackNew = false;

    const fakeAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: async () => ({ data: [{ id: "old-chunk-1" }, { id: "old-chunk-2" }], error: null }),
            }),
          }),
        }),
        insert: () => ({
          select: async () => ({ data: null, error: { message: "simulated DB insert failure" } }),
        }),
        update: () => ({
          eq: () => ({
            eq: () => ({
              in: async (_col: string, ids: string[]) => {
                if (ids.includes("old-chunk-1")) deactivatedPrev = true;
                return { error: null };
              },
            }),
            in: async () => {
              rolledBackNew = true;
              return { error: null };
            },
          }),
        }),
      }),
    };

    await expect(
      syncAgentKnowledgeChunks(fakeAdmin, {
        companyId: "comp-1",
        agentId: "agent-1",
        files: [
          {
            name: "manual.txt",
            textStatus: "ok",
            text: "Este es un documento de prueba suficientemente largo para generar un chunk valido en RAG.",
          },
        ],
      }),
    ).rejects.toThrow("simulated DB insert failure");

    expect(deactivatedPrev).toBe(false);
    expect(rolledBackNew).toBe(false);
  });

  it("fails closed in leadPhotoSignature when no signing secret is configured", () => {
    delete process.env.LEAD_PHOTO_SECRET;
    delete process.env.EXTERNAL_SERVICE_ROLE_KEY;
    delete process.env.APP_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    expect(() => leadPhotoSignature("comp-1", "584249174586")).toThrow(/LEAD_PHOTO_SECRET/);

    process.env.LEAD_PHOTO_SECRET = "unit-test-secret-key";
    const sig = leadPhotoSignature("comp-1", "584249174586");
    expect(sig).toMatch(/^[a-f0-9]{24}$/);
  });
});
