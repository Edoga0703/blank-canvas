import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/**
 * Endpoint de API pública para Agentes e IA Externa (Fase 6):
 * POST /api/public/content/drafts
 * Permite que IA crie propostas e rascunhos de postagem sem expor segredos OAuth ou chaves R2.
 * Todo conteúdo externo entra obrigatoriamente como 'awaiting_approval' para validação humana.
 */
export const Route = createFileRoute("/api/public/content/drafts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateGatewayRequest, buildRateLimitHeaders, GatewayHttpError, hasScope } = await import(
          "@/lib/ai-gateway/auth.server"
        );
        let auth;
        try {
          auth = await authenticateGatewayRequest(request);
        } catch (err) {
          if (err instanceof GatewayHttpError) {
            return new Response(JSON.stringify({ ok: false, error: err.message, code: err.code }), {
              status: err.status,
              headers: { "Content-Type": "application/json", ...err.headers },
            });
          }
          return new Response(JSON.stringify({ ok: false, error: "Unauthorized: Token Bearer inválido ou revogado." }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        const rlHeaders = buildRateLimitHeaders(auth.rateLimit);
        const jsonHeaders = { "Content-Type": "application/json", ...rlHeaders };

        if (!hasScope(auth, "social:write") && !hasScope(auth, "social:publish")) {
          return new Response(
            JSON.stringify({ ok: false, error: "Forbidden: scope 'social:write' requerido para crear borradores." }),
            { status: 403, headers: jsonHeaders },
          );
        }

        const { companyId, userId } = auth;
        const { companyCanWrite, READ_ONLY_MSG } = await import("@/lib/billing/access.server");
        if (!(await companyCanWrite(companyId))) {
          return new Response(JSON.stringify({ ok: false, error: READ_ONLY_MSG, code: "PAYMENT_REQUIRED" }), {
            status: 402,
            headers: jsonHeaders,
          });
        }
        const idempotencyKey = request.headers.get("Idempotency-Key") || request.headers.get("idempotency-key") || null;

        try {
          const MAX_DRAFT_BODY_BYTES = 256 * 1024; // 256 KB
          const clHeader = Number(request.headers.get("content-length") || "0");
          if (Number.isFinite(clHeader) && clHeader > MAX_DRAFT_BODY_BYTES) {
            return new Response(JSON.stringify({ ok: false, error: "Payload excede o limite de 256 KB." }), {
              status: 413,
              headers: jsonHeaders,
            });
          }
          const rawText = await request.text();
          if (Buffer.byteLength(rawText, "utf8") > MAX_DRAFT_BODY_BYTES) {
            return new Response(JSON.stringify({ ok: false, error: "Payload excede o limite de 256 KB." }), {
              status: 413,
              headers: jsonHeaders,
            });
          }
          let body: Record<string, any> = {};
          if (rawText.trim()) {
            try {
              body = JSON.parse(rawText);
            } catch {
              return new Response(JSON.stringify({ ok: false, error: "JSON inválido." }), {
                status: 400,
                headers: jsonHeaders,
              });
            }
          }

          // 1. Verificação de idempotência por empresa
          if (idempotencyKey) {
            const { data: existingPost } = await (supabaseAdmin as any)
              .from("content_posts")
              .select("id, status, approval_state, created_at")
              .eq("company_id", companyId)
              .eq("idempotency_key", idempotencyKey)
              .maybeSingle();

            if (existingPost) {
              const { data: existingTargets } = await (supabaseAdmin as any)
                .from("content_post_targets")
                .select("id, platform, status")
                .eq("post_id", existingPost.id)
                .eq("company_id", companyId);

              return new Response(
                JSON.stringify({
                  ok: true,
                  idempotent: true,
                  postId: existingPost.id,
                  state: existingPost.approval_state,
                  approvalState: existingPost.approval_state,
                  status: existingPost.status,
                  targets: existingTargets || [],
                }),
                {
                  status: 200,
                  headers: jsonHeaders,
                }
              );
            }
          }

          // 2. Validação do payload
          const masterText = String(body.masterText || body.caption || "").trim();
          const mediaType = (body.mediaType as string) || "video";
          const rawAssetIds = Array.isArray(body.assetIds) ? body.assetIds : body.assetId ? [body.assetId] : [];
          const primaryAssetId = rawAssetIds[0] || null;

          const rawTargets = Array.isArray(body.targets) && body.targets.length > 0
            ? body.targets
            : [{ platform: "instagram" }, { platform: "facebook" }];

          if (!masterText && !primaryAssetId && !rawTargets.some((t: any) => t.assetId)) {
            return new Response(
              JSON.stringify({ ok: false, error: "Texto mestre (masterText) ou ativo de mídia (assetId) obrigatório." }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }

          // P1.11: Valida TODOS os ativos de mídia (primários e específicos de destinos)
          const allAssetIds = new Set<string>();
          if (primaryAssetId) allAssetIds.add(primaryAssetId);
          rawTargets.forEach((t: any) => {
            if (t.assetId) allAssetIds.add(t.assetId);
          });

          if (allAssetIds.size > 0) {
            const assetIdArray = Array.from(allAssetIds);
            const { data: assetChecks, error: assetErr } = await (supabaseAdmin as any)
              .from("content_assets")
              .select("id, state, company_id")
              .in("id", assetIdArray)
              .eq("company_id", companyId);

            if (assetErr || !assetChecks || assetChecks.length !== assetIdArray.length) {
              return new Response(
                JSON.stringify({ ok: false, error: "Um ou mais ativos de mídia informados não pertencem a esta empresa ou não existem." }),
                { status: 400, headers: { "Content-Type": "application/json" } }
              );
            }

            const notReady = assetChecks.find((a: any) => a.state !== "ready");
            if (notReady) {
              return new Response(
                JSON.stringify({ ok: false, error: `Ativo de mídia ${notReady.id} ainda não concluído (estado: ${notReady.state}).` }),
                { status: 400, headers: { "Content-Type": "application/json" } }
              );
            }
          }

          // P1.11 + V20A: Valida e auto-resolve contas sociais contra tenant e rede
          const { data: companyAccounts } = await (supabaseAdmin as any)
            .from("meta_social_accounts")
            .select("id, network, status, username, display_name")
            .eq("company_id", companyId)
            .neq("status", "disconnected");
          const activeAccounts = (companyAccounts ?? []) as Array<any>;
          const accById = new Map(activeAccounts.map((a) => [String(a.id), a]));

          const normalizedTargets: any[] = [];
          for (const t of rawTargets) {
            const platform = String(t.platform || "instagram").trim().toLowerCase();
            let socialAccountId = t.socialAccountId ? String(t.socialAccountId).trim() : null;

            if (socialAccountId) {
              const acc = accById.get(socialAccountId);
              if (!acc) {
                return new Response(
                  JSON.stringify({ ok: false, error: `A conta social ${socialAccountId} não pertence a esta empresa ou está desconectada.` }),
                  { status: 400, headers: { "Content-Type": "application/json" } }
                );
              }
              if (String(acc.network).toLowerCase() !== platform) {
                return new Response(
                  JSON.stringify({ ok: false, error: `A conta ${socialAccountId} pertence à rede ${acc.network}, incompatível com o destino ${platform}.` }),
                  { status: 400, headers: { "Content-Type": "application/json" } }
                );
              }
            } else if (platform === "instagram" || platform === "facebook") {
              const candidates = activeAccounts.filter((a) => String(a.network).toLowerCase() === platform);
              if (candidates.length === 1) {
                socialAccountId = String(candidates[0].id);
              } else if (candidates.length === 0) {
                return new Response(
                  JSON.stringify({ ok: false, error: `Nenhuma conta ativa de ${platform} conectada nesta empresa.` }),
                  { status: 400, headers: { "Content-Type": "application/json" } }
                );
              } else {
                return new Response(
                  JSON.stringify({ ok: false, error: `Múltiplas contas de ${platform} conectadas; informe socialAccountId no destino.` }),
                  { status: 400, headers: { "Content-Type": "application/json" } }
                );
              }
            }

            normalizedTargets.push({ ...t, platform, socialAccountId });
          }

          // 3. Processamento do agendamento
          let scheduledUtc: string | null = null;
          const reqSchedule = body.requestedSchedule;
          if (reqSchedule) {
            if (typeof reqSchedule === "string") {
              const d = new Date(reqSchedule);
              if (!isNaN(d.getTime())) scheduledUtc = d.toISOString();
            } else if (typeof reqSchedule === "object") {
              const dateStr = reqSchedule.utc || reqSchedule.local;
              if (dateStr) {
                const d = new Date(dateStr);
                if (!isNaN(d.getTime())) scheduledUtc = d.toISOString();
              }
            }
          }

          // 4. Criação do post mestre
          const { data: post, error: postErr } = await (supabaseAdmin as any)
            .from("content_posts")
            .insert({
              company_id: companyId,
              user_id: userId,
              source: "external_ai",
              approval_state: "awaiting_approval", // Sempre requer aprovação humana
              status: "draft",
              base_caption: masterText,
              media_type: mediaType,
              scheduled_at: scheduledUtc,
              timezone: reqSchedule?.timezone || "America/Sao_Paulo",
              idempotency_key: idempotencyKey,
            })
            .select("id, approval_state, status, created_at")
            .single();

          if (postErr || !post) {
            // P1.11: Tratamento elegante de corrida idempotente (código 23505)
            if (postErr?.code === "23505" && idempotencyKey) {
              const { data: existing } = await (supabaseAdmin as any)
                .from("content_posts")
                .select("id, approval_state, status, created_at, content_post_targets(id, platform, status)")
                .eq("idempotency_key", idempotencyKey)
                .eq("company_id", companyId)
                .maybeSingle();

              if (existing) {
                return new Response(
                  JSON.stringify({
                    ok: true,
                    postId: existing.id,
                    state: existing.approval_state,
                    approvalState: existing.approval_state,
                    status: existing.status,
                    idempotent: true,
                    targets: existing.content_post_targets || [],
                  }),
                  { status: 200, headers: jsonHeaders }
                );
              }
            }

            console.error("[api/public/content/drafts] Erro ao criar post mestre:", postErr?.message || postErr);
            return new Response(
              JSON.stringify({ ok: false, error: "Erro ao criar post mestre." }),
              { status: 500, headers: { "Content-Type": "application/json" } }
            );
          }

          const targetRows: any[] = normalizedTargets.map((t: any) => ({
            post_id: post.id,
            company_id: companyId,
            platform: t.platform,
            social_account_id: t.socialAccountId || null,
            asset_id: t.assetId || primaryAssetId,
            custom_title: t.title || null,
            custom_caption: t.caption || null,
            platform_settings: t.settings || {},
            status: "pending",
          }));

          const { data: insertedTargets, error: targetsErr } = await (supabaseAdmin as any)
            .from("content_post_targets")
            .insert(targetRows)
            .select("id, platform, status");

          if (targetsErr) {
            await (supabaseAdmin as any).from("content_posts").delete().eq("id", post.id).eq("company_id", companyId);
            console.error("[api/public/content/drafts] Erro ao associar alvos:", targetsErr.message);
            return new Response(
              JSON.stringify({ ok: false, error: "Erro ao associar alvos." }),
              { status: 500, headers: jsonHeaders }
            );
          }

          return new Response(
            JSON.stringify({
              ok: true,
              postId: post.id,
              state: post.approval_state,
              approvalState: post.approval_state,
              status: post.status,
              message: "Borrador de IA registrado com sucesso. Aguardando revisão e aprovação humana no Capiconversa.",
              targets: insertedTargets || [],
            }),
            {
              status: 201,
              headers: jsonHeaders,
            }
          );
        } catch (err: any) {
          console.error("[api/public/content/drafts] Erro fatal:", err);
          return new Response(
            JSON.stringify({ ok: false, error: "Erro interno ao processar requisição de rascunho." }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }
      },
    },
  },
});
