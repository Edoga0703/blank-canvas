import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({
  form_id: z.string().uuid(),
  campos: z.record(z.string(), z.any()).default({}),
  hp: z.string().optional().nullable(), // honeypot
  tracking: z.record(z.string(), z.any()).optional().nullable(),
});

function cors(res: Response) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Headers", "content-type");
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  return res;
}

const hits = new Map<string, { n: number; t: number }>();
function rateLimited(ip: string) {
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
  cur.n++;
  return cur.n > 8;
}

export const Route = createFileRoute("/api/public/form-submit")({
  server: {
    handlers: {
      OPTIONS: async () => cors(new Response(null, { status: 204 })),
      POST: async ({ request }) => {
        try {
          const ip =
            request.headers.get("cf-connecting-ip") ||
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            "0.0.0.0";
          if (rateLimited(ip)) return cors(new Response("Demasiados intentos", { status: 429 }));

          const contentLen = Number(request.headers.get("content-length") || 0);
          if (contentLen > 128 * 1024) {
            return cors(new Response("Contenido demasiado grande", { status: 413 }));
          }
          const rawText = await request.text();
          if (new TextEncoder().encode(rawText).byteLength > 128 * 1024) {
            return cors(new Response("Contenido demasiado grande", { status: 413 }));
          }
          const body = bodySchema.parse(JSON.parse(rawText || "{}"));
          if (body.hp) return cors(Response.json({ ok: true })); // bot

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: form } = await (supabaseAdmin as any)
            .from("lead_form")
            .select("id,company_id,nome,slug,campos,owner_id,owner_mode,pipeline_id,stage_id,tags,valor_padrao,mensagem_sucesso,pos_envio,redirect_url,wa_auto_enviar,wa_mensagem,submits,distribution_queue_id")
            .eq("id", body.form_id)
            .eq("ativo", true)
            .maybeSingle();
          if (!form) return cors(new Response("Formulario no disponible", { status: 404 }));

          const { companyCanWrite } = await import("@/lib/billing/access.server");
          if (!(await companyCanWrite(form.company_id))) {
            return cors(new Response("Formulario temporalmente no disponible", { status: 402 }));
          }

          const campos = body.campos ?? {};
          const defs: any[] = Array.isArray(form.campos) ? form.campos : [];
          const clean: Record<string, string> = {};
          for (const f of defs) {
            const raw = campos[f.id];
            const val = raw == null ? "" : String(raw).slice(0, 500).trim();
            if (f.obrigatorio && !val) {
              return cors(new Response(`Campo obligatorio: ${f.label}`, { status: 400 }));
            }
            if (val) clean[f.id] = val;
          }

          const byMap = (m: string) => {
            const def = defs.find((d) => d.mapeia === m);
            return def ? clean[def.id] ?? "" : "";
          };
          const numeroRaw = byMap("numero") || String(campos["numero"] ?? "");
          const numeroDigits = numeroRaw.replace(/\D/g, "");
          if (numeroDigits.length < 10 || numeroDigits.length > 15 || /^(\d)\1+$/.test(numeroDigits)) {
            return cors(
              Response.json(
                { ok: false, error: "Teléfono inválido. Ingresa entre 10 y 15 dígitos válidos con código de país." },
                { status: 400 },
              ),
            );
          }
          const nome = byMap("nome") || String(campos["nome"] ?? "") || null;
          const email = byMap("email") || null;

          // Todas as demais respostas viram "informações extras" no card do lead.
          const camposExtras = defs
            .filter((d) => !d.mapeia && clean[d.id])
            .map((d) => ({
              label: String(d.label ?? d.id),
              valor: clean[d.id] as string,
              campo_id: String(d.id),
              origem: String(form.nome ?? "Formulario"),
            }));

          const { intakeLead } = await import("@/lib/lead-intake.server");
          let result;
          try {
            result = await intakeLead(supabaseAdmin, {
              companyId: form.company_id,
              numeroRaw,
              nome,
              email,
              mensagem: `Lead desde el formulario "${form.nome}"`,
              canal: "formulario",
              origem: body.tracking?.["utm_source"] || "formulario",
              valor: form.valor_padrao ?? null,
              tags: form.tags ?? [],
              pipelineId: form.pipeline_id,
              stageId: form.stage_id,
              ownerId: form.owner_mode === "fixo" ? form.owner_id : null,
              tracking: body.tracking ?? {},
              camposExtras,
            });
          } catch (e: any) {
            // No filtrar error crudo (DB/proveedor) a una ruta pública sin auth;
            // solo mensajes conocidos y seguros de intakeLead.
            console.error("[form-submit.intake]", e?.message);
            const safe = e?.message === "numero inválido" || e?.message === "empresa sem usuário ativo";
            return cors(new Response(safe ? e.message : "erro ao registrar lead", { status: 400 }));
          }

          await (supabaseAdmin as any).from("lead_form_submission").insert({
            form_id: form.id,
            company_id: form.company_id,
            crm_card_id: result.cardId,
            dados: clean,
            tracking: body.tracking ?? {},
            ip_hash: ip.slice(0, 24),
          });

          // Disparar automação de formulário de forma não bloqueante
          try {
            const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
              "@/lib/automations/events.server"
            );
            await dispatchDomainEvent({
              name: "form.submitted.v1",
              companyId: form.company_id,
              entity: { type: "lead_form", id: form.id },
              source: "form_submit",
              payload: {
                formId: form.id,
                formSlug: form.slug,
                cardId: result.cardId,
                phone: result.numero || numeroRaw,
                name,
                email,
                answers: clean,
              },
            });
            await drainImmediateAutomationJobs({
              workerId: "hot_form",
              maxJobs: 8,
              maxTimeMs: 3000,
            });
          } catch (autoErr) {
            console.warn("[form-submit.automation]", autoErr);
          }

          await (supabaseAdmin as any)
            .from("lead_form")
            .update({ submits: (form.submits ?? 0) + 1 })
            .eq("id", form.id);

          if (form.wa_auto_enviar && form.wa_mensagem) {
            try {
              const cleanDest = String(result.numero || "").replace(/\D/g, "");
              const { data: optRow } = cleanDest
                ? await (supabaseAdmin as any)
                    .from("campaign_optout")
                    .select("id")
                    .eq("company_id", form.company_id)
                    .eq("numero", cleanDest)
                    .limit(1)
                    .maybeSingle()
                : { data: null };

              const { getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
              const inst = optRow?.id ? null : await getActiveInstance(form.company_id);
              if (inst) {
                const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");
                const texto = String(form.wa_mensagem).replace(/\{\{nome\}\}/g, () => nome || "");
                const resp = await waSendText(inst, result.numero, texto);
                const waId = extractWhatsappMessageId(resp);

                const { data: member } = await (supabaseAdmin as any)
                  .from("company_user")
                  .select("user_id")
                  .eq("company_id", form.company_id)
                  .eq("ativo", true)
                  .limit(1)
                  .maybeSingle();

                const { error: msgErr } = await (supabaseAdmin as any).from("mensagens").insert({
                  company_id: form.company_id,
                  user_id: member?.user_id || null,
                  instance_id: inst.id ?? null,
                  provider: inst.provider,
                  whatsapp_message_id: waId,
                  status_envio: waId ? "enviado" : "pendente",
                  numero: result.numero,
                  texto,
                  direcao: "saida",
                  autor: "automacao",
                });
                if (msgErr && msgErr.code !== "23505") {
                  console.warn("[form-submit.wa.insert]", msgErr.message);
                }
              }
            } catch (e: any) {
              console.warn("[form-submit.wa]", e?.message);
            }
          }

          const safeRedirect =
            form.pos_envio === "redirect" && typeof form.redirect_url === "string" && /^https?:\/\//i.test(form.redirect_url.trim())
              ? form.redirect_url.trim()
              : null;

          return cors(
            Response.json({
              ok: true,
              redirect: safeRedirect,
              mensagem: form.mensagem_sucesso,
            }),
          );
        } catch (e: any) {
          console.error("[form-submit]", e?.message);
          return cors(new Response("dados inválidos", { status: 400 }));
        }
      },
    },
  },
});
