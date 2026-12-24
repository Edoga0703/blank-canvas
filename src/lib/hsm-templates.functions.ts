import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function cid(supabase: any, userId: string) {
  return resolveCompanyIdCached(supabase, userId);
}

export type HsmStatus = "rascunho" | "pendente" | "aprovado" | "reprovado";
export type HsmCategoria = "MARKETING" | "UTILITY" | "AUTHENTICATION";
export type HsmHeader = "NONE" | "TEXT" | "MEDIA";
export type HsmButton = { type: "QUICK_REPLY" | "URL" | "PHONE"; texto: string; valor?: string };

export type HsmTemplate = {
  id: string;
  company_id: string;
  instance_id: string | null;
  nome: string;
  categoria: HsmCategoria;
  idioma: string;
  header_tipo: HsmHeader;
  header_conteudo: string | null;
  corpo: string;
  rodape: string | null;
  botoes: HsmButton[];
  variaveis: Record<string, string>;
  status: HsmStatus;
  meta_template_id: string | null;
  meta_ultimo_erro: string | null;
  created_at: string;
  updated_at: string;
};

export type HsmListItem = HsmTemplate & {
  instance_name: string | null;
  instance_display_name: string | null;
  instance_provider_type: string | null;
};

const SLUG_RE = /^[a-z0-9_]{3,60}$/;

export const listHsmInstances = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await cid(context.supabase, context.userId);
    const { data } = await context.supabase
      .from("whatsapp_instances")
      .select("id,instance_name,display_name,numero,provider,provider_type,status,waba_id,phone_number_id")
      .eq("company_id", companyId)
      .in("provider", ["dapi_official", "oficial_meta"])
      .order("updated_at", { ascending: false });
    return data ?? [];
  });


export const listHsmTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: any) => ({
    search: (d?.search ?? "").toString().trim().slice(0, 100),
    status: String(d?.status ?? "all").slice(0, 32),
    instanceId: String(d?.instanceId ?? "all").slice(0, 64),
    categoria: String(d?.categoria ?? "all").slice(0, 32),
    page: Math.min(10000, Math.max(1, Math.trunc(Number(d?.page) || 1))),
    pageSize: Math.min(100, Math.max(5, Math.trunc(Number(d?.pageSize) || 10))),
  }))
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const from = (data.page - 1) * data.pageSize;
    const to = from + data.pageSize - 1;

    let q = context.supabase
      .from("message_hsm_template")
      .select(
        "*, whatsapp_instances:instance_id(instance_name,display_name,provider_type)",
        { count: "exact" },
      )
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });

    if (data.search) q = q.ilike("nome", `%${data.search.replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
    if (data.status !== "all") q = q.eq("status", data.status);
    if (data.categoria !== "all") q = q.eq("categoria", data.categoria);
    if (data.instanceId !== "all") q = q.eq("instance_id", data.instanceId);

    const { data: rows, count, error } = await q.range(from, to);
    if (error) throw new Error(error.message);

    const items: HsmListItem[] = (rows ?? []).map((r: any) => ({
      ...r,
      instance_name: r.whatsapp_instances?.instance_name ?? null,
      instance_display_name: r.whatsapp_instances?.display_name ?? null,
      instance_provider_type: r.whatsapp_instances?.provider_type ?? null,
    }));

    const { count: aprovados } = await context.supabase
      .from("message_hsm_template")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("status", "aprovado");

    return { items, total: count ?? 0, aprovados: aprovados ?? 0 };
  });

export const getHsmTemplate = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (!d?.id) throw new Error("id obrigatório");
    return { id: String(d.id).slice(0, 64) };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const { data: row, error } = await context.supabase
      .from("message_hsm_template")
      .select("*, whatsapp_instances:instance_id(instance_name,display_name,provider_type)")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Template não encontrado");
    const r: any = row;
    return {
      ...r,
      instance_name: r.whatsapp_instances?.instance_name ?? null,
      instance_display_name: r.whatsapp_instances?.display_name ?? null,
      instance_provider_type: r.whatsapp_instances?.provider_type ?? null,
    } as HsmListItem;
  });

export const saveHsmTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: any) => {
    const nome = (d?.nome ?? "").toString().trim().toLowerCase();
    if (!SLUG_RE.test(nome)) throw new Error("Nome inválido: 3-60 caracteres, apenas letras minúsculas, números e _");
    const corpo = (d?.corpo ?? "").toString().trim();
    if (!corpo) throw new Error("Corpo obrigatório");
    if (corpo.length > 1024) throw new Error("Corpo máximo de 1024 caracteres");
    const categoria = (d?.categoria ?? "MARKETING").toString();
    if (!["MARKETING", "UTILITY", "AUTHENTICATION"].includes(categoria)) throw new Error("Categoria inválida");
    const header_tipo = (d?.header_tipo ?? "NONE").toString();
    if (!["NONE", "TEXT", "MEDIA"].includes(header_tipo)) throw new Error("Header inválido");
    const botoes = Array.isArray(d?.botoes)
      ? d.botoes.slice(0, 3).flatMap((b: any) => {
          if (!b || typeof b !== "object" || Array.isArray(b)) return [];
          const type = ["URL", "PHONE", "QUICK_REPLY"].includes(b.type) ? b.type : "QUICK_REPLY";
          return [{ type, texto: String(b.texto || "").trim().slice(0, 64), valor: String(b.valor || "").trim().slice(0, 2048) }];
        })
      : [];
    const variaveis: Record<string, string> = {};
    if (d?.variaveis && typeof d.variaveis === "object" && !Array.isArray(d.variaveis)) {
      for (const [k, v] of Object.entries(d.variaveis).slice(0, 50)) variaveis[String(k).slice(0, 64)] = String(v ?? "").slice(0, 512);
    }
    return {
      id: d?.id ? String(d.id).slice(0, 64) : undefined,
      instance_id: (d?.instance_id ? String(d.instance_id).slice(0, 64) : null) as string | null,
      nome,
      categoria,
      idioma: (d?.idioma ?? "pt_BR").toString().slice(0, 10),
      header_tipo,
      header_conteudo: (d?.header_conteudo ? String(d.header_conteudo).slice(0, 1024) : null) as string | null,
      corpo,
      rodape: (d?.rodape ? String(d.rodape).slice(0, 512) : null) as string | null,
      botoes,
      variaveis,
      submitToMeta: d?.submitToMeta === true,
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");

    // Validar botones URL/PHONE antes de guardar o enviar a Meta
    for (const b of data.botoes as HsmButton[]) {
      if (b.type === "URL") {
        const u = String(b.valor || "").trim();
        if (!/^https?:\/\/.+/i.test(u)) {
          throw new Error("Botón URL inválido: debe iniciar con http:// o https://.");
        }
      } else if (b.type === "PHONE") {
        const digits = String(b.valor || "").replace(/\D/g, "");
        if (digits.length < 8 || digits.length > 15) {
          throw new Error("Botón de teléfono inválido: indica un número E.164 válido.");
        }
      }
    }

    let status: HsmStatus = data.submitToMeta ? "pendente" : "rascunho";
    let metaTemplateId: string | null = null;
    let metaUltimoErro: string | null = null;

    if (data.submitToMeta && data.instance_id) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,provider,provider_type,waba_id,instance_token")
        .eq("id", data.instance_id)
        .eq("company_id", companyId)
        .maybeSingle();

      if (inst) {
        const components: any[] = [];
        if (data.header_tipo === "TEXT" && data.header_conteudo) {
          components.push({ type: "HEADER", format: "TEXT", text: data.header_conteudo });
        } else if (data.header_tipo === "MEDIA" && data.header_conteudo) {
          components.push({ type: "HEADER", format: "IMAGE", example: { header_handle: [data.header_conteudo] } });
        }
        components.push({ type: "BODY", text: data.corpo });
        if (data.rodape) {
          components.push({ type: "FOOTER", text: data.rodape });
        }
        if (Array.isArray(data.botoes) && data.botoes.length > 0) {
          components.push({
            type: "BUTTONS",
            buttons: data.botoes.map((b: HsmButton) => {
              if (b.type === "URL") return { type: "URL", text: b.texto, url: String(b.valor || "").trim() };
              if (b.type === "PHONE") return { type: "PHONE_NUMBER", text: b.texto, phone_number: String(b.valor || "").trim() };
              return { type: "QUICK_REPLY", text: b.texto };
            }),
          });
        }

        if (String((inst as any).provider || "") === "oficial_meta") {
          if ((inst as any).waba_id && (inst as any).instance_token) {
            try {
              const { metaWaCreateTemplate } = await import("@/lib/meta-whatsapp.server");
              const metaJson = await metaWaCreateTemplate(
                String((inst as any).waba_id),
                String((inst as any).instance_token),
                {
                  name: data.nome,
                  category: data.categoria,
                  language: data.idioma,
                  components,
                },
              );
              if (metaJson?.id) {
                metaTemplateId = String(metaJson.id);
                if (String(metaJson.status || "").toUpperCase() === "APPROVED") status = "aprovado";
              }
            } catch (err: any) {
              metaUltimoErro = err?.message ?? "Erro na comunicação com a Meta Graph API";
            }
          } else {
            metaUltimoErro = "Credenciais WABA/Token ausentes para conexão oficial_meta.";
          }
        } else {
          const { dapiCreateTemplate } = await import("@/lib/dapi.server");
          const dapiRes = await dapiCreateTemplate((inst as any).instance_name, {
            name: data.nome,
            category: data.categoria,
            language: data.idioma,
            components,
          });

          if (dapiRes.success && dapiRes.id) {
            metaTemplateId = String(dapiRes.id);
            if (String(dapiRes.status || "").toUpperCase() === "APPROVED") status = "aprovado";
          } else if ((inst as any).waba_id && (inst as any).instance_token) {
            try {
              const metaRes = await fetch(
                `https://graph.facebook.com/v21.0/${encodeURIComponent((inst as any).waba_id)}/message_templates`,
                {
                  method: "POST",
                  signal: AbortSignal.timeout(15_000),
                  headers: {
                    Authorization: `Bearer ${(inst as any).instance_token}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    name: data.nome,
                    category: data.categoria,
                    language: data.idioma,
                    components,
                  }),
                },
              );
              const metaJson: any = await metaRes.json().catch(() => ({}));
              if (metaRes.ok && metaJson?.id) {
                metaTemplateId = String(metaJson.id);
                if (String(metaJson.status || "").toUpperCase() === "APPROVED") status = "aprovado";
              } else if (metaJson?.error?.message) {
                metaUltimoErro = String(metaJson.error.message);
              }
            } catch (err: any) {
              metaUltimoErro = err?.message ?? "Erro na comunicação com a Meta Graph API";
            }
          } else if (dapiRes.error) {
            metaUltimoErro = dapiRes.error;
          }
        }
      }
    }

    const payload: any = {
      company_id: companyId,
      instance_id: data.instance_id,
      nome: data.nome,
      categoria: data.categoria,
      idioma: data.idioma,
      header_tipo: data.header_tipo,
      header_conteudo: data.header_conteudo,
      corpo: data.corpo,
      rodape: data.rodape,
      botoes: data.botoes,
      variaveis: data.variaveis,
      status,
      ...(metaTemplateId ? { meta_template_id: metaTemplateId } : {}),
      meta_ultimo_erro: metaUltimoErro,
    };
    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("message_hsm_template")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!updated) throw new Error("Template não encontrado");
      return { ok: true, id: data.id, status, metaTemplateId };
    }
    const { data: ins, error } = await context.supabase
      .from("message_hsm_template")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: ins!.id, status, metaTemplateId };
  });

export const deleteHsmTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (!d?.id) throw new Error("id obrigatório");
    return { id: String(d.id).slice(0, 64) };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");
    const { data: tpl } = await context.supabase
      .from("message_hsm_template")
      .select("id, nome, instance_id")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();

    if (tpl?.instance_id && tpl?.nome) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("provider, waba_id, instance_token")
        .eq("id", tpl.instance_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (inst?.provider === "oficial_meta" && inst?.waba_id && inst?.instance_token) {
        try {
          const { metaWaDeleteTemplate } = await import("@/lib/meta-whatsapp.server");
          await metaWaDeleteTemplate(String(inst.waba_id), String(inst.instance_token), String(tpl.nome));
        } catch (e: any) {
          console.warn("[deleteHsmTemplate] metaWaDeleteTemplate warning:", e?.message);
        }
      }
    }

    const { error } = await context.supabase
      .from("message_hsm_template")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const syncHsmTemplatesFromMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceId?: string }) => ({ instanceId: d?.instanceId && d.instanceId !== "all" ? String(d.instanceId).slice(0, 64) : null }))
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let instancesToSync: any[] = [];
    if (data.instanceId) {
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,provider,provider_type,waba_id,instance_token")
        .eq("id", data.instanceId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!inst) return { ok: false, imported: 0, reason: "Conexão não encontrada." };
      instancesToSync = [inst];
    } else {
      const { data: allOfficial } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,provider,provider_type,waba_id,instance_token")
        .eq("company_id", companyId)
        .in("provider", ["dapi_official", "oficial_meta"]);
      instancesToSync = allOfficial ?? [];
      if (instancesToSync.length === 0) {
        return { ok: false, imported: 0, reason: "Nenhuma conexão API Oficial cadastrada." };
      }
    }

    const { dapiListTemplates } = await import("@/lib/dapi.server");
    const { metaWaListTemplates } = await import("@/lib/meta-whatsapp.server");
    let imported = 0;
    let totalFound = 0;

    for (const inst of instancesToSync) {
      const prov = String((inst as any).provider || (inst as any).provider_type || "");
      if (!["dapi_official", "oficial_meta"].includes(prov)) continue;

      let list: any[] = [];
      if (prov === "oficial_meta") {
        if ((inst as any).waba_id && (inst as any).instance_token) {
          try {
            list = await metaWaListTemplates(
              String((inst as any).waba_id),
              String((inst as any).instance_token),
              100,
            );
          } catch (e: any) {
            console.warn("[syncHsmTemplatesFromMeta] oficial_meta error:", e?.message);
          }
        }
      } else {
        list = await dapiListTemplates((inst as any).instance_name);
        if (list.length === 0 && (inst as any).waba_id && (inst as any).instance_token) {
          try {
            const metaRes = await fetch(
              `https://graph.facebook.com/v21.0/${encodeURIComponent((inst as any).waba_id)}/message_templates?limit=100`,
              { signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${(inst as any).instance_token}` } },
            );
            if (metaRes.ok) {
              const metaJson: any = await metaRes.json();
              list = Array.isArray(metaJson?.data) ? metaJson.data : [];
            }
          } catch (e: any) {
            console.warn("[syncHsmTemplatesFromMeta] Graph API fallback error:", e?.message);
          }
        }
      }

      totalFound += list.length;
      for (const t of list) {
        const nome = String(t.name || t.nome || "").toLowerCase();
        if (!SLUG_RE.test(nome)) continue;
        const components: any[] = t.components || [];
        const bodyComp = components.find((c: any) => (c.type || "").toUpperCase() === "BODY");
        const headerComp = components.find((c: any) => (c.type || "").toUpperCase() === "HEADER");
        const footerComp = components.find((c: any) => (c.type || "").toUpperCase() === "FOOTER");
        const buttonsComp = components.find((c: any) => (c.type || "").toUpperCase() === "BUTTONS");
        const statusRaw = String(t.status || "").toUpperCase();
        const status: HsmStatus = statusRaw === "APPROVED" ? "aprovado"
          : statusRaw === "REJECTED" ? "reprovado"
          : statusRaw === "PENDING" ? "pendente" : "rascunho";
        const payload: any = {
          company_id: companyId,
          instance_id: (inst as any).id,
          nome,
          categoria: String(t.category || "MARKETING").toUpperCase(),
          idioma: t.language || "pt_BR",
          header_tipo: headerComp ? (headerComp.format === "TEXT" ? "TEXT" : "MEDIA") : "NONE",
          header_conteudo: headerComp?.text ?? null,
          corpo: bodyComp?.text ?? "",
          rodape: footerComp?.text ?? null,
          botoes: (buttonsComp?.buttons ?? []).map((b: any) => ({
            type: (b.type || "QUICK_REPLY").toUpperCase(),
            texto: b.text ?? "",
            valor: b.url || b.phone_number || undefined,
          })),
          variaveis: {},
          status,
          meta_template_id: t.id ?? null,
          ...(status === "aprovado" ? { meta_ultimo_erro: null } : {}),
        };
        const { data: existing } = await (supabaseAdmin as any)
          .from("message_hsm_template")
          .select("id")
          .eq("company_id", companyId)
          .eq("instance_id", (inst as any).id)
          .eq("nome", nome)
          .maybeSingle();
        const op = existing?.id
          ? (supabaseAdmin as any)
              .from("message_hsm_template")
              .update(payload)
              .eq("id", existing.id)
              .eq("company_id", companyId)
          : (supabaseAdmin as any).from("message_hsm_template").insert(payload);
        const { error } = await op;
        if (!error) imported++;
      }
    }
    return { ok: true, imported, total: totalFound };
  });


export const listApprovedHsmForInstance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceId: string }) => ({ instanceId: String(d?.instanceId ?? "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    if (!data.instanceId) return [];
    const companyId = await cid(context.supabase, context.userId);
    const { data: rows } = await context.supabase
      .from("message_hsm_template")
      .select("id,nome,corpo,categoria,idioma,status")
      .eq("company_id", companyId)
      .eq("instance_id", data.instanceId)
      .eq("status", "aprovado")
      .order("nome").limit(500);
    return rows ?? [];
  });
