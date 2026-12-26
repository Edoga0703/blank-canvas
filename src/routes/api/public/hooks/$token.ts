import { normalizePhone } from "@/lib/br-phone";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({
  numero: z.union([z.string(), z.number()]).optional().nullable(),
  telefone: z.union([z.string(), z.number()]).optional().nullable(),
  phone: z.union([z.string(), z.number()]).optional().nullable(),
  whatsapp: z.union([z.string(), z.number()]).optional().nullable(),
  nome: z.string().max(120).optional().nullable(),
  name: z.string().max(120).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  mensagem: z.string().max(1000).optional().nullable(),
  message: z.string().max(1000).optional().nullable(),
  valor: z.union([z.string(), z.number()]).optional().nullable(),
  utm_source: z.string().max(200).optional().nullable(),
  utm_medium: z.string().max(200).optional().nullable(),
  utm_campaign: z.string().max(200).optional().nullable(),
  origem: z.string().max(120).optional().nullable(),
}).passthrough();

const INBOUND_HOOK_RATE_WINDOW_MS = 60_000;
const INBOUND_HOOK_RATE_MAX_REQ = 60;
const INBOUND_HOOK_MAX_BYTES = 256 * 1024;
const inboundHookRateHits = new Map<string, number[]>();

function isInboundHookRateLimited(key: string): boolean {
  const now = Date.now();
  const prev = inboundHookRateHits.get(key) ?? [];
  const recent = prev.filter((ts) => now - ts < INBOUND_HOOK_RATE_WINDOW_MS);
  if (recent.length >= INBOUND_HOOK_RATE_MAX_REQ) {
    inboundHookRateHits.set(key, recent);
    return true;
  }
  recent.push(now);
  inboundHookRateHits.set(key, recent);
  if (inboundHookRateHits.size > 2000) {
    for (const [k, v] of inboundHookRateHits.entries()) {
      if (v.length === 0 || now - v[v.length - 1] >= INBOUND_HOOK_RATE_WINDOW_MS) {
        inboundHookRateHits.delete(k);
      }
    }
  }
  return false;
}

function cors(res: Response) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Headers", "content-type");
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  return res;
}

export const Route = createFileRoute("/api/public/hooks/$token")({
  server: {
    handlers: {
      OPTIONS: async () => cors(new Response(null, { status: 204 })),
      POST: async ({ request, params }) => {
        try {
          const token = String(params.token ?? "").trim();
          if (!/^[a-f0-9]{20,}$/.test(token)) return cors(new Response("invalid token", { status: 401 }));

          const clientIp =
            request.headers.get("cf-connecting-ip") ||
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            "unknown";
          if (isInboundHookRateLimited(`${token}:${clientIp}`)) {
            return cors(
              new Response("Too many requests", {
                status: 429,
                headers: { "Retry-After": "60" },
              }),
            );
          }

          const contentLen = Number(request.headers.get("content-length") || 0);
          if (contentLen > INBOUND_HOOK_MAX_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: hook } = await (supabaseAdmin as any)
            .from("inbound_webhook")
            .select("id, company_id, nome, ativo, total_recebidos")
            .eq("token", token)
            .maybeSingle();
          if (!hook || !hook.ativo) return cors(new Response("invalid token", { status: 401 }));

          const { companyCanWrite } = await import("@/lib/billing/access.server");
          if (!(await companyCanWrite(hook.company_id))) {
            return cors(new Response("Company billing inactive (read-only)", { status: 402 }));
          }

          const rawText = await request.text();
          if (new TextEncoder().encode(rawText).byteLength > INBOUND_HOOK_MAX_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          const body = bodySchema.parse(JSON.parse(rawText || "{}"));
          const raw = String(body.numero ?? body.telefone ?? body.phone ?? body.whatsapp ?? "");
          let numero = normalizePhone(raw);
          if (!numero || numero.length < 9) {
            return cors(new Response('numero inválido. Envie "numero" com código internacional (ex: E.164).', { status: 400 }));
          }

          const nome = (body.nome ?? body.name ?? "").trim() || null;
          const mensagem = (body.mensagem ?? body.message ?? "").trim() || `Lead via webhook "${hook.nome}"`;
          const email = body.email?.trim() || null;
          let valor: number | null = null;
          if (body.valor != null && body.valor !== "") {
            const v = Number(String(body.valor).replace(",", "."));
            if (Number.isFinite(v)) valor = v;
          }
          const cid = hook.company_id;

          const { data: pipe } = await (supabaseAdmin as any)
            .from("crm_pipeline")
            .select("id")
            .eq("company_id", cid)
            .eq("tipo", "comercial")
            .order("ordem", { ascending: true })
            .limit(1)
            .maybeSingle();

          let firstStage: any = null;
          if (pipe?.id) {
            const { data: stages } = await (supabaseAdmin as any)
              .from("crm_stage")
              .select("id, pipeline_id, nome, ordem")
              .eq("company_id", cid)
              .eq("pipeline_id", pipe.id)
              .order("ordem", { ascending: true });
            firstStage = stages?.[0] ?? null;
          }

          const { data: existing } = await (supabaseAdmin as any)
            .from("crm_cards")
            .select("id")
            .eq("company_id", cid)
            .eq("numero", numero)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const bumpInboundWebhookHits = async () => {
            const { error: hitErr } = await (supabaseAdmin as any).rpc("increment_inbound_webhook_hits", {
              p_webhook_id: hook.id,
            });
            if (hitErr) {
              await (supabaseAdmin as any)
                .from("inbound_webhook")
                .update({ total_recebidos: (hook.total_recebidos ?? 0) + 1 })
                .eq("id", hook.id);
            }
          };

          if (existing) {
            await (supabaseAdmin as any).from("crm_cards")
              .update({ ultima_mensagem: mensagem.slice(0, 240), ultima_em: new Date().toISOString() })
              .eq("id", existing.id);
            await (supabaseAdmin as any).from("lead_evento").insert({
              company_id: cid, card_id: existing.id, tipo: "captura", descricao: `Retorno via webhook "${hook.nome}"`,
            });
            await bumpInboundWebhookHits();
            return cors(Response.json({ ok: true, card_id: existing.id, created: false }));
          }

          const { pickLeadOwner } = await import("@/lib/crm-engine.server");
          const ownerId = await pickLeadOwner(supabaseAdmin, cid, firstStage?.id);

          let effectiveUserId: string | null = ownerId ?? null;
          if (!effectiveUserId) {
            const { data: adminUser } = await (supabaseAdmin as any)
              .from("company_user")
              .select("user_id")
              .eq("company_id", cid)
              .eq("ativo", true)
              .limit(1)
              .maybeSingle();
            effectiveUserId = adminUser?.user_id ?? null;
          }
          if (!effectiveUserId) return cors(new Response("empresa sem usuário ativo", { status: 500 }));

          const payload: any = {
            company_id: cid,
            user_id: effectiveUserId,
            numero,
            nome,
            email,
            valor,
            ultima_mensagem: mensagem.slice(0, 240),
            ultima_em: new Date().toISOString(),
            utm_source: body.utm_source ?? null,
            utm_medium: body.utm_medium ?? null,
            utm_campaign: body.utm_campaign ?? null,
            canal_entrada: "webhook",
            primeiro_contato_em: new Date().toISOString(),
            origem: body.origem || hook.nome || "webhook",
          };
          if (firstStage) {
            payload.pipeline_id = firstStage.pipeline_id;
            payload.stage_id = firstStage.id;
            payload.status = firstStage.nome;
          }
          if (ownerId) payload.owner_id = ownerId;

          const { data: inserted, error } = await (supabaseAdmin as any)
            .from("crm_cards")
            .insert(payload)
            .select("id")
            .maybeSingle();
          if (error) {
            console.error("[hooks/$token] Error insertando crm_card:", error.message);
            return cors(new Response("Internal error", { status: 500 }));
          }

          await (supabaseAdmin as any).from("lead_evento").insert({
            company_id: cid, card_id: inserted.id, tipo: "captura", descricao: `Lead via webhook "${hook.nome}"`,
          });
          await bumpInboundWebhookHits();

          try {
            const { processKanbanReguaForNumero } = await import("@/lib/kanban-engine.server");
            await processKanbanReguaForNumero(supabaseAdmin, cid, numero);
            const { emitWebhook } = await import("@/lib/webhooks.server");
            await emitWebhook(cid, "lead.created", { card_id: inserted.id, numero, nome, origem: payload.origem });
          } catch (e: any) {
            console.warn("[inbound-hook.pos]", e?.message);
          }

          void import("@/lib/crm-lead-analyzer.server")
            .then(({ checkAndAnalyzeLeadCooldown }) => checkAndAnalyzeLeadCooldown(cid, numero))
            .catch(() => null);

          return cors(Response.json({ ok: true, card_id: inserted.id, created: true }));
        } catch (e: any) {
          console.error("[hooks/$token]", e?.message);
          return cors(new Response("dados inválidos", { status: 400 }));
        }
      },
    },
  },
});
