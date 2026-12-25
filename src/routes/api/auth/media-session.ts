import { createFileRoute } from "@tanstack/react-router";
import {
  buildClearMediaSessionCookie,
  buildMediaSessionSetCookie,
  isRequestHttps,
} from "@/lib/storage/media-session.server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveSupabaseEnv() {
  const sbUrl = (
    process.env.EXTERNAL_SUPABASE_URL ||
    (process.env.SUPABASE_URL && !process.env.SUPABASE_URL.includes("llnfjhqdeeuscyqzoqfz")
      ? process.env.SUPABASE_URL
      : "")
  ).trim();
  const sbKey = (
    process.env.EXTERNAL_SUPABASE_ANON_KEY ||
    (process.env.SUPABASE_PUBLISHABLE_KEY && !process.env.SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_AWtQzPmKl")
      ? process.env.SUPABASE_PUBLISHABLE_KEY
      : "")
  ).trim();
  return { sbUrl, sbKey };
}

export const Route = createFileRoute("/api/auth/media-session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization") || "";
        if (!authHeader.startsWith("Bearer ")) {
          return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }

        const jwtToken = authHeader.slice(7).trim();
        const { sbUrl, sbKey } = resolveSupabaseEnv();
        if (!sbUrl || !sbKey) {
          return new Response(JSON.stringify({ ok: false, error: "Server misconfigured" }), {
            status: 500,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }

        const { createClient } = await import("@supabase/supabase-js");
        const sbAuth = createClient(sbUrl, sbKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${jwtToken}` } },
        });

        const { data: claimsData, error: claimsErr } = await sbAuth.auth.getClaims(jwtToken);
        const userId = claimsData?.claims?.sub;
        if (claimsErr || !userId || !UUID_RE.test(userId)) {
          return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }

        let requestedCompanyId: string | null = null;
        try {
          const body = (await request.json().catch(() => null)) as { companyId?: unknown } | null;
          if (typeof body?.companyId === "string" && UUID_RE.test(body.companyId.trim())) {
            requestedCompanyId = body.companyId.trim();
          }
        } catch {
          // ignore empty body
        }

        let authorizedCompanyId: string | null = null;
        if (requestedCompanyId) {
          // 1) Membresía directa en la empresa solicitada
          const { data: member } = await sbAuth
            .from("company_user")
            .select("company_id")
            .eq("user_id", userId)
            .eq("company_id", requestedCompanyId)
            .eq("ativo", true)
            .limit(1)
            .maybeSingle();

          if (member?.company_id) {
            authorizedCompanyId = member.company_id;
          } else {
            // 2) Super Admin en modo impersonación (verificado bajo RLS del propio usuario)
            const { data: roleRow } = await sbAuth
              .from("user_roles")
              .select("role")
              .eq("user_id", userId)
              .eq("role", "super_admin")
              .limit(1)
              .maybeSingle();

            if (roleRow?.role === "super_admin") {
              authorizedCompanyId = requestedCompanyId;
            } else {
              return new Response(JSON.stringify({ ok: false, error: "Forbidden" }), {
                status: 403,
                headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
              });
            }
          }
        } else {
          const { resolveCompanyIdCached } = await import("@/lib/company-cache");
          authorizedCompanyId = await resolveCompanyIdCached(sbAuth, userId).catch(() => null);
        }

        if (!authorizedCompanyId) {
          return new Response(JSON.stringify({ ok: false, error: "No company context" }), {
            status: 403,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }

        const setCookie = buildMediaSessionSetCookie(authorizedCompanyId, userId, {
          secure: isRequestHttps(request),
        });

        return new Response(JSON.stringify({ ok: true, companyId: authorizedCompanyId }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "Set-Cookie": setCookie,
          },
        });
      },

      DELETE: async ({ request }) => {
        return new Response(null, {
          status: 204,
          headers: {
            "Cache-Control": "no-store",
            "Set-Cookie": buildClearMediaSessionCookie({ secure: isRequestHttps(request) }),
          },
        });
      },
    },
  },
});
