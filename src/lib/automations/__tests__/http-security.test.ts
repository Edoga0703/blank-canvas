import { describe, it, expect, vi } from "vitest";
import {
  assertSafeWebhookUrl,
  isPrivateIpAddress,
  assertSafeWebhookUrlWithDns,
  redactHeadersForLog,
} from "../http-security.server";

describe("http-security.server (V22A)", () => {
  it("classifies private and reserved IPv4/IPv6 addresses accurately and rejects insecure URLs", () => {
    expect(isPrivateIpAddress("127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("10.0.0.5")).toBe(true);
    expect(isPrivateIpAddress("172.16.0.1")).toBe(true);
    expect(isPrivateIpAddress("192.168.1.10")).toBe(true);
    expect(isPrivateIpAddress("169.254.169.254")).toBe(true);
    expect(isPrivateIpAddress("100.64.0.1")).toBe(true);
    expect(isPrivateIpAddress("0.0.0.0")).toBe(true);
    expect(isPrivateIpAddress("::1")).toBe(true);
    expect(isPrivateIpAddress("fc00::1")).toBe(true);
    expect(isPrivateIpAddress("fe80::1")).toBe(true);
    expect(isPrivateIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("::")).toBe(true);
    expect(isPrivateIpAddress("0:0:0:0:0:0:0:0")).toBe(true);
    expect(isPrivateIpAddress("0:0:0:0:0:ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("64:ff9b::127.0.0.1")).toBe(true);

    expect(() => assertSafeWebhookUrl("http://example.com/hook")).toThrow(/HTTPS/i);
    expect(() => assertSafeWebhookUrl("https://user:pass@example.com/hook")).toThrow(/credenci/i);
    expect(() => assertSafeWebhookUrl("https://localhost./hook")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://printer.local/hook")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://metadata.google.internal./")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://[::]/hook")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://[64:ff9b::1]/hook")).toThrow(/anti-SSRF/i);

    expect(isPrivateIpAddress("93.184.216.34")).toBe(false);
    expect(isPrivateIpAddress("1.1.1.1")).toBe(false);
    expect(isPrivateIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("allows public DNS resolution via DoH (fresh Response per A and AAAA query)", async () => {
    const dohFetch = vi.fn(async (input: string | URL | Request) => {
      const answer = String(input).includes("type=AAAA")
        ? [{ type: 28, data: "2606:2800:220:1:248:1893:25c8:1946" }]
        : [{ type: 1, data: "93.184.216.34" }];
      return new Response(JSON.stringify({ Answer: answer }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const url = await assertSafeWebhookUrlWithDns("https://example.com/hook", dohFetch);
    expect(url.hostname).toBe("example.com");
    expect(dohFetch).toHaveBeenCalledTimes(2);
  });

  it("blocks DNS rebinding on IPv4 (A) and IPv6 (AAAA) records", async () => {
    const rebindLoopback = vi.fn(async () =>
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "127.0.0.1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      assertSafeWebhookUrlWithDns("https://rebind.evil.test/hook", rebindLoopback),
    ).rejects.toThrow(/anti-SSRF/i);

    const rebindMetadata = vi.fn(async () =>
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "169.254.169.254" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      assertSafeWebhookUrlWithDns("https://meta.evil.test/hook", rebindMetadata),
    ).rejects.toThrow(/anti-SSRF/i);

    // Public A record + malicious IPv6 AAAA record (::1) must still be blocked
    const rebindIpv6 = vi.fn(async (input: string | URL | Request) => {
      const answer = String(input).includes("type=AAAA")
        ? [{ type: 28, data: "::1" }]
        : [{ type: 1, data: "93.184.216.34" }];
      return new Response(JSON.stringify({ Answer: answer }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    await expect(
      assertSafeWebhookUrlWithDns("https://ipv6-rebind.evil.test/hook", rebindIpv6),
    ).rejects.toThrow(/anti-SSRF/i);
    expect(rebindIpv6).toHaveBeenCalledTimes(2);
  });

  it("fails closed when DoH is unavailable or returns 200 OK with invalid JSON", async () => {
    const failingDoh = vi.fn().mockRejectedValue(new Error("network down"));
    await expect(
      assertSafeWebhookUrlWithDns("https://unverified.example.com/hook", failingDoh),
    ).rejects.toThrow(/anti-SSRF/i);

    const corruptDoh = vi.fn(async () => new Response("<html>captive portal</html>", { status: 200 }));
    await expect(
      assertSafeWebhookUrlWithDns("https://corrupt.example.com/hook", corruptDoh),
    ).rejects.toThrow(/anti-SSRF/i);
  });

  it("redacts sensitive headers while preserving non-sensitive ones", () => {
    const safe = redactHeadersForLog({
      Authorization: "Bearer secret-123",
      "X-API-Key": "k_live_999",
      Cookie: "sid=abc",
      "Content-Type": "application/json",
    });
    expect(safe.Authorization).toBe("***REDACTED***");
    expect(safe["X-API-Key"]).toBe("***REDACTED***");
    expect(safe.Cookie).toBe("***REDACTED***");
    expect(safe["Content-Type"]).toBe("application/json");
  });
});
