import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {},
}));

import { computeRetryBackoffSeconds, isTerminalAutomationError } from "../queue.server";

describe("automations queue helpers", () => {
  it("treats OPT_OUT_SUPPRESSED errors as terminal and transient errors as retryable", () => {
    expect(
      isTerminalAutomationError(
        "OPT_OUT_SUPPRESSED: contacto 584121234567 figura en opt-out o blocklist; envío bloqueado por compliance.",
      ),
    ).toBe(true);
    expect(isTerminalAutomationError("Network timeout while calling Meta Graph API")).toBe(false);
    expect(isTerminalAutomationError("")).toBe(false);
  });

  it("computes exponential retry backoff capped at 300 seconds", () => {
    expect(computeRetryBackoffSeconds(0)).toBe(5);
    expect(computeRetryBackoffSeconds(1)).toBe(10);
    expect(computeRetryBackoffSeconds(2)).toBe(20);
    expect(computeRetryBackoffSeconds(3)).toBe(40);
    expect(computeRetryBackoffSeconds(6)).toBe(300);
    expect(computeRetryBackoffSeconds(10)).toBe(300);
  });
});
