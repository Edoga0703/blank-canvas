import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

// Lista atendentes disponíveis para receber transferência, junto da conexão vinculada.
export const listHandoffCandidates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    let companyId: string | null = null;
    try {
      companyId = await resolveCompanyIdCached(supabase, userId);
    } catch {
      return { candidates: [] as any[] };
    }
    if (!companyId) return { candidates: [] as any[] };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: members } = await supabaseAdmin
      .from("company_user")
      .select("user_id, role, ativo")
      .eq("company_id", companyId)
      .eq("ativo", true)
      .limit(500);
    const ids = (members ?? []).map((m: any) => m.user_id);
    if (!ids.length) return { candidates: [] };

    const [{ data: profs }, { data: insts }] = await Promise.all([
      supabaseAdmin.from("profiles").select("user_id, nome, email").in("user_id", ids).limit(500),
      supabaseAdmin
        .from("whatsapp_instances")
        .select("user_id, numero, instance_name, status")
        .eq("company_id", companyId)
        .in("user_id", ids)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    const profMap = new Map<string, any>();
    ((profs ?? []) as any[]).forEach((p: any) => profMap.set(p.user_id, p));
    const instMap = new Map<string, any>();
    ((insts ?? []) as any[]).forEach((i: any) => {
      const prev = instMap.get(i.user_id);
      if (!prev || (prev.status !== "connected" && i.status === "connected")) {
        instMap.set(i.user_id, i);
      }
    });
    const candidates = (members ?? []).map((m: any) => {
      const p = profMap.get(m.user_id);
      const i = instMap.get(m.user_id);
      return {
        user_id: m.user_id,
        nome: p?.nome || null,
        email: p?.email || null,
        role: m.role,
        instance_numero: i?.numero || null,
        instance_name: i?.instance_name || null,
        instance_status: i?.status || null,
      };
    });
    return { candidates };
  });
