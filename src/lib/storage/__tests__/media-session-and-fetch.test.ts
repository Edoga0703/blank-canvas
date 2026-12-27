import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  buildClearMediaSessionCookie,
  buildMediaSessionSetCookie,
  extractCookieValue,
  MEDIA_SESSION_COOKIE_NAME,
  signMediaSessionValue,
  verifyMediaSessionFromRequest,
  verifyMediaSessionValue,
} from "../media-session.server";
import { fetchSafeWithRedirects, readResponseBytesCapped } from "../media-fetch.server";

const COMPANY_A = "11111111-1111-4111-8111-111111111111";
const USER_A = "22222222-2222-4222-8222-222222222222";

describe("media-session.server (HttpOnly media cookie)", () => {
  const originalSecret = process.env.MEDIA_SIGNING_SECRET;

  beforeEach(() => {
    process.env.MEDIA_SIGNING_SECRET = "test_media_signing_secret_32_chars_minimum_ok";
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.MEDIA_SIGNING_SECRET;
    else process.env.MEDIA_SIGNING_SECRET = originalSecret;
  });

  it("signs and verifies a valid media session token", () => {
    const now = 1_800_000_000_000;
    const token = signMediaSessionValue(COMPANY_A, USER_A, 3600, now);
    const verified = verifyMediaSessionValue(token, now + 1000);
    expect(verified).toEqual({
      companyId: COMPANY_A,
      userId: USER_A,
      exp: now + 3600 * 1000,
    });
  });

  it("rejects expired or tampered tokens", () => {
    const now = 1_800_000_000_000;
    const token = signMediaSessionValue(COMPANY_A, USER_A, 60, now);
    expect(verifyMediaSessionValue(token, now + 61_000)).toBeNull();

    const parts = token.split(".");
    const tamperedCompany = `33333333-3333-4333-8333-333333333333.${parts[1]}.${parts[2]}.${parts[3]}`;
    expect(verifyMediaSessionValue(tamperedCompany, now + 1000)).toBeNull();

    const tamperedSig = `${parts[0]}.${parts[1]}.${parts[2]}.${"0".repeat(64)}`;
    expect(verifyMediaSessionValue(tamperedSig, now + 1000)).toBeNull();
  });

  it("extracts and verifies cc_media_sess from Request Cookie header", () => {
    const cookieStr = buildMediaSessionSetCookie(COMPANY_A, USER_A, { ttlSeconds: 3600, secure: true });
    expect(cookieStr).toContain("Path=/api/public/");
    expect(cookieStr).toContain("HttpOnly");
    expect(cookieStr).toContain("SameSite=Lax");
    expect(cookieStr).toContain("Secure");

    const rawVal = extractCookieValue(`other=1; ${cookieStr.split(";")[0]}; theme=dark`, MEDIA_SESSION_COOKIE_NAME);
    expect(rawVal).toBeTruthy();

    const req = new Request("https://capiconversa.com/api/public/chat-media?id=test", {
      headers: { Cookie: `foo=bar; ${MEDIA_SESSION_COOKIE_NAME}=${rawVal}` },
    });
    const session = verifyMediaSessionFromRequest(req);
    expect(session?.companyId).toBe(COMPANY_A);
    expect(session?.userId).toBe(USER_A);

    const clear = buildClearMediaSessionCookie({ secure: true });
    expect(clear).toContain("Max-Age=0");
    expect(clear).toContain("Path=/api/public/");

    // Regresión corregida: cookie con percent-encoding malformado debe retornar null, nunca lanzar URIError (HTTP 500)
    expect(extractCookieValue(`${MEDIA_SESSION_COOKIE_NAME}=%E0%A4%A`, MEDIA_SESSION_COOKIE_NAME)).toBeNull();
    const badReq = new Request("https://capiconversa.com/api/public/chat-media?id=test", {
      headers: { Cookie: `${MEDIA_SESSION_COOKIE_NAME}=%E0%A4%A` },
    });
    expect(verifyMediaSessionFromRequest(badReq)).toBeNull();
  });
});

describe("media-fetch.server (safe 302 redirect & capped reader)", () => {
  it("follows 302 redirect from media.d-api.cloud to Backblaze B2 and strips Authorization cross-origin", async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const h = new Headers(init?.headers);
      calls.push({ url, auth: h.get("authorization") });
      if (url.startsWith("https://media.d-api.cloud/")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://s3.us-east-005.backblazeb2.com/dapi-storage/sample.jpg" },
        });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-type": "image/jpeg", "content-length": "4" },
      });
    }) as typeof fetch;

    const result = await fetchSafeWithRedirects("https://media.d-api.cloud/v1/abc.jpg", {
      headers: { Authorization: "Bearer secret", Range: "bytes=0-3" },
      maxHops: 2,
      fetchImpl: mockFetch,
      skipDnsCheck: true,
    });

    expect(result.response?.status).toBe(200);
    expect(result.hops).toBe(1);
    expect(result.finalUrl).toBe("https://s3.us-east-005.backblazeb2.com/dapi-storage/sample.jpg");
    expect(calls[0]?.auth).toBe("Bearer secret");
    expect(calls[1]?.auth).toBeNull();

    const bytes = await readResponseBytesCapped(result.response!, 1024);
    expect(bytes).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("blocks SSRF redirects pointing to private/metadata IPs", async () => {
    const mockFetch: typeof fetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      })) as typeof fetch;

    const result = await fetchSafeWithRedirects("https://media.d-api.cloud/v1/evil", {
      maxHops: 2,
      fetchImpl: mockFetch,
      skipDnsCheck: true,
    });

    expect(result.response).toBeNull();
    expect(result.blockedReason).toBe("unsafe_url");
  });

  it("enforces maxHops and byte cap", async () => {
    const loopFetch: typeof fetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://media.d-api.cloud/v1/next" },
      })) as typeof fetch;

    const res = await fetchSafeWithRedirects("https://media.d-api.cloud/v1/start", {
      maxHops: 2,
      fetchImpl: loopFetch,
      skipDnsCheck: true,
    });
    expect(res.response).toBeNull();
    expect(res.blockedReason).toBe("max_redirects_exceeded");

    const bigResp = new Response(new Uint8Array(100), { status: 200 });
    expect(await readResponseBytesCapped(bigResp, 50)).toBeNull();
  });
});
