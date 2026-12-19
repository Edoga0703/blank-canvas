// API pública /api/public/v1/* — autenticação via Bearer token (tabela api_token)
import { createFileRoute } from "@tanstack/react-router";

async function authToken(request: Request): Promise<{ companyId: string; userId: string | null } | null> {
  const { extractRawTokenFromRequest, resolveApiTokenByRaw } = await import("@/lib/ai-gateway/auth.server");
  const raw = extractRawTokenFromRequest(request);
  if (!raw) return null;
  const data = await resolveApiTokenByRaw(raw);
  if (!data || data.revogado) return null;
  if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await (supabaseAdmin as any).from("api_token").update({ ultimo_uso_em: new Date().toISOString() }).eq("id", data.id);
  return { companyId: data.company_id as string, userId: data.criado_por as string | null };
}

async function handle(request: Request) {
  const auth = await authToken(request);
  if (!auth) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  const { companyId, userId } = auth;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") || "contacts";

  if (request.method === "GET") {
    if (resource === "contacts") {
      const { data } = await (supabaseAdmin as any).from("crm_cards")
        .select("id, numero, nome, tags, stage_id, valor, utm_source, utm_medium, utm_campaign, ultima_em")
        .eq("company_id", companyId).order("ultima_em", { ascending: false }).limit(200);
      return Response.json({ data: data ?? [] });
    }
    if (resource === "messages") {
      const numero = url.searchParams.get("numero") || "";
      let q = (supabaseAdmin as any).from("mensagens")
        .select("id, numero, direcao, autor, texto, created_at")
        .eq("company_id", companyId).order("created_at", { ascending: false }).limit(100);
      if (numero) q = q.eq("numero", numero);
      const { data } = await q;
      return Response.json({ data: data ?? [] });
    }
    return new Response(JSON.stringify({ error: "Unknown resource" }), { status: 400 });
  }

  if (request.method === "POST") {
    const body = await request.json().catch(() => ({})) as any;
    if (resource === "messages") {
      const numero = String(body.numero || "").replace(/\D/g, "");
      const texto = String(body.texto || "");
      if (!numero || !texto) return new Response(JSON.stringify({ error: "numero e texto obrigatórios" }), { status: 400 });
      const { getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
      const inst = await getActiveInstance(companyId);
      if (!inst) return new Response(JSON.stringify({ error: "WhatsApp não conectado" }), { status: 400 });
      if (!userId) return new Response(JSON.stringify({ error: "Token sem owner; recrie o token." }), { status: 400 });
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
        });
        if (insErr && insErr.code !== "23505") {
          console.warn("[api/public/v1] mensagens insert warning:", insErr.message);
        }
        return Response.json({ ok: true, whatsapp_message_id: waId });
      } catch (e: any) {
        return new Response(JSON.stringify({ error: String(e?.message ?? e) }), { status: 500 });
      }
    }
    return new Response(JSON.stringify({ error: "Unknown resource" }), { status: 400 });
  }

  return new Response("Method Not Allowed", { status: 405 });
}

export const Route = createFileRoute("/api/public/v1/$")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
