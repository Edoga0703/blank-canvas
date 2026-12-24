import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  NON_DELEGABLE_PERMISSIONS,
  PERMISSION_PRESETS,
  ALL_PERMISSION_KEYS,
  type PermissionPresetId,
} from "@/lib/permissions";

async function getOwnedCompanyId(supabase: any, userId: string): Promise<{ companyId: string; role: string; customRoleId?: string | null }> {
  const { data, error } = await supabase
    .from("company_user")
    .select("company_id, role, custom_role_id")
    .eq("user_id", userId)
    .eq("ativo", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Sem empresa.");
  return { companyId: data.company_id as string, role: data.role as string, customRoleId: data.custom_role_id };
}

async function assertCanManageTeam(supabase: any, memberInfo: { companyId: string; role: string; customRoleId?: string | null }) {
  if (memberInfo.role === "owner" || memberInfo.role === "admin") {
    return true;
  }
  try {
    const { data: isSuper } = await supabase.rpc("is_super_admin");
    if (isSuper) return true;
  } catch {}
  throw new Error("Apenas o proprietário ou administradores podem gerenciar usuários e permissões.");
}

function assertAdmin(role: string) {
  if (role !== "owner" && role !== "admin") {
    throw new Error("Apenas administradores podem executar esta ação.");
  }
}

function sanitizePermissionsOverride(
  dbRole: "admin" | "atendente",
  presetId: string | null | undefined,
  rawOverride?: Record<string, any> | null,
): Record<string, boolean> {
  if (dbRole === "admin") return {};
  const base: Record<string, boolean> =
    presetId === "supervisor"
      ? { ...PERMISSION_PRESETS.supervisor.permissions }
      : presetId === "marketing"
      ? { ...PERMISSION_PRESETS.marketing.permissions }
      : {};

  if (rawOverride && typeof rawOverride === "object") {
    for (const k of ALL_PERMISSION_KEYS) {
      if (typeof rawOverride[k] === "boolean") {
        base[k] = rawOverride[k];
      }
    }
  }
  for (const locked of NON_DELEGABLE_PERMISSIONS) {
    delete base[locked];
  }
  return base;
}

function mapIncomingRole(rawRole: string | undefined): {
  dbRole: "admin" | "atendente";
  preset: PermissionPresetId;
} {
  if (rawRole === "admin") return { dbRole: "admin", preset: "admin" };
  if (rawRole === "supervisor") return { dbRole: "atendente", preset: "supervisor" };
  if (rawRole === "marketing") return { dbRole: "atendente", preset: "marketing" };
  return { dbRole: "atendente", preset: "atendente" };
}

export const listTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { companyId } = memberInfo;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getCompanyPlan } = await import("./plan-limits.server");

    const [{ data: members, error }, limits] = await Promise.all([
      (supabaseAdmin as any)
        .from("company_user")
        .select("id, user_id, role, ativo, created_at, max_chats, custom_role_id, permissions_override, last_login_at, last_login_ip")
        .eq("company_id", companyId)
        .order("created_at", { ascending: true }),
      getCompanyPlan(companyId).catch(() => null),
    ]);
    if (error) throw error;

    const ids = (members ?? []).map((m: any) => m.user_id);
    let profilesById = new Map<string, { email: string | null; nome: string | null; avatar_url: string | null; last_seen_at: string | null }>();
    let depsByUser = new Map<string, { id: string; nome: string; cor: string | null }[]>();
    let instByUser = new Map<string, { id: string; instance_name: string; display_name: string | null; numero: string | null }[]>();
    let pipesByUser = new Map<string, string[]>();

    if (ids.length) {
      const { data: pipeLinks } = await supabaseAdmin
        .from("company_user_pipeline")
        .select("user_id, pipeline_id")
        .eq("company_id", companyId)
        .in("user_id", ids);
      (pipeLinks ?? []).forEach((r: any) => {
        const arr = pipesByUser.get(r.user_id) || [];
        arr.push(r.pipeline_id);
        pipesByUser.set(r.user_id, arr);
      });

      const [{ data: profs }, { data: depsLinks }, { data: instLinks }] = await Promise.all([
        supabaseAdmin.from("profiles").select("user_id, email, nome, avatar_url, last_seen_at").in("user_id", ids),
        supabaseAdmin
          .from("department_member")
          .select("user_id, department:department(id, nome, cor, company_id)")
          .in("user_id", ids),
        supabaseAdmin
          .from("company_user_instance")
          .select("user_id, instance:whatsapp_instances(id, instance_name, display_name, numero)")
          .eq("company_id", companyId)
          .in("user_id", ids),
      ]);
      (profs ?? []).forEach((p: any) =>
        profilesById.set(p.user_id, { email: p.email, nome: p.nome, avatar_url: p.avatar_url, last_seen_at: p.last_seen_at }),
      );
      (depsLinks ?? []).forEach((d: any) => {
        if (!d.department || d.department.company_id !== companyId) return;
        const arr = depsByUser.get(d.user_id) || [];
        arr.push({ id: d.department.id, nome: d.department.nome, cor: d.department.cor });
        depsByUser.set(d.user_id, arr);
      });
      (instLinks ?? []).forEach((r: any) => {
        if (!r.instance) return;
        const arr = instByUser.get(r.user_id) || [];
        arr.push({
          id: r.instance.id,
          instance_name: r.instance.instance_name,
          display_name: r.instance.display_name,
          numero: r.instance.numero,
        });
        instByUser.set(r.user_id, arr);
      });
    }

    const list = (members ?? []).map((m: any) => ({
      ...m,
      permissions_override: (m.permissions_override && typeof m.permissions_override === "object")
        ? m.permissions_override
        : {},
      email: profilesById.get(m.user_id)?.email ?? null,
      nome: profilesById.get(m.user_id)?.nome ?? null,
      avatar_url: profilesById.get(m.user_id)?.avatar_url ?? null,
      last_seen_at: profilesById.get(m.user_id)?.last_seen_at ?? null,
      departments: depsByUser.get(m.user_id) ?? [],
      instances: instByUser.get(m.user_id) ?? [],
      pipeline_ids: pipesByUser.get(m.user_id) ?? [],
    }));

    const usedSeats = list.filter((m: any) => m.ativo !== false).length;
    const maxSeats = Number(limits?.limites?.usuarios ?? 1);

    return {
      members: list,
      usedSeats,
      maxSeats,
    };
  });

async function uploadAvatar(supabaseAdmin: any, userId: string, base64: string): Promise<string | null> {
  const m = base64.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/);
  if (!m) return null;
  const mime = m[1];
  const ext = mime.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
  const bytes = Buffer.from(m[2], "base64");
  const path = `${userId}/avatar-${Date.now()}.${ext}`;
  const up = await supabaseAdmin.storage.from("avatars").upload(path, bytes, { contentType: mime, upsert: true });
  if (up.error) return null;
  const signed = await supabaseAdmin.storage.from("avatars").createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
  return signed.data?.signedUrl ?? null;
}

async function syncDepartments(supabaseAdmin: any, companyId: string, memberUserId: string, depIds: string[]) {
  const cleanDepIds = Array.from(new Set(depIds.filter((id) => typeof id === "string" && id.trim())));
  let validDepIds: string[] = [];
  if (cleanDepIds.length) {
    const { data: validDeps } = await supabaseAdmin
      .from("department")
      .select("id")
      .eq("company_id", companyId)
      .in("id", cleanDepIds);
    validDepIds = (validDeps ?? []).map((d: any) => d.id as string);
  }
  const { data: current } = await supabaseAdmin
    .from("department_member")
    .select("department_id, department:department(company_id)")
    .eq("user_id", memberUserId);
  const currentIds = (current ?? [])
    .filter((r: any) => r.department?.company_id === companyId)
    .map((r: any) => r.department_id as string);
  const toDelete = currentIds.filter((id: string) => !validDepIds.includes(id));
  const toInsert = validDepIds.filter((id) => !currentIds.includes(id));
  if (toDelete.length) {
    await supabaseAdmin
      .from("department_member")
      .delete()
      .eq("user_id", memberUserId)
      .in("department_id", toDelete);
  }
  if (toInsert.length) {
    await supabaseAdmin
      .from("department_member")
      .insert(toInsert.map((department_id) => ({ department_id, user_id: memberUserId })));
  }
}

async function syncInstances(supabaseAdmin: any, companyId: string, memberUserId: string, instanceIds: string[]) {
  const cleanInstanceIds = Array.from(new Set(instanceIds.filter((id) => typeof id === "string" && id.trim())));
  let validInstanceIds: string[] = [];
  if (cleanInstanceIds.length > 0) {
    const { data: validInsts } = await supabaseAdmin
      .from("whatsapp_instances")
      .select("id")
      .eq("company_id", companyId)
      .in("id", cleanInstanceIds);
    validInstanceIds = (validInsts ?? []).map((i: any) => i.id as string);
  }

  // 1. Atualiza a tabela pivot company_user_instance
  // Remove vínculos antigos da empresa específica para este usuário
  await supabaseAdmin
    .from("company_user_instance")
    .delete()
    .eq("company_id", companyId)
    .eq("user_id", memberUserId);

  if (validInstanceIds.length > 0) {
    // Insere novos vínculos
    const { error: insError } = await supabaseAdmin.from("company_user_instance").insert(
      validInstanceIds.map((instance_id) => ({
        company_id: companyId,
        user_id: memberUserId,
        instance_id,
      })),
    );
    if (insError) console.error("[syncInstances] Erro ao inserir em company_user_instance:", insError);
  }

  // 2. Retro-compatibilidade: Sincroniza a coluna legada 'user_id' na tabela 'whatsapp_instances'
  // Limpa o user_id legado de QUALQUER instância desta empresa que estivesse vinculada a este usuário
  const { error: clearErr } = await supabaseAdmin
    .from("whatsapp_instances")
    .update({ user_id: null })
    .eq("company_id", companyId)
    .eq("user_id", memberUserId);

  if (clearErr) console.error("[syncInstances] Erro ao limpar user_id legado:", clearErr);

  // Se houver instâncias selecionadas, seta a vinculação legada na 1ª instância da lista
  if (validInstanceIds.length > 0) {
    const { error: updErr } = await supabaseAdmin
      .from("whatsapp_instances")
      .update({ user_id: memberUserId })
      .eq("company_id", companyId)
      .in("id", validInstanceIds); // Garante que TODAS as instâncias selecionadas fiquem vinculadas via user_id legado

    if (updErr) console.error("[syncInstances] Erro ao atualizar user_id legado:", updErr);
  }
}


/** Funis liberados para o usuário. Lista vazia = acesso a todos (comportamento padrão). */
async function syncPipelines(supabaseAdmin: any, companyId: string, memberUserId: string, pipelineIds: string[]) {
  await supabaseAdmin
    .from("company_user_pipeline")
    .delete()
    .eq("company_id", companyId)
    .eq("user_id", memberUserId);
  if (pipelineIds.length) {
    const { data: valid } = await supabaseAdmin
      .from("crm_pipeline")
      .select("id")
      .eq("company_id", companyId)
      .in("id", pipelineIds);
    const rows = (valid ?? []).map((p: any) => ({ company_id: companyId, user_id: memberUserId, pipeline_id: p.id }));
    if (rows.length) await supabaseAdmin.from("company_user_pipeline").insert(rows);
  }
}

/** Funis da empresa + o funil vinculado a cada departamento (para sugestão automática). */
export const listCompanyPipelines = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { companyId } = await getOwnedCompanyId(supabase, userId);
    const [{ data: pipes }, { data: deps }] = await Promise.all([
      supabase.from("crm_pipeline").select("id,nome,ordem").eq("company_id", companyId).order("ordem"),
      supabase.from("department").select("id,pipeline_id").eq("company_id", companyId),
    ]);
    return {
      pipelines: ((pipes ?? []) as any[]).map((p) => ({ id: p.id as string, nome: p.nome as string })),
      departmentPipelines: ((deps ?? []) as any[])
        .filter((d) => d.pipeline_id)
        .map((d) => ({ department_id: d.id as string, pipeline_id: d.pipeline_id as string })),
    };
  });

type UpsertMemberInput = {
  nome: string;
  email: string;
  password: string;
  role: "admin" | "supervisor" | "marketing" | "atendente";
  avatarBase64?: string | null;
  max_chats?: number;
  custom_role_id?: string | null;
  permissions_override?: Record<string, boolean> | null;
  department_ids?: string[];
  instance_ids?: string[];
  pipeline_ids?: string[];
};

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: UpsertMemberInput) => {
    const email = String(d.email || "").trim().toLowerCase();
    const nome = String(d.nome || "").trim();
    const password = String(d.password || "");
    if (!nome) throw new Error("Informe o nome");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Email inválido");
    if (password.length < 8) throw new Error("Senha deve ter no mínimo 8 caracteres");
    if (!["admin", "supervisor", "marketing", "atendente"].includes(d.role)) {
      throw new Error("Função inválida");
    }
    const { dbRole, preset } = mapIncomingRole(d.role);
    return {
      nome,
      email,
      password,
      dbRole,
      preset,
      avatarBase64: d.avatarBase64 || null,
      max_chats: Math.max(1, Math.min(999, Number(d.max_chats ?? 5))),
      custom_role_id: d.custom_role_id || null,
      permissions_override: sanitizePermissionsOverride(dbRole, preset, d.permissions_override),
      department_ids: Array.isArray(d.department_ids) ? d.department_ids : [],
      instance_ids: Array.isArray(d.instance_ids) ? d.instance_ids : [],
      pipeline_ids: Array.isArray(d.pipeline_ids) ? d.pipeline_ids : [],
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    if (memberInfo.role !== "owner" && memberInfo.role !== "admin" && data.dbRole === "admin") {
      throw new Error("Apenas administradores podem convidar outros administradores.");
    }
    const { companyId } = memberInfo;
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let targetUserId: string | null = null;
    let existed = false;
    const { data: prof } = await supabaseAdmin
      .from("profiles").select("user_id").eq("email", data.email).maybeSingle();
    if (prof) { targetUserId = prof.user_id; existed = true; }

    if (targetUserId) {
      const { data: alreadyLinked } = await supabaseAdmin
        .from("company_user").select("id, ativo")
        .eq("company_id", companyId).eq("user_id", targetUserId).maybeSingle();
      if (!alreadyLinked?.ativo) {
        const { assertWithinLimit } = await import("./plan-limits.server");
        await assertWithinLimit(companyId, "usuarios", 1, userId);
      }
    } else {
      const { assertWithinLimit } = await import("./plan-limits.server");
      await assertWithinLimit(companyId, "usuarios", 1, userId);
    }

    if (!targetUserId) {
      const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
        email: data.email, password: data.password, email_confirm: true,
        user_metadata: { nome: data.nome },
      });
      if (cErr || !created.user) throw new Error(cErr?.message || "Falha ao criar usuário");
      targetUserId = created.user.id;
    }

    if (!existed) {
      let avatarUrl: string | null = null;
      if (data.avatarBase64) {
        try { avatarUrl = await uploadAvatar(supabaseAdmin, targetUserId, data.avatarBase64); } catch {}
      }

      await supabaseAdmin.from("profiles").upsert(
        { user_id: targetUserId, email: data.email, nome: data.nome, ...(avatarUrl ? { avatar_url: avatarUrl } : {}) } as any,
        { onConflict: "user_id" },
      );
    }

    const { error: linkErr } = await (supabaseAdmin as any)
      .from("company_user")
      .upsert(
        {
          company_id: companyId,
          user_id: targetUserId,
          role: data.dbRole,
          ativo: true,
          forcar_troca_senha: false,
          max_chats: data.max_chats,
          custom_role_id: data.custom_role_id,
          permissions_override: data.permissions_override,
        },
        { onConflict: "user_id,company_id" },
      );
    if (linkErr) throw linkErr;

    // Sincroniza vínculos
    await syncDepartments(supabaseAdmin, companyId, targetUserId, data.department_ids);
    await syncInstances(supabaseAdmin, companyId, targetUserId, data.instance_ids);
    await syncPipelines(supabaseAdmin, companyId, targetUserId, data.pipeline_ids);

    return { ok: true, existed };
  });

export type OffboardingStrategy = "none" | "unassign" | "user" | "round_robin";

async function reassignMemberPortfolio(params: {
  supabaseAdmin: any;
  companyId: string;
  actorUserId: string;
  targetUserId: string;
  strategy: OffboardingStrategy;
  targetAssigneeUserId?: string | null;
  removeFromQueues: boolean;
}) {
  const { supabaseAdmin, companyId, actorUserId, targetUserId, strategy, targetAssigneeUserId, removeFromQueues } = params;
  let reassignedCount = 0;

  // 1. Limpar transferências pendentes para o usuário em offboarding
  await (supabaseAdmin as any)
    .from("crm_cards")
    .update({ transfer_status: null, transfer_para_user_id: null, transfer_de_user_id: null })
    .eq("company_id", companyId)
    .eq("transfer_para_user_id", targetUserId);

  // 2. Reatribuir crm_cards conforme estratégia escolhida
  if (strategy === "unassign") {
    const { data: updated } = await (supabaseAdmin as any)
      .from("crm_cards")
      .update({ owner_id: null })
      .eq("company_id", companyId)
      .eq("owner_id", targetUserId)
      .select("id");
    reassignedCount = updated?.length ?? 0;
  } else if (strategy === "user" && targetAssigneeUserId) {
    const { data: dest } = await (supabaseAdmin as any)
      .from("company_user")
      .select("user_id")
      .eq("company_id", companyId)
      .eq("user_id", targetAssigneeUserId)
      .eq("ativo", true)
      .maybeSingle();
    if (!dest) throw new Error("Usuário destinatário inválido ou inativo.");

    const { data: updated } = await (supabaseAdmin as any)
      .from("crm_cards")
      .update({ owner_id: targetAssigneeUserId })
      .eq("company_id", companyId)
      .eq("owner_id", targetUserId)
      .select("id");
    reassignedCount = updated?.length ?? 0;
  } else if (strategy === "round_robin") {
    const { data: qMembers } = await (supabaseAdmin as any)
      .from("crm_queue_members")
      .select("user_id, ordem")
      .eq("company_id", companyId)
      .eq("ativo", true)
      .neq("user_id", targetUserId)
      .order("ordem", { ascending: true });

    let pool: string[] = Array.from(new Set(((qMembers ?? []) as any[]).map((m) => String(m.user_id))));
    if (pool.length === 0) {
      const { data: activeMembers } = await (supabaseAdmin as any)
        .from("company_user")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("ativo", true)
        .neq("user_id", targetUserId);
      pool = Array.from(new Set(((activeMembers ?? []) as any[]).map((m) => String(m.user_id))));
    }
    if (pool.length === 0) throw new Error("Não há outros membros ativos para distribuir a carteira.");

    const cardIds: string[] = [];
    for (let page = 0; page < 20; page++) {
      const from = page * 1000;
      const { data: batch } = await (supabaseAdmin as any)
        .from("crm_cards")
        .select("id")
        .eq("company_id", companyId)
        .eq("owner_id", targetUserId)
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (!batch?.length) break;
      cardIds.push(...batch.map((c: any) => String(c.id)));
      if (batch.length < 1000) break;
    }

    const buckets = new Map<string, string[]>();
    cardIds.forEach((cid, idx) => {
      const destId = pool[idx % pool.length];
      const arr = buckets.get(destId) ?? [];
      arr.push(cid);
      buckets.set(destId, arr);
    });
    for (const [destId, ids] of buckets.entries()) {
      for (let i = 0; i < ids.length; i += 200) {
        await (supabaseAdmin as any)
          .from("crm_cards")
          .update({ owner_id: destId })
          .eq("company_id", companyId)
          .in("id", ids.slice(i, i + 200));
      }
    }
    reassignedCount = cardIds.length;
  }

  // 3. Desativar ou remover das filas de distribuição
  if (removeFromQueues) {
    await (supabaseAdmin as any)
      .from("crm_queue_members")
      .delete()
      .eq("company_id", companyId)
      .eq("user_id", targetUserId);
  } else {
    await (supabaseAdmin as any)
      .from("crm_queue_members")
      .update({ ativo: false })
      .eq("company_id", companyId)
      .eq("user_id", targetUserId);
  }

  // 4. Revogar sessões ativas apenas se não houver outra empresa ativa (best-effort)
  const { count: otherActiveCount } = await (supabaseAdmin as any)
    .from("company_user")
    .select("id", { count: "exact", head: true })
    .eq("user_id", targetUserId)
    .neq("company_id", companyId)
    .eq("ativo", true);
  if (!otherActiveCount || otherActiveCount === 0) {
    try {
      await (supabaseAdmin.auth.admin as any).signOut(targetUserId, "global");
    } catch {}
  }

  try {
    const { invalidateCompanyCache } = await import("./company-cache");
    invalidateCompanyCache?.(targetUserId);
  } catch {}

  // 5. Registrar no audit_log (best-effort)
  const { recordAuditLog } = await import("./audit.server");
  await recordAuditLog({
    companyId,
    userId: actorUserId,
    acao: removeFromQueues ? "member_removed" : "member_deactivated",
    recurso: "company_user",
    detalhes: {
      target_user_id: targetUserId,
      strategy,
      target_assignee_user_id: targetAssigneeUserId ?? null,
      reassigned_cards: reassignedCount,
    },
  });

  return { reassignedCount };
}

export const getMemberOffboardingSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { memberId: string }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { companyId } = memberInfo;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: target } = await supabaseAdmin
      .from("company_user")
      .select("id, user_id, company_id, role")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!target || target.company_id !== companyId) throw new Error("Membro não encontrado.");

    const [{ count: assignedCards }, { count: pendingTransfers }, { count: activeQueueMemberships }] = await Promise.all([
      (supabaseAdmin as any)
        .from("crm_cards")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("owner_id", target.user_id),
      (supabaseAdmin as any)
        .from("crm_cards")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("transfer_para_user_id", target.user_id)
        .eq("transfer_status", "pendente"),
      (supabaseAdmin as any)
        .from("crm_queue_members")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("user_id", target.user_id)
        .eq("ativo", true),
    ]);

    return {
      userId: target.user_id as string,
      assignedCards: assignedCards ?? 0,
      pendingTransfers: pendingTransfers ?? 0,
      activeQueueMemberships: activeQueueMemberships ?? 0,
    };
  });

export const setMemberActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      memberId: string;
      ativo: boolean;
      reassignStrategy?: OffboardingStrategy;
      targetAssigneeUserId?: string | null;
    }) => ({
      memberId: typeof d?.memberId === "string" ? d.memberId.trim() : "",
      ativo: d?.ativo === true,
      reassignStrategy: (["none", "unassign", "user", "round_robin"] as const).includes(d?.reassignStrategy as any)
        ? d.reassignStrategy
        : undefined,
      targetAssigneeUserId: typeof d?.targetAssigneeUserId === "string" && d.targetAssigneeUserId.trim()
        ? d.targetAssigneeUserId.trim()
        : null,
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: target } = await supabaseAdmin
      .from("company_user")
      .select("id, user_id, company_id, role, ativo")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!target || target.company_id !== memberInfo.companyId) throw new Error("Membro não encontrado.");
    if (target.role === "owner" && !data.ativo) throw new Error("Não é possível desativar o proprietário.");

    if (data.ativo && !target.ativo) {
      const { assertWithinLimit } = await import("./plan-limits.server");
      await assertWithinLimit(memberInfo.companyId, "usuarios", 1, userId);
    }
    const { error } = await supabaseAdmin
      .from("company_user")
      .update({ ativo: data.ativo })
      .eq("id", data.memberId)
      .eq("company_id", memberInfo.companyId);
    if (error) throw error;

    let reassignedCount = 0;
    if (!data.ativo) {
      const res = await reassignMemberPortfolio({
        supabaseAdmin,
        companyId: memberInfo.companyId,
        actorUserId: userId,
        targetUserId: target.user_id,
        strategy: data.reassignStrategy ?? "none",
        targetAssigneeUserId: data.targetAssigneeUserId ?? null,
        removeFromQueues: false,
      });
      reassignedCount = res.reassignedCount;
    }

    return { ok: true, reassignedCount };
  });

export const setMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { memberId: string; role: "owner" | "admin" | "supervisor" | "marketing" | "atendente" }) => {
    if (!(["owner", "admin", "supervisor", "marketing", "atendente"] as const).includes(d?.role as any)) {
      throw new Error("Papel inválido.");
    }
    return { memberId: typeof d?.memberId === "string" ? d.memberId.trim() : "", role: d.role };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId, role } = await getOwnedCompanyId(supabase, userId);
    assertAdmin(role);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: target } = await supabaseAdmin
      .from("company_user")
      .select("id, role, company_id")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!target || target.company_id !== companyId) throw new Error("Membro não encontrado.");
    if (target.role === "owner") throw new Error("Não é possível alterar o papel do proprietário.");
    if (data.role === "owner" && role !== "owner") {
      throw new Error("Apenas o proprietário pode transferir propriedade.");
    }

    const mapped =
      data.role === "owner"
        ? { dbRole: "owner" as const, preset: "admin" as const }
        : mapIncomingRole(data.role);
    const patch: Record<string, any> = { role: mapped.dbRole };
    if (data.role === "supervisor" || data.role === "marketing") {
      patch.permissions_override = sanitizePermissionsOverride("atendente", mapped.preset, {});
    }

    const { error } = await (supabaseAdmin as any)
      .from("company_user")
      .update(patch)
      .eq("id", data.memberId)
      .eq("company_id", companyId);
    if (error) throw error;
    return { ok: true };
  });

export const listCompanyInstances = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { companyId } = memberInfo;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("whatsapp_instances")
      .select("id, instance_name, display_name, numero, user_id, status, provider")
      .eq("company_id", companyId)
      .in("provider", ["dapi", "dapi_official", "oficial_meta"]);
    if (error) throw error;

    const missing = (data ?? []).filter((i: any) => !i.numero && i.status === "connected" && i.provider === "dapi");
    if (missing.length) {
      const { dapiGetStatus } = await import("./dapi.server");
      await Promise.all(missing.map(async (i: any) => {
        const st = await dapiGetStatus(i.instance_name).catch(() => null);
        if (st?.numero) {
          const clean = String(st.numero).replace(/@.*/, "").replace(/\D/g, "");
          if (clean) {
            i.numero = clean;
            await supabaseAdmin.from("whatsapp_instances")
              .update({ numero: clean } as any).eq("company_id", companyId).eq("instance_name", i.instance_name);
          }
        }
      }));
    }
    return { instances: data ?? [] };
  });

// Compat: seta uma única instância (dialog antigo)
export const setMemberInstance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { memberUserId: string; instanceName: string | null }) => {
    const memberUserId = typeof d?.memberUserId === "string" ? d.memberUserId.trim().slice(0, 64) : "";
    if (!memberUserId) throw new Error("memberUserId inválido");
    const instanceName = typeof d?.instanceName === "string" && d.instanceName.trim()
      ? d.instanceName.trim().slice(0, 128)
      : null;
    return { memberUserId, instanceName };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: targetMem } = await (supabaseAdmin as any)
      .from("company_user")
      .select("id")
      .eq("company_id", memberInfo.companyId)
      .eq("user_id", data.memberUserId)
      .maybeSingle();
    if (!targetMem) throw new Error("Membro não encontrado nesta empresa.");
    await supabaseAdmin.from("whatsapp_instances").update({ user_id: null as any })
      .eq("company_id", memberInfo.companyId).eq("user_id", data.memberUserId);
    if (data.instanceName) {
      const { error } = await supabaseAdmin.from("whatsapp_instances")
        .update({ user_id: data.memberUserId }).eq("company_id", memberInfo.companyId).eq("instance_name", data.instanceName);
      if (error) throw error;
    }
    return { ok: true };
  });

export const updateMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    memberId: string;
    nome?: string;
    password?: string;
    role?: "admin" | "supervisor" | "marketing" | "atendente";
    avatarBase64?: string | null;
    max_chats?: number;
    custom_role_id?: string | null;
    permissions_override?: Record<string, boolean> | null;
    department_ids?: string[];
    instance_ids?: string[];
    pipeline_ids?: string[];
  }) => ({
    memberId: typeof d?.memberId === "string" ? d.memberId.trim() : "",
    nome: typeof d?.nome === "string" ? d.nome : undefined,
    password: typeof d?.password === "string" ? d.password : undefined,
    role: (["admin", "supervisor", "marketing", "atendente"] as const).includes(d?.role as any) ? d.role : undefined,
    avatarBase64: typeof d?.avatarBase64 === "string" ? d.avatarBase64 : null,
    max_chats: typeof d?.max_chats === "number" && Number.isFinite(d.max_chats) ? d.max_chats : undefined,
    custom_role_id: typeof d?.custom_role_id === "string" ? d.custom_role_id : d?.custom_role_id === null ? null : undefined,
    permissions_override: d?.permissions_override && typeof d.permissions_override === "object" && !Array.isArray(d.permissions_override)
      ? d.permissions_override
      : d?.permissions_override === null ? null : undefined,
    department_ids: Array.isArray(d?.department_ids) ? d.department_ids.filter((v): v is string => typeof v === "string") : undefined,
    instance_ids: Array.isArray(d?.instance_ids) ? d.instance_ids.filter((v): v is string => typeof v === "string") : undefined,
    pipeline_ids: Array.isArray(d?.pipeline_ids) ? d.pipeline_ids.filter((v): v is string => typeof v === "string") : undefined,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { companyId, role } = memberInfo;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: mem, error: mErr } = await (supabaseAdmin as any)
      .from("company_user")
      .select("user_id, role, company_id")
      .eq("id", data.memberId)
      .maybeSingle();
    if (mErr || !mem) throw new Error("Membro não encontrado");
    if (mem.company_id !== companyId) throw new Error("Sem permissão");

    const isTargetOwner = mem.role === "owner";
    const patchCU: any = {};
    let nextDbRole: "owner" | "admin" | "atendente" = mem.role;
    let nextPreset: PermissionPresetId = "atendente";

    if (!isTargetOwner && data.role) {
      const mapped = mapIncomingRole(data.role);
      nextDbRole = mapped.dbRole;
      nextPreset = mapped.preset;
      if (nextDbRole !== mem.role) {
        if (role !== "owner" && nextDbRole === "admin") {
          throw new Error("Apenas o proprietário pode promover a administrador.");
        }
        patchCU.role = nextDbRole;
      }
    }

    if (!isTargetOwner && data.permissions_override !== undefined) {
      patchCU.permissions_override = sanitizePermissionsOverride(
        nextDbRole === "owner" ? "admin" : nextDbRole,
        nextPreset,
        data.permissions_override,
      );
    }

    if (typeof data.max_chats === "number") patchCU.max_chats = Math.max(1, Math.min(999, data.max_chats));
    if (!isTargetOwner && data.custom_role_id !== undefined) patchCU.custom_role_id = data.custom_role_id;
    if (Object.keys(patchCU).length) {
      const { error: uErr } = await (supabaseAdmin as any)
        .from("company_user")
        .update(patchCU)
        .eq("id", data.memberId)
        .eq("company_id", companyId);
      if (uErr) throw uErr;
    }

    const isSelf = mem.user_id === userId;
    const wantsPassword = Boolean(data.password && data.password.length >= 8);
    const wantsProfileEdit = Boolean((typeof data.nome === "string" && data.nome.trim()) || data.avatarBase64);

    if (wantsPassword && isTargetOwner && role !== "owner" && !isSelf) {
      throw new Error("Apenas o proprietário pode alterar a senha do proprietário.");
    }

    let isSharedOrSuper = false;
    if (!isSelf && (wantsPassword || wantsProfileEdit)) {
      const [otherMemRes, superRoleRes] = await Promise.all([
        (supabaseAdmin as any)
          .from("company_user")
          .select("id", { count: "exact", head: true })
          .eq("user_id", mem.user_id)
          .neq("company_id", companyId),
        (supabaseAdmin as any)
          .from("user_roles")
          .select("id", { count: "exact", head: true })
          .eq("user_id", mem.user_id)
          .eq("role", "super_admin"),
      ]);
      isSharedOrSuper = (otherMemRes.count ?? 0) > 0 || (superRoleRes.count ?? 0) > 0;
    }

    if (wantsPassword) {
      if (isSharedOrSuper) {
        throw new Error("Não é permitido alterar a senha de usuário vinculado a múltiplas empresas ou super_admin.");
      }
      await supabaseAdmin.auth.admin.updateUserById(mem.user_id, { password: data.password });
    }

    if (wantsProfileEdit && !isSharedOrSuper) {
      let avatarUrl: string | null = null;
      if (data.avatarBase64) {
        try { avatarUrl = await uploadAvatar(supabaseAdmin, mem.user_id, data.avatarBase64); } catch {}
      }
      const patchProfile: any = {};
      if (typeof data.nome === "string" && data.nome.trim()) patchProfile.nome = data.nome.trim();
      if (avatarUrl) patchProfile.avatar_url = avatarUrl;
      if (Object.keys(patchProfile).length) {
        // upsert: owners/admins criados antes do trigger podem não ter linha em profiles
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(mem.user_id);
        await supabaseAdmin.from("profiles").upsert(
          { user_id: mem.user_id, email: authUser?.user?.email ?? null, ...patchProfile } as any,
          { onConflict: "user_id" },
        );
      }
    }


    if (Array.isArray(data.department_ids)) {
      await syncDepartments(supabaseAdmin, companyId, mem.user_id, data.department_ids);
    }
    if (Array.isArray(data.instance_ids)) {
      await syncInstances(supabaseAdmin, companyId, mem.user_id, data.instance_ids);
    }
    if (Array.isArray(data.pipeline_ids)) {
      await syncPipelines(supabaseAdmin, companyId, mem.user_id, data.pipeline_ids);
    }

    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      memberId: string;
      reassignStrategy?: OffboardingStrategy;
      targetAssigneeUserId?: string | null;
    }) => d,
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const memberInfo = await getOwnedCompanyId(supabase, userId);
    await assertCanManageTeam(supabase, memberInfo);
    const { companyId } = memberInfo;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: mem } = await supabaseAdmin
      .from("company_user").select("user_id, role, company_id")
      .eq("id", data.memberId).maybeSingle();
    if (!mem) throw new Error("Membro não encontrado");
    if (mem.company_id !== companyId) throw new Error("Sem permissão");
    if (mem.role === "owner") throw new Error("Não é possível remover o owner");

    await supabaseAdmin.from("whatsapp_instances")
      .update({ user_id: null as any })
      .eq("company_id", companyId).eq("user_id", mem.user_id);
    await supabaseAdmin.from("company_user_instance")
      .delete().eq("company_id", companyId).eq("user_id", mem.user_id);
    await (supabaseAdmin as any).from("company_user_pipeline")
      .delete().eq("company_id", companyId).eq("user_id", mem.user_id);

    const { data: companyDeps } = await (supabaseAdmin as any)
      .from("department")
      .select("id")
      .eq("company_id", companyId);
    const depIds = ((companyDeps ?? []) as any[]).map((d) => d.id).filter(Boolean);
    if (depIds.length > 0) {
      await (supabaseAdmin as any)
        .from("department_member")
        .delete()
        .eq("user_id", mem.user_id)
        .in("department_id", depIds);
    }

    const { reassignedCount } = await reassignMemberPortfolio({
      supabaseAdmin,
      companyId,
      actorUserId: userId,
      targetUserId: mem.user_id,
      strategy: data.reassignStrategy ?? "unassign",
      targetAssigneeUserId: data.targetAssigneeUserId ?? null,
      removeFromQueues: true,
    });

    const { error } = await supabaseAdmin
      .from("company_user")
      .delete()
      .eq("id", data.memberId)
      .eq("company_id", companyId);
    if (error) throw error;
    return { ok: true, reassignedCount };
  });

// ============ Company roles (funções personalizadas) ============

export type CompanyRole = {
  id: string;
  nome: string;
  descricao: string | null;
  cor: string | null;
  base_role: "owner" | "admin" | "atendente";
  permissions: Record<string, any>;
  ativo: boolean;
};

export const listCompanyRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanyRole[]> => {
    const { supabase, userId } = context;
    const { companyId } = await getOwnedCompanyId(supabase, userId);
    const { data } = await supabase
      .from("company_role")
      .select("id, nome, descricao, cor, base_role, permissions, ativo")
      .eq("company_id", companyId)
      .order("nome");
    return (data ?? []) as any;
  });

export const saveCompanyRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string;
    nome: string;
    descricao?: string;
    cor?: string;
    base_role: "admin" | "atendente";
    permissions: Record<string, any>;
    ativo?: boolean;
  }) => ({
    id: typeof d?.id === "string" && d.id.trim() ? d.id.trim() : undefined,
    nome: typeof d?.nome === "string" ? d.nome.trim().slice(0, 120) : "",
    descricao: typeof d?.descricao === "string" ? d.descricao.trim().slice(0, 500) : undefined,
    cor: typeof d?.cor === "string" && /^#[0-9a-fA-F]{6}$/.test(d.cor.trim()) ? d.cor.trim() : undefined,
    base_role: d?.base_role === "admin" ? "admin" as const : "atendente" as const,
    permissions: d?.permissions && typeof d.permissions === "object" && !Array.isArray(d.permissions) ? d.permissions : {},
    ativo: d?.ativo !== false,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId, role } = await getOwnedCompanyId(supabase, userId);
    assertAdmin(role);
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const nome = data.nome.trim();
    if (!nome) throw new Error("Nome obrigatório");
    const payload: any = {
      nome,
      descricao: data.descricao || null,
      cor: data.cor || "#6366F1",
      base_role: data.base_role,
      permissions: data.permissions ?? {},
      ativo: data.ativo ?? true,
    };
    if (data.id) {
      const { error } = await supabase.from("company_role").update(payload)
        .eq("id", data.id).eq("company_id", companyId);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await supabase.from("company_role")
      .insert({ ...payload, company_id: companyId }).select("id").maybeSingle();
    if (error || !row) throw new Error(error?.message ?? "Falha ao criar");
    return { id: row.id as string };
  });

export const deleteCompanyRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId, role } = await getOwnedCompanyId(supabase, userId);
    assertAdmin(role);
    const { error } = await supabase.from("company_role").delete()
      .eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============ Troca de senha obrigatória ============

export const clearForcePasswordChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("company_user")
      .update({ forcar_troca_senha: false })
      .eq("user_id", context.userId);
    if (error) throw new Error("Não foi possível atualizar o status da senha.");
    return { ok: true };
  });

// ============ Auth log ============

export const recordLogin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    try {
      const { companyId } = await getOwnedCompanyId(supabase, userId);
      const { getRequest } = await import("@tanstack/react-start/server");
      let ip: string | null = null;
      let ua: string | null = null;
      try {
        const req: any = getRequest();
        ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
        ua = req.headers.get("user-agent");
      } catch {}
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("auth_log").insert({ company_id: companyId, user_id: userId, ip, user_agent: ua, event: "login" });
      await supabase.from("company_user")
        .update({ last_login_at: new Date().toISOString(), last_login_ip: ip })
        .eq("company_id", companyId).eq("user_id", userId);
    } catch { /* silent */ }
    return { ok: true };
  });

export const listAuthLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { limit?: number } | undefined) => ({
    limit: typeof d?.limit === "number" && Number.isFinite(d.limit) ? Math.floor(d.limit) : 200,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId, role } = await getOwnedCompanyId(supabase, userId);
    assertAdmin(role);
    const limit = Math.min(500, Math.max(10, data.limit ?? 200));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("auth_log")
      .select("id, user_id, ip, user_agent, event, created_at")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(limit);
    const ids = Array.from(new Set((rows ?? []).map((r: any) => r.user_id)));
    const nameByUser = new Map<string, { nome: string | null; email: string | null }>();
    if (ids.length) {
      const { data: profs } = await supabaseAdmin.from("profiles").select("user_id, nome, email").in("user_id", ids);
      (profs ?? []).forEach((p: any) => nameByUser.set(p.user_id, { nome: p.nome, email: p.email }));
    }
    return (rows ?? []).map((r: any) => ({
      ...r,
      nome: nameByUser.get(r.user_id)?.nome ?? null,
      email: nameByUser.get(r.user_id)?.email ?? null,
    }));
  });

export const listAuditLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (
      d:
        | { userId?: string; acao?: string; from?: string; to?: string; page?: number; pageSize?: number }
        | undefined,
    ) => d ?? {},
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId, role } = await getOwnedCompanyId(supabase, userId);
    assertAdmin(role);

    const page = Number.isFinite(data.page) ? Math.max(0, Math.floor(data.page as number)) : 0;
    const pageSize = Number.isFinite(data.pageSize) ? Math.min(200, Math.max(20, Math.floor(data.pageSize as number))) : 50;
    const fromIdx = page * pageSize;
    const toIdx = fromIdx + pageSize - 1;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = (supabaseAdmin as any)
      .from("audit_log")
      .select("id, user_id, actor_email, acao, recurso, detalhes, ip, user_agent, created_at", { count: "exact" })
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(fromIdx, toIdx);

    if ((typeof data.userId === "string" ? data.userId : "").trim()) q = q.eq("user_id", (typeof data.userId === "string" ? data.userId : "").trim());
    if ((typeof data.acao === "string" ? data.acao : "").trim()) q = q.ilike("acao", `%${(typeof data.acao === "string" ? data.acao : "").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`)}%`);
    if ((typeof data.from === "string" ? data.from : "").trim()) q = q.gte("created_at", `${(typeof data.from === "string" ? data.from : "").trim()}T00:00:00.000Z`);
    if ((typeof data.to === "string" ? data.to : "").trim()) q = q.lte("created_at", `${(typeof data.to === "string" ? data.to : "").trim()}T23:59:59.999Z`);

    const { data: rows, count, error } = await q;
    if (error) throw new Error(error.message);

    const ids = Array.from(new Set((rows ?? []).map((r: any) => r.user_id).filter(Boolean))) as string[];
    const nameByUser = new Map<string, { nome: string | null; email: string | null }>();
    if (ids.length) {
      const { data: profs } = await supabaseAdmin.from("profiles").select("user_id, nome, email").in("user_id", ids);
      (profs ?? []).forEach((p: any) => nameByUser.set(p.user_id, { nome: p.nome, email: p.email }));
    }

    return {
      rows: (rows ?? []).map((r: any) => ({
        ...r,
        nome: nameByUser.get(r.user_id)?.nome ?? null,
        email: nameByUser.get(r.user_id)?.email ?? r.actor_email ?? null,
      })),
      total: count ?? 0,
      page,
      pageSize,
    };
  });

export const assertAndLogContactsExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { formato: "meta" | "completo"; count?: number }) => ({
    formato: d?.formato === "completo" ? "completo" as const : "meta" as const,
    count: typeof d?.count === "number" && Number.isFinite(d.count) ? Math.max(0, Math.floor(d.count)) : undefined,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { companyId } = await getOwnedCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "crm.import_export", "Sem permissão para exportar contatos.");
    const { recordAuditLog } = await import("./audit.server");
    await recordAuditLog({
      companyId,
      userId,
      acao: "contacts_exported_excel",
      recurso: "crm_cards",
      detalhes: { formato: data.formato, count: data.count ?? null },
    });
    return { ok: true };
  });
