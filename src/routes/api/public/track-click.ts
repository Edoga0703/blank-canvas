import { createFileRoute } from "@tanstack/react-router";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { phoneVariants } from "@/lib/br-phone";

const CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hits = new Map<string, { n: number; t: number }>();

function generateCode(len = 6): string {
  const buf = randomBytes(len);
  let res = "";
  for (let i = 0; i < len; i++) {
    res += CHARS[buf[i]! % CHARS.length];
  }
  return res;
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  if (hits.size > 5_000) {
    for (const [k, v] of hits) {
      if (now - v.t > 60_000) hits.delete(k);
    }
  }
  const cur = hits.get(ip);
  if (!cur || now - cur.t > 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  cur.n += 1;
  return cur.n > 30;
}

async function insertClickSession(payload: Record<string, any>): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateCode(6);
    const { error } = await (supabaseAdmin as any)
      .from("lead_click_session")
      .insert({ ...payload, code });
    if (!error) return code;
    if (error.code === "23505" && attempt < 2) continue;
    throw new Error(`Falha ao registrar sessão de clique: ${error.message}`);
  }
  throw new Error("Não foi possível gerar código único de rastreio.");
}

async function validateCompanyPhone(
  companyId: string,
  companyTelefone: string | null | undefined,
  rawPhone: string,
): Promise<{ phone: string; error?: Response }> {
  const phone = rawPhone.replace(/\D/g, "");
  if (!phone) return { phone: "" };
  if (phone.length < 8 || phone.length > 15) {
    return { phone, error: cors(new Response("Telefone inválido", { status: 400 })) };
  }
  const { data: instRows } = await (supabaseAdmin as any)
    .from("whatsapp_instances")
    .select("numero")
    .eq("company_id", companyId)
    .not("numero", "is", null);
  const allowed = new Set<string>();
  if (companyTelefone) {
    for (const v of phoneVariants(String(companyTelefone))) allowed.add(v);
  }
  for (const r of instRows ?? []) {
    if (r?.numero) {
      for (const v of phoneVariants(String(r.numero))) allowed.add(v);
    }
  }
  if (allowed.size === 0 || !phoneVariants(phone).some((v) => allowed.has(v))) {
    return { phone, error: cors(new Response("Teléfono no autorizado para esta empresa", { status: 400 })) };
  }
  return { phone };
}

function cors(res: Response) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Headers", "content-type, authorization");
  res.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  return res;
}

const trackSchema = z.object({
  company_id: z.string().uuid(),
  phone: z.string().max(32).optional().nullable(),
  text: z.string().max(1000).optional().nullable(),
  slug: z.string().max(120).optional().nullable(),
  fbclid: z.string().max(200).optional().nullable(),
  gclid: z.string().max(200).optional().nullable(),
  fbc: z.string().max(200).optional().nullable(),
  fbp: z.string().max(200).optional().nullable(),
  utm_source: z.string().max(200).optional().nullable(),
  utm_medium: z.string().max(200).optional().nullable(),
  utm_campaign: z.string().max(200).optional().nullable(),
  utm_term: z.string().max(200).optional().nullable(),
  utm_content: z.string().max(200).optional().nullable(),
  referrer: z.string().max(500).optional().nullable(),
  first_page: z.string().max(500).optional().nullable(),
});

export const Route = createFileRoute("/api/public/track-click")({
  server: {
    handlers: {
      OPTIONS: async () => cors(new Response(null, { status: 204 })),

      // 1. Redirección GET: http://.../api/public/track-click?c=COMPANY_UUID&phone=...&text=...
      GET: async ({ request }) => {
        try {
          const ip =
            request.headers.get("cf-connecting-ip") ||
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            null;
          if (rateLimited(ip || "0.0.0.0")) {
            return cors(new Response("Too Many Requests", { status: 429 }));
          }

          const url = new URL(request.url);
          const q = url.searchParams;

          const companyId = q.get("c") || q.get("company_id");
          if (!companyId || !UUID_RE.test(companyId)) {
            return cors(new Response("company_id inválido", { status: 400 }));
          }

          const { data: companyRow } = await (supabaseAdmin as any)
            .from("company")
            .select("id, telefone")
            .eq("id", companyId)
            .maybeSingle();
          if (!companyRow) {
            return cors(new Response("Empresa não encontrada", { status: 404 }));
          }

          const { phone, error: phoneErr } = await validateCompanyPhone(
            companyId,
            companyRow.telefone,
            q.get("phone") || q.get("numero") || "",
          );
          if (phoneErr) return phoneErr;

          const baseText = q.get("text") || q.get("texto") || "";
          const userAgent = request.headers.get("user-agent") || null;

          const code = await insertClickSession({
            company_id: companyId,
            slug: q.get("slug") || null,
            fbclid: q.get("fbclid") || null,
            gclid: q.get("gclid") || null,
            fbc: q.get("fbc") || null,
            fbp: q.get("fbp") || null,
            utm_source: q.get("utm_source") || null,
            utm_medium: q.get("utm_medium") || null,
            utm_campaign: q.get("utm_campaign") || null,
            utm_term: q.get("utm_term") || null,
            utm_content: q.get("utm_content") || null,
            referrer: q.get("referrer") || request.headers.get("referer") || null,
            first_page: q.get("first_page") || null,
            client_ip: ip,
            client_user_agent: userAgent,
          });

          const refSuffix = `\n\n[Ref: #${code}]`;
          const fullText = (baseText ? `${baseText.trim()}${refSuffix}` : `[Ref: #${code}]`).trim();

          if (phone) {
            const redirectUrl = `https://wa.me/${phone}?text=${encodeURIComponent(fullText)}`;
            return new Response(null, {
              status: 302,
              headers: { Location: redirectUrl },
            });
          }

          return cors(
            Response.json({
              ok: true,
              code,
              ref_text: refSuffix.trim(),
              full_text: fullText,
            }),
          );
        } catch (e: any) {
          console.error("[track-click.GET] Error:", e?.message);
          return cors(Response.json({ ok: false, error: "Internal error" }, { status: 500 }));
        }
      },

      // 2. Registro POST: usado desde JS / SDK en frontend
      POST: async ({ request }) => {
        try {
          const ip =
            request.headers.get("cf-connecting-ip") ||
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            null;
          if (rateLimited(ip || "0.0.0.0")) {
            return cors(new Response("Too Many Requests", { status: 429 }));
          }

          const MAX_TRACK_BODY_BYTES = 32 * 1024; // 32 KB
          const clHeader = Number(request.headers.get("content-length") || "0");
          if (Number.isFinite(clHeader) && clHeader > MAX_TRACK_BODY_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          const rawText = await request.text();
          if (Buffer.byteLength(rawText, "utf8") > MAX_TRACK_BODY_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          let json: unknown = {};
          if (rawText.trim()) {
            try {
              json = JSON.parse(rawText);
            } catch {
              return cors(Response.json({ ok: false, error: "JSON inválido" }, { status: 400 }));
            }
          }
          const data = trackSchema.parse(json);
          const userAgent = request.headers.get("user-agent") || null;

          const { data: companyRow } = await (supabaseAdmin as any)
            .from("company")
            .select("id, telefone")
            .eq("id", data.company_id)
            .maybeSingle();
          if (!companyRow) {
            return cors(new Response("Empresa não encontrada", { status: 404 }));
          }

          const { phone: validatedPhone, error: postPhoneErr } = await validateCompanyPhone(
            data.company_id,
            companyRow.telefone,
            data.phone ? String(data.phone) : "",
          );
          if (postPhoneErr) return postPhoneErr;

          const code = await insertClickSession({
            company_id: data.company_id,
            slug: data.slug || null,
            fbclid: data.fbclid || null,
            gclid: data.gclid || null,
            fbc: data.fbc || null,
            fbp: data.fbp || null,
            utm_source: data.utm_source || null,
            utm_medium: data.utm_medium || null,
            utm_campaign: data.utm_campaign || null,
            utm_term: data.utm_term || null,
            utm_content: data.utm_content || null,
            referrer: data.referrer || request.headers.get("referer") || null,
            first_page: data.first_page || null,
            client_ip: ip,
            client_user_agent: userAgent,
          });

          const refSuffix = `\n\n[Ref: #${code}]`;
          const phone = validatedPhone || null;
          const baseText = (data.text || "").trim();
          const fullText = (baseText ? `${baseText}${refSuffix}` : `[Ref: #${code}]`).trim();
          const waUrl = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(fullText)}` : null;

          return cors(
            Response.json({
              ok: true,
              code,
              ref_text: refSuffix.trim(),
              full_text: fullText,
              wa_url: waUrl,
            }),
          );
        } catch (e: any) {
          console.error("[track-click.POST] Error:", e?.message);
          return cors(Response.json({ ok: false, error: "dados inválidos" }, { status: 400 }));
        }
      },
    },
  },
});
