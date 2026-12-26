import { createFileRoute } from "@tanstack/react-router";
import { assertCronRequest } from "@/lib/cron-auth.server";

/**
 * Motor de campanhas (disparo seguro).
 * Executado por pg_cron a cada minuto. Aplica todas as blindagens anti-ban:
 * janela horária, limite diário/aquecimento, opt-out, blocklist, pausa de contato,
 * dedup por atividade recente, spintax, "digitando..." e envio de mídia.
 */
export const Route = createFileRoute("/api/public/hooks/process-campaigns")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const _cronDeny = assertCronRequest(request);
        if (_cronDeny) return _cronDeny;
        try {
          const startedAt = Date.now();
          const maxTimeMs = 7_500;
          const { phoneVariants } = await import("@/lib/br-phone");
          const { extractWhatsappMessageId } = await import("@/lib/whatsapp-helpers");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const {
            getActiveInstance, waSendText, waSendMedia, waSendTemplate, waPresenceTyping,
            spin, normalizeBrNumber, inWindow, warmupLimit, localDateYmd,
          } = await import("@/lib/wa-dispatch.server");

          // Promove agendadas que chegaram a hora
          await supabaseAdmin
            .from("campaign")
            .update({ status: "enviando" })
            .eq("status", "agendada")
            .lte("proximo_envio_em", new Date().toISOString());

          const dueNowIso = new Date().toISOString();
          const { data: due } = await supabaseAdmin
            .from("campaign")
            .select("id,company_id,created_by,whatsapp_instance_id,mensagem,midia_url_v2,midia_tipo,midia_nome,simular_digitacao,timezone,janela_dias,janela_hora_ini,janela_hora_fim,limite_diario,enviados_hoje,enviados_hoje_data,aquecimento_ativo,aquecimento_dia_inicio,pular_ativos_dias,intervalo_min_seg,intervalo_max_seg,total_enviados,total_falhas,pausa_apos_envios,pausa_duracao_min")
            .eq("status", "enviando")
            .or(`proximo_envio_em.is.null,proximo_envio_em.lte.${dueNowIso}`)
            .limit(10);

          const processed: any[] = [];

          for (const c of (due ?? []) as any[]) {
            if (Date.now() - startedAt >= maxTimeMs - 800) break;

            const claimNowIso = new Date().toISOString();
            const leaseIso = new Date(Date.now() + 2 * 60_000).toISOString();
            const { data: claimedCampaign, error: claimCampErr } = await supabaseAdmin
              .from("campaign")
              .update({ proximo_envio_em: leaseIso })
              .eq("id", c.id)
              .eq("status", "enviando")
              .or(`proximo_envio_em.is.null,proximo_envio_em.lte.${claimNowIso}`)
              .select("id")
              .maybeSingle();
            if (claimCampErr) {
              console.warn("[process-campaigns] campaign claim error:", claimCampErr.message);
              continue;
            }
            if (!claimedCampaign) continue;

            // 1) Instância ativa e conectada (se a campanha definiu whatsapp_instance_id, NUNCA faz fallback para outro número)
            let inst = null;
            if (c.whatsapp_instance_id) {
              const { data: specificInst } = await (supabaseAdmin as any)
                .from("whatsapp_instances")
                .select("id, instance_name, instance_token, status, paused, provider, provider_type, phone_number_id, waba_id, external_connection_id")
                .eq("id", c.whatsapp_instance_id)
                .eq("company_id", c.company_id)
                .maybeSingle();
              if (specificInst && ["connected", "open"].includes(String(specificInst.status))) {
                const pt = String(specificInst.provider || specificInst.provider_type || "dapi");
                inst = {
                  id: specificInst.id,
                  company_id: c.company_id,
                  instance_name: specificInst.instance_name,
                  instance_token: specificInst.instance_token ?? null,
                  provider: (pt === "dapi_official" ? "dapi_official" : pt === "dapi" ? "dapi" : pt) as any,
                  status: specificInst.status,
                  paused: !!specificInst.paused,
                  phone_number_id: specificInst.phone_number_id ?? null,
                  waba_id: specificInst.waba_id ?? null,
                  external_connection_id: specificInst.external_connection_id ?? null,
                };
              }
              if (!inst || inst.paused) {
                processed.push({ id: c.id, skipped: "instancia_especifica_indisponivel" });
                await supabaseAdmin.from("campaign").update({
                  proximo_envio_em: new Date(Date.now() + 120_000).toISOString(),
                }).eq("id", c.id);
                continue;
              }
            } else {
              inst = await getActiveInstance(c.company_id);
              if (!inst || inst.paused) {
                processed.push({ id: c.id, skipped: "sem_whatsapp" });
                await supabaseAdmin.from("campaign").update({
                  proximo_envio_em: new Date(Date.now() + 120_000).toISOString(),
                }).eq("id", c.id);
                continue;
              }
            }

            // 2) Janela horária
            const dias = ((c.janela_dias ?? [1, 2, 3, 4, 5]) as number[]);
            const tz = c.timezone || "America/Sao_Paulo";
            if (!inWindow(tz, dias, c.janela_hora_ini || "09:00", c.janela_hora_fim || "18:00")) {
              await supabaseAdmin.from("campaign").update({
                proximo_envio_em: new Date(Date.now() + 15 * 60_000).toISOString(),
              }).eq("id", c.id);
              processed.push({ id: c.id, skipped: "fora_janela" });
              continue;
            }

            // 3) Reset contador diário se virou o dia no fuso da campanha
            const hojeLocal = localDateYmd(tz);
            let enviadosHoje = c.enviados_hoje ?? 0;
            let dataContador = c.enviados_hoje_data;
            if (dataContador !== hojeLocal) {
              enviadosHoje = 0;
              dataContador = hojeLocal;
              await supabaseAdmin.from("campaign").update({
                enviados_hoje: 0,
                enviados_hoje_data: hojeLocal,
              }).eq("id", c.id);
            }

            // 4) Limite diário (com aquecimento)
            const limiteHoje = warmupLimit(
              c.limite_diario ?? 200,
              !!c.aquecimento_ativo,
              c.aquecimento_dia_inicio || null,
            );
            if (enviadosHoje >= limiteHoje) {
              // adia para o próximo início da janela (aprox. próximo dia às hora_ini)
              await supabaseAdmin.from("campaign").update({
                proximo_envio_em: new Date(Date.now() + 60 * 60000).toISOString(),
              }).eq("id", c.id);
              processed.push({ id: c.id, skipped: "limite_diario", limiteHoje });
              continue;
            }

            // 5) Pega batch pequeno (respeitando o restante do limite)
            const batchSize = Math.min(5, limiteHoje - enviadosHoje);
            const nowIso = new Date().toISOString();
            const { data: pending } = await supabaseAdmin
              .from("campaign_target")
              .select("id, contato_numero, contato_nome, tentativas, max_tentativas")
              .eq("campaign_id", c.id)
              .eq("status", "pendente")
              .or(`proxima_em.is.null,proxima_em.lte.${nowIso}`)
              .limit(batchSize);

            if (!pending || pending.length === 0) {
              const { data: futureRetry } = await supabaseAdmin
                .from("campaign_target")
                .select("proxima_em")
                .eq("campaign_id", c.id)
                .eq("status", "pendente")
                .gt("proxima_em", nowIso)
                .order("proxima_em", { ascending: true })
                .limit(1)
                .maybeSingle();

              if (futureRetry?.proxima_em) {
                await supabaseAdmin.from("campaign").update({
                  proximo_envio_em: futureRetry.proxima_em,
                }).eq("id", c.id);
                processed.push({ id: c.id, skipped: "aguardando_backoff", nextAt: futureRetry.proxima_em });
                continue;
              }

              await supabaseAdmin.from("campaign").update({
                status: "concluida",
                concluido_em: new Date().toISOString(),
              }).eq("id", c.id);
              processed.push({ id: c.id, done: true });
              continue;
            }

            // 6) Carrega listas de bloqueio da empresa (uma vez por ciclo, filtrado por variantes do lote)
            const batchVariants = Array.from(
              new Set(
                (pending as any[]).flatMap((t) => {
                  const raw = String(t.contato_numero || "").trim();
                  const norm = normalizeBrNumber(raw);
                  return [raw, norm, ...phoneVariants(raw), ...phoneVariants(norm)].filter(Boolean);
                }),
              ),
            );

            const [{ data: optouts }, { data: blocks }, { data: pauses }] = batchVariants.length
              ? await Promise.all([
                  supabaseAdmin
                    .from("campaign_optout")
                    .select("numero")
                    .eq("company_id", c.company_id)
                    .in("numero", batchVariants),
                  supabaseAdmin
                    .from("campaign_blocklist")
                    .select("numero")
                    .eq("company_id", c.company_id)
                    .in("numero", batchVariants),
                  supabaseAdmin
                    .from("contact_pause")
                    .select("numero")
                    .eq("company_id", c.company_id)
                    .eq("pausado", true)
                    .in("numero", batchVariants),
                ])
              : [{ data: [] }, { data: [] }, { data: [] }];

            const bloqueados = new Set<string>();
            for (const row of [...(optouts ?? []), ...(blocks ?? []), ...(pauses ?? [])] as any[]) {
              const raw = String(row?.numero || "").trim();
              if (!raw) continue;
              bloqueados.add(raw);
              const norm = normalizeBrNumber(raw);
              if (norm) bloqueados.add(norm);
              for (const v of phoneVariants(raw)) bloqueados.add(v);
            }

            const pularAtivosDias = c.pular_ativos_dias ?? 15;
            const activeTargetIds = new Set<string>();
            if (pularAtivosDias > 0 && batchVariants.length > 0) {
              const desde = new Date(Date.now() - pularAtivosDias * 86_400_000).toISOString();
              const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
              const recentes = await fetchPagedRows<{ numero: string }>(
                () =>
                  supabaseAdmin
                    .from("mensagens")
                    .select("numero")
                    .eq("company_id", c.company_id)
                    .in("numero", batchVariants)
                    .gte("created_at", desde)
                    .order("id", { ascending: true }),
                { maxRows: 10_000, pageSize: 1000 },
              );
              const ativos = new Set<string>();
              for (const row of recentes) {
                const raw = String(row?.numero || "").trim();
                if (!raw) continue;
                ativos.add(raw);
                const norm = normalizeBrNumber(raw);
                if (norm) ativos.add(norm);
                for (const v of phoneVariants(raw)) ativos.add(v);
              }
              for (const t of pending as any[]) {
                const variants = [
                  String(t.contato_numero || ""),
                  normalizeBrNumber(t.contato_numero),
                  ...phoneVariants(t.contato_numero),
                ].filter(Boolean);
                if (variants.some((v) => ativos.has(v))) activeTargetIds.add(t.id);
              }
            }

            let hsmMatch: import("@/lib/campaign-hsm").HsmMatchResult | null = null;
            const isOfficialChannel = inst.provider === "dapi_official" || inst.provider === "oficial_meta";
            if (isOfficialChannel) {
              const rawMsg = String(c.mensagem || "");
              const { matchApprovedHsmTemplate } = await import("@/lib/campaign-hsm");
              const { data: approvedTpls, error: hsmListErr } = await supabaseAdmin
                .from("message_hsm_template")
                .select("nome, idioma, corpo, instance_id, header_tipo, header_conteudo, variaveis")
                .eq("company_id", c.company_id)
                .eq("status", "aprovado");
              if (hsmListErr) {
                console.warn("[process-campaigns] hsm lookup error:", hsmListErr.message);
              } else {
                hsmMatch = matchApprovedHsmTemplate(rawMsg, (approvedTpls ?? []) as any[], inst.id ?? null);
              }
            }

            let enviados = 0;
            let falhas = 0;
            let pulados = 0;

            for (const t of pending as any[]) {
              if (Date.now() - startedAt >= maxTimeMs - 1_000) break;

              // BE-010A: reclamo atômico CAS por destinatário via lease em proxima_em (90s)
              // Impede disparo duplicado caso dois ticks do cron se solapem no mesmo target.
              const targetClaimNow = new Date().toISOString();
              const targetLeaseIso = new Date(Date.now() + 90_000).toISOString();
              const { data: claimedTarget, error: claimTargetErr } = await supabaseAdmin
                .from("campaign_target")
                .update({ proxima_em: targetLeaseIso })
                .eq("id", t.id)
                .eq("campaign_id", c.id)
                .eq("status", "pendente")
                .or(`proxima_em.is.null,proxima_em.lte.${targetClaimNow}`)
                .select("id")
                .maybeSingle();
              if (claimTargetErr) {
                console.warn("[process-campaigns] target claim error:", claimTargetErr.message);
                continue;
              }
              if (!claimedTarget) continue;

              const numero = normalizeBrNumber(t.contato_numero);
              const targetVariants = Array.from(
                new Set([String(t.contato_numero || ""), numero, ...phoneVariants(t.contato_numero)].filter(Boolean)),
              );
              // 7) Skip: bloqueado / opt-out / pausado
              if (targetVariants.some((v) => bloqueados.has(v))) {
                await supabaseAdmin.from("campaign_target").update({
                  status: "pulado", erro: "opt-out ou bloqueio",
                }).eq("id", t.id).eq("campaign_id", c.id);
                pulados++;
                continue;
              }

              // 8) Skip: cliente já ativo (recebeu mensagem recente)
              if (activeTargetIds.has(t.id)) {
                await supabaseAdmin.from("campaign_target").update({
                  status: "pulado", erro: `ativo nos últimos ${pularAtivosDias}d`,
                }).eq("id", t.id).eq("campaign_id", c.id);
                pulados++;
                continue;
              }

              try {
                // 9) Spintax + variáveis de nome (PT/ES/EN)
                const texto = spin(String(c.mensagem || "")).replace(
                  /\{\{\s*(?:nome|nombre|name)\s*\}\}/gi,
                  t.contato_nome || "",
                );

                // 10) Presence "digitando..." (sin setTimeout bloqueante para no provocar timeouts 524)
                if (c.simular_digitacao) {
                  const dur = Math.min(3_000, Math.max(800, texto.length * 40));
                  await waPresenceTyping(inst, numero, dur).catch(() => null);
                }

                // 11) Envio (HSM Template para API Oficial; mídia opcional; senão texto)
                let sendResp: any = null;
                if (isOfficialChannel && hsmMatch?.template?.nome) {
                  const { buildCampaignHsmComponents } = await import("@/lib/campaign-hsm");
                  const components = buildCampaignHsmComponents({
                    template: hsmMatch.template,
                    capturedValues: hsmMatch.capturedValues,
                    contactName: t.contato_nome,
                    contactPhone: numero,
                    mediaUrl: c.midia_url_v2,
                    mediaType: c.midia_tipo,
                  });
                  const fallbackHsmLang =
                    tz.startsWith("America/Sao_Paulo") ||
                    tz.startsWith("America/Fortaleza") ||
                    tz.startsWith("America/Recife") ||
                    tz.startsWith("America/Bahia") ||
                    tz.startsWith("America/Manaus") ||
                    tz.startsWith("America/Belem")
                      ? "pt_BR"
                      : "es";
                  sendResp = await waSendTemplate(inst, numero, {
                    name: hsmMatch.template.nome,
                    language: hsmMatch.template.idioma || fallbackHsmLang,
                    components,
                  });
                } else if (isOfficialChannel) {
                  const { looksLikeUnmatchedHsmIntent } = await import("@/lib/campaign-hsm");
                  if (looksLikeUnmatchedHsmIntent(String(c.mensagem || ""))) {
                    throw new Error(
                      "Plantilla HSM aprobada no encontrada para esta conexión oficial. Selecciona una plantilla aprobada en Meta.",
                    );
                  }
                  if (c.midia_url_v2 && c.midia_tipo) {
                    sendResp = await waSendMedia(inst, numero, {
                      url: c.midia_url_v2,
                      type: c.midia_tipo,
                      caption: texto,
                      fileName: c.midia_nome ?? undefined,
                    });
                  } else {
                    sendResp = await waSendText(inst, numero, texto);
                  }
                } else if (c.midia_url_v2 && c.midia_tipo) {
                  sendResp = await waSendMedia(inst, numero, {
                    url: c.midia_url_v2,
                    type: c.midia_tipo,
                    caption: texto,
                    fileName: c.midia_nome ?? undefined,
                  });
                } else {
                  sendResp = await waSendText(inst, numero, texto);
                }

                const waId = extractWhatsappMessageId(sendResp);

                await supabaseAdmin.from("campaign_target").update({
                  status: "enviado",
                  enviado_em: new Date().toISOString(),
                }).eq("id", t.id).eq("campaign_id", c.id);

                // Registra no histórico do chat
                if (c.created_by) {
                  try {
                    const { error: msgInsErr } = await supabaseAdmin.from("mensagens").insert({
                      company_id: c.company_id,
                      user_id: c.created_by,
                      instance_id: inst.id ?? null,
                      provider: inst.provider,
                      whatsapp_message_id: waId,
                      status_envio: waId ? "enviado" : "pendente",
                      numero,
                      contato_nome: t.contato_nome,
                      direcao: "saida",
                      autor: "automacao",
                      texto,
                      midia_tipo: c.midia_tipo || null,
                      midia_url: c.midia_url_v2 || null,
                      midia_nome: c.midia_nome || null,
                    } as any);
                    if (msgInsErr && (msgInsErr as any).code !== "23505") {
                      console.warn("[process-campaigns] mensagens insert warning:", msgInsErr.message);
                    }
                  } catch (msgCatch: any) {
                    console.warn("[process-campaigns] mensagens insert catch:", msgCatch?.message);
                  }
                }
                enviados++;
              } catch (e: any) {
                const errMsg = String(e?.message ?? e).slice(0, 500);
                const isPermanent =
                  /invalid|forbidden|blocked|24h|24 horas|response window|advanced access|missing permissions|403|template|recipient|não autorizado|opt_out/i.test(
                    errMsg,
                  );
                const tent = (t.tentativas ?? 0) + 1;
                const maxT = t.max_tentativas ?? 3;
                if (!isPermanent && tent < maxT) {
                  // retry com backoff exponencial (30s, 2min, 8min)
                  const backoffSeg = 30 * Math.pow(4, tent - 1);
                  await supabaseAdmin.from("campaign_target").update({
                    tentativas: tent,
                    proxima_em: new Date(Date.now() + backoffSeg * 1000).toISOString(),
                    erro: errMsg,
                  }).eq("id", t.id).eq("campaign_id", c.id);
                } else {
                  await supabaseAdmin.from("campaign_target").update({
                    status: "falhou",
                    tentativas: tent,
                    erro: errMsg,
                  }).eq("id", t.id).eq("campaign_id", c.id);
                  falhas++;
                }
              }
            }

            // 12) Próximo envio com intervalo aleatório + pausa longa periódica
            const minS = Math.max(2, c.intervalo_min_seg ?? 5);
            const maxS = Math.max(minS, c.intervalo_max_seg ?? 20);
            let nextDelaySeg = Math.floor(minS + Math.random() * (maxS - minS + 1));
            const totalEnviados = (c.total_enviados ?? 0) + enviados;
            const pausaApos = c.pausa_apos_envios ?? 50;
            const pausaDurMin = c.pausa_duracao_min ?? 10;
            if (
              pausaApos > 0 &&
              Math.floor(totalEnviados / pausaApos) > Math.floor((c.total_enviados ?? 0) / pausaApos)
            ) {
              nextDelaySeg = pausaDurMin * 60;
            }

            const nextSendIso = new Date(Date.now() + nextDelaySeg * 1000).toISOString();
            const { error: incErr } = await (supabaseAdmin as any).rpc("increment_campaign_counters", {
              p_campaign_id: c.id,
              p_company_id: c.company_id,
              p_delta_enviados: enviados,
              p_delta_falhas: falhas,
              p_hoje_local: hojeLocal,
              p_proximo_envio_em: nextSendIso,
            });
            if (incErr) {
              // Fallback compatível antes da janela SQL da migração #49
              console.warn("[process-campaigns] increment_campaign_counters fallback:", incErr.message);
              await supabaseAdmin.from("campaign").update({
                total_enviados: totalEnviados,
                total_falhas: (c.total_falhas ?? 0) + falhas,
                enviados_hoje: enviadosHoje + enviados,
                enviados_hoje_data: hojeLocal,
                proximo_envio_em: nextSendIso,
              }).eq("id", c.id).eq("company_id", c.company_id);
            }

            processed.push({ id: c.id, enviados, falhas, pulados });
          }

          return Response.json({ ok: true, processed });
        } catch (e: any) {
          console.error("[process-campaigns]", e);
          return new Response(JSON.stringify({ ok: false, error: "Error interno procesando campañas." }), { status: 500 });
        }
      },
    },
  },
});
