type Admin = any;

/** Normaliza e grava um lead de formulário Meta; usado pelo webhook e pelo job de reconciliação. */
export async function processMetaLeadRecord(admin: Admin, input: { companyId: string; leadId: string; formId?: string; leadData: any }) {
  const fieldData = input.leadData?.field_data || [];
  let nome = "";
  let numero = "";
  let email = "";
  for (const field of fieldData) {
    const name = String(field?.name ?? "").toLowerCase();
    const val = String(field?.values?.[0] ?? "");
    if (name.includes("full_name") || name.includes("nome")) nome = val;
    else if (name.includes("phone") || name.includes("telefone") || name.includes("whatsapp")) numero = val;
    else if (name.includes("email")) email = val;
  }
  const cleanNumero = numero.replace(/\D/g, "");
  if (!cleanNumero) return { ok: false, reason: "lead_sem_telefone" };

  const { data: stages } = await admin.from("crm_stage")
    .select("id,pipeline_id,nome,distribution_queue_id,distribution_user_id,crm_pipeline!inner(tipo,distribution_queue_id)")
    .eq("company_id", input.companyId).eq("crm_pipeline.tipo", "comercial").order("ordem", { ascending: true }).limit(1);
  const firstStage = stages?.[0];
  const now = new Date().toISOString();
  const payload: any = {
    company_id: input.companyId, numero: cleanNumero, nome: nome || `Lead Meta ${input.leadId.slice(-4)}`, email: email || null,
    ultima_mensagem: `Lead capturado via Meta Ads (Form: ${input.formId || "N/A"})`, ultima_em: now,
    canal_entrada: "ads_meta", primeiro_contato_em: now, origem: "meta_lead_ads", meta_lead_id: input.leadId, meta_form_id: input.formId || null,
  };
  if (firstStage) { payload.pipeline_id = firstStage.pipeline_id; payload.stage_id = firstStage.id; payload.status = firstStage.nome; }

  const { data: existing } = await admin.from("crm_cards").select("id,meta_lead_id").eq("company_id", input.companyId).eq("numero", cleanNumero).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  let cardId: string;
  if (existing?.id) {
    const { error: updateErr } = await admin.from("crm_cards").update({ ultima_mensagem: payload.ultima_mensagem, ultima_em: payload.ultima_em, meta_lead_id: input.leadId }).eq("id", existing.id);
    if (updateErr) throw updateErr;
    cardId = existing.id;
  } else {
    const { data: inserted, error } = await admin.from("crm_cards").insert(payload).select("id").maybeSingle();
    if (error || !inserted?.id) throw new Error(error?.message || "Não foi possível criar o card do lead Meta.");
    cardId = inserted.id;
    try {
      const { pickLeadOwner } = await import("@/lib/crm-engine.server");
      const ownerId = await pickLeadOwner(admin, input.companyId, firstStage?.id);
      if (ownerId) await admin.from("crm_cards").update({ owner_id: ownerId }).eq("id", cardId);
    } catch (error) { console.warn("[meta-lead] atribuição falhou", error); }
  }

  if (existing?.meta_lead_id !== input.leadId) {
    await admin.from("lead_evento").insert({ company_id: input.companyId, card_id: cardId, tipo: "captura", descricao: "Lead capturado automaticamente via Meta Lead Ads" });
  }
  try {
    const { processKanbanReguaForNumero } = await import("@/lib/kanban-engine.server");
    await processKanbanReguaForNumero(admin, input.companyId, cleanNumero);
  } catch (error) { console.warn("[meta-lead] régua falhou", error); }

  try {
    const { dispatchDomainEvent, drainImmediateAutomationJobs } = await import(
      "@/lib/automations/events.server"
    );
    await dispatchDomainEvent({
      name: "meta.lead_ad_received.v1",
      companyId: input.companyId,
      entity: { type: "crm_card", id: cardId },
      source: "meta_lead_ads",
      payload: {
        leadgenId: input.leadId,
        formId: input.formId || null,
        pageId: input.leadData?.page_id || null,
        cardId,
        phone: cleanNumero,
        name: nome || null,
        email: email || null,
        fields: fieldData,
      },
    });
    await drainImmediateAutomationJobs({
      workerId: "hot_meta_lead",
      maxJobs: 8,
      maxTimeMs: 3000,
    });
  } catch (autoErr) {
    console.warn("[meta-lead.automation]", autoErr);
  }

  return { ok: true, cardId, numero: cleanNumero, created: !existing?.id };
}

export async function resolveMetaLeadPageCredentials(
  admin: any,
  pageId: string,
): Promise<{ companyId: string; accessToken: string } | null> {
  const cleanPageId = String(pageId || "").trim();
  if (!cleanPageId) return null;

  // 1. Buscar primeiro em meta_social_accounts e resolver o token via instance_id -> whatsapp_instances
  const { data: social, error: socialErr } = await admin
    .from("meta_social_accounts")
    .select("id, company_id, instance_id, credentials")
    .eq("page_id", cleanPageId)
    .in("status", ["connected", "active"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (socialErr) {
    console.warn("[meta-leads] Erro ao consultar meta_social_accounts:", socialErr.message);
  }

  if (social?.company_id) {
    if (social.instance_id) {
      const { data: boundInst, error: boundErr } = await admin
        .from("whatsapp_instances")
        .select("instance_token")
        .eq("id", social.instance_id)
        .eq("company_id", social.company_id)
        .maybeSingle();
      if (boundErr) {
        console.warn("[meta-leads] Erro ao resolver token da instância:", boundErr.message);
      }
      if (boundInst?.instance_token) {
        return { companyId: social.company_id, accessToken: boundInst.instance_token };
      }
    }

    // Fallback no cofre social_account_credentials (FK real: account_id + company_id) ou JSON credentials
    const { data: credRow, error: credErr } = await admin
      .from("social_account_credentials")
      .select("credentials")
      .eq("account_id", social.id)
      .eq("company_id", social.company_id)
      .maybeSingle();
    if (credErr) {
      console.warn("[meta-leads] Erro ao consultar social_account_credentials:", credErr.message);
    }
    const tokenFromCreds =
      credRow?.credentials?.page_access_token ||
      credRow?.credentials?.access_token ||
      (social as any)?.credentials?.page_access_token ||
      (social as any)?.credentials?.access_token;
    if (tokenFromCreds) {
      return { companyId: social.company_id, accessToken: String(tokenFromCreds) };
    }
  }

  // 2. Fallback a whatsapp_instances (consultas parametrizadas separadas, sem interpolar em .or())
  const [{ data: instByPn }, { data: instByName }] = await Promise.all([
    admin
      .from("whatsapp_instances")
      .select("company_id, instance_token")
      .eq("phone_number_id", cleanPageId)
      .not("instance_token", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("whatsapp_instances")
      .select("company_id, instance_token")
      .eq("instance_name", cleanPageId)
      .not("instance_token", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const inst = instByPn ?? instByName ?? null;

  if (inst?.company_id && inst?.instance_token) {
    return { companyId: inst.company_id, accessToken: inst.instance_token };
  }

  return null;
}

export async function fetchAndProcessMetaLead(admin: Admin, pageId: string, leadId: string, formId?: string) {
  const creds = await resolveMetaLeadPageCredentials(admin, pageId);
  if (!creds?.accessToken || !creds.companyId) {
    throw new Error(`Token Meta não encontrado para a página ${pageId}`);
  }
  const { metaGraphRequest } = await import("@/lib/meta.server");
  const leadData = await metaGraphRequest(`/${encodeURIComponent(leadId)}?fields=id,created_time,field_data,ad_id,form_id`, creds.accessToken);
  return processMetaLeadRecord(admin, { companyId: creds.companyId, leadId, formId, leadData });
}
