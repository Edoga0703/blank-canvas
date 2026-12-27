import {
  isDirectMetaWaToken,
  metaWaGetTemplateById,
  metaWaListTemplatesByName,
} from "@/lib/meta-whatsapp.server";

export type MappedHsmStatus = "rascunho" | "pendente" | "aprovado" | "reprovado";
export type MappedHsmHeader = "NONE" | "TEXT" | "MEDIA";

const SLUG_RE = /^[a-z0-9_]{3,512}$/;

export function mapMetaTemplateStatus(rawStatus: unknown): MappedHsmStatus {
  const s = String(rawStatus || "").trim().toUpperCase();
  if (s === "APPROVED") return "aprovado";
  if (s === "REJECTED" || s === "DISABLED" || s === "PAUSED" || s === "FLAGGED") return "reprovado";
  if (s === "PENDING" || s === "IN_APPEAL" || s === "PENDING_DELETION") return "pendente";
  return "rascunho";
}

export function mapMetaTemplateToRow(
  t: any,
  companyId: string,
  instanceId: string,
  existingVars?: Record<string, string> | null,
): Record<string, any> | null {
  const nome = String(t?.name || t?.nome || "").trim().toLowerCase();
  if (!SLUG_RE.test(nome)) return null;

  const idioma = String(t?.language || "es").trim().slice(0, 10) || "es";
  const components: any[] = Array.isArray(t?.components) ? t.components : [];
  const bodyComp = components.find((c: any) => String(c?.type || "").toUpperCase() === "BODY");
  const headerComp = components.find((c: any) => String(c?.type || "").toUpperCase() === "HEADER");
  const footerComp = components.find((c: any) => String(c?.type || "").toUpperCase() === "FOOTER");
  const buttonsComp = components.find((c: any) => String(c?.type || "").toUpperCase() === "BUTTONS");

  const status = mapMetaTemplateStatus(t?.status);
  const rawHeaderFmt = String(headerComp?.format || "").toUpperCase();
  const headerTipo: MappedHsmHeader = !headerComp ? "NONE" : rawHeaderFmt === "TEXT" ? "TEXT" : "MEDIA";
  const headerFormat = !headerComp
    ? null
    : ["TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(rawHeaderFmt)
      ? rawHeaderFmt
      : "IMAGE";

  const syncedVars: Record<string, string> = {};
  const bodyExamples = bodyComp?.example?.body_text?.[0];
  if (Array.isArray(bodyExamples)) {
    bodyExamples.forEach((ex: any, i: number) => {
      if (ex !== undefined && ex !== null && String(ex).trim()) {
        syncedVars[String(i + 1)] = String(ex).trim().slice(0, 512);
      }
    });
  }
  const headerExample = headerComp?.example?.header_text?.[0];
  if (headerExample && String(headerExample).trim()) {
    syncedVars.header_1 = String(headerExample).trim().slice(0, 512);
  }
  const mergedVars = {
    ...syncedVars,
    ...(existingVars && typeof existingVars === "object" ? existingVars : {}),
  };

  const rejectedReason =
    t?.rejected_reason && String(t.rejected_reason).toUpperCase() !== "NONE"
      ? String(t.rejected_reason).slice(0, 500)
      : null;

  const rawCat = String(t?.category || "MARKETING").trim().toUpperCase();
  const categoria = ["MARKETING", "UTILITY", "AUTHENTICATION"].includes(rawCat) ? rawCat : "MARKETING";

  return {
    company_id: companyId,
    instance_id: instanceId,
    nome,
    categoria,
    idioma,
    header_tipo: headerTipo,
    header_format: headerFormat,
    header_conteudo: headerComp?.text ?? null,
    corpo: bodyComp?.text ?? "",
    rodape: footerComp?.text ?? null,
    botoes: (Array.isArray(buttonsComp?.buttons) ? buttonsComp.buttons : []).map((b: any) => {
      const rawType = String(b?.type || "QUICK_REPLY").toUpperCase();
      return {
        type: rawType === "PHONE_NUMBER" ? "PHONE" : rawType,
        texto: b?.text ?? "",
        valor: b?.url || b?.phone_number || undefined,
        ...(Array.isArray(b?.example) && b.example.length ? { example: b.example } : {}),
      };
    }),
    variaveis: mergedVars,
    status,
    meta_template_id: t?.id ? String(t.id) : null,
    ...(status === "aprovado"
      ? { meta_ultimo_erro: null }
      : rejectedReason
        ? { meta_ultimo_erro: rejectedReason }
        : {}),
  };
}

export async function upsertMetaTemplatesForInstance(
  supabaseAdmin: any,
  params: { companyId: string; instanceId: string; metaTemplates: any[] },
): Promise<{ imported: number }> {
  const { companyId, instanceId, metaTemplates } = params;
  if (!Array.isArray(metaTemplates) || metaTemplates.length === 0) {
    return { imported: 0 };
  }

  const { data: existingRows } = await supabaseAdmin
    .from("message_hsm_template")
    .select("id, nome, idioma, meta_template_id, variaveis")
    .eq("company_id", companyId)
    .eq("instance_id", instanceId);

  const byKey = new Map<string, { id: string; variaveis: Record<string, string> }>();
  const byMetaId = new Map<string, { id: string; variaveis: Record<string, string> }>();
  for (const row of (existingRows ?? []) as any[]) {
    const entry = {
      id: row.id,
      variaveis: row.variaveis && typeof row.variaveis === "object" ? row.variaveis : {},
    };
    byKey.set(`${String(row.nome || "").toLowerCase()}::${String(row.idioma || "")}`, entry);
    if (row.meta_template_id) byMetaId.set(String(row.meta_template_id), entry);
  }

  let imported = 0;
  for (const rawTpl of metaTemplates) {
    const nome = String(rawTpl?.name || rawTpl?.nome || "").trim().toLowerCase();
    const idioma = String(rawTpl?.language || "es").trim().slice(0, 10) || "es";
    const metaId = rawTpl?.id ? String(rawTpl.id) : null;
    const existing = (metaId ? byMetaId.get(metaId) : undefined) ?? byKey.get(`${nome}::${idioma}`);

    const payload = mapMetaTemplateToRow(rawTpl, companyId, instanceId, existing?.variaveis);
    if (!payload) continue;

    const op = existing?.id
      ? supabaseAdmin
          .from("message_hsm_template")
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq("id", existing.id)
          .eq("company_id", companyId)
      : supabaseAdmin.from("message_hsm_template").insert(payload);

    const { error } = await op;
    if (!error) imported++;
  }

  return { imported };
}

/**
 * Procesa webhooks de Meta para plantillas HSM (`message_template_status_update` y `template_category_update`)
 * tanto en conexiones `oficial_meta` como `dapi_official` con el mismo `waba_id`.
 * Si la plantilla se creó directamente en el panel de Facebook/Meta y aún no existe localmente,
 * la consulta a Meta Graph API y la inserta automáticamente.
 */
export async function syncSingleMetaTemplateFromWebhook(
  supabaseAdmin: any,
  params: {
    wabaId: string;
    metaTemplateId?: string | null;
    templateName?: string | null;
    language?: string | null;
    event?: string | null;
    reason?: string | null;
    newCategory?: string | null;
  },
): Promise<{ matchedInstances: number; upserted: number; updated: number; deleted: number }> {
  const wabaId = String(params.wabaId || "").trim();
  const metaTplId = params.metaTemplateId ? String(params.metaTemplateId).trim() : null;
  const tplName = params.templateName ? String(params.templateName).trim().toLowerCase() : null;
  const language = params.language ? String(params.language).trim() : null;
  const event = String(params.event || "").trim().toUpperCase();
  const reason = params.reason && String(params.reason).toUpperCase() !== "NONE" ? String(params.reason).slice(0, 500) : null;
  const newCategory = params.newCategory ? String(params.newCategory).trim().toUpperCase() : null;

  if (!wabaId || (!metaTplId && !tplName)) {
    return { matchedInstances: 0, upserted: 0, updated: 0, deleted: 0 };
  }

  const { data: insts } = await supabaseAdmin
    .from("whatsapp_instances")
    .select("id, company_id, provider, waba_id, instance_token")
    .in("provider", ["oficial_meta", "dapi_official"])
    .eq("waba_id", wabaId);

  const matched = (insts ?? []) as any[];
  if (matched.length === 0) {
    return { matchedInstances: 0, upserted: 0, updated: 0, deleted: 0 };
  }

  let upserted = 0;
  let updated = 0;
  let deleted = 0;

  for (const inst of matched) {
    // 1) Eliminación desde Meta WhatsApp Manager
    if (event === "DELETED") {
      let delQ = supabaseAdmin
        .from("message_hsm_template")
        .delete()
        .eq("company_id", inst.company_id)
        .eq("instance_id", inst.id);
      if (metaTplId) {
        delQ = delQ.eq("meta_template_id", metaTplId);
      } else {
        delQ = delQ.eq("nome", tplName);
        if (language) delQ = delQ.eq("idioma", language);
      }
      const { error } = await delQ;
      if (!error) deleted++;
      continue;
    }

    // 2) Cambio de categoría (template_category_update)
    if (newCategory && ["MARKETING", "UTILITY", "AUTHENTICATION"].includes(newCategory) && !event) {
      let catQ = supabaseAdmin
        .from("message_hsm_template")
        .update({ categoria: newCategory, updated_at: new Date().toISOString() })
        .eq("company_id", inst.company_id)
        .eq("instance_id", inst.id);
      if (metaTplId) {
        catQ = catQ.eq("meta_template_id", metaTplId);
      } else {
        catQ = catQ.eq("nome", tplName);
        if (language) catQ = catQ.eq("idioma", language);
      }
      const { data: catRows } = await catQ.select("id");
      if (Array.isArray(catRows) && catRows.length > 0) {
        updated += catRows.length;
        continue;
      }
      // Si no existía localmente, cae al paso 3 para auto-importarla completa
    }

    // 3) Intentar fetch directo desde Meta Graph API para auto-importar (incluso si se creó en Facebook!)
    let fetchedTemplates: any[] = [];
    if (isDirectMetaWaToken(inst.instance_token)) {
      try {
        if (metaTplId) {
          const single = await metaWaGetTemplateById(metaTplId, String(inst.instance_token));
          if (single?.name) fetchedTemplates = [single];
        }
        if (fetchedTemplates.length === 0 && tplName) {
          const byName = await metaWaListTemplatesByName(wabaId, String(inst.instance_token), tplName);
          fetchedTemplates = language
            ? byName.filter((x: any) => String(x?.language || "") === language)
            : byName;
          if (fetchedTemplates.length === 0 && byName.length > 0) fetchedTemplates = byName;
        }
      } catch (e: any) {
        console.warn("[hsm-sync] Webhook Graph fetch fallback:", e?.message || e);
      }
    }

    if (fetchedTemplates.length > 0) {
      // Asegurar que refleje el evento/motivo/categoría recién llegado aunque Graph tarde 1s en propagar
      const patched = fetchedTemplates.map((ft) => ({
        ...ft,
        ...(event ? { status: event } : {}),
        ...(reason ? { rejected_reason: reason } : {}),
        ...(newCategory ? { category: newCategory } : {}),
      }));
      const res = await upsertMetaTemplatesForInstance(supabaseAdmin, {
        companyId: inst.company_id,
        instanceId: inst.id,
        metaTemplates: patched,
      });
      upserted += res.imported;
      continue;
    }

    // 4) Fallback si Graph API no estuvo accesible: actualizar estado/error en filas existentes
    if (event) {
      const status = mapMetaTemplateStatus(event);
      let updQ = supabaseAdmin
        .from("message_hsm_template")
        .update({
          status,
          ...(metaTplId ? { meta_template_id: metaTplId } : {}),
          ...(status === "aprovado" ? { meta_ultimo_erro: null } : reason ? { meta_ultimo_erro: reason } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("company_id", inst.company_id)
        .eq("instance_id", inst.id);
      if (metaTplId) {
        updQ = updQ.eq("meta_template_id", metaTplId);
      } else {
        updQ = updQ.eq("nome", tplName);
        if (language) updQ = updQ.eq("idioma", language);
      }
      const { data: updRows } = await updQ.select("id");
      if (Array.isArray(updRows) && updRows.length > 0) {
        updated += updRows.length;
      } else if (metaTplId && tplName) {
        // Segundo intento por (nome, idioma) si existía localmente sin meta_template_id
        let fallbackQ = supabaseAdmin
          .from("message_hsm_template")
          .update({
            status,
            meta_template_id: metaTplId,
            ...(status === "aprovado" ? { meta_ultimo_erro: null } : reason ? { meta_ultimo_erro: reason } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("company_id", inst.company_id)
          .eq("instance_id", inst.id)
          .eq("nome", tplName);
        if (language) fallbackQ = fallbackQ.eq("idioma", language);
        const { data: fbRows } = await fallbackQ.select("id");
        if (Array.isArray(fbRows)) updated += fbRows.length;
      }
    }
  }

  return { matchedInstances: matched.length, upserted, updated, deleted };
}
