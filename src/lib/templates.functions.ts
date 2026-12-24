import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

export type MessageTemplate = {
  id: string;
  atalho: string;
  texto: string;
  updated_at: string;
};

async function currentCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}

export const listTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("message_template")
      .select("id, atalho, texto, updated_at")
      .eq("company_id", cid)
      .order("atalho", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as MessageTemplate[];
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; atalho: string; texto: string }) => {
    const atalho = (typeof d?.atalho === "string" ? d?.atalho : "").trim().replace(/^\/+/, "").slice(0, 40);
    const texto = (typeof d?.texto === "string" ? d?.texto : "").trim().slice(0, 2000);
    if (!/^[a-z0-9_-]{2,40}$/i.test(atalho)) {
      throw new Error("Atalho: 2-40 caracteres, só letras, números, _ ou -");
    }
    if (texto.length < 1) throw new Error("Texto obrigatório");
    return { id: typeof d?.id === "string" ? d.id.trim().slice(0, 64) || undefined : undefined, atalho: atalho.toLowerCase(), texto };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    if (data.id) {
      const { error } = await context.supabase
        .from("message_template")
        .update({ atalho: data.atalho, texto: data.texto })
        .eq("id", data.id)
        .eq("company_id", cid);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    const { error } = await context.supabase
      .from("message_template")
      .insert({ company_id: cid, user_id: context.userId, atalho: data.atalho, texto: data.texto });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (typeof d?.id !== "string" || !d.id.trim()) throw new Error("id obrigatório");
    return { id: d.id.trim().slice(0, 64) };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { error } = await context.supabase
      .from("message_template")
      .delete()
      .eq("id", data.id)
      .eq("company_id", cid);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveBusinessHours = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { horarios: any; mensagem: string }) => {
    const m = (typeof d?.mensagem === "string" ? d?.mensagem : "").trim().slice(0, 600);
    if (!m) throw new Error("Mensagem fora do horário obrigatória");
    const h = d?.horarios;
    if (!h || typeof h !== "object" || Array.isArray(h)) throw new Error("Horários inválidos");
    const hhmm = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
    let timezone = typeof h.timezone === "string" ? h.timezone.trim().slice(0, 64) : "America/Sao_Paulo";
    try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); } catch { timezone = "America/Sao_Paulo"; }
    const diasIn = h.dias && typeof h.dias === "object" && !Array.isArray(h.dias) ? h.dias : {};
    const dias: Record<string, any> = {};
    for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
      const day = diasIn[k];
      if (!day || typeof day !== "object" || Array.isArray(day)) { dias[k] = null; continue; }
      const abre = hhmm(day.abre); const fecha = hhmm(day.fecha);
      if (!abre || !fecha) { dias[k] = null; continue; }
      dias[k] = { abre, fecha, pausa_ativa: day.pausa_ativa === true, pausa_abre: hhmm(day.pausa_abre) ?? "12:00", pausa_fecha: hhmm(day.pausa_fecha) ?? "13:00" };
    }
    return { horarios: { enabled: h.enabled === true, timezone, dias }, mensagem: m };
  })
  .handler(async ({ data, context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(context.supabase, cid, context.userId, "agente.manage");
    const { error } = await context.supabase
      .from("agent_config")
      .update({ horarios_atendimento: data.horarios, mensagem_fora_horario: data.mensagem })
      .eq("company_id", cid)
      .eq("is_default", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getBusinessHours = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cid = await currentCompanyId(context.supabase, context.userId);
    const { data } = await context.supabase
      .from("agent_config")
      .select("horarios_atendimento, mensagem_fora_horario")
      .eq("company_id", cid)
      .eq("is_default", true)
      .order("created_at", { ascending: true }).limit(1).maybeSingle();
    return {
      horarios: data?.horarios_atendimento ?? null,
      mensagem: data?.mensagem_fora_horario ?? "",
    };
  });
