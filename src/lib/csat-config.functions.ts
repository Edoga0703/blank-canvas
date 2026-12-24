import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";

async function resolveCompanyId(supabase: any, userId: string): Promise<string> {
  return resolveCompanyIdCached(supabase, userId);
}
export const getCsatConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);
    const [{ data }, { data: profile }] = await Promise.all([
      supabase.from("company").select("csat_pergunta,csat_ativo,csat_formato,csat_pedir_comentario,csat_texto_comentario,csat_texto_agradecimento,csat_enviar_ao_finalizar,csat_move_para_posvenda,csat_auto_ganho,csat_destino_pipeline_id,csat_destino_stage_id,atendimento_operacional").eq("id", cid).maybeSingle(),
      supabase.from("profiles").select("csat_auto_finalizar").eq("user_id", userId).maybeSingle(),
    ]);
    const { data: pipes } = await supabase.from("crm_pipeline").select("id,nome,tipo,ordem").eq("company_id", cid).order("ordem", { ascending: true });
    const { data: stages } = await supabase.from("crm_stage").select("id,nome,pipeline_id,ordem").eq("company_id", cid).order("ordem", { ascending: true });
    return {
      pergunta: (data?.csat_pergunta as string | null) ?? "¿Cómo calificas nuestra atención del 1 al 5? 🙏",
      ativo: data?.csat_ativo !== false,
      formato: ((data as any)?.csat_formato as string | null) ?? "link",
      pedirComentario: (data as any)?.csat_pedir_comentario !== false,
      textoComentario: ((data as any)?.csat_texto_comentario as string | null) ?? "",
      textoAgradecimento: ((data as any)?.csat_texto_agradecimento as string | null) ?? "",
      enviarAoFinalizar: (data as any)?.atendimento_operacional
        ? (profile as any)?.csat_auto_finalizar !== false
        : (data as any)?.csat_enviar_ao_finalizar === true,
      envioIndividual: (data as any)?.atendimento_operacional === true,
      moverPosVenda: data?.csat_move_para_posvenda !== false,
      autoGanho: data?.csat_auto_ganho === true,
      destinoPipelineId: (data?.csat_destino_pipeline_id as string | null) ?? null,
      destinoStageId: (data?.csat_destino_stage_id as string | null) ?? null,
      pipelines: (pipes ?? []) as Array<{ id: string; nome: string; tipo: string; ordem: number }>,
      stages: (stages ?? []) as Array<{ id: string; nome: string; pipeline_id: string; ordem: number }>,
    };
  });

export const updateCsatConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    pergunta: string; ativo: boolean; moverPosVenda: boolean; autoGanho: boolean;
    destinoPipelineId?: string | null; destinoStageId?: string | null;
    formato?: string; pedirComentario?: boolean; textoComentario?: string | null;
    textoAgradecimento?: string | null; enviarAoFinalizar?: boolean;
  }) => {
    const bool = (v: unknown, name: string) => {
      if (typeof v !== "boolean") throw new Error(`Valor inválido: ${name}`);
      return v;
    };
    const optBool = (v: unknown, name: string) =>
      v === undefined ? undefined : bool(v, name);
    const optText = (v: unknown, max: number) =>
      v === undefined || v === null ? v
        : typeof v === "string" ? v.trim().slice(0, max) : null;
    const optId = (v: unknown) =>
      v === undefined || v === null ? v
        : typeof v === "string" && v.trim() ? v.trim().slice(0, 64) : null;
    return {
      pergunta: typeof d?.pergunta === "string" ? d.pergunta.trim().slice(0, 500) : "",
      ativo: bool(d?.ativo, "ativo"),
      moverPosVenda: bool(d?.moverPosVenda, "moverPosVenda"),
      autoGanho: bool(d?.autoGanho, "autoGanho"),
      destinoPipelineId: optId(d?.destinoPipelineId),
      destinoStageId: optId(d?.destinoStageId),
      formato: d?.formato === undefined ? undefined
        : d.formato === "chat" ? "chat" : "link",
      pedirComentario: optBool(d?.pedirComentario, "pedirComentario"),
      textoComentario: optText(d?.textoComentario, 1000),
      textoAgradecimento: optText(d?.textoAgradecimento, 1000),
      enviarAoFinalizar: optBool(d?.enviarAoFinalizar, "enviarAoFinalizar"),
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const cid = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("@/lib/permissions.server");
    await assertPermission(supabase, cid, userId, "configuracoes.team");

    let destinoPipelineId = data.destinoPipelineId ?? null;
    let destinoStageId = data.destinoStageId ?? null;
    if (destinoPipelineId) {
      const { data: pipe } = await supabase
        .from("crm_pipeline")
        .select("id")
        .eq("id", destinoPipelineId)
        .eq("company_id", cid)
        .maybeSingle();
      if (!pipe) throw new Error("Embudo de destino no encontrado en tu empresa.");
    }
    if (destinoStageId) {
      const { data: stg } = await supabase
        .from("crm_stage")
        .select("id, pipeline_id")
        .eq("id", destinoStageId)
        .eq("company_id", cid)
        .maybeSingle();
      if (!stg) throw new Error("Etapa de destino no encontrada en tu empresa.");
      if (destinoPipelineId && stg.pipeline_id !== destinoPipelineId) {
        destinoPipelineId = stg.pipeline_id;
      }
    }

    const { error } = await supabase.from("company").update({
      csat_pergunta: (typeof data.pergunta === "string" ? data.pergunta.trim() : "") || null,
      csat_ativo: data.ativo,
      ...(data.formato ? { csat_formato: data.formato === "chat" ? "chat" : "link" } : {}),
      ...(data.pedirComentario === undefined ? {} : { csat_pedir_comentario: data.pedirComentario }),
      ...(data.textoComentario === undefined ? {} : { csat_texto_comentario: (typeof data.textoComentario === "string" ? data.textoComentario.trim() : "") || null }),
      ...(data.textoAgradecimento === undefined ? {} : { csat_texto_agradecimento: (typeof data.textoAgradecimento === "string" ? data.textoAgradecimento.trim() : "") || null }),
      ...(data.enviarAoFinalizar === undefined ? {} : { csat_enviar_ao_finalizar: data.enviarAoFinalizar }),
      csat_move_para_posvenda: data.moverPosVenda,
      csat_auto_ganho: data.autoGanho,
      csat_destino_pipeline_id: destinoPipelineId,
      csat_destino_stage_id: destinoStageId,
    }).eq("id", cid);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
