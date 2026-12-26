import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual, createHash } from "node:crypto";
import { normalizeBrPhone } from "@/lib/br-phone";

const WEBHOOK_RATE_WINDOW_MS = 60_000;
const WEBHOOK_RATE_MAX_REQ = 60;
const webhookRateHits = new Map<string, number[]>();

function isWebhookRateLimited(key: string): boolean {
  const now = Date.now();
  const prev = webhookRateHits.get(key) ?? [];
  const recent = prev.filter((ts) => now - ts < WEBHOOK_RATE_WINDOW_MS);
  if (recent.length >= WEBHOOK_RATE_MAX_REQ) {
    webhookRateHits.set(key, recent);
    return true;
  }
  recent.push(now);
  webhookRateHits.set(key, recent);
  if (webhookRateHits.size > 2000) {
    for (const [k, v] of webhookRateHits.entries()) {
      if (v.length === 0 || now - v[v.length - 1] >= WEBHOOK_RATE_WINDOW_MS) {
        webhookRateHits.delete(k);
      }
    }
  }
  return false;
}

function cors(res: Response) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Headers", "content-type, x-webhook-secret, webhook-secret, x-secret, authorization");
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  return res;
}

export const Route = createFileRoute("/api/public/automations/webhook/$token")({
  server: {
    handlers: {
      OPTIONS: async () => cors(new Response(null, { status: 204 })),
      POST: async ({ request, params }) => {
        try {
          const token = String(params.token ?? "").trim();
          if (!token || !token.startsWith("whk_")) {
            return cors(new Response("Invalid token", { status: 404 }));
          }

          const clientIp =
            request.headers.get("cf-connecting-ip") ||
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            "unknown";
          if (isWebhookRateLimited(`${token}:${clientIp}`)) {
            return cors(
              new Response("Too many requests", {
                status: 429,
                headers: { "Retry-After": "60" },
              }),
            );
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: endpoint, error: epErr } = await (supabaseAdmin as any)
            .from("automation_webhook_endpoints")
            .select("id, company_id, workflow_id, node_id, token, secret_hash, active")
            .eq("token", token)
            .eq("active", true)
            .maybeSingle();

          if (epErr || !endpoint) {
            return cors(new Response("Webhook endpoint not found or inactive", { status: 404 }));
          }

          // Cargar config del nodo webhook.inbound para honrar secretHeader, requireSecret y *FieldPath
          let nodeCfg: Record<string, any> = {};
          try {
            const { data: wfRow } = await (supabaseAdmin as any)
              .from("automation_workflows")
              .select("active_version_id")
              .eq("id", endpoint.workflow_id)
              .eq("company_id", endpoint.company_id)
              .maybeSingle();
            if (wfRow?.active_version_id) {
              const { data: verRow } = await (supabaseAdmin as any)
                .from("automation_workflow_versions")
                .select("graph")
                .eq("id", wfRow.active_version_id)
                .eq("company_id", endpoint.company_id)
                .maybeSingle();
              const triggerNode = (verRow?.graph?.nodes || []).find((n: any) => n.id === endpoint.node_id);
              if (triggerNode?.config && typeof triggerNode.config === "object") {
                nodeCfg = triggerNode.config;
              }
            }
          } catch {
            // fallback a configuración por defecto
          }

          // Fail-closed: si el nodo exige secreto pero no hay secret_hash configurado, bloquear
          if (nodeCfg.requireSecret === true && !endpoint.secret_hash) {
            return cors(new Response("Unauthorized: webhook secret not configured", { status: 401 }));
          }

          // Validar secret si está configurado (honrando secretHeader personalizado)
          if (endpoint.secret_hash) {
            const customHeaderName = typeof nodeCfg.secretHeader === "string" && nodeCfg.secretHeader.trim()
              ? nodeCfg.secretHeader.trim().toLowerCase()
              : "";
            const incomingSecret =
              (customHeaderName ? request.headers.get(customHeaderName) : null) ||
              request.headers.get("x-webhook-secret") ||
              request.headers.get("webhook-secret") ||
              request.headers.get("x-secret") ||
              "";

            const incomingHash = createHash("sha256").update(incomingSecret.trim()).digest("hex");
            const bufA = Buffer.from(incomingHash, "utf8");
            const bufB = Buffer.from(endpoint.secret_hash, "utf8");

            if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
              return cors(new Response("Unauthorized: invalid secret", { status: 401 }));
            }
          }

          const { companyCanWrite } = await import("@/lib/billing/access.server");
          if (!(await companyCanWrite(endpoint.company_id))) {
            return cors(new Response("Company billing inactive (read-only)", { status: 402 }));
          }

          // Actualizar last_called_at sin bloquear
          try {
            await (supabaseAdmin as any)
              .from("automation_webhook_endpoints")
              .update({ last_called_at: new Date().toISOString() })
              .eq("id", endpoint.id);
          } catch {}

          // Parsear payload con tope de 512 KB
          const contentLen = Number(request.headers.get("content-length") || 0);
          if (contentLen > 512 * 1024) {
            return cors(new Response("Payload too large", { status: 413 }));
          }
          let body: any = {};
          try {
            const rawText = await request.text();
            if (Buffer.byteLength(rawText, "utf8") > 512 * 1024) {
              return cors(new Response("Payload too large", { status: 413 }));
            }
            if (rawText) {
              body = JSON.parse(rawText);
            }
          } catch {
            body = {};
          }

          // Extraer query params
          const urlObj = new URL(request.url);
          const query: Record<string, string> = {};
          urlObj.searchParams.forEach((v, k) => {
            query[k] = v;
          });

          // Helper dot-path para leer campos anidados configurados en phoneFieldPath/nameFieldPath/emailFieldPath
          const readNestedPath = (obj: any, path?: unknown): string => {
            if (!obj || typeof path !== "string" || !path.trim()) return "";
            let cur = obj;
            for (const part of path.trim().split(".")) {
              if (cur == null || typeof cur !== "object") return "";
              cur = cur[part];
            }
            return cur != null && typeof cur !== "object" ? String(cur) : "";
          };

          // Extraer phone, name, email (priorizando FieldPaths del nodo con fallback a campos planos)
          const rawPhone = String(
            readNestedPath(body, nodeCfg.phoneFieldPath) ||
              body.phone ||
              body.telefone ||
              body.numero ||
              body.whatsapp ||
              query.phone ||
              "",
          );
          const trimmedPhone = rawPhone.trim();
          const phone =
            trimmedPhone.startsWith("+") && !trimmedPhone.startsWith("+55")
              ? trimmedPhone.replace(/\D/g, "")
              : normalizeBrPhone(rawPhone) || rawPhone.replace(/\D/g, "");
          const name =
            String(
              readNestedPath(body, nodeCfg.nameFieldPath) || body.name || body.nome || query.name || "",
            ).trim() || null;
          const email =
            String(
              readNestedPath(body, nodeCfg.emailFieldPath) || body.email || query.email || "",
            ).trim() || null;

          // Localizar o asociar card en crm_cards si hay teléfono
          let cardId: string | null = null;
          if (phone) {
            try {
              const { data: card } = await (supabaseAdmin as any)
                .from("crm_cards")
                .select("id")
                .eq("company_id", endpoint.company_id)
                .eq("numero", phone)
                .order("updated_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              if (card) {
                cardId = card.id;
              }
            } catch {}
          }

          const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
            "@/lib/automations/events.server"
          );

          const triggered = await dispatchDomainEvent({
            name: "webhook.inbound_received.v1",
            companyId: endpoint.company_id,
            entity: { type: "webhook_endpoint", id: endpoint.id },
            source: "inbound_webhook",
            payload: {
              webhookToken: token,
              nodeId: endpoint.node_id,
              workflowId: endpoint.workflow_id,
              body,
              query,
              phone,
              name,
              email,
              cardId,
            },
          });

          try {
            await drainImmediateAutomationJobs({
              workerId: "hot_whk",
              maxJobs: 8,
              maxTimeMs: 3000,
            });
          } catch (drainErr) {
            console.warn("[webhook.inbound] Drain error:", drainErr);
          }

          return cors(
            Response.json({
              ok: true,
              triggered,
            })
          );
        } catch (err: any) {
          console.error("[api/public/automations/webhook] Error:", err);
          return cors(new Response("Internal error", { status: 500 }));
        }
      },
    },
  },
});
