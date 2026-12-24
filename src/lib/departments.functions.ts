import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export type Department = {
  id: string;
  nome: string;
  descricao: string | null;
  cor: string | null;
  ativo: boolean;
  member_count: number;
};

async function cid(supabase: any, userId: string) {
  return resolveCompanyIdCached(supabase, userId);
}

export const listDepartments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Department[]> => {
    const { supabase, userId } = context;
    const companyId = await cid(supabase, userId);
    const { data } = await supabase
      .from("department")
      .select("id,nome,descricao,cor,ativo,department_member(user_id)")
      .eq("company_id", companyId)
      .order("nome");
    return (data ?? []).map((d: any) => ({
      id: d.id,
      nome: d.nome,
      descricao: d.descricao,
      cor: d.cor,
      ativo: d.ativo,
      member_count: (d.department_member ?? []).length,
    }));
  });

export const saveDepartment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; nome: string; descricao?: string; cor?: string; ativo?: boolean }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await cid(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "configuracoes.team", "Sem permissão para gerenciar departamentos.");
    const nome = (typeof data?.nome === "string" ? data.nome : "").trim().slice(0, 120);
    if (!nome) throw new Error("Nome obrigatório.");
    const corRaw = typeof data?.cor === "string" ? data.cor.trim() : "";
    const payload: any = {
      nome,
      descricao: typeof data?.descricao === "string" ? data.descricao.trim().slice(0, 500) || null : null,
      cor: /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(corRaw) ? corRaw : "#8AA89A",
      ativo: typeof data?.ativo === "boolean" ? data.ativo : true,
    };
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (id) {
      const { error } = await supabase.from("department").update(payload).eq("id", id).eq("company_id", companyId);
      if (error) throw new Error(error.message);
      return { ok: true, id };
    }
    const { data: row, error } = await supabase
      .from("department")
      .insert({ ...payload, company_id: companyId })
      .select("id")
      .maybeSingle();
    if (error || !row) throw new Error(error?.message ?? "Falha ao criar.");
    return { ok: true, id: row.id as string };
  });

export const toggleDepartment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; ativo: boolean }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Departamento inválido.");
    const companyId = await cid(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "configuracoes.team", "Sem permissão para gerenciar departamentos.");
    const { error } = await supabase.from("department").update({ ativo: data.ativo === true }).eq("id", id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteDepartment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) throw new Error("Departamento inválido.");
    const companyId = await cid(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "configuracoes.team", "Sem permissão para gerenciar departamentos.");
    const { error } = await supabase.from("department").delete().eq("id", id).eq("company_id", companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listDepartmentMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { department_id: string }) => d)
  .handler(async ({ context, data }): Promise<string[]> => {
    const { supabase, userId } = context;
    const departmentId = typeof data?.department_id === "string" ? data.department_id.trim() : "";
    if (!departmentId) return [];
    const companyId = await cid(supabase, userId);
    const { data: dept } = await supabase.from("department").select("id").eq("id", departmentId).eq("company_id", companyId).maybeSingle();
    if (!dept) return [];
    const { data: rows } = await supabase.from("department_member").select("user_id").eq("department_id", departmentId);
    return (rows ?? []).map((r: any) => r.user_id);
  });

export const setDepartmentMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { department_id: string; user_ids: string[] }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const departmentId = typeof data?.department_id === "string" ? data.department_id.trim() : "";
    if (!departmentId) throw new Error("Departamento inválido.");
    const companyId = await cid(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "configuracoes.team", "Sem permissão para gerenciar departamentos.");
    const { data: dept } = await supabase.from("department").select("id").eq("id", departmentId).eq("company_id", companyId).maybeSingle();
    if (!dept) throw new Error("Departamento inválido.");

    const uniqueUserIds: string[] = Array.isArray(data.user_ids)
      ? Array.from(new Set(data.user_ids.filter((u): u is string => typeof u === "string" && u.trim().length > 0).map((u) => u.trim()))).slice(0, 500)
      : [];

    let validUserIds: string[] = [];
    if (uniqueUserIds.length) {
      const { data: activeMembers, error: membersErr } = await supabase
        .from("company_user")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("ativo", true)
        .in("user_id", uniqueUserIds);
      if (membersErr) throw new Error(membersErr.message);
      const allowedSet = new Set(((activeMembers ?? []) as any[]).map((m: any) => String(m.user_id || "")).filter(Boolean));
      validUserIds = uniqueUserIds.filter((u) => allowedSet.has(u));
    }

    const { error: delErr } = await supabase.from("department_member").delete().eq("department_id", departmentId);
    if (delErr) throw new Error(delErr.message);
    if (validUserIds.length) {
      const rows = validUserIds.map((u) => ({ department_id: departmentId, user_id: u }));
      const { error } = await supabase.from("department_member").insert(rows as any);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });
