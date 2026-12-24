import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";
import type {
  ChatTrainingBatchOutput,
  ChatTrainingMode,
  ChatTrainingProposal,
  ChatTrainingSampleCard,
} from "./agent-chat-trainer.server";

async function requireAgentManagerCompany(supabase: any, userId: string): Promise<string> {
  const companyId = await resolveCompanyIdCached(supabase, userId);
  const { assertPermission } = await import("./permissions.server");
  await assertPermission(
    supabase,
    companyId,
    userId,
    "agente.manage",
    "Sin permiso para entrenar agentes de IA.",
  );
  return companyId as string;
}

export const getChatTrainingSampleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    mode?: ChatTrainingMode;
    stageId?: string | null;
    ownerId?: string | null;
    days?: number;
    limit?: number;
  }) => ({
    mode: (d?.mode === "won" || d?.mode === "human_intervention" ? d.mode : "recent") as ChatTrainingMode,
    stageId: d?.stageId ? String(d.stageId).trim() : null,
    ownerId: d?.ownerId ? String(d.ownerId).trim() : null,
    days: Math.max(1, Math.min(180, Number(d?.days) || 30)),
    limit: Math.max(5, Math.min(80, Number(d?.limit) || 30)),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await requireAgentManagerCompany(supabase, userId);
    const { fetchChatTrainingSample } = await import("./agent-chat-trainer.server");
    const contacts = await fetchChatTrainingSample({
      companyId,
      mode: data.mode,
      stageId: data.stageId,
      ownerId: data.ownerId,
      days: data.days,
      limit: data.limit,
    });
    return { contacts };
  });

async function assertTrainerWriteGate(companyId: string, requireAiCredits = false): Promise<void> {
  const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
  await assertCompanyCanWrite(companyId);
  if (requireAiCredits) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: compBilling } = await (supabaseAdmin as any)
      .from("company")
      .select("creditos_saldo")
      .eq("id", companyId)
      .maybeSingle();
    if (!compBilling || Number(compBilling.creditos_saldo ?? 0) <= 0) {
      throw new Error("Saldo de créditos de IA insuficiente para entrenar el agente.");
    }
  }
}

export const analyzeChatTrainingBatchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { agentId: string; contacts: ChatTrainingSampleCard[] }) => {
    if (!d?.agentId || typeof d.agentId !== "string" || !d.agentId.trim()) {
      throw new Error("agentId requerido.");
    }
    return {
      agentId: d.agentId.trim(),
      contacts: Array.isArray(d?.contacts) ? d.contacts.slice(0, 6) : [],
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await requireAgentManagerCompany(supabase, userId);
    await assertTrainerWriteGate(companyId, true);
    const { analyzeChatTrainingBatch } = await import("./agent-chat-trainer.server");
    return await analyzeChatTrainingBatch({
      companyId,
      agentId: data.agentId,
      contacts: data.contacts,
      userId,
    });
  });

export const synthesizeChatTrainingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    agentId: string;
    mode: ChatTrainingMode;
    batches: ChatTrainingBatchOutput[];
  }) => {
    if (!d?.agentId || typeof d.agentId !== "string" || !d.agentId.trim()) {
      throw new Error("agentId requerido.");
    }
    return {
      agentId: d.agentId.trim(),
      mode: (d?.mode === "won" || d?.mode === "human_intervention" ? d.mode : "recent") as ChatTrainingMode,
      batches: Array.isArray(d?.batches) ? d.batches.slice(0, 20) : [],
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await requireAgentManagerCompany(supabase, userId);
    await assertTrainerWriteGate(companyId, true);
    const { synthesizeChatTraining } = await import("./agent-chat-trainer.server");
    return await synthesizeChatTraining({
      companyId,
      agentId: data.agentId,
      mode: data.mode,
      batches: data.batches,
      userId,
    });
  });

export const applyChatTrainingToDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { agentId: string; proposals: ChatTrainingProposal[] }) => {
    if (!d?.agentId || typeof d.agentId !== "string" || !d.agentId.trim()) {
      throw new Error("agentId requerido.");
    }
    return {
      agentId: d.agentId.trim(),
      proposals: Array.isArray(d?.proposals) ? d.proposals.slice(0, 50) : [],
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await requireAgentManagerCompany(supabase, userId);
    await assertTrainerWriteGate(companyId, false);
    const { applyChatTrainingProposalsToDraft } = await import("./agent-chat-trainer.server");
    return await applyChatTrainingProposalsToDraft({
      companyId,
      agentId: data.agentId,
      userId,
      proposals: data.proposals,
    });
  });
