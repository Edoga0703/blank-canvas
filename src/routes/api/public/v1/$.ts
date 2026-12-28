// API pública /api/public/v1/* — autenticación via Bearer token con scopes y rate limit fail-closed
import { createFileRoute } from "@tanstack/react-router";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After",
};

async function handle(request: Request) {
  const {
    auditGatewayTool,
    authenticateGatewayRequest,
    buildRateLimitHeaders,
    GatewayHttpError,
    readBoundedRequestText,
  } = await import("@/lib/ai-gateway/auth.server");

  let auth: Awaited<ReturnType<typeof authenticateGatewayRequest>>;
  try {
    auth = await authenticateGatewayRequest(request);
  } catch (err: any) {
    if (err instanceof GatewayHttpError) {
      return new Response(JSON.stringify({ error: err.message, code: err.code }), {
        status: err.status,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS, ...err.headers },
      });
    }
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    });
  }

  const rlHeaders = { ...CORS_HEADERS, ...buildRateLimitHeaders(auth.rateLimit) };
  const jsonHeaders = { "Content-Type": "application/json", ...rlHeaders };
  const hasScope = (scope: string) => auth.scopes.includes(scope);
  const forbidden = (scope: string) =>
    new Response(
      JSON.stringify({ error: `Forbidden: token missing required scope '${scope}'.` }),
      { status: 403, headers: jsonHeaders },
    );

  const { companyId, userId } = auth;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") || "contacts";

  if (request.method === "GET") {
    if (resource === "contacts") {
      if (!hasScope("crm:read")) return forbidden("crm:read");
      const { data } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id, numero, nome, tags, stage_id, valor, utm_source, utm_medium, utm_campaign, ultima_em")
        .eq("company_id", companyId)
        .order("ultima_em", { ascending: false })
        .limit(200);
      return Response.json({ data: data ?? [] }, { headers: rlHeaders });
    }
    if (resource === "messages") {
      if (!hasScope("chats:read")) return forbidden("chats:read");
      const numero = url.searchParams.get("numero") || "";
      let q = (supabaseAdmin as any)
        .from("mensagens")
        .select("id, numero, direcao, autor, texto, created_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (numero) q = q.eq("numero", numero);
      const { data } = await q;
      return Response.json({ data: data ?? [] }, { headers: rlHeaders });
    }
    return new Response(JSON.stringify({ error: "Unknown resource" }), { status: 400, headers: jsonHeaders });
  }

  if (request.method === "POST") {
    const MAX_V1_BODY_BYTES = 256 * 1024;
    let rawText: string;
    try {
      rawText = await readBoundedRequestText(request, MAX_V1_BODY_BYTES);
    } catch (err: any) {
      if (err instanceof GatewayHttpError) {
        return new Response(JSON.stringify({ error: err.message, code: err.code }), {
          status: err.status,
          headers: jsonHeaders,
        });
      }
      return new Response(JSON.stringify({ error: "Unreadable body" }), { status: 400, headers: jsonHeaders });
    }
    let body: any = {};
    if (rawText.trim()) {
      try {
        body = JSON.parse(rawText);
      } catch {
        return new Response(JSON.stringify({ error: "Malformed JSON body." }), { status: 400, headers: jsonHeaders });
      }
    }
    if (resource === "messages") {
      if (!hasScope("chats:send")) return forbidden("chats:send");
      const { companyCanWrite } = await import("@/lib/billing/access.server");
      if (!(await companyCanWrite(companyId))) {
        return new Response(JSON.stringify({ error: "Conta em modo somente leitura (assinatura pendente ou expirada)." }), {
          status: 402,
          headers: jsonHeaders,
        });
      }
      const rawNumero = String(body.numero || "").trim();
      if (rawNumero.startsWith("manual:")) {
        return new Response(JSON.stringify({ error: "Contato sem número WhatsApp válido (ID manual)." }), { status: 400, headers: jsonHeaders });
      }
      const numero = rawNumero.replace(/\D/g, "");
      const texto = String(body.texto || "").trim();
      if (!numero || numero.length < 8 || numero.length > 15 || /^0+$/.test(numero) || !texto) {
        return new Response(JSON.stringify({ error: "numero inválido (8-15 dígitos) ou texto vazio." }), { status: 400, headers: jsonHeaders });
      }
      if (texto.length > 4096) {
        return new Response(JSON.stringify({ error: "texto excede o limite máximo de 4096 caracteres." }), { status: 400, headers: jsonHeaders });
      }
      const { phoneVariants } = await import("@/lib/br-phone");
      const optCandidates = Array.from(
        new Set([rawNumero, numero, ...phoneVariants(rawNumero)].filter((v) => v.length >= 6)),
      );
      const [{ data: optedOut }, { data: blocked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("campaign_optout")
          .select("id")
          .eq("company_id", companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
        (supabaseAdmin as any)
          .from("campaign_blocklist")
          .select("id")
          .eq("company_id", companyId)
          .in("numero", optCandidates)
          .limit(1)
          .maybeSingle(),
      ]);
      if (optedOut?.id || blocked?.id) {
        return new Response(JSON.stringify({ error: "Envio bloqueado: contato em opt-out ou blocklist." }), { status: 403, headers: jsonHeaders });
      }
      const { getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
      const inst = await getActiveInstance(companyId);
      if (!inst) {
        return new Response(JSON.stringify({ error: "WhatsApp não conectado" }), { status: 400, headers: jsonHeaders });
      }
      if (!userId) {
        return new Response(JSON.stringify({ error: "Token sem owner; recrie o token." }), { status: 400, headers: jsonHeaders });
      }
      if (inst.provider === "oficial_meta" || inst.provider === "dapi_official") {
        try {
          const { assertMetaResponseWindow } = await import("@/lib/meta-response-window.server");
          await assertMetaResponseWindow(supabaseAdmin, {
            companyId,
            provider: inst.provider,
            contactId: numero,
            instanceId: inst.id ?? null,
          });
        } catch (winErr: any) {
          const msg = String(winErr?.message || "Fuera de la ventana oficial de 24 horas de Meta. Usa una plantilla HSM.");
          void auditGatewayTool(auth, "rest_v1:send_message", { numero }, false, msg);
          return new Response(JSON.stringify({ error: msg }), { status: 403, headers: jsonHeaders });
        }
      }
      try {
        const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");
        const resp = await waSendText(inst, numero, texto);
        const waId = extractWhatsappMessageId(resp);
        const { error: insErr } = await (supabaseAdmin as any).from("mensagens").insert({
          company_id: companyId,
          user_id: userId,
          instance_id: inst.id ?? null,
          provider: inst.provider,
          whatsapp_message_id: waId,
          status_envio: waId ? "enviado" : "pendente",
          numero,
          direcao: "saida",
          autor: "automacao",
          texto,
        } as any);
        if (insErr && insErr.code !== "23505") {
          console.warn("[api/public/v1] mensagens insert warning:", insErr.message);
        }
        void auditGatewayTool(auth, "rest_v1:send_message", { numero }, true);
        return Response.json({ ok: true, whatsapp_message_id: waId }, { headers: rlHeaders });
      } catch (e: any) {
        console.error("[api/public/v1 messages]", e?.message ?? e);
        void auditGatewayTool(auth, "rest_v1:send_message", { numero }, false, e?.message ?? String(e));
        return new Response(JSON.stringify({ error: "Internal error" }), { status: 500, headers: jsonHeaders });
      }
    }
    return new Response(JSON.stringify({ error: "Unknown resource" }), { status: 400, headers: jsonHeaders });
  }

  return new Response("Method Not Allowed", { status: 405, headers: rlHeaders });
}

export const Route = createFileRoute("/api/public/v1/$")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
