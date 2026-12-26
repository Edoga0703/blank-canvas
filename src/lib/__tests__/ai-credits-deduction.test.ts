import { beforeEach, describe, expect, it, vi } from "vitest";

const insertMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      if (table === "ai_usage_events") {
        return { insert: insertMock };
      }
      return { insert: vi.fn() };
    }),
    rpc: rpcMock,
  },
}));

import { recordAiUsageEvent } from "../ai-pool.server";

describe("recordAiUsageEvent atomic AI credit deduction", () => {
  beforeEach(() => {
    insertMock.mockReset().mockResolvedValue({ data: null, error: null });
    rpcMock.mockReset().mockResolvedValue({ data: 99, error: null });
  });

  it("debita 1 crédito automáticamente para features de empresa con status ok", async () => {
    await recordAiUsageEvent({
      companyId: "comp-123",
      userId: "user-1",
      provider: "drael",
      model: "drael-v1",
      feature: "crm_lead_analyzer",
      inputTokens: 500,
      outputTokens: 120,
      status: "ok",
    });

    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("debit_ai_credits_atomic", {
      _company_id: "comp-123",
      _qtd: 1,
      _motivo: "crm_lead_analyzer",
      _ref: "user-1",
    });
  });

  it("normaliza chat_agent a motivo ai_message y propaga creditRef", async () => {
    await recordAiUsageEvent({
      companyId: "comp-123",
      agentId: "agent-9",
      provider: "drael",
      model: "drael-v1",
      feature: "chat_agent",
      creditRef: "584141234567",
      status: "ok",
    });

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("debit_ai_credits_atomic", {
      _company_id: "comp-123",
      _qtd: 1,
      _motivo: "ai_message",
      _ref: "584141234567",
    });
  });

  it("respeta créditos múltiples como audio_transcribe (Whisper)", async () => {
    await recordAiUsageEvent({
      companyId: "comp-123",
      userId: "user-2",
      provider: "openai",
      model: "whisper-1",
      feature: "audio_transcribe",
      audioSeconds: 110,
      creditsCharged: 8,
      status: "ok",
    });

    expect(rpcMock).toHaveBeenCalledWith("debit_ai_credits_atomic", {
      _company_id: "comp-123",
      _qtd: 8,
      _motivo: "audio_transcribe",
      _ref: "user-2",
    });
  });

  it("NO debita créditos en error, rate_limited, creditsCharged=0, skipCreditDebit o sin companyId", async () => {
    await recordAiUsageEvent({
      companyId: "comp-123",
      provider: "drael",
      model: "drael-v1",
      feature: "chat_agent",
      status: "error",
      errorMessage: "timeout",
    });
    await recordAiUsageEvent({
      companyId: "comp-123",
      provider: "drael",
      model: "drael-v1",
      feature: "chat_agent",
      status: "rate_limited",
    });
    await recordAiUsageEvent({
      companyId: "comp-123",
      provider: "drael",
      model: "drael-v1",
      feature: "chat_agent_tool_followup",
      creditsCharged: 0,
      status: "ok",
    });
    await recordAiUsageEvent({
      companyId: "comp-123",
      provider: "drael",
      model: "drael-v1",
      feature: "chat_assist",
      skipCreditDebit: true,
      status: "ok",
    });
    await recordAiUsageEvent({
      companyId: null,
      provider: "drael",
      model: "drael-v1",
      feature: "ai_health",
      status: "ok",
    });

    expect(insertMock).toHaveBeenCalledTimes(5);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("debita el crédito aunque falle el insert en ai_usage_events y nunca lanza excepción", async () => {
    insertMock.mockRejectedValueOnce(new Error("db telemetry transient error"));

    await expect(
      recordAiUsageEvent({
        companyId: "comp-123",
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        feature: "agent_playground",
        status: "ok",
      }),
    ).resolves.toBeUndefined();

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("debit_ai_credits_atomic", {
      _company_id: "comp-123",
      _qtd: 1,
      _motivo: "agent_playground",
      _ref: null,
    });
  });
});
