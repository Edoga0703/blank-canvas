import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function cid(supabase: any, userId: string) {
  return resolveCompanyIdCached(supabase, userId);
}

export type HsmStatus = "rascunho" | "pendente" | "aprovado" | "reprovado";
export type HsmCategoria = "MARKETING" | "UTILITY" | "AUTHENTICATION";
export type HsmHeader = "NONE" | "TEXT" | "MEDIA";
export type HsmButton = { type: "QUICK_REPLY" | "URL" | "PHONE"; texto: string; valor?: string; example?: string[] };

export type HsmTemplate = {
  id: string;
  company_id: string;
  instance_id: string | null;
  nome: string;
  categoria: HsmCategoria;
  idioma: string;
  header_tipo: HsmHeader;
  header_format?: "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT" | null;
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

const SLUG_RE = /^[a-z0-9_]{3,512}$/;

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
    if (!SLUG_RE.test(nome)) throw new Error("Nombre inválido: usa de 3 a 512 caracteres (solo minúsculas, números y _).");
    const corpo = (d?.corpo ?? "").toString().trim();
    if (!corpo) throw new Error("El cuerpo del mensaje es obligatorio.");
    if (corpo.length > 1024) throw new Error("El cuerpo admite un máximo de 1024 caracteres.");
    const categoria = (d?.categoria ?? "MARKETING").toString();
    if (!["MARKETING", "UTILITY", "AUTHENTICATION"].includes(categoria)) throw new Error("Categoría inválida.");
    const header_tipo = (d?.header_tipo ?? "NONE").toString();
    if (!["NONE", "TEXT", "MEDIA"].includes(header_tipo)) throw new Error("Tipo de encabezado inválido.");
    const rawFormat = String(d?.header_format ?? "").toUpperCase();
    const header_format =
      header_tipo === "MEDIA"
        ? (["IMAGE", "VIDEO", "DOCUMENT"].includes(rawFormat) ? rawFormat : "IMAGE")
        : header_tipo === "TEXT"
          ? "TEXT"
          : null;
    const botoes = Array.isArray(d?.botoes)
      ? d.botoes.slice(0, 3).flatMap((b: any) => {
          if (!b || typeof b !== "object" || Array.isArray(b)) return [];
          const rawType = String(b.type || "QUICK_REPLY").toUpperCase();
          const type = rawType === "PHONE_NUMBER" ? "PHONE" : (["URL", "PHONE", "QUICK_REPLY"].includes(rawType) ? rawType : "QUICK_REPLY");
          return [{
            type,
            texto: String(b.texto || "").trim().slice(0, 64),
            valor: String(b.valor || "").trim().slice(0, 2048),
            ...(Array.isArray(b.example) && b.example.length ? { example: b.example.map((x: any) => String(x).slice(0, 256)) } : {}),
          }];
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
      idioma: (d?.idioma ?? "es").toString().slice(0, 10),
      header_tipo,
      header_format,
      header_conteudo: (d?.header_conteudo ? String(d.header_conteudo).slice(0, 1024) : null) as string | null,
      corpo,
      rodape: (d?.rodape ? String(d.rodape).slice(0, 60) : null) as string | null,
      botoes,
      variaveis,
      submitToMeta: d?.submitToMeta === true,
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("@/lib/permissions.server"),
      import("@/lib/billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);

    if (data.rodape && /\{\{\s*\d+\s*\}\}/.test(data.rodape)) {
      throw new Error("Meta no permite variables ({{1}}) en el pie de página (footer).");
    }
    if (data.submitToMeta) {
      const edgeVarRe = /^\s*\{\{\s*\d+\s*\}\}|\{\{\s*\d+\s*\}\}\s*$/;
      if (edgeVarRe.test(data.corpo)) {
        throw new Error(
          "Meta no permite que el cuerpo empiece ni termine directamente con una variable ({{1}}). Agrega al menos una palabra o signo antes y después.",
        );
      }
      if (data.header_tipo === "TEXT" && data.header_conteudo && edgeVarRe.test(data.header_conteudo)) {
        throw new Error(
          "Meta no permite que el encabezado de texto empiece ni termine directamente con una variable ({{1}}). Agrega texto antes y después (ej.: 'Aviso para {{1}} hoy').",
        );
      }
    }

    // Validar botones URL/PHONE/QUICK_REPLY según reglas de Meta
    let phoneBtnCount = 0;
    let urlBtnCount = 0;
    for (const b of data.botoes as HsmButton[]) {
      if (!b.texto) {
        throw new Error("Cada botón debe tener un texto visible.");
      }
      if (b.type === "URL") {
        urlBtnCount++;
        const u = String(b.valor || "").trim();
        if (!/^https?:\/\/.+/i.test(u)) {
          throw new Error("Botón URL inválido: debe iniciar con http:// o https://.");
        }
      } else if (b.type === "PHONE") {
        phoneBtnCount++;
        const digits = String(b.valor || "").replace(/\D/g, "");
        if (digits.length < 8 || digits.length > 15) {
          throw new Error("Botón de teléfono inválido: indica un número E.164 válido.");
        }
      }
    }
    if (phoneBtnCount > 1) throw new Error("Meta permite como máximo 1 botón de llamada telefónica.");
    if (urlBtnCount > 2) throw new Error("Meta permite como máximo 2 botones de URL.");

    // Cargar registro previo si estamos editando (para preservar meta_template_id y status real)
    let existingRow: { id: string; meta_template_id: string | null; status: string } | null = null;
    if (data.id) {
      const { data: prev } = await (supabaseAdmin as any)
        .from("message_hsm_template")
        .select("id, meta_template_id, status")
        .eq("id", data.id)
        .eq("company_id", companyId)
        .maybeSingle();
      existingRow = prev ?? null;
    }

    let status: HsmStatus = data.submitToMeta ? "pendente" : "rascunho";
    let metaTemplateId: string | null = existingRow?.meta_template_id ?? null;
    let metaUltimoErro: string | null = null;

    if (data.submitToMeta && data.instance_id) {
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
        .eq("id", data.instance_id)
        .eq("company_id", companyId)
        .maybeSingle();

      if (inst) {
        // Meta rechaza URLs crudas como header_handle en creación de plantillas MEDIA
        if (data.header_tipo === "MEDIA") {
          const handleVal = String(data.header_conteudo || "").trim();
          if (!handleVal || /^https?:\/\//i.test(handleVal)) {
            throw new Error(
              "Las plantillas con encabezado multimedia (Imagen/Video/Documento) deben crearse en Meta WhatsApp Manager y luego importarse aquí con el botón 'Sincronizar'.",
            );
          }
        }

        const { extractTemplateVariableIndices } = await import("./campaign-hsm");
        const components: any[] = [];
        if (data.header_tipo === "TEXT" && data.header_conteudo) {
          const headerComp: any = { type: "HEADER", format: "TEXT", text: data.header_conteudo };
          if (/\{\{\s*1\s*\}\}/.test(data.header_conteudo)) {
            const sampleHeader = String(data.variaveis["header_1"] || data.variaveis["1"] || "Cliente").trim() || "Cliente";
            headerComp.example = { header_text: [sampleHeader] };
          }
          components.push(headerComp);
        } else if (data.header_tipo === "MEDIA" && data.header_conteudo) {
          components.push({
            type: "HEADER",
            format: data.header_format || "IMAGE",
            example: { header_handle: [data.header_conteudo] },
          });
        }

        const bodyComp: any = { type: "BODY", text: data.corpo };
        const bodyIndices = extractTemplateVariableIndices(data.corpo);
        if (bodyIndices.length > 0) {
          const maxIdx = Math.max(...bodyIndices);
          const examples: string[] = [];
          for (let i = 1; i <= maxIdx; i++) {
            const sample = String(data.variaveis[String(i)] || (i === 1 ? "Juan" : `Ejemplo ${i}`)).trim();
            examples.push(sample || `Ejemplo ${i}`);
          }
          bodyComp.example = { body_text: [examples] };
        }
        components.push(bodyComp);

        if (data.rodape) {
          components.push({ type: "FOOTER", text: data.rodape });
        }
        if (Array.isArray(data.botoes) && data.botoes.length > 0) {
          components.push({
            type: "BUTTONS",
            buttons: data.botoes.map((b: HsmButton, idx: number) => {
              if (b.type === "URL") {
                const url = String(b.valor || "").trim();
                const btnObj: any = { type: "URL", text: b.texto, url };
                if (/\{\{\s*1\s*\}\}/.test(url)) {
                  const ex = String(data.variaveis[`button_${idx}`] || b.example?.[0] || "12345").trim();
                  btnObj.example = [url.replace(/\{\{\s*1\s*\}\}/g, ex)];
                }
                return btnObj;
              }
              if (b.type === "PHONE") return { type: "PHONE_NUMBER", text: b.texto, phone_number: String(b.valor || "").trim() };
              return { type: "QUICK_REPLY", text: b.texto };
            }),
          });
        }

        const { isDirectMetaWaToken, metaWaCreateTemplate, metaWaEditTemplate } = await import("@/lib/meta-whatsapp.server");
        const hasDirectMeta =
          Boolean((inst as any).waba_id) &&
          Boolean((inst as any).instance_token) &&
          (String((inst as any).provider || "") === "oficial_meta" || isDirectMetaWaToken((inst as any).instance_token));

        if (hasDirectMeta) {
          try {
            if (existingRow?.meta_template_id) {
              await metaWaEditTemplate(
                String(existingRow.meta_template_id),
                String((inst as any).instance_token),
                { category: data.categoria, components },
              );
              status = "pendente";
            } else {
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
            }
          } catch (err: any) {
            metaUltimoErro = err?.message ?? "Error de comunicación con Meta Graph API.";
          }
        } else if (String((inst as any).provider || "") === "oficial_meta") {
          metaUltimoErro = "Faltan credenciales WABA/Token para esta conexión oficial de Meta.";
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
          } else if (dapiRes.error) {
            metaUltimoErro = dapiRes.error;
          }
        }

        // Nunca fingir éxito ("pendente") si Meta rechazó el envío
        if (metaUltimoErro) {
          status = "reprovado";
        }
      } else {
        metaUltimoErro = "Conexión oficial de Meta no encontrada.";
        status = "reprovado";
      }
    }

    const payload: any = {
      company_id: companyId,
      instance_id: data.instance_id,
      nome: data.nome,
      categoria: data.categoria,
      idioma: data.idioma,
      header_tipo: data.header_tipo,
      header_format: data.header_format,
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
      const { data: updated, error } = await (supabaseAdmin as any)
        .from("message_hsm_template")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!updated) throw new Error("Plantilla no encontrada.");
      return { ok: !metaUltimoErro, id: data.id, status, metaTemplateId, metaError: metaUltimoErro };
    }
    const { data: ins, error } = await (supabaseAdmin as any)
      .from("message_hsm_template")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: !metaUltimoErro, id: ins!.id, status, metaTemplateId, metaError: metaUltimoErro };
  });

export const deleteHsmTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (!d?.id) throw new Error("ID obligatorio.");
    return { id: String(d.id).slice(0, 64) };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("@/lib/permissions.server"),
      import("@/lib/billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);

    const { data: tpl } = await (supabaseAdmin as any)
      .from("message_hsm_template")
      .select("id, nome, instance_id, meta_template_id")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();

    if (tpl?.instance_id && tpl?.nome) {
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("provider, waba_id, instance_token")
        .eq("id", tpl.instance_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (inst?.waba_id && inst?.instance_token) {
        try {
          const { metaWaDeleteTemplate } = await import("@/lib/meta-whatsapp.server");
          await metaWaDeleteTemplate(
            String(inst.waba_id),
            String(inst.instance_token),
            String(tpl.nome),
            tpl.meta_template_id ?? null,
          );
        } catch (e: any) {
          console.warn("[deleteHsmTemplate] metaWaDeleteTemplate warning:", e?.message);
        }
      }
    }

    const { error } = await (supabaseAdmin as any)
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
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }] = await Promise.all([
      import("@/lib/permissions.server"),
      import("@/lib/billing/access.server"),
      import("@/integrations/supabase/client.server"),
    ]);
    await assertPermission(context.supabase, companyId, context.userId, "campanhas.manage");
    await assertCompanyCanWrite(companyId);

    let instancesToSync: any[] = [];
    if (data.instanceId) {
      const { data: inst } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
        .eq("id", data.instanceId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!inst) return { ok: false, imported: 0, reason: "Conexión no encontrada." };
      instancesToSync = [inst];
    } else {
      const { data: allOfficial } = await (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id,instance_name,display_name,provider,provider_type,waba_id,instance_token")
        .eq("company_id", companyId)
        .in("provider", ["dapi_official", "oficial_meta"]);
      instancesToSync = allOfficial ?? [];
      if (instancesToSync.length === 0) {
        return { ok: false, imported: 0, reason: "No hay ninguna conexión oficial de Meta configurada." };
      }
    }

    const { dapiListTemplates } = await import("@/lib/dapi.server");
    const { isDirectMetaWaToken, metaWaListTemplates } = await import("@/lib/meta-whatsapp.server");
    const { upsertMetaTemplatesForInstance } = await import("@/lib/hsm-sync.server");
    let imported = 0;
    let totalFound = 0;
    const errors: string[] = [];

    for (const inst of instancesToSync) {
      const prov = String((inst as any).provider || (inst as any).provider_type || "");
      if (!["dapi_official", "oficial_meta"].includes(prov)) continue;

      const instLabel = String((inst as any).display_name || (inst as any).instance_name || (inst as any).id);
      const hasDirectMeta =
        Boolean((inst as any).waba_id) &&
        Boolean((inst as any).instance_token) &&
        (prov === "oficial_meta" || isDirectMetaWaToken((inst as any).instance_token));

      let list: any[] = [];
      if (hasDirectMeta) {
        try {
          list = await metaWaListTemplates(
            String((inst as any).waba_id),
            String((inst as any).instance_token),
            100,
          );
        } catch (e: any) {
          const msg = e?.message || "Error al consultar Meta Graph API";
          console.warn("[syncHsmTemplatesFromMeta] Meta Graph error:", msg);
          errors.push(`${instLabel}: ${msg}`);
          continue;
        }
      } else if (prov === "dapi_official") {
        list = await dapiListTemplates((inst as any).instance_name);
      } else {
        errors.push(`${instLabel}: Faltan credenciales WABA/Token de Meta.`);
        continue;
      }

      totalFound += list.length;
      const res = await upsertMetaTemplatesForInstance(supabaseAdmin, {
        companyId,
        instanceId: (inst as any).id,
        metaTemplates: list,
      });
      imported += res.imported;
    }
    return { ok: true, imported, total: totalFound, errors };
  });

export const sendHsmTemplateToChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    instanceId: string;
    templateId: string;
    numero: string;
    contatoNome?: string | null;
    hsmVariables?: Record<string, string> | null;
    mediaUrl?: string | null;
    mediaType?: string | null;
  }) => {
    const instanceId = String(d?.instanceId ?? "").trim().slice(0, 64);
    const templateId = String(d?.templateId ?? "").trim().slice(0, 64);
    const numero = String(d?.numero ?? "").replace(/\D/g, "").slice(0, 20);
    if (!instanceId) throw new Error("Conexión oficial obligatoria.");
    if (!templateId) throw new Error("Plantilla HSM obligatoria.");
    if (numero.length < 8) throw new Error("Número de teléfono inválido.");
    const hsmVariables: Record<string, string> = {};
    if (d?.hsmVariables && typeof d.hsmVariables === "object" && !Array.isArray(d.hsmVariables)) {
      for (const [k, v] of Object.entries(d.hsmVariables).slice(0, 30)) {
        hsmVariables[String(k).slice(0, 40)] = String(v ?? "").slice(0, 512);
      }
    }
    return {
      instanceId,
      templateId,
      numero,
      contatoNome: d?.contatoNome ? String(d.contatoNome).slice(0, 120) : null,
      hsmVariables,
      mediaUrl: d?.mediaUrl ? String(d.mediaUrl).trim().slice(0, 2048) : null,
      mediaType: d?.mediaType ? String(d.mediaType).trim().slice(0, 32) : null,
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await cid(context.supabase, context.userId);
    const [{ assertPermission }, { assertCompanyCanWrite }, { supabaseAdmin }, { waSendTemplate, normalizeBrNumber }, { buildCampaignHsmComponents, renderCampaignHsmPreview }, { extractWhatsappMessageId }] =
      await Promise.all([
        import("@/lib/permissions.server"),
        import("@/lib/billing/access.server"),
        import("@/integrations/supabase/client.server"),
        import("@/lib/wa-dispatch.server"),
        import("@/lib/campaign-hsm"),
        import("@/lib/whatsapp-helpers"),
      ]);
    await assertPermission(context.supabase, companyId, context.userId, "conversas.view");
    await assertCompanyCanWrite(companyId);

    const [{ data: inst }, { data: tpl }] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, company_id, user_id, instance_name, display_name, instance_token, provider, provider_type, status, paused, phone_number_id, waba_id, external_connection_id")
        .eq("id", data.instanceId)
        .eq("company_id", companyId)
        .maybeSingle(),
      (supabaseAdmin as any)
        .from("message_hsm_template")
        .select("id, nome, idioma, corpo, rodape, instance_id, header_tipo, header_format, header_conteudo, variaveis, botoes, status")
        .eq("id", data.templateId)
        .eq("company_id", companyId)
        .maybeSingle(),
    ]);

    if (!inst) throw new Error("Conexión oficial no encontrada.");
    const prov = String(inst.provider || inst.provider_type || "");
    if (!["oficial_meta", "dapi_official"].includes(prov)) {
      throw new Error("Solo las conexiones oficiales de Meta (WhatsApp Cloud API) pueden enviar plantillas HSM.");
    }
    if (inst.paused || !["connected", "open"].includes(String(inst.status || ""))) {
      throw new Error("La conexión oficial no está conectada o se encuentra pausada.");
    }
    if (!tpl) throw new Error("Plantilla HSM no encontrada.");
    if (tpl.status !== "aprovado") {
      throw new Error("Solo se pueden enviar plantillas HSM aprobadas por Meta.");
    }
    if (tpl.instance_id && tpl.instance_id !== inst.id) {
      throw new Error("Esta plantilla pertenece a otra conexión oficial.");
    }

    const numero = normalizeBrNumber(data.numero);
    const components = buildCampaignHsmComponents({
      template: tpl,
      hsmVariables: data.hsmVariables,
      contactName: data.contatoNome,
      contactPhone: numero,
      mediaUrl: data.mediaUrl,
      mediaType: data.mediaType,
    });
    const renderedText = renderCampaignHsmPreview({
      template: tpl,
      hsmVariables: data.hsmVariables,
      contactName: data.contatoNome,
      contactPhone: numero,
    });

    const waInst: any = {
      id: inst.id,
      company_id: companyId,
      instance_name: inst.instance_name,
      instance_token: inst.instance_token ?? null,
      provider: prov,
      status: inst.status,
      paused: Boolean(inst.paused),
      phone_number_id: inst.phone_number_id ?? null,
      waba_id: inst.waba_id ?? null,
      external_connection_id: inst.external_connection_id ?? null,
    };

    const sendResp = await waSendTemplate(waInst, numero, {
      name: tpl.nome,
      language: tpl.idioma || "es",
      components,
    });

    const waId = extractWhatsappMessageId(sendResp);
    const sentAtIso = new Date().toISOString();
    const headerTitle =
      String(tpl.header_tipo || "").toUpperCase() === "TEXT" && tpl.header_conteudo
        ? String(tpl.header_conteudo).replace(
            /\{\{\s*1\s*\}\}/g,
            String(data.hsmVariables?.header_1 || data.contatoNome || "Cliente"),
          )
        : null;

    const rawPayload = {
      type: "template",
      template_id: tpl.id,
      template_name: tpl.nome,
      title: headerTitle,
      footer: tpl.rodape || null,
      buttons: (Array.isArray(tpl.botoes) ? tpl.botoes : []).map((b: any, idx: number) => ({
        id: String(idx),
        text: b?.texto || "Botón",
        type: String(b?.type || "quick_reply").toLowerCase(),
        url: String(b?.type || "").toUpperCase() === "URL" ? b?.valor : undefined,
        phone: String(b?.type || "").toUpperCase() === "PHONE" ? b?.valor : undefined,
      })),
    };

    const { error: insErr } = await (supabaseAdmin as any).from("mensagens").insert({
      company_id: companyId,
      user_id: context.userId,
      instance_id: inst.id,
      provider: prov,
      whatsapp_message_id: waId || null,
      status_envio: waId ? "enviado" : "pendente",
      numero,
      contato_nome: data.contatoNome,
      direcao: "saida",
      autor: "humano",
      texto: renderedText,
      midia_tipo: data.mediaUrl ? (data.mediaType || (tpl.header_format || "image").toLowerCase()) : null,
      midia_url: data.mediaUrl || null,
      raw_payload: rawPayload,
    });
    if (insErr && insErr.code !== "23505") {
      console.warn("[sendHsmTemplateToChat] mensagens insert warning:", insErr.message);
    }

    await (supabaseAdmin as any)
      .from("crm_cards")
      .update({
        ultima_mensagem: renderedText.slice(0, 240),
        ultima_direcao: "saida",
        ultima_em: sentAtIso,
        updated_at: sentAtIso,
      })
      .eq("company_id", companyId)
      .eq("numero", numero);

    return { ok: true, whatsappMessageId: waId || null, texto: renderedText };
  });


export const listApprovedHsmForInstance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceId: string }) => ({ instanceId: String(d?.instanceId ?? "").slice(0, 64) }))
  .handler(async ({ context, data }) => {
    if (!data.instanceId) return [];
    const companyId = await cid(context.supabase, context.userId);
    const { data: rows } = await context.supabase
      .from("message_hsm_template")
      .select("id,nome,corpo,categoria,idioma,status,header_tipo,header_format,header_conteudo,variaveis,botoes,instance_id")
      .eq("company_id", companyId)
      .or(`instance_id.eq.${data.instanceId},instance_id.is.null`)
      .eq("status", "aprovado")
      .order("nome").limit(500);
    return rows ?? [];
  });
