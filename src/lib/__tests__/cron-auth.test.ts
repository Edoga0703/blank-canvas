import { afterEach, describe, expect, it } from "vitest";
import { assertCronRequest } from "../cron-auth.server";

describe("assertCronRequest", () => {
  const originalSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  });

  it("fails closed with 500 when CRON_SECRET is missing", async () => {
    delete process.env.CRON_SECRET;
    const req = new Request("https://example.com/api/public/hooks/process-campaigns", {
      method: "POST",
    });
    const res = assertCronRequest(req);
    expect(res?.status).toBe(500);
  });

  it("returns 401 when header is missing or mismatched", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const missing = assertCronRequest(new Request("https://example.com/hook", { method: "POST" }));
    expect(missing?.status).toBe(401);

    const wrong = assertCronRequest(
      new Request("https://example.com/hook", {
        method: "POST",
        headers: { "x-cron-secret": "wrong-token" },
      }),
    );
    expect(wrong?.status).toBe(401);
  });

  it("allows valid x-cron-secret header", () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const res = assertCronRequest(
      new Request("https://example.com/hook", {
        method: "POST",
        headers: { "x-cron-secret": "super-secret-cron-token" },
      }),
    );
    expect(res).toBeNull();
  });

  it("allows valid Authorization Bearer token (case-insensitive)", () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const res = assertCronRequest(
      new Request("https://example.com/hook", {
        method: "POST",
        headers: { authorization: "bearer super-secret-cron-token" },
      }),
    );
    expect(res).toBeNull();
  });
});
