import { normalizePhone } from "@/lib/br-phone";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { emptyTracking } from "@/lib/tracking-utils";

const bodySchema = z.object({
  company_token: z.string().min(10),
  numero: z.union([z.string(), z.number()]).optional().nullable(),
  telefone: z.union([z.string(), z.number()]).optional().nullable(),
  phone: z.union([z.string(), z.number()]).optional().nullable(),
  phone_number: z.union([z.string(), z.number()]).optional().nullable(),
  whatsapp: z.union([z.string(), z.number()]).optional().nullable(),
  nome: z.string().max(120).optional().nullable(),
  utm_source: z.string().max(200).optional().nullable(),
  utm_medium: z.string().max(200).optional().nullable(),
  utm_campaign: z.string().max(200).optional().nullable(),
  utm_term: z.string().max(200).optional().nullable(),
  utm_content: z.string().max(200).optional().nullable(),
  gclid: z.string().max(200).optional().nullable(),
  fbclid: z.string().max(200).optional().nullable(),
  referrer: z.string().max(500).optional().nullable(),
  first_page: z.string().max(500).optional().nullable(),
  mensagem: z.string().max(500).optional().nullable(),
}).passthrough();

function cors(res: Response) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Headers", "content-type");
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.headers.set("Access-Control-Expose-Headers", "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After");
  return res;
}

export const Route = createFileRoute("/api/public/lead-capture")({
  server: {
    handlers: {
      OPTIONS: async () => cors(new Response(null, { status: 204 })),
      POST: async ({ request }) => {
        try {
          const MAX_CAPTURE_BODY_BYTES = 64 * 1024; // 64 KB
          const clHeader = Number(request.headers.get("content-length") || "0");
          if (Number.isFinite(clHeader) && clHeader > MAX_CAPTURE_BODY_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          const rawText = await request.text();
          if (Buffer.byteLength(rawText, "utf8") > MAX_CAPTURE_BODY_BYTES) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          let json: unknown;
          try {
            json = JSON.parse(rawText || "{}");
          } catch {
            return cors(new Response("Invalid JSON payload", { status: 400 }));
          }
          const body = bodySchema.parse(json);
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

          const { resolveApiTokenByRaw, consumeRateLimit, buildRateLimitHeaders } = await import(
            "@/lib/ai-gateway/auth.server"
          );
          const tok = await resolveApiTokenByRaw(body.company_token);
          if (!tok || tok.revogado) return cors(new Response("invalid token", { status: 401 }));
          if (tok.expires_at) {
            const expMs = new Date(tok.expires_at).getTime();
            if (!Number.isFinite(expMs) || expMs <= Date.now()) {
              return cors(new Response("expired token", { status: 401 }));
            }
          }

          if (!tok.scopes.includes("leads:capture") && !tok.scopes.includes("crm:write")) {
            return cors(new Response("forbidden: token missing scope leads:capture", { status: 403 }));
          }

          const { companyCanWrite, READ_ONLY_MSG } = await import("@/lib/billing/access.server");
          if (!(await companyCanWrite(tok.company_id))) {
            return cors(new Response(READ_ONLY_MSG, { status: 402 }));
          }

          const rl = await consumeRateLimit(tok.id, "general", tok.rpm_limit);
          if (!rl.allowed) {
            return cors(
              new Response("rate limit exceeded", {
                status: 429,
                headers: buildRateLimitHeaders(rl),
              }),
            );
          }

          void (supabaseAdmin as any)
            .from("api_token")
            .update({ ultimo_uso_em: new Date().toISOString() })
            .eq("id", tok.id)
            .eq("company_id", tok.company_id)
            .then(() => null, () => null);

          const raw = String(
            body.numero ?? body.telefone ?? body.phone ?? body.phone_number ?? body.whatsapp ?? ""
          );
          let numero = normalizePhone(raw);
          if (!numero || numero.length < 10 || numero.length > 15 || /^(\d)\1+$/.test(numero) || /^0+$/.test(numero)) {
            return cors(
              new Response(
                `numero inválido (recebido: "${raw.slice(0, 40)}"). Envie o campo "numero" com formato internacional (10–15 dígitos reais).`,
                { status: 400 }
              )
            );
          }

          const { data: pipe } = await (supabaseAdmin as any)
            .from("crm_pipeline")
            .select("id")
            .eq("company_id", tok.company_id)
            .eq("tipo", "comercial")
            .order("ordem", { ascending: true })
            .limit(1)
            .maybeSingle();

          let firstStage: any = null;
          if (pipe?.id) {
            const { data: stages } = await (supabaseAdmin as any)
              .from("crm_stage")
              .select("id, pipeline_id, nome, ordem, distribution_queue_id, distribution_user_id")
              .eq("company_id", tok.company_id)
              .eq("pipeline_id", pipe.id)
              .order("ordem", { ascending: true });
            firstStage = stages?.[0] ?? null;
          }

          const tracking = { ...emptyTracking(), ...body };
          void tracking;
          // Lead que chega por esta rota veio sempre de um formulário/integração de
          // captura. As UTMs do anúncio ficam guardadas nos campos de rastreio,
          // mas o canal de entrada é "Formulário" (antes virava "Link com UTM").
          const canal = "formulario";

          const payload: any = {
            company_id: tok.company_id,
            numero,
            nome: body.nome || null,
            ultima_mensagem: body.mensagem?.slice(0, 240) || "Lead capturado via formulário",
            ultima_em: new Date().toISOString(),
            utm_source: body.utm_source ?? null,
            utm_medium: body.utm_medium ?? null,
            utm_campaign: body.utm_campaign ?? null,
            utm_term: body.utm_term ?? null,
            utm_content: body.utm_content ?? null,
            gclid: body.gclid ?? null,
            fbclid: body.fbclid ?? null,
            referrer: body.referrer ?? null,
            first_page: body.first_page ?? null,
            canal_entrada: canal,
            primeiro_contato_em: new Date().toISOString(),
            origem: body.utm_source || "formulario",
          };
          if (firstStage) {
            payload.pipeline_id = firstStage.pipeline_id;
            payload.stage_id = firstStage.id;
            payload.status = firstStage.nome;
          }

          const camposConhecidos = new Set([
            "company_token", "numero", "telefone", "phone", "phone_number", "whatsapp", "nome",
            "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
            "gclid", "fbclid", "referrer", "first_page", "mensagem",
          ]);
          const extrasRecebidos = Object.entries((json ?? {}) as Record<string, any>)
            .filter(([k, v]) => !camposConhecidos.has(k) && v != null && typeof v !== "object" && String(v).trim())
            .map(([k, v]) => ({ label: k, valor: String(v), campo_id: k, origem: "Integração" }));

          async function salvarExtras(cardId: string) {
            if (!extrasRecebidos.length) return;
            try {
              const { mergeCamposExtras } = await import("@/lib/lead-intake.server");
              await mergeCamposExtras(supabaseAdmin, cardId, extrasRecebidos);
            } catch (e: any) {
              console.warn("[lead-capture.extras]", e?.message);
            }
          }

          const { data: existing } = await (supabaseAdmin as any)
            .from("crm_cards")
            .select("id")
            .eq("company_id", tok.company_id)
            .eq("numero", numero)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existing) {
            // não sobrescreve rastreio já existente
            await (supabaseAdmin as any).from("crm_cards")
              .update({ ultima_mensagem: payload.ultima_mensagem, ultima_em: payload.ultima_em })
              .eq("id", existing.id)
              .eq("company_id", tok.company_id);
            await salvarExtras(existing.id);
            return cors(Response.json({ ok: true, card_id: existing.id, created: false }));
          }

          const { pickLeadOwner } = await import("@/lib/crm-engine.server");
          const ownerId = await pickLeadOwner(supabaseAdmin, tok.company_id, firstStage?.id);
          if (ownerId) payload.owner_id = ownerId;

          // user_id é obrigatório: usa o dono do lead ou o primeiro usuário ativo da empresa
          let effectiveUserId: string | null = ownerId ?? null;
          if (!effectiveUserId) {
            const { data: adminUser } = await (supabaseAdmin as any)
              .from("company_user")
              .select("user_id")
              .eq("company_id", tok.company_id)
              .eq("ativo", true)
              .limit(1)
              .maybeSingle();
            effectiveUserId = adminUser?.user_id ?? null;
          }
          if (!effectiveUserId) return cors(new Response("empresa sem usuário ativo", { status: 500 }));
          payload.user_id = effectiveUserId;

          const { data: inserted, error } = await (supabaseAdmin as any)
            .from("crm_cards")
            .insert(payload)
            .select("id")
            .maybeSingle();
          if (error) {
            console.error("[lead-capture] Error insertando crm_card:", error.message);
            return cors(new Response("Internal error", { status: 500 }));
          }

          await salvarExtras(inserted.id);

          await (supabaseAdmin as any).from("lead_evento").insert({
            company_id: tok.company_id, card_id: inserted.id, tipo: "captura", descricao: `Lead via ${canal}`,
          });

          try {
            const { processKanbanReguaForNumero } = await import("@/lib/kanban-engine.server");
            await processKanbanReguaForNumero(supabaseAdmin, tok.company_id, numero);
          } catch (e: any) {
            console.warn("[lead-capture.regua]", e?.message);
          }

          void import("@/lib/crm-lead-analyzer.server")
            .then(({ checkAndAnalyzeLeadCooldown }) => checkAndAnalyzeLeadCooldown(tok.company_id, numero))
            .catch(() => null);

          return cors(Response.json({ ok: true, card_id: inserted.id, created: true }));
        } catch (e: any) {
          console.error("[lead-capture]", e?.message);
          return cors(new Response("dados inválidos", { status: 400 }));
        }
      },
    },
  },
});
