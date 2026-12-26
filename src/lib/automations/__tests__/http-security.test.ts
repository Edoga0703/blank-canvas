import { describe, it, expect, vi } from "vitest";
import {
  assertSafeWebhookUrl,
  isPrivateIpAddress,
  assertSafeWebhookUrlWithDns,
} from "../http-security.server";

describe("http-security.server (V22A)", () => {
  it("classifies private and reserved IPv4/IPv6 addresses accurately", () => {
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

    expect(() => assertSafeWebhookUrl("https://localhost./hook")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://metadata.google.internal./")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://[::]/hook")).toThrow(/anti-SSRF/i);
    expect(() => assertSafeWebhookUrl("https://[64:ff9b::1]/hook")).toThrow(/anti-SSRF/i);

    expect(isPrivateIpAddress("93.184.216.34")).toBe(false);
    expect(isPrivateIpAddress("1.1.1.1")).toBe(false);
    expect(isPrivateIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("allows public DNS resolution via DoH", async () => {
    const dohFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "93.184.216.34" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const url = await assertSafeWebhookUrlWithDns("https://example.com/hook", dohFetch);
    expect(url.hostname).toBe("example.com");
    expect(dohFetch).toHaveBeenCalled();
  });

  it("blocks DNS rebinding resolving to 127.0.0.1 or 169.254.169.254", async () => {
    const rebindLoopback = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "127.0.0.1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(
      assertSafeWebhookUrlWithDns("https://rebind.evil.test/hook", rebindLoopback)
    ).rejects.toThrow(/anti-SSRF/i);

    const rebindMetadata = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "169.254.169.254" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(
      assertSafeWebhookUrlWithDns("https://meta.evil.test/hook", rebindMetadata)
    ).rejects.toThrow(/anti-SSRF/i);
  });

  it("fails closed when DoH DNS verification is unavailable", async () => {
    const failingDoh = vi.fn().mockRejectedValue(new Error("network down"));
    await expect(
      assertSafeWebhookUrlWithDns("https://unverified.example.com/hook", failingDoh)
    ).rejects.toThrow(/anti-SSRF/i);
  });
});
